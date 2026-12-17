# Coberturas — servidor MCP (conector do Claude)

Conector personalizado para o Claude consultar o app de Coberturas: quem está de serviço, a escala
fixa dos postos, folgas, coberturas e o que está **sem cobertura**.

- **Somente leitura.** Não lança nem altera nada: folgas e coberturas continuam sendo feitas no app instalado.
- **Mesma regra do app.** O servidor não reescreve a escala: no build ele recorta o `../app.js`
  (classe `Schedule`, par/ímpar, 4x2, híbridos, feriados, choque e dobra) e usa esse código.
  Por isso, **depois de mudar o `app.js`, publique o servidor de novo** (`npm run deploy`).
- **Horário de São Paulo** em qualquer servidor (o "hoje" vira às 07h, como no app).

## Ferramentas

| Ferramenta | Para quê |
|---|---|
| `coberturas_pendencias` | Postos descobertos: folga sem cobertura, pedido "a definir", fim de semana/feriado vago. Base dos lembretes |
| `coberturas_escala_do_dia` | Quem trabalha em cada posto num dia/turno (ou agora) |
| `coberturas_listar_postos` | Postos, horários e escala fixa (titular de cada vaga, vagas abertas) |
| `coberturas_buscar_qras` | QRAs por nome: telefone, vagas, reserva, próximo empenho |
| `coberturas_agenda_qra` | Agenda dia a dia de um QRA (plantões, coberturas, folgas, dobras) |
| `coberturas_folgas_e_coberturas` | Folgas e coberturas lançadas num período |
| `coberturas_quem_pode_cobrir` | Quem está livre, quem dobraria e quem tem choque para um posto/dia/turno |
| `coberturas_verificar_cobertura` | Confere choque e dobra de uma pessoa específica |
| `coberturas_escala_geral` | O texto do botão "Escala geral" do app |

## Publicar (Cloudflare Workers, plano gratuito)

Precisa de uma conta em <https://dash.cloudflare.com> e do Node 20+ no computador.

```
cd mcp
npm install
npx wrangler login
npm run deploy
```

O final do `deploy` mostra o endereço, algo como `https://coberturas-mcp.SEU-NOME.workers.dev`.
Enquanto os segredos abaixo não existirem o servidor não entrega nada (responde 503).

Crie os três segredos (cada comando pede o valor e não o mostra na tela):

```
npx wrangler secret put MCP_TOKEN
npx wrangler secret put FIREBASE_EMAIL
npx wrangler secret put FIREBASE_PASSWORD
```

- `MCP_TOKEN`: a "senha" do conector, com 24 caracteres ou mais. Para gerar uma:
  `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
- `FIREBASE_EMAIL` e `FIREBASE_PASSWORD`: a conta da equipe (a mesma da tela de senha do app).
  O banco só aceita essa conta. Os valores ficam guardados no Cloudflare, nunca no repositório.

Também dá para publicar sem instalar nada: no painel do Cloudflare, Workers → criar → importar este
repositório do GitHub, com **diretório raiz `mcp`** e comando de deploy `npx wrangler deploy`; os
segredos entram em Settings → Variables and Secrets.

## Adicionar no Claude

Claude → Configurações → Conectores → **Adicionar conector personalizado**:

- Nome: `Coberturas`
- URL: `https://coberturas-mcp.SEU-NOME.workers.dev/mcp/SEU_MCP_TOKEN`

Sem login: o token no fim da URL é a chave. **Quem tiver essa URL lê a escala e os telefones**, então
não compartilhe. Se vazar, rode `npx wrangler secret put MCP_TOKEN` com um valor novo e troque a URL no Claude.

## Lembretes

Um servidor MCP só responde quando o Claude pergunta; ele não envia mensagem sozinho. O lembrete é
uma **tarefa agendada do Claude** que usa o conector. Exemplo de pedido:

> Todo dia às 16h30 e às 4h30, use coberturas_pendencias com dias=2. Se houver posto descoberto, me
> avise com posto, dia, turno e motivo, e sugira quem pode cobrir. Se estiver tudo coberto, não avise.

(16h30 e 4h30 ficam meia hora antes dos alertas do app, 17h e 5h.) O conector também traz o prompt
pronto `lembrete_postos_descobertos`.

## Testar no computador

```
npm test
```

Sobe o servidor com dados de exemplo (`test/fixture.json`) e relógio fixo, e confere as respostas.
Para rodar contra o banco de verdade: `MCP_TOKEN=... FIREBASE_EMAIL=... FIREBASE_PASSWORD=... npm run dev`
(fica em `http://127.0.0.1:8787/mcp/<token>`). `src/node.ts` também serve para hospedar em outro lugar
(Render, Cloud Run): `npm run build && npm start`, com `HOST=0.0.0.0`.

## Arquivos

- `scripts/gen-escala.mjs`: recorta o `../app.js` e gera `src/escala.gen.js` (não vai para o git).
- `src/server.ts`: as ferramentas · `src/http.ts`: token e rota `/mcp` · `src/firebase.ts`: leitura do banco
- `src/clock.ts`: relógio de São Paulo · `src/worker.ts` / `src/node.ts`: entradas do Cloudflare e do Node
