// Entrada do Cloudflare Workers.
import { createFetchHandler, type Env } from './http.js';

const handle = createFetchHandler();

export default {
  fetch: (request: Request, env: Env): Promise<Response> => handle(request, env),
};
