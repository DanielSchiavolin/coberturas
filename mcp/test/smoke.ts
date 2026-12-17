// Autoteste: sobe o servidor compilado com dados de exemplo e relógio fixo (quinta 17/12/2026,
// 15:00 de São Paulo), chama as ferramentas como o Claude chamaria e falha se algo sair errado.
// Rodar: npm test
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const PORT = 8799;
const TOKEN = 'token-de-teste-com-mais-de-24-caracteres';
const BASE = `http://127.0.0.1:${PORT}`;

const child = spawn('node', ['dist/node.js'], {
  env: {
    ...process.env, PORT: String(PORT), MCP_TOKEN: TOKEN, TZ: 'UTC', // UTC de propósito: o relógio tem de ser o de São Paulo mesmo assim
    COBERTURAS_FIXTURE: 'test/fixture.json', COBERTURAS_NOW: '2026-12-17T15:00:00-03:00',
  },
  stdio: ['ignore', 'inherit', 'inherit'],
});

async function waitUp() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE)).ok) return; } catch { /* ainda subindo */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('servidor não subiu');
}

type Result = { isError?: boolean; content: { type: string; text?: string }[]; structuredContent?: any };

try {
  await waitUp();

  // ---- acesso: sem token ou com token errado não entra ----
  const init = { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) };
  assert.equal((await fetch(`${BASE}/mcp`, init)).status, 401, 'sem token deve dar 401');
  assert.equal((await fetch(`${BASE}/mcp/token-errado`, init)).status, 401, 'token errado deve dar 401');
  assert.equal((await fetch(`${BASE}/outra-coisa`)).status, 404);

  // ---- cliente MCP pelo endereço com token (como o conector do Claude) ----
  const client = new Client({ name: 'smoke', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp/${TOKEN}`)));
  const call = async (name: string, args: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: args })) as Result;
  const json = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await call(name, { ...args, formato: 'json' });
    assert.ok(!r.isError, `${name} falhou: ${JSON.stringify(r.content)}`);
    return r.structuredContent;
  };
  const text = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await call(name, args);
    assert.ok(!r.isError, `${name} falhou: ${JSON.stringify(r.content)}`);
    return r.content[0].text as string;
  };

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(t => t.name).sort(), [
    'coberturas_agenda_qra', 'coberturas_buscar_qras', 'coberturas_escala_do_dia', 'coberturas_escala_geral',
    'coberturas_folgas_e_coberturas', 'coberturas_listar_postos', 'coberturas_pendencias',
    'coberturas_quem_pode_cobrir', 'coberturas_verificar_cobertura',
  ]);
  assert.ok(tools.every(t => t.annotations?.readOnlyHint === true), 'todas as ferramentas são somente leitura');

  // ---- pendências: folga descoberta hoje, pedido a definir, fim de semana do híbrido ----
  const pend = await json('coberturas_pendencias');
  const keys = pend.pendencias.map((p: any) => `${p.posto}|${p.data}|${p.turno}|${p.motivo.split(' (')[0]}`);
  assert.deepEqual(keys, [
    'Giovanni Gronchi|2026-12-17|diurno|folga sem cobertura',
    'Ipiranga|2026-12-19|diurno|fim de semana vago',
    'Mascote|2026-12-19|noturno|cobertura a definir',
    'Ipiranga|2026-12-20|diurno|fim de semana vago',
    'Ipiranga|2026-12-20|noturno|folga sem cobertura',
  ]);
  assert.equal(pend.pendencias[0].em_andamento, true);
  assert.equal(pend.pendencias[0].alarme_ativo, true);
  assert.deepEqual(pend.pendencias[0].de_folga, ['Ana Teste']);
  assert.equal(pend.urgentes, 1);
  assert.equal((await json('coberturas_pendencias', { somente_urgentes: true })).total, 1);
  assert.equal((await json('coberturas_pendencias', { posto: 'Bosque' })).tudo_coberto, true);
  assert.match(await text('coberturas_pendencias', { dias: 0 }), /1 pendência/);

  // ---- escala do dia: turno atual é o diurno de 17/12 mesmo com o servidor em UTC ----
  const agora = await json('coberturas_escala_do_dia', { turno: 'atual' });
  assert.equal(agora.data, '2026-12-17');
  assert.deepEqual(agora.turnos, ['diurno']);
  const giov = agora.postos.find((p: any) => p.posto === 'Giovanni Gronchi');
  assert.equal(giov.situacao, 'sem_cobertura');
  // sexta 18/12 à noite: Gil cobre a folga do Davi no Giovanni
  const sexta = await json('coberturas_escala_do_dia', { data: '18/12', turno: 'noturno', posto: 'Giovanni' });
  assert.equal(sexta.postos.length, 1);
  assert.equal(sexta.postos[0].situacao, 'cobertura');
  assert.match(sexta.postos[0].quem, /Gil Reserva — cobrindo Davi Teste/);
  // híbrido em dia de semana entra às 17h
  const ipi = await json('coberturas_escala_do_dia', { data: 'hoje', turno: 'noturno', posto: 'Ipiranga' });
  assert.equal(ipi.postos[0].horario, '17h–07h');
  // Natal (sexta): o híbrido ganha diurno e fica marcado como feriado
  const natal = await json('coberturas_escala_do_dia', { data: '2026-12-25', turno: 'diurno', posto: 'Ipiranga' });
  assert.equal(natal.feriado, 'Natal');
  assert.equal(natal.postos.length, 1);

  // ---- postos ----
  const postos = await json('coberturas_listar_postos');
  assert.equal(postos.total, 6);
  const abertas = await json('coberturas_listar_postos', { somente_vagas_abertas: true });
  assert.ok(abertas.postos.every((p: any) => p.vagas.every((v: any) => v.titular === null)));
  assert.ok(abertas.postos.some((p: any) => p.posto === 'Mascote'));
  const limpeza = await json('coberturas_listar_postos', { categoria: 'limpeza' });
  assert.deepEqual(limpeza.postos.map((p: any) => p.posto), ['Bosque']);

  // ---- QRAs ----
  const reserva = await json('coberturas_buscar_qras', { situacao: 'reserva' });
  assert.deepEqual(reserva.qras.map((q: any) => q.nome), ['Gil Reserva', 'Hugo Reserva']);
  const davi = await json('coberturas_buscar_qras', { busca: 'davi' });
  assert.equal(davi.qras[0].escala_dupla, true);
  const pagina = await json('coberturas_buscar_qras', { limit: 4 });
  assert.equal(pagina.count, 4);
  assert.equal(pagina.next_offset, 4);
  const semAcento = await json('coberturas_buscar_qras', { busca: 'fabio' });
  assert.equal(semAcento.qras[0].nome, 'Fábio Teste');

  const agenda = await json('coberturas_agenda_qra', { qra: 'Davi', dias: 3 });
  assert.ok(agenda.agenda.some((x: any) => x.data === '2026-12-18' && x.tipo === 'folga'));
  assert.ok(agenda.agenda.some((x: any) => x.data === '2026-12-17' && x.tipo === 'titular' && x.posto.startsWith('Mascote')));

  const avulsos = await json('coberturas_folgas_e_coberturas');
  assert.equal(avulsos.folgas.length, 3);
  assert.equal(avulsos.folgas.find((f: any) => f.qra === 'Davi Teste').situacao, 'coberta');
  assert.equal(avulsos.folgas.find((f: any) => f.qra === 'Ana Teste').situacao, 'SEM COBERTURA');
  assert.equal(avulsos.coberturas.filter((x: any) => x.a_definir).length, 1);

  // ---- quem pode cobrir o diurno de hoje no Giovanni ----
  const quem = await json('coberturas_quem_pode_cobrir', { posto: 'Giovanni', turno: 'diurno' });
  const livres = quem.livres.map((x: any) => x.nome);
  assert.deepEqual(livres.slice(0, 2), ['Gil Reserva', 'Hugo Reserva'], 'reserva vem primeiro');
  assert.ok(!livres.includes('Caio Teste'), 'Caio faz o noturno de hoje: é dobra');
  assert.ok(quem.com_dobra.some((x: any) => x.nome === 'Caio Teste'));
  const ver = await json('coberturas_verificar_cobertura', { posto: 'Mascote', data: 'hoje', turno: 'noturno', nome: 'Caio Teste' });
  assert.equal(ver.pode_cobrir, false, 'Caio já é titular do noturno de hoje no Giovanni');
  const temp = await json('coberturas_verificar_cobertura', { posto: 'Mascote', data: 'amanha', turno: 'noturno', nome: 'Fulano de Fora' });
  assert.equal(temp.cadastrado, false);
  assert.equal(temp.pode_cobrir, true);

  assert.match(await text('coberturas_escala_geral'), /ESCALA GERAL[\s\S]*Giovanni Gronchi[\s\S]*RESERVA\* \(2\)/);

  // ---- erros com orientação ----
  const amb = await call('coberturas_quem_pode_cobrir', { posto: 'Bosque', turno: 'diurno' });
  assert.equal(amb.isError, true);
  assert.match(amb.content[0].text || '', /corresponde a 2 postos/);
  assert.equal((await call('coberturas_escala_do_dia', { data: '31/02' })).isError, true);
  assert.equal((await call('coberturas_pendencias', { dias: 999 })).isError, true);

  const { prompts } = await client.listPrompts();
  assert.deepEqual(prompts.map(p => p.name), ['lembrete_postos_descobertos']);

  await client.close();
  console.error('✅ Autoteste passou');
} finally {
  child.kill();
}
