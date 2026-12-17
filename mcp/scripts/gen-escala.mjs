// Gera src/escala.gen.js a partir do ../app.js do app de Coberturas.
// O servidor MCP usa a MESMA lógica de escala do app (classe Schedule e os textos de exportação),
// então nada é reescrito aqui: este script só recorta o app.js e o embrulha num módulo.
// Roda sozinho em `npm run build`, `npm run dev` e no deploy.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const appPath = fileURLToPath(new URL('../../app.js', import.meta.url));
const outPath = fileURLToPath(new URL('../src/escala.gen.js', import.meta.url));

const source = readFileSync(appPath, 'utf8');
const END_MARKER = '// Exposed for tests (Node) without touching the DOM';
const end = source.indexOf(END_MARKER);
if (end < 0) throw new Error(`gen-escala: marcador "${END_MARKER}" não encontrado em app.js`);
const body = source.slice(0, end);

const EXPORTS = [
  'Schedule', 'CoberturasApp', 'APP_VERSION', 'QRA_TURNOS', 'SHIFT_LABEL', 'DAY_NAMES', 'WEEKLY_TURNOS',
  'addDays', 'parseDate', 'todayStr', 'currentSlot', 'shiftsOf', 'shiftWindow', 'slotEnded', 'slotAlarmActive',
  'holidayName', 'hybridHolidayShift', 'postHoursLabel', 'weekStart', 'ddmm', 'normalizeText', 'vagaTurnoLabel',
  'folgas4x2', 'prevSlot', 'nextSlot',
];
for (const name of EXPORTS) {
  if (!new RegExp(`(function|class|const) ${name}\\b`).test(body)) {
    throw new Error(`gen-escala: "${name}" não existe mais em app.js; ajuste o servidor MCP.`);
  }
}

const out = `// GERADO por scripts/gen-escala.mjs a partir de ../app.js. NÃO EDITE: rode "npm run gen".
// \`Date\` é injetado para que "hoje" e os horários dos turnos sejam sempre os de São Paulo,
// qualquer que seja o fuso do servidor. \`location\` só existe para o app.js não achar que está no navegador.
/* eslint-disable */
export function createAppLogic(Date) {
const location = { pathname: '/' };
${body}
return { ${EXPORTS.join(', ')} };
}
`;
writeFileSync(outPath, out);
console.error(`gen-escala: src/escala.gen.js gerado (${body.split('\n').length} linhas de app.js)`);
