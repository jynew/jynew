// Opt-in service acceptance test using two separately issued WEB seats. No synthetic Steam users.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { PROTOCOL } from './rooms.mjs';
const base = process.argv.includes('--kysol') ? 'https://kysol.xiastart.com/api/jyx3-auto-chess' :
  'http://127.0.0.1:' + Number(process.env.JYX3_TEST_PORT || 8797) + '/api/jyx3-auto-chess';
const start = Date.now();
const record = (event, data = {}) => console.log(JSON.stringify({
  at: new Date().toISOString(), elapsedSeconds: Math.round((Date.now() - start) / 1000), event, ...data,
}));
async function request(path, body, status = 200) {
  const res = await fetch(base + '/' + path, {
    method: body ? 'POST' : 'GET', ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(8000),
  });
  const value = await res.json();
  assert.equal(res.status, status, value.error || path);
  return value.data;
}
const mode = '江湖棋局·网络自检';
const health = await request('health');
assert.equal(health.protocol, PROTOCOL);
record('health', { origin: base, transport: 'web', protocol: health.protocol });
const host = await request('rooms', { displayName: '测试甲', mode, protocol: PROTOCOL, name: '挂机恢复自检', maxPlayers: 2 });
const path = 'rooms/' + host.room.id + '/';
const player = await request(path + 'join', { displayName: '测试乙', protocol: PROTOCOL });
const call = (p, action = 'sync', fields = {}, status) => request(path + action, {
  playerId: p.playerId, sessionToken: p.sessionToken, ...fields,
}, status);
const waitFor = async (predicate, pingBoth = true) => {
  for (let i = 0; i < 52; ++i) {
    const s = await call(host);
    if (pingBoth) await call(player);
    if (predicate(s)) return s;
    await delay(1500);
  }
  throw Error('barrier stalled');
};
try {
  assert.notEqual(host.playerId, player.playerId);
  await call(player, 'ready', { ready: true });
  const initial = await call(host, 'start');
  assert.equal(initial.source, 'web');
  assert.equal(initial.players.length, 2);
  record('start', { room: initial.room.id, distinctSeats: 2, capacity: initial.room.maxPlayers });
  const trained = await call(player, 'battle/train', { round: 1, characterId: 'huang_rong', count: 1 });
  const find = (snapshot) => snapshot.battle.players.find((p) => p.id === player.playerId);
  const disconnected = await waitFor((s) => !s.players.find((p) => p.id === player.playerId).connected, false);
  assert.equal(disconnected.phase, 'prep');
  record('disconnected', { round: disconnected.battle.round, reportedOffline: true });
  const back = await call(player);
  assert.equal(find(back).gold, find(trained).gold);
  assert.equal(back.battle.trained.huang_rong, 1);
  assert.equal(back.room.id, initial.room.id);
  assert.equal(back.players.length, 2);
  record('recovered', { gold: find(back).gold, trainingCount: back.battle.trained.huang_rong, seats: 2 });
  // Keep the second connection healthy from now on, without submitting a formation or claiming rewards.
  for (let round = 1; round <= 3; ++round) {
    const ready = await call(host, 'battle/submit', { round });
    record('locked', { round, secondsRemaining: Math.ceil((ready.deadline - ready.serverTime) / 1000) });
    const result = await waitFor((s) => s.phase !== 'prep');
    const other = await call(player);
    assert.equal(other.battle.locked, 'auto');
    assert.equal(find(other).missed, round);
    assert.equal(other.players.find((p) => p.id === player.playerId).connected, true);
    if (round === 3) {
      assert.equal(result.phase, 'finished');
      assert.equal(result.battle.reason, 'idle');
      assert.equal(result.battle.winnerId, host.playerId);
      assert.deepEqual(other.battle.players, result.battle.players);
      record('finished', { round, reason: result.battle.reason, idleSeatOnline: true, winner: 'active', standingsAgree: true });
      break;
    }
    const replayId = result.battle.result.replayId;
    const replay = async (p) => (await call(p, 'battle/replay', { round, replayId })).playback;
    const a = await replay(host), b = await replay(player);
    assert.deepEqual(a.frames, b.frames);
    assert.notEqual(a.outcome, b.outcome);
    record('battle', { round, replayId, frames: a.frames.length, sameFrames: true, complementaryOutcomes: true });
    await call(host, 'battle/ack', { round, reward: 'attack' });
    await waitFor((s) => s.battle.round > round);
    const next = await call(player);
    assert.equal(next.battle.boons.defence, round);
    record('auto-reward', { round, defaultDefence: next.battle.boons.defence });
  }
} finally {
  await Promise.allSettled([host, player].map((p) => call(p, 'leave', { forfeit: true })));
}
