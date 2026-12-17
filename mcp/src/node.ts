#!/usr/bin/env node
// Entrada do Node (teste local ou hospedagem em Render, Cloud Run, Fly etc.).
// Variáveis: MCP_TOKEN, FIREBASE_EMAIL, FIREBASE_PASSWORD, PORT (padrão 8787), HOST (padrão 127.0.0.1).
// Só para testes: COBERTURAS_FIXTURE=<arquivo .json com posts/qras/folgas/coberturas> e
// COBERTURAS_NOW=<data ISO> trocam o Firebase e o relógio por valores fixos.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createFetchHandler, type Env, type Overrides } from './http.js';

const overrides: Overrides = {};
if (process.env.COBERTURAS_FIXTURE) {
  const state = JSON.parse(readFileSync(process.env.COBERTURAS_FIXTURE, 'utf8'));
  overrides.loadState = async () => state;
}
if (process.env.COBERTURAS_NOW) {
  const fixed = Date.parse(process.env.COBERTURAS_NOW);
  if (Number.isNaN(fixed)) throw new Error('COBERTURAS_NOW inválido: use uma data ISO, ex.: 2026-12-17T15:00:00-03:00');
  overrides.now = () => fixed;
}

const handle = createFetchHandler(overrides);
const env = process.env as Env;
const MAX_BODY = 1024 * 1024;

const server = createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_BODY) { res.writeHead(413).end(); return; }
      chunks.push(chunk as Buffer);
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const request = new Request(`http://${req.headers.host || 'localhost'}${req.url}`, {
      method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined,
    });
    const response = await handle(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error('http:', e);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'internal_error' }));
  }
});

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';
server.listen(port, host, () => console.error(`coberturas-mcp-server em http://${host}:${port}/mcp`));
