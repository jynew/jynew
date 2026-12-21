// Opt-in service acceptance test using two separately issued WEB seats. No synthetic Steam users.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { PROTOCOL } from './rooms.mjs';
const base = process.argv.includes('--kysol') ? 'https://kysol.xiastart.com/api/jyx3-auto-chess/v3' :
  'http://127.0.0.1:' + Number(process.env.JYX3_TEST_PORT || 8798) + '/api/jyx3-auto-chess/v3';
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
  const find = (snapshot) => snapshot.battle.players.find((p) => p.id === player.playerId);
  const candidates = initial.battle.offers;
  assert.equal(candidates.length, 4);
  assert.deepEqual((await call(player)).battle.offers, candidates);
  for (const [i, p] of [host, player].entries()) {
    await call(p, 'battle/pick', { round: 1, offerId: candidates[i].id });
    await call(p, 'battle/submit', { round: 1 });
  }
  await call(host, 'battle/ack', { round: 1 });
  const shop = await call(player, 'battle/ack', { round: 1 });
  assert.deepEqual(shop.battle.offers, (await call(host)).battle.offers);
  const order = { round: 2, offerId: shop.battle.offers.find(o => o.kind === 'weapon').id, target: candidates[1].id };
  const bought = await call(player, 'battle/buy', order);
  const disconnected = await waitFor((s) => !s.players.find((p) => p.id === player.playerId).connected, false);
  assert.equal(disconnected.phase, 'prep');
  record('disconnected', { round: disconnected.battle.round, reportedOffline: true });
  const back = await call(player, 'battle/buy', order);
  assert.equal(find(back).gold, find(bought).gold);
  assert.deepEqual(back.battle.team, bought.battle.team);
  assert.equal(back.battle.team[0].weaponId, order.offerId);
  assert.equal(back.room.id, initial.room.id);
  assert.equal(back.players.length, 2);
  record('recovered', { gold: find(back).gold, equipped: order.offerId, seats: 2 });
  for (const p of [host, player]) await call(p, 'battle/submit', { round: 2 });
  for (const p of [host, player]) await call(p, 'battle/ack', { round: 2 });
  // Keep the second connection healthy, but do not shop, submit, or acknowledge.
  for (let round = 3; round <= 5; ++round) {
    const before = await call(player);
    const ready = await call(host, 'battle/submit', { round });
    record('locked', { round, secondsRemaining: Math.ceil((ready.deadline - ready.serverTime) / 1000) });
    const result = await waitFor((s) => s.phase !== 'prep');
    const other = await call(player);
    assert.equal(other.battle.locked, 'auto');
    assert.equal(find(other).missed, round - 2);
    assert.equal(other.players.find((p) => p.id === player.playerId).connected, true);
    if (round === 5) {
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
    await call(host, 'battle/ack', { round });
    await waitFor((s) => s.battle.round > round);
    const next = await call(player);
    assert.equal(find(next).gold, find(before).gold + other.battle.result.rewardGold);
    assert.equal(other.battle.result.interest, before.battle.interest);
    record('auto-settled', { round, interest: other.battle.result.interest, gold: find(next).gold });
  }
} finally {
  await Promise.allSettled([host, player].map((p) => call(p, 'leave', { forfeit: true })));
}
