// Parte HTTP comum ao Cloudflare Workers e ao Node: confere o token e entrega ao handler MCP.
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createAppLogic } from './escala.gen.js';
import { loadState, type AppState, type FirebaseSettings } from './firebase.js';
import { createServerFactory } from './server.js';
import type { NowFn } from './clock.js';

export interface Env {
  /** Segredo do conector: vai no fim da URL (/mcp/<token>) ou em Authorization: Bearer */
  MCP_TOKEN?: string;
  FIREBASE_EMAIL?: string;
  FIREBASE_PASSWORD?: string;
  /** Opcionais: por padrão valem os do próprio app (CoberturasApp.DEFAULT_CONFIG) */
  FIREBASE_API_KEY?: string;
  FIREBASE_DATABASE_URL?: string;
}

export interface Overrides {
  /** Só para testes: dados fixos no lugar do Firebase e relógio fixo */
  loadState?: () => Promise<AppState>;
  now?: NowFn;
}

const MIN_TOKEN_LENGTH = 24;
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });

// Comparação em tempo constante (não revela quantos caracteres do token estão certos)
async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([a, b].map(v => crypto.subtle.digest('SHA-256', enc.encode(v))));
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function firebaseSettings(env: Env): FirebaseSettings {
  if (!env.FIREBASE_EMAIL || !env.FIREBASE_PASSWORD) {
    throw new Error('Servidor MCP sem FIREBASE_EMAIL / FIREBASE_PASSWORD configurados (conta da equipe). Veja mcp/LEIAME.md.');
  }
  const defaults = createAppLogic(Date).CoberturasApp.DEFAULT_CONFIG;
  return {
    apiKey: env.FIREBASE_API_KEY || defaults.apiKey,
    databaseURL: env.FIREBASE_DATABASE_URL || defaults.databaseURL,
    email: env.FIREBASE_EMAIL,
    password: env.FIREBASE_PASSWORD,
  };
}

export function createFetchHandler(overrides: Overrides = {}) {
  let env: Env = {};
  const factory = createServerFactory({
    loadState: overrides.loadState ?? (() => loadState(firebaseSettings(env))),
    now: overrides.now,
  });
  const mcp = createMcpHandler(factory, { onerror: e => console.error('mcp:', e.message) });

  return async function handle(request: Request, requestEnv: Env): Promise<Response> {
    env = requestEnv; // os segredos não mudam entre requisições do mesmo processo
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');

    if (path === '' && request.method === 'GET') {
      return new Response('coberturas-mcp-server no ar. O endereço do conector é /mcp/<token>.\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
    if (path !== '/mcp' && !path.startsWith('/mcp/')) return json(404, { error: 'not_found' });

    const expected = env.MCP_TOKEN || '';
    if (expected.length < MIN_TOKEN_LENGTH) {
      // sem token (ou curto demais) o servidor não responde: nunca expõe a escala por descuido
      return json(503, { error: 'server_not_configured', message: `Defina MCP_TOKEN (${MIN_TOKEN_LENGTH}+ caracteres) no servidor.` });
    }
    const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') || '');
    const given = bearer ? bearer[1].trim() : decodeURIComponent(path.slice('/mcp/'.length));
    if (!given || !(await sameSecret(given, expected))) {
      return json(401, { error: 'unauthorized', message: 'Token do conector ausente ou incorreto.' }, { 'www-authenticate': 'Bearer' });
    }
    return mcp.fetch(request);
  };
}
