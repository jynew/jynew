#!/usr/bin/env node
// Build with "pnpm exec tsx scripts/auto-chess/build-server.ts" before launching.
// The deployment contains the bundled JYX3 tactical engine and its vetted rules, no MOD scripts.
import http from 'node:http';
import { createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const built = fs.existsSync(path.join(here, 'tactics.mjs')) ? here : path.resolve(here, '../release/auto-chess-server');
const modules = built === here ? here : path.resolve(here, 'auto-chess');
const { createRooms, RoomError, check, APP_ID, PROTOCOL } = await import(pathToFileURL(path.join(modules, 'rooms.mjs')));
const { openSteamVerifier } = await import(pathToFileURL(path.join(modules, 'steam.mjs')));
const { openLedger } = await import(pathToFileURL(path.join(modules, 'ledger.mjs')));
const { createTactics } = await import(pathToFileURL(path.join(built, 'tactics.mjs')));

const prefix = process.env.JYX3_AUTOCHESS_PREFIX || '/api/jyx3-auto-chess/v3';
const file = process.env.JYX3_AUTOCHESS_DATA || '/var/lib/jyx3-auto-chess-v3/rooms.json';
const origins = new Set((process.env.JYX3_AUTOCHESS_ORIGINS ||
  'https://jynew.github.io,http://localhost:1420,http://127.0.0.1:1420,http://tauri.localhost,https://tauri.localhost,tauri://localhost'
).split(',').map((x) => x.trim()).filter(Boolean));
const tactics = createTactics(JSON.parse(fs.readFileSync(path.join(built, 'rules.json'), 'utf8')));
const ledger = openLedger(file);
const verifier = openSteamVerifier(process.env.JYX3_STEAM_VERIFIER, APP_ID);
const rooms = createRooms({ tactics, saved: ledger.load(), onChange: ledger.write });

async function bodyOf(req) {
  check(req.headers['content-type']?.split(';')[0].trim().toLowerCase() === 'application/json', 'json-required', 415);
  const chunks = [];
  let n = 0;
  for await (const chunk of req) {
    n += chunk.length;
    check(n <= 16384, 'body-too-large', 413);
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { throw new RoomError('invalid-json', 400); }
  check(body && typeof body === 'object' && !Array.isArray(body), 'invalid-body', 400);
  return body;
}
const requests = new Map();
const originSalt = randomBytes(32);
const clientAddress = req => req.headers['x-real-ip'] || req.socket.remoteAddress || 'loopback';
function limit(req, category, count) {
  // The process is loopback-only. The ingress replaces X-Real-IP with the connection address.
  const key = category + '/' + clientAddress(req);
  const at = Date.now();
  const previous = requests.get(key);
  const rate = previous && at < previous.until ? previous : { n: 0, until: at + 10_000 };
  if (!previous && requests.size > 32_768) throw new RoomError('rate-limited', 429);
  requests.set(key, rate);
  check(++rate.n <= count, 'rate-limited', 429);
}
async function route(req) {
  const url = new URL(req.url, 'http://localhost');
  check(url.pathname.startsWith(prefix + '/'), 'not-found', 404);
  const uri = url.pathname.slice(prefix.length);
  if (req.method === 'GET' && uri === '/health') {
    return { service: 'jianghu-auto-chess', protocol: PROTOCOL, ...rooms.counts(), steamReady: verifier.isReady() };
  }
  limit(req, 'all', 480);
  if (req.method === 'GET' && uri === '/rooms') return rooms.list();
  check(req.method === 'POST', 'not-found', 404);
  const body = await bodyOf(req);
  if (uri === '/steam/auth') {
    limit(req, 'steam', 24);
    return rooms.steamAuth(body, verifier);
  }
  if (uri === '/rooms') {
    limit(req, 'create', 8);
    check(body.protocol === PROTOCOL, 'version-mismatch', 426);
    // An ephemeral key lets us cap concurrent rooms without keeping a raw IP in the ledger.
    return rooms.webCreate(body, createHmac('sha256', originSalt).update(clientAddress(req)).digest('hex'));
  }
  const match = uri.match(/^\/rooms\/([a-z0-9_]{1,48})\/(join|leave|sync|ready|start|battle\/(?:submit|ack|pick|buy|upgrade|replay))$/);
  check(match, 'not-found', 404);
  const [, id, action] = match;
  if (action === 'join') {
    limit(req, 'join', 24);
    check(body.protocol === PROTOCOL, 'version-mismatch', 426);
    return rooms.webJoin(id, body);
  }
  return rooms.command(id, action, body);
}

const server = http.createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (req, res) => {
  const origin = req.headers.origin;
  const send = (status, payload) => {
    res.writeHead(status, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', vary: 'Origin' });
    res.end(JSON.stringify(payload));
  };
  if (origin && !origins.has(origin)) return send(403, { ok: false, error: 'origin-not-allowed' });
  if (origin) res.setHeader('access-control-allow-origin', origin);
  if (req.method === 'OPTIONS') {
    res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type,accept');
    res.setHeader('access-control-max-age', '600');
    return send(204, {});
  }
  try {
    const data = await route(req);
    send(200, { ok: true, data });
  } catch (error) {
    if (error instanceof RoomError) return send(error.status, { ok: false, error: error.message });
    console.error('[rooms] operation failed', error.name, error.code || '');
    send(500, { ok: false, error: 'internal-error' });
  }
});

const timer = setInterval(() => {
  rooms.tick(); // Not driven by a player's polling, including when everyone is disconnected.
  for (const [address, rate] of requests) if (rate.until <= Date.now()) requests.delete(address);
}, 1000);
function stop() {
  clearInterval(timer);
  server.close(() => {
    try { rooms.persist(); } finally {
      try { ledger.close(); } finally { verifier.close(); }
    }
  });
  server.closeIdleConnections();
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
server.listen(Number(process.env.PORT ?? 8798), '127.0.0.1', () => {
  console.log('[rooms] listening on 127.0.0.1:' + server.address().port + prefix);
});
