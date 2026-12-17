// Leitura do Firebase Realtime Database do app (somente leitura, pela API REST).
// O banco só aceita a conta da equipe, então o servidor entra com ela (e-mail + senha vindos de
// variáveis de ambiente secretas) e guarda o token em memória até vencer.
export interface FirebaseSettings {
  apiKey: string;
  databaseURL: string;
  email: string;
  password: string;
}

export interface AppState {
  posts: Record<string, any>;
  qras: Record<string, any>;
  folgas: Record<string, any>;
  coberturas: Record<string, any>;
}

const PATHS = ['posts', 'qras', 'folgas', 'coberturas'] as const;
const STATE_TTL_MS = 15_000; // várias ferramentas chamadas em sequência leem o banco uma vez só
const TIMEOUT_MS = 20_000;

let token: { idToken: string; refreshToken: string; expiresAt: number; key: string } | null = null;
let cached: { state: AppState; at: number; key: string } | null = null;

const AUTH_ERRORS: Record<string, string> = {
  INVALID_LOGIN_CREDENTIALS: 'O Firebase recusou a senha da equipe. Confira FIREBASE_EMAIL e FIREBASE_PASSWORD no servidor MCP.',
  INVALID_PASSWORD: 'O Firebase recusou a senha da equipe. Confira FIREBASE_PASSWORD no servidor MCP.',
  EMAIL_NOT_FOUND: 'A conta da equipe não existe neste Firebase. Confira FIREBASE_EMAIL no servidor MCP.',
  USER_DISABLED: 'A conta da equipe está desativada no Firebase.',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'O Firebase bloqueou o login por excesso de tentativas. Aguarde alguns minutos.',
};

async function postJson(url: string, init: RequestInit): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    throw new Error(`Não foi possível falar com o Firebase (${(e as Error).message}). Tente de novo em instantes.`);
  }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = String(data?.error?.message || '').split(' ')[0];
    throw new Error(AUTH_ERRORS[code] || `O login no Firebase falhou (${code || `HTTP ${res.status}`}).`);
  }
  return data;
}

async function getIdToken(cfg: FirebaseSettings): Promise<string> {
  const key = `${cfg.apiKey}|${cfg.email}`;
  if (token && token.key === key && Date.now() < token.expiresAt - 60_000) return token.idToken;

  if (token && token.key === key) {
    try {
      const r = await postJson(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(cfg.apiKey)}`, {
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token.refreshToken }).toString(),
      });
      token = { idToken: r.id_token, refreshToken: r.refresh_token, expiresAt: Date.now() + Number(r.expires_in) * 1000, key };
      return token.idToken;
    } catch {
      token = null; // refresh recusado (ex.: senha trocada): tenta o login completo
    }
  }

  const r = await postJson(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(cfg.apiKey)}`, {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: cfg.email, password: cfg.password, returnSecureToken: true }),
  });
  token = { idToken: r.idToken, refreshToken: r.refreshToken, expiresAt: Date.now() + Number(r.expiresIn) * 1000, key };
  return token.idToken;
}

async function readPath(cfg: FirebaseSettings, path: string, idToken: string): Promise<{ status: number; value: any }> {
  const url = `${cfg.databaseURL.replace(/\/+$/, '')}/${path}.json?auth=${encodeURIComponent(idToken)}`;
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    throw new Error(`Não foi possível ler o banco de Coberturas (${(e as Error).message}). Tente de novo em instantes.`);
  }
  return { status: res.status, value: res.ok ? await res.json() : null };
}

export async function loadState(cfg: FirebaseSettings): Promise<AppState> {
  const key = `${cfg.databaseURL}|${cfg.email}`;
  if (cached && cached.key === key && Date.now() - cached.at < STATE_TTL_MS) return cached.state;

  let idToken = await getIdToken(cfg);
  let results = await Promise.all(PATHS.map(p => readPath(cfg, p, idToken)));
  if (results.some(r => r.status === 401)) {
    token = null; // token revogado antes de vencer: entra de novo uma vez
    idToken = await getIdToken(cfg);
    results = await Promise.all(PATHS.map(p => readPath(cfg, p, idToken)));
  }
  const bad = results.find(r => r.status !== 200);
  if (bad) {
    throw new Error(bad.status === 401 || bad.status === 403
      ? 'O banco de Coberturas recusou a leitura (regras do Realtime Database). A conta usada pelo servidor MCP precisa ser a conta da equipe.'
      : `O banco de Coberturas respondeu HTTP ${bad.status}. Tente de novo em instantes.`);
  }
  const state = Object.fromEntries(PATHS.map((p, i) => [p, results[i].value || {}])) as unknown as AppState;
  cached = { state, at: Date.now(), key };
  return state;
}
