#!/usr/bin/env node
// Build with "pnpm exec tsx scripts/auto-chess/build-server.ts" before launching.
// The deployment contains the bundled JYX3 tactical engine and its vetted rules, no MOD scripts.
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { isIP } from 'node:net';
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
  'https://jynew.github.io,https://jyx3.skccs.com,http://localhost:1420,http://127.0.0.1:1420,http://tauri.localhost,https://tauri.localhost,tauri://localhost'
).split(',').map((x) => x.trim()).filter(Boolean));
const tactics = createTactics(JSON.parse(fs.readFileSync(path.join(built, 'rules.json'), 'utf8')));
const ledger = openLedger(file);
const verifier = openSteamVerifier(process.env.JYX3_STEAM_VERIFIER, APP_ID);
const rooms = createRooms({ tactics, saved: ledger.load(), onChange: ledger.write });

// The protocol carries scalar fields and, for native lobby sync only, a short
// list of member IDs. Keep JSON objects and arbitrary nested state out of the engine.
const text = value => typeof value === 'string' && value.length <= 128;
const flag = value => typeof value === 'boolean';
const lobbyFields = { displayName: text, name: text, mode: text, maxPlayers: Number.isSafeInteger };
const webFields = { ...lobbyFields, protocol: text };
const membership = { ownerId: text, members: v => Array.isArray(v) && v.length <= 8 && v.every(text) };
const nativeFields = { ...lobbyFields, ...membership, scope: text, lobbyId: text, steamId: text,
  resume: flag, appId: Number.isSafeInteger, ticket: v => typeof v === 'string' && v.length <= 8192 };
const seat = { playerId: text, sessionToken: text };
const roundFields = { ...seat, round: Number.isSafeInteger };
const order = { ...roundFields, offerId: text, target: text };
const commands = {
  sync: { ...seat, ...membership, observe: flag, roomId: text },
  ready: { ...seat, ready: flag }, start: seat, leave: { ...seat, forfeit: flag },
  'battle/pick': order, 'battle/buy': order, 'battle/submit': roundFields, 'battle/ack': roundFields,
  'battle/upgrade': { ...roundFields, level: Number.isSafeInteger },
  'battle/replay': { ...roundFields, replayId: text },
};
function validate(body, fields) {
  for (const key of Object.keys(body)) {
    check(Object.hasOwn(fields, key) && fields[key](body[key]), 'invalid-field', 400);
  }
}
const MAX_BODY = 16_384;
async function bodyOf(req) {
  check(!req.headers['content-encoding'] || req.headers['content-encoding'].toLowerCase() === 'identity', 'encoding-unsupported', 415);
  check(Number(req.headers['content-length'] ?? 0) <= MAX_BODY, 'body-too-large', 413);
  check(req.headers['content-type']?.split(';')[0].trim().toLowerCase() === 'application/json', 'json-required', 415);
  const chunks = [];
  let n = 0;
  for await (const chunk of req) {
    n += chunk.length;
    check(n <= MAX_BODY, 'body-too-large', 413);
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { throw new RoomError('invalid-json', 400); }
  check(body && typeof body === 'object' && !Array.isArray(body), 'invalid-body', 400);
  return body;
}
const requests = new Map();
const originSalt = randomBytes(32);
// Enable only behind the dedicated local proxy which replaces X-Real-IP.
function clientAddress(req) {
  const peer = req.socket.remoteAddress;
  const ip = req.headers['x-real-ip'];
  return process.env.JYX3_TRUST_LOCAL_PROXY === '1' && peer === '127.0.0.1' &&
    typeof ip === 'string' && isIP(ip) ? ip : peer || 'loopback';
}
function limit(req, category, count) {
  // The process is loopback-only. The ingress replaces X-Real-IP with the connection address.
  const key = category + '/' + clientAddress(req);
  const at = Date.now();
  const previous = requests.get(key);
  const rate = previous && at < previous.until ? previous : { n: 0, until: at + 10_000 };
  if (!previous && requests.size >= 32_768) throw new RoomError('rate-limited', 429);
  requests.set(key, rate);
  check(++rate.n <= count, 'rate-limited', 429);
}
async function route(req) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { throw new RoomError('invalid-path', 400); }
  check(url.pathname.startsWith(prefix + '/'), 'not-found', 404);
  const uri = url.pathname.slice(prefix.length);
  if (req.method === 'GET' && uri === '/health') {
    return { service: 'jianghu-auto-chess', protocol: PROTOCOL, ...rooms.counts(), steamReady: verifier.isReady() };
  }
  limit(req, 'all', 480);
  if (req.method === 'GET' && uri === '/rooms') return rooms.list();
  check(req.method === 'POST', 'not-found', 404);
  if (uri === '/steam/auth') {
    limit(req, 'steam', 24);
    const body = await bodyOf(req);
    validate(body, nativeFields);
    return rooms.steamAuth(body, verifier);
  }
  if (uri === '/rooms') {
    limit(req, 'create', 8);
    const body = await bodyOf(req);
    validate(body, webFields);
    check(body.protocol === PROTOCOL, 'version-mismatch', 426);
    // An ephemeral key lets us cap concurrent rooms without keeping a raw IP in the ledger.
    return rooms.webCreate(body, createHmac('sha256', originSalt).update(clientAddress(req)).digest('hex'));
  }
  const match = uri.match(/^\/rooms\/([a-z0-9_]{1,48})\/(join|leave|sync|ready|start|battle\/(?:submit|ack|pick|buy|upgrade|replay))$/);
  check(match, 'not-found', 404);
  const [, id, action] = match;
  if (action === 'join') {
    limit(req, 'join', 24);
    const body = await bodyOf(req);
    validate(body, webFields);
    check(body.protocol === PROTOCOL, 'version-mismatch', 426);
    return rooms.webJoin(id, body);
  }
  const body = await bodyOf(req);
  validate(body, commands[action]);
  check(!Object.hasOwn(body, 'roomId') || body.roomId === id, 'room-mismatch', 400);
  return rooms.command(id, action, body);
}

// Reuse the room clock. Only a sustained load signal leaves the process.
let baseline = performance.eventLoopUtilization();
let hotTicks = 0;
function sampleLoad() {
  const current = performance.eventLoopUtilization();
  const { utilization } = performance.eventLoopUtilization(current, baseline);
  baseline = current;
  hotTicks = utilization >= 0.85 ? Math.min(2, hotTicks + 1) : 0;
}
const server = http.createServer({
  requestTimeout: 15_000, headersTimeout: 10_000, connectionsCheckingInterval: 1000,
  keepAliveTimeout: 5000, maxHeaderSize: 16_384,
}, async (req, res) => {
  const origin = req.headers.origin;
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
  const send = (status, payload) => {
    if (res.destroyed || res.writableEnded) return;
    if (!req.complete && status >= 400) res.setHeader('connection', 'close');
    res.writeHead(status, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', vary: 'Origin' });
    res.end(status === 204 ? undefined : JSON.stringify(payload));
  };
  // A blocked site may read this one refusal, so its page can say why instead of "check your network".
  if (origin) res.setHeader('access-control-allow-origin', origin);
  if (origin && !origins.has(origin)) return send(403, { ok: false, error: 'origin-not-allowed' });
  if (req.method === 'OPTIONS') {
    res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type,accept');
    res.setHeader('access-control-max-age', '600');
    return send(204, {});
  }
  try {
    const start = performance.now();
    const data = await route(req);
    const timing = { processingMs: Math.round(performance.now() - start), busy: hotTicks >= 2 };
    send(200, { ok: true, data, timing });
  } catch (error) {
    if (error instanceof RoomError) return send(error.status, { ok: false, error: error.message });
    console.error('[rooms] operation failed');
    send(500, { ok: false, error: 'internal-error' });
  }
});

server.maxConnections = 1024;
server.maxRequestsPerSocket = 1000;
server.setTimeout(30_000);

const timer = setInterval(() => {
  sampleLoad();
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
