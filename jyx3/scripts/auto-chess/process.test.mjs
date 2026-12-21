import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { openSteamVerifier } from './steam.mjs';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { openLedger } from './ledger.mjs';
import { PROTOCOL } from './rooms.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const scratch = () => {
  const base = path.join(root, '.cache');
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, 'rooms-'));
  return { file: path.join(dir, 'test.json'), dispose: () => fs.rmSync(dir, { recursive: true, force: true }) };
};
test('legacy import is one-time and one room update cannot overwrite another', () => {
  const { file, dispose } = scratch();
  const copy = { version: 3, savedAt: 123, rooms: [{ id: 'a' }, { id: 'b' }] };
  try {
    fs.writeFileSync(file, JSON.stringify(copy));
    const db = openLedger(file);
    assert.deepEqual(db.load(), copy);
    db.write({ ...copy, rooms: [{ id: 'b', value: 2 }] }, 'b');
    assert.deepEqual(db.load().rooms, [{ id: 'a' }, { id: 'b', value: 2 }]);
    db.write({ ...copy, rooms: [] }, 'a');
    db.close();
    const recovered = openLedger(file);
    assert.deepEqual(recovered.load().rooms, [{ id: 'b', value: 2 }]);
    recovered.close();
  } finally { dispose(); }
});

test('failed writes preserve the committed checkpoint and report the underlying error', () => {
  const { file, dispose } = scratch();
  const db = openLedger(file);
  try {
    if (process.platform !== 'win32') {
      for (const suffix of ['.sqlite', '.sqlite-wal', '.sqlite-shm']) {
        assert.equal(fs.statSync(file + suffix).mode & 0o077, 0);
      }
    }
    const original = { version: 3, savedAt: 123, rooms: [{ id: 'a' }] };
    db.write(original);
    assert.throws(() => db.write({ savedAt: 456, rooms: [{ id: 'broken', value: 1n }] }), /BigInt/);
    assert.deepEqual(db.load(), original);
    db.write({ ...original, savedAt: 789 });
    assert.equal(db.load().savedAt, 789);
  } finally { db.close(); dispose(); }
});

test('hard process restart after lock, resolution, reward and elimination preserves the same room', { timeout: 45_000 }, async () => {
  const { file, dispose } = scratch();
  let service, base;
  async function stop() {
    if (!service || service.exitCode != null) return;
    const exited = once(service, 'exit');
    service.kill('SIGKILL');
    await exited;
    service = null;
  }
  async function reboot(trustProxy = false) {
    await stop();
    service = spawn(process.execPath, ['release/auto-chess-server/server.mjs'], { cwd: root,
      env: { ...process.env, PORT: '0', JYX3_AUTOCHESS_DATA: file, JYX3_STEAM_VERIFIER: '', JYX3_TRUST_LOCAL_PROXY: trustProxy ? '1' : '0', JYX3_AUTOCHESS_PREFIX: '/test' },
      windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
    const [data] = await Promise.race([once(service.stdout, 'data'),
      once(service, 'exit').then(() => { throw new Error('unexpected exit at startup'); })]);
    base = 'http://' + String(data).match(/127\.0\.0\.1:\d+\/test/)[0];
  }
  const post = async (url, data = {}, expected = 200) => {
    const r = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    const value = await r.json();
    assert.equal(r.status, expected, value.error);
    if (expected === 200) {
      assert.equal(typeof value.timing.busy, 'boolean');
      assert(Number.isSafeInteger(value.timing.processingMs) && value.timing.processingMs >= 0);
      assert(!Object.hasOwn(value.data, 'timing'));
    }
    return value.data;
  };
  try {
    await reboot();
    assert.equal((await fetch(base + '/rooms', { headers: { origin: 'https://wrong.example' } })).status, 403);
    const preflight = await fetch(base + '/rooms', { method: 'OPTIONS', headers: { origin: 'https://jynew.github.io' } });
    assert.equal(preflight.status, 204);
    assert.equal(await preflight.text(), '');
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://jynew.github.io');
    assert.equal(preflight.headers.get('x-content-type-options'), 'nosniff');
    await post('/rooms', {}, 426);
    await post('/rooms', { protocol: PROTOCOL, maxPlayers: '2' }, 400);
    await post('/rooms', { protocol: PROTOCOL, displayName: 'a'.repeat(16_384) }, 413);
    const a = await post('/rooms', { protocol: PROTOCOL });
    const url = '/rooms/' + a.room.id + '/';
    const list = (await (await fetch(base + '/rooms')).json()).data;
    assert.deepEqual(Object.keys(list[0]).sort(), ['hostName','id','maxPlayers','mode','name','players','source','status']);
    const b = await post(url + 'join', { protocol: PROTOCOL });
    const call = (p, action = 'sync', fields = {}, status) => post(url + action, {
      playerId: p.playerId, sessionToken: p.sessionToken, ...fields,
    }, status);
    await call(b, 'ready', { ready: 1 }, 400);
    await call(b, 'sync', { roomId: 'other' }, 400);
    await call(a, 'sync', { roomId: a.room.id });
    await call(b, 'ready', { ready: true });
    const start = await call(a, 'start');
    const heroes = start.battle.offers;
    await call(a, 'battle/submit', { round: 1, gold: 4 }, 400);
    await call(a, 'battle/pick', { round: 1, offerId: [heroes[0].id] }, 400);
    await call(a, 'battle/pick', { round: 1, offerId: heroes[0].id });
    await call(b, 'battle/pick', { round: 1, offerId: heroes[1].id });
    await call(a, 'battle/submit', { round: 1 });
    await reboot();
    const first = await call(a);
    assert.equal(first.battle.locked, 'player');
    assert.equal(first.battle.players.find(p => p.id === a.playerId).gold, 4);
    assert.equal(first.battle.team[0].characterId, heroes[0].id);
    await call(b, 'battle/submit', { round: 1 });
    const replayId = (await call(a)).battle.result.replayId;
    const before = await call(a, 'battle/replay', { round: 1, replayId });
    await reboot();
    assert.deepEqual(await call(a, 'battle/replay', { round: 1, replayId }), before);
    assert.equal((await call(b)).battle.result.replayId, replayId);
    await call(a, 'battle/ack', { round: 1 });
    await reboot();
    assert.equal((await call(a, 'battle/ack', { round: 1 })).battle.acknowledged, true);
    const shop = await call(b, 'battle/ack', { round: 1 });
    const order = { round: 2, offerId: shop.battle.offers[0].id };
    const bought = await call(a, 'battle/buy', order);
    await reboot();
    const again = await call(a, 'battle/buy', order);
    assert.deepEqual(again.battle.offers, shop.battle.offers);
    assert.deepEqual(again.battle.bought, [order.offerId]);
    assert.deepEqual(again.battle.team, bought.battle.team);
    assert.deepEqual(again.battle.players, bought.battle.players);
    await call(b, 'leave', { forfeit: true });
    const result = (await call(a)).battle;
    await reboot();
    assert.equal(result.winnerId, a.playerId);
    assert.deepEqual((await call(b)).battle.players, result.players);
    await call(a, 'sync', { playerId: b.playerId }, 403);
    for (let n = 0; n < 8; ++n) await post('/rooms', { protocol: PROTOCOL });
    const limited = await fetch(base + '/rooms', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': '192.0.2.1' },
      body: JSON.stringify({ protocol: PROTOCOL }) });
    assert.equal(limited.status, 429);

    await reboot(true);
    const createFrom = ip => fetch(base + '/rooms', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': ip },
      body: JSON.stringify({ protocol: PROTOCOL }) }).then(async response => {
      await response.json();
      return response.status;
    });
    for (let n = 0; n < 8; ++n) assert.equal(await createFrom('192.0.2.1'), 200);
    assert.equal(await createFrom('192.0.2.1'), 429);
    assert.equal(await createFrom('192.0.2.2'), 200);
    for (let n = 0; n < 8; ++n) await post('/rooms', { protocol: PROTOCOL });
    assert.equal(await createFrom('unknown'), 429);
  } finally {
    await stop();
    dispose();
  }
});

function mockVerifier(t) {
  const workers = [];
  const newWorker = () => Object.assign(new EventEmitter(), {
    pid: 1000 + workers.length, stdin: new PassThrough(), stdout: new PassThrough(), kill() { this.stopped = true; },
  });
  const verifier = openSteamVerifier('local.py', 2098790, (_file, _args, options) => {
    assert.deepEqual(Object.keys(options.env).sort(), ['HOME', 'LD_LIBRARY_PATH', 'PATH', 'SteamAppId']);
    const worker = newWorker();
    workers.push(worker);
    return worker;
  });
  const [worker] = workers;
  t.after(() => verifier.close());
  const report = row => worker.stdout.write('STEAM ' + JSON.stringify(row) + '\n');
  return { workers, worker, verifier, report, verify: () => verifier.verify('76561198000000001', 'ab'.repeat(48)) };
}

test('only an explicit response for a pending ticket can grant identity', async t => {
  const { worker, verifier, report, verify } = mockVerifier(t);
  assert.equal(await verify(), 'unavailable');
  report({ ready: true });
  const first = verify();
  const id = JSON.parse(worker.stdin.read()).id;
  report({ id, status: 'verified' });
  assert.equal(await first, 'verified');
  const second = verify();
  report({ id, status: 'verified' });
  report({ id: JSON.parse(worker.stdin.read()).id, status: 'unknown' });
  assert.equal(await second, 'unavailable');
  const third = verify();
  report({ ready: false });
  assert.equal(await third, 'unavailable');
  report({ ready: true });
  const last = verify();
  verifier.close();
  report({ ready: true });
  assert.equal(await last, 'unavailable');
  assert.equal(verifier.isReady(), false);
});

test('a closed verifier pipe releases pending checks and stops accepting tickets', async t => {
  const { verifier, worker, verify, report } = mockVerifier(t);
  report({ ready: true });
  const pending = verify();
  worker.stdin.emit('error', new Error('closed'));
  assert.equal(await pending, 'unavailable');
  assert.equal(verifier.isReady(), false);
  assert.equal(await verify(), 'unavailable');
});

test('a launch without pipes retries once even if close arrives late', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const attempts = [];
  const verifier = openSteamVerifier('local.py', 2098790, () => {
    const child = new EventEmitter();
    attempts.push(child);
    return child;
  });
  t.after(() => verifier.close());
  attempts[0].emit('error', new Error('unavailable'));
  t.mock.timers.tick(5000);
  attempts[0].emit('close');
  assert.equal(attempts.length, 2);
  assert.equal(verifier.isReady(), false);
  t.mock.timers.tick(5000);
  assert.equal(attempts.length, 3);
});

test('after restart only the replacement Steam worker may complete a check', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { workers, worker, verifier, verify, report } = mockVerifier(t);
  report({ ready: true });
  const first = verify();
  worker.emit('close');
  assert.equal(await first, 'unavailable');
  t.mock.timers.tick(5000);
  assert.equal(workers.length, 2);
  report({ ready: true });
  assert.equal(verifier.isReady(), false);
  const next = workers[1];
  const reply = row => next.stdout.write('STEAM ' + JSON.stringify(row) + '\n');
  reply({ ready: true });
  const second = verify();
  const id = JSON.parse(next.stdin.read()).id;
  report({ id, status: 'verified' });
  reply({ id, status: 'rejected' });
  assert.equal(await second, 'rejected');
  const third = verify();
  reply({ id: JSON.parse(next.stdin.read()).id, status: 'verified' });
  assert.equal(await third, 'verified');
});

test('a silent verifier times out and recycles independently of the room service', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { verifier, worker, verify, report } = mockVerifier(t);
  report({ ready: true });
  const pending = verify();
  t.mock.timers.tick(9600);
  assert.equal(await pending, 'unavailable');
  t.mock.timers.tick(11000);
  assert(worker.stopped);
  assert.equal(verifier.isReady(), false);
});
