// Servidor MCP do app de Coberturas (Front Security): ferramentas de consulta, somente leitura.
// Toda a regra de escala vem do próprio app (src/escala.gen.js, gerado do app.js): aqui só se
// escolhe o que mostrar e em que formato.
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { makeSaoPauloDate, type NowFn } from './clock.js';
import { createAppLogic } from './escala.gen.js';
import type { AppState } from './firebase.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface CoreOptions {
  loadState: () => Promise<AppState>;
  now?: NowFn;
}

const SERVER_NAME = 'coberturas-mcp-server';
const SERVER_VERSION = '1.0.0';

const INSTRUCTIONS = `Consulta (somente leitura) ao app de Coberturas da Front Security: escala fixa dos postos, quem está de serviço, folgas, coberturas e o que está sem cobertura.

Vocabulário: QRA = vigilante/colaborador · posto (QTH) = local de trabalho · titular = dono fixo de uma vaga · reserva = QRA sem vaga fixa, disponível para cobrir · cobertura = alguém escalado num dia/turno no lugar do titular · "a definir" = pedido de cobertura ainda sem QRA.
Turnos: diurno 07h–19h, noturno 19h–07h (postos híbridos entram às 17h de seg a sex). O noturno pertence ao dia em que COMEÇA, e antes das 07h "hoje" ainda é o dia do noturno em andamento. Par/ímpar = 12x36 (dias do mês em que trabalha). Datas e horas são de São Paulo.
Para lembretes ("tem posto descoberto?"), use coberturas_pendencias. Este servidor não altera nada: folgas e coberturas são lançadas no app instalado.`;

const MOTIVO: Record<string, string> = {
  pedido: 'cobertura a definir (pedido sem QRA)',
  folga: 'folga sem cobertura',
  fds: 'fim de semana vago (posto híbrido)',
  feriado: 'feriado vago (posto híbrido)',
};
const SITUACAO: Record<string, string> = {
  '🟢': 'titular', '🟡': 'cobertura', '🔴': 'sem_cobertura', '⚪': 'ninguem_escalado',
};
const ESCALA_TIPO: Record<string, string> = {
  '24h': '24h (12x36 par/ímpar)', noturno: 'Noturno (12x36 par/ímpar)', diurno: 'Diurno (12x36 par/ímpar)',
  hibrido: 'Híbrido (por dia da semana)', '4x2': '4x2 (24h, trabalha 4 e folga 2)',
};

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

const formatoArg = z.enum(['texto', 'json']).default('texto')
  .describe("'texto' (padrão) para leitura · 'json' para dados estruturados");
const dataArg = (padrao: string) => z.string().max(20).optional()
  .describe(`Data: 'hoje', 'amanha', 'ontem', AAAA-MM-DD ou DD/MM. Padrão: ${padrao}`);
const postoArg = (obrigatorio: string) => z.string().min(1).max(80)
  .describe(`Nome do posto (ou parte dele). Há postos com o mesmo nome em categorias diferentes: junte a categoria, ex.: 'Bosque Limpeza'. ${obrigatorio}`);

export function createServerFactory(opts: CoreOptions): () => McpServer {
  const now: NowFn = opts.now ?? (() => Date.now());
  const SPDate = makeSaoPauloDate(now);
  const L = createAppLogic(SPDate);

  // ---- contexto de uma chamada: os dados do banco dentro das classes do app ----
  async function open() {
    const state = await opts.loadState();
    const s = new L.Schedule();
    s.posts = state.posts || {};
    s.qras = state.qras || {};
    s.folgas = state.folgas || {};
    s.coberturas = state.coberturas || {};
    // só os métodos de texto/consulta do app são usados; nenhum toca a tela nem o banco
    const app = Object.create(L.CoberturasApp.prototype);
    app.sched = s;
    return { s, app, hoje: L.todayStr() as string, slot: L.currentSlot() as { date: string; shift: string } };
  }
  type Ctx = Awaited<ReturnType<typeof open>>;

  // ---- utilidades ----
  const tokens = (q: string): string[] => L.normalizeText(q).split(/\s+/).filter(Boolean);
  const hhmm = (d: any): string => `${String(d.getHours()).padStart(2, '0')}h${d.getMinutes() ? String(d.getMinutes()).padStart(2, '0') : ''}`;
  const diaLabel = (date: string): string => `${L.DAY_NAMES[L.parseDate(date).getDay()]} ${L.ddmm(date)}`;
  const turnoLabel = (shift: string): string => (shift === 'diurno' ? 'Diurno' : shift === 'noturno' ? 'Noturno' : shift);
  const agoraLabel = (): string => {
    const d = new SPDate();
    return `${d.toLocaleDateString('pt-BR')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const postoNome = (p: any): string => (p ? `${p.name} (${p.category || 'Outros'})` : 'posto removido');

  function resolveDate(input: string | undefined, c: Ctx): string {
    const raw = L.normalizeText(input || 'hoje');
    if (raw === 'hoje') return c.hoje;
    if (raw === 'amanha') return L.addDays(c.hoje, 1);
    if (raw === 'ontem') return L.addDays(c.hoje, -1);
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    let y: number, mo: number, d: number;
    if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    else if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(raw))) {
      [d, mo] = [Number(m[1]), Number(m[2])];
      y = m[3] ? Number(m[3]) : Number(c.hoje.slice(0, 4));
      // DD/MM sem ano de um mês que já passou há muito = ano que vem (ex.: "05/01" em dezembro)
      if (!m[3] && mo < Number(c.hoje.slice(5, 7)) - 6) y += 1;
    } else throw new Error(`Data inválida: "${input}". Use 'hoje', 'amanha', AAAA-MM-DD ou DD/MM.`);
    const str = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const check = new Date(Date.UTC(y, mo - 1, d));
    if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) throw new Error(`Data inválida: "${input}" não existe no calendário.`);
    return str;
  }

  function findPosts(c: Ctx, query: string | undefined): any[] {
    const all = Object.values(c.s.posts).filter(Boolean) as any[];
    if (!query) return all;
    const byId = all.filter(p => p.id === query);
    if (byId.length) return byId;
    const q = tokens(query);
    const hay = (p: any) => L.normalizeText(`${p.name} ${p.category || ''}`);
    const exact = all.filter(p => L.normalizeText(p.name) === L.normalizeText(query));
    if (exact.length === 1) return exact;
    return all.filter(p => q.every(t => hay(p).includes(t)));
  }

  function onePost(c: Ctx, query: string): any {
    const found = findPosts(c, query);
    if (found.length === 1) return found[0];
    if (!found.length) {
      throw new Error(`Nenhum posto corresponde a "${query}". Use coberturas_listar_postos para ver os nomes.`);
    }
    throw new Error(`"${query}" corresponde a ${found.length} postos: ${found.map(postoNome).join('; ')}. Repita com o nome e a categoria (ex.: "${found[0].name} ${found[0].category}").`);
  }

  function findQras(c: Ctx, query: string | undefined): any[] {
    const all = (Object.values(c.s.qras).filter(Boolean) as any[]).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    if (!query) return all;
    const byId = all.filter(q => q.id === query);
    if (byId.length) return byId;
    const exact = all.filter(q => L.normalizeText(q.name) === L.normalizeText(query));
    if (exact.length) return exact;
    const t = tokens(query);
    return all.filter(q => t.every(x => L.normalizeText(q.name).includes(x)));
  }

  function oneQra(c: Ctx, query: string): any {
    const found = findQras(c, query);
    if (found.length === 1) return found[0];
    if (!found.length) throw new Error(`Nenhum QRA corresponde a "${query}". Use coberturas_buscar_qras para ver os nomes.`);
    throw new Error(`"${query}" corresponde a ${found.length} QRAs: ${found.map(q => q.name).join(', ')}. Repita com o nome completo.`);
  }

  function janela(post: any, date: string, shift: string) {
    const w = L.shiftWindow(post, date, shift);
    return { inicio: hhmm(w.start), fim: hhmm(w.end), start: w.start, end: w.end };
  }

  // Titulares que uma cobertura substitui (mesma regra do export "Escala geral" do app)
  function cobrindo(c: Ctx, cob: any): string[] {
    const post = c.s.posts[cob.postId];
    if (!post || cob.pending) return [];
    const sh = L.shiftsOf(cob.turno)[0] || 'diurno';
    return c.s.slotStatus(post, cob.date, sh).titulares
      .filter((q: any) => c.s.qraVagasOn(q, cob.date, sh, post.id).some((v: any) => c.s.releaseCover(q, v, cob.date, sh) === cob) || c.s.folgaOf(q.id, cob.date))
      .map((q: any) => q.name);
  }

  function qraResumo(c: Ctx, q: any) {
    const vagas = c.s.qraVagas(q);
    const prox = c.s.nextEmpenho(q);
    return {
      id: q.id as string,
      nome: q.name as string,
      telefone: (q.phone || '') as string,
      situacao: vagas.length ? 'titular' : 'reserva',
      escala_dupla: vagas.length > 1,
      vagas: vagas.map((v: any) => c.app.vagaLabel(v).replace(/(☀️?|\u{1F319}|🔀) ?/gu, '') as string),
      proximo_empenho: prox ? {
        data: prox.date as string, dia: diaLabel(prox.date), turno: prox.shift as string,
        posto: postoNome(c.s.posts[prox.postId]), tipo: prox.kind === 'fixo' ? 'titular' : 'cobertura',
      } : null,
    };
  }

  function reply(formato: string, data: Record<string, unknown>, text: string) {
    if (formato === 'json') {
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
    return { content: [{ type: 'text' as const, text }] };
  }

  // ---- pendências (o que precisa de cobertura) ----
  function pendencias(c: Ctx, dias: number, posto?: string) {
    c.app.uncovered = c.s.uncoveredSlots(dias);
    c.app.requests = c.s.pendingRequests();
    c.app.weekendPending = c.s.weekendPendingSlots();
    const limite = L.addDays(c.hoje, dias);
    const postIds = posto ? new Set(findPosts(c, posto).map(p => p.id)) : null;
    if (posto && postIds && postIds.size === 0) onePost(c, posto); // erro com orientação
    const todas = (c.app.allPendings() as any[]).filter(u => !postIds || postIds.has(u.post.id));
    const agora = new SPDate();
    const itens = todas.filter(u => u.date <= limite).map(u => {
      const w = janela(u.post, u.date, u.shift);
      const horas = Math.round(((w.start.getTime() - agora.getTime()) / 3_600_000) * 10) / 10;
      return {
        posto: u.post.name as string,
        categoria: (u.post.category || 'Outros') as string,
        data: u.date as string,
        dia: diaLabel(u.date),
        turno: u.shift as string,
        horario: `${w.inicio}–${w.fim}`,
        motivo: MOTIVO[u.kind] || 'sem cobertura',
        de_folga: (u.status.ausentes as any[]).map(q => q.name as string),
        situacao: c.app.dutyLine(u.post, u.date, u.shift).text as string,
        em_andamento: horas <= 0,
        comeca_em_horas: Math.max(0, horas),
        // janela de alarme do app: do horário de alerta do posto (05h/17h) até o fim do turno
        alarme_ativo: u.kind !== 'fds' && !!L.slotAlarmActive(u.post, u.date, u.shift),
      };
    });
    return { itens, depois_do_periodo: todas.length - itens.length };
  }

  function pendenciasTexto(itens: ReturnType<typeof pendencias>['itens']): string {
    return itens.map(p => {
      const quando = p.em_andamento ? 'EM ANDAMENTO' : p.comeca_em_horas < 48 ? `começa em ${String(p.comeca_em_horas).replace('.', ',')} h` : '';
      const folga = p.de_folga.length ? ` · de folga: ${p.de_folga.join(', ')}` : '';
      return `- ${p.alarme_ativo ? '🚨' : '🔴'} **${p.dia} ${turnoLabel(p.turno)}** (${p.horario}) — ${p.posto} (${p.categoria}): ${p.motivo}${folga}${quando ? ` · ${quando}` : ''}`;
    }).join('\n');
  }

  return function createServer(): McpServer {
    const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });

    server.registerTool('coberturas_pendencias', {
      title: 'Postos descobertos e pendências',
      description: `Lista tudo que precisa de cobertura: folga sem cobertura, pedido de cobertura "a definir", turno de fim de semana ou feriado vago em posto híbrido. É a mesma lista que faz o card do posto piscar no app.

Use para lembretes e para perguntas como "tem posto descoberto?", "o que falta cobrir essa semana?". Cada item traz posto, dia, turno, horário, motivo, quem está de folga, se o turno já está em andamento e se o alarme do app está ativo (alarme_ativo = urgente). Quando não há nada, responde "tudo coberto".
Para resolver uma pendência, veja quem está livre com coberturas_quem_pode_cobrir.`,
      inputSchema: z.strictObject({
        dias: z.number().int().min(0).max(60).default(7).describe('Quantos dias à frente olhar (0 = só hoje). Padrão 7, como no app'),
        posto: z.string().max(80).optional().describe("Filtrar por posto (nome ou parte, ex.: 'Ipiranga')"),
        somente_urgentes: z.boolean().default(false).describe('true = só turnos em andamento ou com o alarme ativo'),
        formato: formatoArg,
      }),
      annotations: READ_ONLY,
    }, async ({ dias, posto, somente_urgentes, formato }) => {
      const c = await open();
      const r = pendencias(c, dias, posto);
      const itens = somente_urgentes ? r.itens.filter(p => p.alarme_ativo || p.em_andamento) : r.itens;
      const urgentes = itens.filter(p => p.alarme_ativo || p.em_andamento).length;
      const data = {
        consultado_em: agoraLabel(), periodo_dias: dias, total: itens.length, urgentes,
        tudo_coberto: itens.length === 0, pendencias: itens, pedidos_depois_do_periodo: r.depois_do_periodo,
      };
      const alvo = `${somente_urgentes ? 'urgente ' : ''}${posto ? `em "${posto}" ` : ''}`;
      let text = itens.length
        ? `# 🚨 ${itens.length} pendência(s) de cobertura ${alvo}— próximos ${dias} dia(s)\n${urgentes ? `${urgentes} urgente(s) (turno em andamento ou alarme ativo).\n` : ''}\n${pendenciasTexto(itens)}`
        : `# ✅ Tudo coberto\nNenhuma pendência ${alvo}nos próximos ${dias} dia(s).`;
      if (r.depois_do_periodo) text += `\n\nHá mais ${r.depois_do_periodo} pedido(s) "a definir" depois desse período (aumente \`dias\`).`;
      text += `\n\n_Consultado em ${data.consultado_em} (São Paulo)._`;
      return reply(formato, data, text);
    });

    server.registerTool('coberturas_escala_do_dia', {
      title: 'Quem está de serviço (por dia e turno)',
      description: `Mostra, posto a posto, quem trabalha num dia e turno: titular presente, quem cobre quem, ou "sem cobertura".

Exemplos: "quem está de serviço agora?" -> turno='atual' · "escala de amanhã à noite" -> data='amanha', turno='noturno' · "quem está no Ipiranga hoje?" -> posto='Ipiranga'.
Situações: titular · cobertura · sem_cobertura (folga sem ninguém) · ninguem_escalado (vaga sem titular). Para a escala fixa (quem é dono de cada vaga), use coberturas_listar_postos.`,
      inputSchema: z.strictObject({
        data: dataArg('hoje (dia operacional)'),
        turno: z.enum(['atual', 'diurno', 'noturno', 'ambos']).default('ambos')
          .describe("'atual' = o turno em andamento agora (ignora `data`) · 'ambos' = diurno e noturno do dia"),
        posto: z.string().max(80).optional().describe('Filtrar por posto (nome ou parte)'),
        formato: formatoArg,
      }),
      annotations: READ_ONLY,
    }, async ({ data: dataIn, turno, posto, formato }) => {
      const c = await open();
      const date = turno === 'atual' ? c.slot.date : resolveDate(dataIn, c);
      const shifts = turno === 'atual' ? [c.slot.shift] : turno === 'ambos' ? ['diurno', 'noturno'] : [turno];
      const posts = findPosts(c, posto);
      if (posto && !posts.length) onePost(c, posto);
      const ids = new Set(posts.map(p => p.id));
      const linhas: any[] = [];
      shifts.forEach(shift => (c.app.postsByCategory() as [string, any[]][]).forEach(([cat, list]) => {
        list.filter(p => ids.has(p.id) && c.s.postWorks(p, date, shift)).forEach(p => {
          const { dot, text } = c.app.dutyLine(p, date, shift);
          const st = c.s.slotStatus(p, date, shift);
          const w = janela(p, date, shift);
          linhas.push({
            posto: p.name, categoria: cat, turno: shift, horario: `${w.inicio}–${w.fim}`,
            situacao: SITUACAO[dot] || 'titular', quem: text,
            titulares_presentes: st.presentes.map((q: any) => q.name),
            coberturas: st.coberturas.map((x: any) => x.qraName),
            de_folga: st.ausentes.map((q: any) => q.name),
          });
        });
      }));
      const feriado = L.holidayName(date) as string;
      const out = { consultado_em: agoraLabel(), data: date, dia: diaLabel(date), feriado: feriado || null, turnos: shifts, postos: linhas };
      const icon: Record<string, string> = { titular: '🟢', cobertura: '🟡', sem_cobertura: '🔴', ninguem_escalado: '⚪' };
      let text = `# Escala — ${diaLabel(date)}${date === c.hoje ? ' (hoje)' : ''}${feriado ? ` · 🎉 ${feriado}` : ''}\n`;
      shifts.forEach(shift => {
        const rows = linhas.filter(l => l.turno === shift);
        text += `\n## ${turnoLabel(shift)}${shift === c.slot.shift && date === c.slot.date ? ' — em andamento' : ''}\n`;
        if (!rows.length) { text += '(nenhum posto opera neste turno)\n'; return; }
        let cat = '';
        rows.forEach(l => {
          if (l.categoria !== cat) { cat = l.categoria; text += `**${cat}**\n`; }
          text += `- ${icon[l.situacao]} ${l.posto} (${l.horario}): ${l.quem}\n`;
        });
      });
      text += `\n🟢 titular · 🟡 cobertura · 🔴 sem cobertura · ⚪ ninguém escalado\n_Consultado em ${out.consultado_em} (São Paulo)._`;
      return reply(formato, out, text);
    });

    server.registerTool('coberturas_listar_postos', {
      title: 'Postos e escala fixa',
      description: `Lista os postos com tipo de escala, horários e a escala FIXA: cada vaga (ex.: "Noturno par") e o QRA titular, ou "vaga aberta".

Exemplos: "quais postos temos?" · "quem são os titulares do Jaguare?" -> posto='Jaguare' · "postos de limpeza" -> categoria='Limpeza' · "quais vagas estão abertas?" -> somente_vagas_abertas=true.
Para saber quem trabalha num dia específico (com folgas e coberturas), use coberturas_escala_do_dia.`,
      inputSchema: z.strictObject({
        posto: z.string().max(80).optional().describe('Filtrar por posto (nome ou parte)'),
        categoria: z.string().max(60).optional().describe("Filtrar por categoria (ex.: 'Econ', 'Nurban', 'Kallas', 'Limpeza')"),
        somente_vagas_abertas: z.boolean().default(false).describe('true = só postos com vaga sem titular, mostrando só essas vagas'),
        formato: formatoArg,
      }),
      annotations: READ_ONLY,
    }, async ({ posto, categoria, somente_vagas_abertas, formato }) => {
      const c = await open();
      const found = findPosts(c, posto);
      if (posto && !found.length) onePost(c, posto);
      const ids = new Set(found.map(p => p.id));
      const catTokens = tokens(categoria || '');
      const pend = pendencias(c, 7).itens;
      const strip = (t: string) => t.replace(/(☀️?|\u{1F319}|🔀) ?/gu, '');
      const postos: any[] = [];
      (c.app.postsByCategory() as [string, any[]][]).forEach(([cat, list]) => {
        if (catTokens.length && !catTokens.every(t => L.normalizeText(cat).includes(t))) return;
        list.filter(p => ids.has(p.id)).forEach(p => {
          let vagas = (c.s.orderedVagaKeys(p) as string[]).map(key => {
            const vaga = c.app.vagaForSlot(p, key);
            const holder = c.s.slotHolder(p.id, key);
            // vagas alternativas do mesmo turno (ex.: "todo dia" x par/ímpar): só mostra a que está em uso
            if (!holder && c.s.overlapHolders(vaga)[0]) return null;
            const def = L.QRA_TURNOS[vaga.turno] || { shifts: [] };
            const hoje = !!holder && def.shifts.some((sh: string) => c.s.vagaScheduled(vaga, c.hoje, sh)) && !c.s.folgaOf(holder.id, c.hoje);
            return {
              vaga: strip(c.app.turnoLabel(vaga, true)),
              titular: holder ? (holder.name as string) : null,
              telefone: holder ? ((holder.phone || '') as string) : '',
              escala_dupla: holder ? !!c.s.isDupla(holder) : false,
              trabalha_hoje: hoje,
              ciclo_4x2: strip(c.app.cycleText(vaga, true) || ''),
            };
          }).filter(Boolean) as any[];
          if (somente_vagas_abertas) vagas = vagas.filter(v => !v.titular);
          if (somente_vagas_abertas && !vagas.length) return;
          postos.push({
            id: p.id, posto: p.name, categoria: cat,
            escala: ESCALA_TIPO[p.escalaType] || p.escalaType,
            horarios: strip(L.postHoursLabel(p)),
            opera_hoje: c.s.postShiftOn(p, c.hoje),
            comeca_em: c.s.notStarted(p, c.hoje) ? p.startDate : null,
            pendencias_7_dias: pend.filter(x => x.posto === p.name && x.categoria === cat).length,
            vagas,
          });
        });
      });
      const out = { consultado_em: agoraLabel(), total: postos.length, postos };
      let text = `# ${postos.length} posto(s)${somente_vagas_abertas ? ' com vaga aberta' : ''}\n`;
      let cat = '';
      postos.forEach(p => {
        if (p.categoria !== cat) { cat = p.categoria; text += `\n## ${cat}\n`; }
        const extra = [p.escala, p.horarios, p.opera_hoje === 'folga' ? 'não opera hoje' : '', p.comeca_em ? `começa em ${L.ddmm(p.comeca_em)}` : '',
          p.pendencias_7_dias ? `🚨 ${p.pendencias_7_dias} pendência(s)` : ''].filter(Boolean).join(' · ');
        text += `**${p.posto}** — ${extra}\n`;
        p.vagas.forEach((v: any) => {
          text += v.titular
            ? `- ${v.vaga}: ${v.titular}${v.escala_dupla ? ' (escala dupla)' : ''}${v.trabalha_hoje ? ' ✅ hoje' : ''}${v.ciclo_4x2 ? ` · ${v.ciclo_4x2}` : ''}\n`
            : `- ${v.vaga}: ⚪ vaga aberta\n`;
        });
        if (!p.vagas.length) text += '- (sem vagas)\n';
      });
      if (!postos.length) text += '\nNenhum posto com esses filtros.';
      return reply(formato, out, text);
    });

    server.registerTool('coberturas_buscar_qras', {
      title: 'Buscar QRAs',
      description: `Busca QRAs (vigilantes/colaboradores) por nome e mostra telefone, vagas fixas, se é reserva e o próximo empenho de cada um.

Exemplos: "onde o João trabalha?" -> busca='João' · "quem está na reserva?" -> situacao='reserva' · "telefone do Mosca" -> busca='Mosca'.
Devolve uma página; quando houver mais, informa next_offset. Para a agenda dia a dia de um QRA, use coberturas_agenda_qra.`,
      inputSchema: z.strictObject({
        busca: z.string().max(80).optional().describe('Nome ou parte do nome. Vazio = todos'),
        situacao: z.enum(['todos', 'titulares', 'reserva']).default('todos').describe("'reserva' = sem vaga fixa, disponíveis para cobrir"),
        limit: z.number().int().min(1).max(100).default(40).describe('Máximo de QRAs por página'),
        offset: z.number().int().min(0).default(0).describe('Quantos pular (paginação)'),
        formato: formatoArg,
      }),
      annotations: READ_ONLY,
    }, async ({ busca, situacao, limit, offset, formato }) => {
      const c = await open();
      const all = findQras(c, busca).map(q => qraResumo(c, q))
        .filter(q => situacao === 'todos' || (situacao === 'reserva') === (q.situacao === 'reserva'));
      const page = all.slice(offset, offset + limit);
      const next = offset + page.length;
      const out = {
        total: all.length, count: page.length, offset, qras: page, has_more: all.length > next,
        ...(all.length > next ? { next_offset: next } : {}),
      };
      if (!all.length) {
        return reply(formato, out, `Nenhum QRA encontrado${busca ? ` para "${busca}"` : ''}${situacao !== 'todos' ? ` (${situacao})` : ''}. Tente parte do nome ou situacao='todos'.`);
      }
      let text = `# QRAs — ${page.length} de ${all.length}\n\n`;
      text += page.map(q => {
        const prox = q.proximo_empenho ? `próximo: ${q.proximo_empenho.dia} ${turnoLabel(q.proximo_empenho.turno)} em ${q.proximo_empenho.posto} (${q.proximo_empenho.tipo})` : 'sem empenho nos próximos 30 dias';
        const onde = q.vagas.length ? q.vagas.join(' + ') : 'reserva';
        return `- **${q.nome}**${q.telefone ? ` · ${q.telefone}` : ''} — ${onde}${q.escala_dupla ? ' (escala dupla)' : ''} · ${prox}`;
      }).join('\n');
      if (out.has_more) text += `\n\nMais resultados: chame de novo com offset=${next}.`;
      return reply(formato, out, text);
    });

    server.registerTool('coberturas_agenda_qra', {
      title: 'Agenda de um QRA',
      description: `Agenda dia a dia de UM QRA: plantões como titular, coberturas que vai fazer, folgas lançadas e plantões dos quais foi liberado (alguém cobre). Marca dobras (turnos colados).

Exemplos: "quando o João trabalha essa semana?" -> qra='João', dias=7 · "o Isaque está de folga sábado?".`,
      inputSchema: z.strictObject({
        qra: z.string().min(1).max(80).describe('Nome do QRA (ou parte, desde que identifique um só)'),
        dias: z.number().int().min(1).max(60).default(14).describe('Quantos dias à frente, a partir do turno atual'),
        formato: formatoArg,
      }),
      annotations: READ_ONLY,
    }, async ({ qra, dias, formato }) => {
      const c = await open();
      const q = oneQra(c, qra);
      const itens: any[] = [];
      let slot = { ...c.slot };
      let trabalhouAntes = false;
      for (let i = 0; i < dias * 2; i++) {
        const { date, shift } = slot;
        const folga = c.s.folgaOf(q.id, date);
        const emp = c.s.empenhosAt({ qraId: q.id }, date, shift) as any[];
        emp.forEach(e => {
          const p = c.s.posts[e.postId];
          const w = janela(p, date, shift);
          itens.push({ data: date, dia: diaLabel(date), turno: shift, horario: `${w.inicio}–${w.fim}`,
            tipo: e.kind === 'fixo' ? 'titular' : 'cobertura', posto: postoNome(p), dobra: trabalhouAntes });
        });
        (c.s.qraVagasOn(q, date, shift) as any[]).forEach(v => {
          const p = c.s.posts[v.postId];
          const cov = folga ? null : c.s.releaseCover(q, v, date, shift);
          if (folga) itens.push({ data: date, dia: diaLabel(date), turno: shift, tipo: 'folga', posto: postoNome(p), obs: folga.note || '' });
          else if (cov) itens.push({ data: date, dia: diaLabel(date), turno: shift, tipo: 'liberado', posto: postoNome(p), obs: `coberto por ${cov.qraName || 'alguém'}` });
        });
        trabalhouAntes = emp.length > 0;
        slot = L.nextSlot(date, shift);
      }
      const resumo = qraResumo(c, q);
      const out = { qra: resumo, periodo_dias: dias, plantoes: itens.filter(x => x.tipo === 'titular' || x.tipo === 'cobertura').length, agenda: itens };
      const icon: Record<string, string> = { titular: '🟢', cobertura: '🟡', folga: '🏖️', liberado: '↩️' };
      let text = `# Agenda de ${q.name} — próximos ${dias} dia(s)\n${resumo.vagas.length ? `Vagas: ${resumo.vagas.join(' + ')}` : 'Reserva (sem vaga fixa)'}${resumo.telefone ? ` · ${resumo.telefone}` : ''}\n\n`;
      text += itens.length
        ? itens.map(x => `- ${icon[x.tipo]} ${x.dia} ${turnoLabel(x.turno)}${x.horario ? ` (${x.horario})` : ''} — ${x.posto}: ${x.tipo}${x.obs ? ` · ${x.obs}` : ''}${x.dobra ? ' ⚠️ DOBRA (turno colado no anterior)' : ''}`).join('\n')
        : 'Nenhum plantão, cobertura ou folga no período.';
      return reply(formato, out, text);
    });

    server.registerTool('coberturas_folgas_e_coberturas', {
      title: 'Folgas e coberturas lançadas',
      description: `Lista os lançamentos avulsos de um período: folgas (com indicação se já estão cobertas), coberturas agendadas (quem cobre quem) e pedidos "a definir".

Exemplos: "quais folgas tem essa semana?" · "quem vai cobrir no Patriarca sábado?" -> posto='Patriarca' · "coberturas do Carlos" -> qra='Carlos'.
Para ver só o que está SEM cobertura, use coberturas_pendencias.`,
      inputSchema: z.strictObject({
        de: dataArg('hoje'),
        dias: z.number().int().min(0).max(90).default(7).describe('Quantos dias a partir de `de`'),
        posto: z.string().max(80).optional().describe('Filtrar por posto'),
        qra: z.string().max(80).optional().describe('Filtrar por QRA (de folga, cobrindo ou sendo coberto)'),
        formato: formatoArg,
      }),
      annotations: READ_ONLY,
    }, async ({ de, dias, posto, qra, formato }) => {
      const c = await open();
      const ini = resolveDate(de, c);
      const fim = L.addDays(ini, dias);
      const posts = findPosts(c, posto);
      if (posto && !posts.length) onePost(c, posto);
      const ids = new Set(posts.map(p => p.id));
      const qt = tokens(qra || '');
      const nomeBate = (n: string) => !qt.length || qt.every(t => L.normalizeText(n).includes(t));

      const folgas = (Object.values(c.s.folgas).filter(Boolean) as any[])
        .filter(f => f.date >= ini && f.date <= fim)
        .map(f => {
          const q = c.s.qras[f.qraId];
          // turnos que ele faria nesse dia e se ficaram descobertos
          const turnos = !q ? [] : ['diurno', 'noturno'].flatMap(sh => (c.s.qraVagasOn(q, f.date, sh) as any[]).map(v => {
            const p = c.s.posts[v.postId];
            return { postId: v.postId, posto: postoNome(p), turno: sh, descoberto: !!p && c.s.slotStatus(p, f.date, sh).descoberto > 0 };
          }));
          return {
            qra: q ? q.name : '(QRA removido)', data: f.date, dia: diaLabel(f.date), obs: f.note || '',
            situacao: !turnos.length ? 'não estava escalado' : turnos.some(t => t.descoberto) ? 'SEM COBERTURA' : 'coberta',
            turnos,
          };
        })
        .filter(f => nomeBate(f.qra) && (!posto || f.turnos.some(t => ids.has(t.postId))))
        .sort((a, b) => a.data.localeCompare(b.data));

      const coberturas = (Object.values(c.s.coberturas).filter(Boolean) as any[])
        .filter(x => x.date >= ini && x.date <= fim && c.s.posts[x.postId] && ids.has(x.postId))
        .map(x => {
          const p = c.s.posts[x.postId];
          const quem = cobrindo(c, x);
          return {
            posto: postoNome(p), data: x.date, dia: diaLabel(x.date), turno: x.turno,
            quem: x.pending ? null : (x.qraName as string), temporario: !x.pending && !x.qraId, a_definir: !!x.pending,
            cobrindo: quem, obs: x.note || '',
          };
        })
        .filter(x => !qt.length || nomeBate(x.quem || '') || x.cobrindo.some(nomeBate))
        .sort((a, b) => (a.data + a.turno).localeCompare(b.data + b.turno));

      const out = { de: ini, ate: fim, folgas, coberturas };
      let text = `# Folgas e coberturas — ${diaLabel(ini)} a ${diaLabel(fim)}\n\n## 🏖️ Folgas (${folgas.length})\n`;
      text += folgas.length
        ? folgas.map(f => `- ${f.dia} — ${f.qra}: ${f.situacao}${f.turnos.length ? ` (${f.turnos.map(t => `${turnoLabel(t.turno)} em ${t.posto}`).join('; ')})` : ''}${f.obs ? ` · ${f.obs}` : ''}`).join('\n')
        : 'Nenhuma.';
      text += `\n\n## 🔁 Coberturas (${coberturas.length})\n`;
      text += coberturas.length
        ? coberturas.map(x => x.a_definir
          ? `- 🔴 ${x.dia} ${turnoLabel(x.turno)} — ${x.posto}: A DEFINIR${x.obs ? ` · ${x.obs}` : ''}`
          : `- ${x.dia} ${turnoLabel(x.turno)} — ${x.posto}: ${x.quem}${x.temporario ? ' (temporário)' : ''}${x.cobrindo.length ? ` cobrindo ${x.cobrindo.join(', ')}` : ''}${x.obs ? ` · ${x.obs}` : ''}`).join('\n')
        : 'Nenhuma.';
      return reply(formato, out, text);
    });

    const turnoCobArg = z.enum(['diurno', 'noturno', '24h']).describe("Turno a cobrir: 'diurno', 'noturno' ou '24h' (os dois)");

    server.registerTool('coberturas_quem_pode_cobrir', {
      title: 'Quem pode cobrir um turno',
      description: `Para um posto, dia e turno, separa os QRAs em: livres (sem choque e sem dobra), com dobra (trabalham no turno colado antes ou depois) e indisponíveis (choque: já empenhados nesse turno). Usa a mesma conferência de choque/dobra do app, já contando folgas, coberturas e escala dupla.

Exemplo: "quem pode cobrir o noturno de sábado no Ipiranga?" -> posto='Ipiranga', data='AAAA-MM-DD', turno='noturno'.
Só consulta: a cobertura em si é lançada no app instalado. Para conferir uma pessoa específica (inclusive nome de fora do cadastro), use coberturas_verificar_cobertura.`,
      inputSchema: z.strictObject({
        posto: postoArg('Obrigatório.'),
        data: dataArg('hoje'),
        turno: turnoCobArg,
        incluir_indisponiveis: z.boolean().default(false).describe('true = lista também quem tem choque e o motivo'),
        formato: formatoArg,
      }),
      annotations: READ_ONLY,
    }, async ({ posto, data: dataIn, turno, incluir_indisponiveis, formato }) => {
      const c = await open();
      const p = onePost(c, posto);
      const date = resolveDate(dataIn, c);
      const naoOpera = (L.shiftsOf(turno) as string[]).filter(sh => !c.s.postWorks(p, date, sh));
      const livres: any[] = [], dobra: any[] = [], indisponiveis: any[] = [];
      findQras(c, undefined).forEach(q => {
        const r = c.s.checkCobertura({ postId: p.id, date, turno, person: { qraId: q.id, name: q.name } });
        const vagas = c.s.qraVagas(q) as any[];
        const item = {
          nome: q.name as string, telefone: (q.phone || '') as string,
          situacao: vagas.length ? 'titular' : 'reserva',
          de_folga_no_dia: !!c.s.folgaOf(q.id, date),
          avisos: [...r.conflicts, ...(r.warnings as string[]).filter(w => w.startsWith('Dobra'))] as string[],
        };
        if (r.conflicts.length) indisponiveis.push(item);
        else if (item.avisos.length) dobra.push(item);
        else livres.push(item);
      });
      // reserva primeiro; quem está de folga no dia fica por último (só em último caso)
      livres.sort((a, b) => Number(a.de_folga_no_dia) - Number(b.de_folga_no_dia)
        || Number(b.situacao === 'reserva') - Number(a.situacao === 'reserva') || a.nome.localeCompare(b.nome));
      const out = {
        posto: postoNome(p), data: date, dia: diaLabel(date), turno,
        aviso: naoOpera.length ? `O posto não opera no turno ${naoOpera.join(' e ')} nesse dia.` : null,
        livres, com_dobra: dobra, indisponiveis_total: indisponiveis.length,
        ...(incluir_indisponiveis ? { indisponiveis } : {}),
      };
      const linha = (x: any) => `- ${x.nome}${x.telefone ? ` · ${x.telefone}` : ''} (${x.situacao}${x.de_folga_no_dia ? ', de folga no dia' : ''})${x.avisos.length ? ` — ${x.avisos.join(' ')}` : ''}`;
      let text = `# Quem pode cobrir — ${out.posto}, ${out.dia} ${turnoLabel(turno)}\n`;
      if (out.aviso) text += `⚠️ ${out.aviso}\n`;
      text += `\n## ✅ Livres (${livres.length})\n${livres.map(linha).join('\n') || 'Ninguém.'}`;
      text += `\n\n## ⚠️ Com dobra (${dobra.length})\n${dobra.map(linha).join('\n') || 'Ninguém.'}`;
      text += incluir_indisponiveis
        ? `\n\n## ⛔ Indisponíveis (${indisponiveis.length})\n${indisponiveis.map(linha).join('\n') || 'Ninguém.'}`
        : `\n\n⛔ ${indisponiveis.length} QRA(s) com choque de horário (use incluir_indisponiveis=true para ver).`;
      return reply(formato, out, text);
    });

    server.registerTool('coberturas_verificar_cobertura', {
      title: 'Conferir choque e dobra de uma pessoa',
      description: `Confere se UMA pessoa pode cobrir um posto num dia/turno, com a mesma regra do app: ⛔ choque (já empenhada no mesmo turno), ⚠️ dobra (turno anterior ou posterior) e avisos (posto não opera, está de folga, plantão dela já coberto).

Exemplo: "o Carlos pode cobrir o diurno de domingo no Patriarca?". Aceita nome fora do cadastro (QRA temporário). Não lança nada.`,
      inputSchema: z.strictObject({
        posto: postoArg('Obrigatório.'),
        data: dataArg('hoje'),
        turno: turnoCobArg,
        nome: z.string().min(1).max(80).describe('Nome do QRA (do cadastro ou temporário)'),
        formato: formatoArg,
      }),
      annotations: READ_ONLY,
    }, async ({ posto, data: dataIn, turno, nome, formato }) => {
      const c = await open();
      const p = onePost(c, posto);
      const date = resolveDate(dataIn, c);
      const found = findQras(c, nome);
      if (found.length > 1) oneQra(c, nome); // ambíguo: pede o nome completo
      const q = found[0] || null;
      const r = c.s.checkCobertura({ postId: p.id, date, turno, person: q ? { qraId: q.id, name: q.name } : { name: nome } });
      const out = {
        pessoa: q ? q.name : nome, cadastrado: !!q, posto: postoNome(p), data: date, dia: diaLabel(date), turno,
        pode_cobrir: r.conflicts.length === 0, choques: r.conflicts as string[], avisos: r.warnings as string[], informacoes: r.infos as string[],
      };
      let text = `# ${out.pessoa} em ${out.posto} — ${out.dia} ${turnoLabel(turno)}\n`;
      text += out.pode_cobrir ? (out.avisos.length ? '⚠️ Pode cobrir, com avisos.\n' : '✅ Pode cobrir: sem choque e sem dobra.\n') : '⛔ NÃO pode: há choque de horário.\n';
      if (!q) text += 'Nome fora do cadastro (QRA temporário): só coberturas com esse mesmo nome foram conferidas.\n';
      out.choques.forEach(x => { text += `- ⛔ ${x}\n`; });
      out.avisos.forEach(x => { text += `- ⚠️ ${x}\n`; });
      out.informacoes.forEach(x => { text += `- ℹ️ ${x}\n`; });
      return reply(formato, out, text);
    });

    server.registerTool('coberturas_escala_geral', {
      title: 'Escala geral (texto do app)',
      description: `Devolve o mesmo texto do botão "📱 → 🗂️ Escala geral" do app: todos os postos com quem está em cada vaga, os avulsos dos próximos dias (coberturas, pedidos a definir, folgas) e a reserva. Texto longo, pronto para WhatsApp.

Use quando pedirem "a escala geral" ou um resumo completo para enviar. Para perguntas pontuais prefira as outras ferramentas, que respondem mais curto.`,
      inputSchema: z.strictObject({
        dias: z.number().int().min(1).max(30).default(7).describe('Dias de avulsos (coberturas e folgas) a incluir'),
      }),
      annotations: READ_ONLY,
    }, async ({ dias }) => {
      const c = await open();
      return { content: [{ type: 'text' as const, text: c.app.buildEscalaGeralMessage(dias) as string }] };
    });

    server.registerPrompt('lembrete_postos_descobertos', {
      title: 'Lembrete: postos descobertos',
      description: 'Confere o que está sem cobertura e avisa só se houver algo a resolver. Bom para uma tarefa agendada.',
      argsSchema: z.object({
        dias: z.string().optional().describe('Dias à frente a conferir (padrão 2)'),
      }),
    }, async ({ dias }) => ({
      messages: [{
        role: 'user' as const,
        content: {
          type: 'text' as const,
          text: `Use coberturas_pendencias com dias=${Number(dias) > 0 ? Number(dias) : 2}. Se houver pendências, me avise em uma mensagem curta: primeiro as urgentes (turno em andamento ou alarme ativo), depois as demais, com posto, dia, turno e motivo. Para cada urgente, use coberturas_quem_pode_cobrir e sugira até 3 QRAs livres com telefone. Se estiver tudo coberto, responda só "✅ Tudo coberto".`,
        },
      }],
    }));

    return server;
  };
}
