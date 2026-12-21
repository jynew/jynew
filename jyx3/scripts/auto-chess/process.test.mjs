import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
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
  async function reboot() {
    await stop();
    service = spawn(process.execPath, ['release/auto-chess-server/server.mjs'], { cwd: root,
      env: { ...process.env, PORT: '0', JYX3_AUTOCHESS_DATA: file, JYX3_STEAM_VERIFIER: '', JYX3_AUTOCHESS_PREFIX: '/test' },
      windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
    const [data] = await Promise.race([once(service.stdout, 'data'),
      once(service, 'exit').then(() => { throw new Error('unexpected exit at startup'); })]);
    base = 'http://' + String(data).match(/127\.0\.0\.1:\d+\/test/)[0];
  }
  const post = async (url, data = {}, expected = 200) => {
    const r = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    const value = await r.json();
    assert.equal(r.status, expected, value.error);
    return value.data;
  };
  try {
    await reboot();
    assert.equal((await fetch(base + '/rooms', { headers: { origin: 'https://wrong.example' } })).status, 403);
    await post('/rooms', {}, 426);
    const a = await post('/rooms', { protocol: PROTOCOL });
    const url = '/rooms/' + a.room.id + '/';
    const b = await post(url + 'join', { protocol: PROTOCOL });
    const call = (p, action = 'sync', fields = {}, status) => post(url + action, {
      playerId: p.playerId, sessionToken: p.sessionToken, ...fields,
    }, status);
    await call(b, 'ready', { ready: true });
    const start = await call(a, 'start');
    const heroes = start.battle.offers;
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
    await post('/rooms', { protocol: PROTOCOL }, 429);
  } finally {
    await stop();
    dispose();
  }
});
