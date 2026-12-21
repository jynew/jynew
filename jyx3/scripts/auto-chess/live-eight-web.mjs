// Explicit live acceptance for 8 web sessions, on an isolated test mode hidden from the sample lobby.
// All seats are ordinary production HTTP clients. There are no privileged controls or Steam identities.
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { PROTOCOL } from './rooms.mjs';

const local = process.argv.includes('--local');
if (local === process.argv.includes('--kysol')) throw Error('Choose --local or --kysol for an 8-seat Web match');
const base = local ? 'http://127.0.0.1:' + Number(process.env.JYX3_TEST_PORT || 8798) + '/api/jyx3-auto-chess/v3/' : 'https://kysol.xiastart.com/api/jyx3-auto-chess/v3/';
const start = Date.now();
const log = (event, data = {}) => console.log(JSON.stringify({
  at: new Date().toISOString(), elapsedMs: Date.now() - start, source: 'web', event, ...data,
}));
async function send(route, data) {
  const response = await fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data), signal: AbortSignal.timeout(12000) });
  const payload = await response.json();
  if (response.status !== 200 || !payload.ok) {
    throw Object.assign(Error(route + ' ' + response.status + ' ' + payload.error), { status: response.status });
  }
  return payload.data;
}
async function post(route, data, checkBeforeRetry = true) {
  const action = route.split('/').at(-1);
  for (let attempt = 1; ; attempt++) {
    try {
      return await send(route, data);
    } catch (error) {
      if (attempt >= 4 || !data.sessionToken || (error.status && error.status < 500 && error.status !== 429)) throw error;
      log('transport-reconnect', { action, attempt, code: error.status || error.cause?.code || error.name });
      await wait((error.status === 429 ? 2500 : 300) * attempt);
      if (checkBeforeRetry && ['ready', 'submit', 'ack'].includes(action)) {
        const { playerId, sessionToken, round } = data;
        const latest = await post(path + 'sync', { playerId, sessionToken }, false);
        if (action === 'ready' && (latest.battle || latest.players.some(p => p.id === playerId && p.ready))) return latest;
        if (round && latest.battle?.round > round) return latest;
        if (action === 'submit' && latest.battle?.locked === 'player') return latest;
        if (action === 'ack' && latest.battle?.acknowledged) return latest;
      }
    }
  }
}
const host = await post('rooms', { displayName: '验收1', mode: '江湖棋局·八席网络自检', name: '八席自检', protocol: PROTOCOL, maxPlayers: 8 });
const path = 'rooms/' + host.room.id + '/';
const seats = [host];
const call = (p, action = 'sync', fields = {}) => post(path + action, { playerId: p.playerId, sessionToken: p.sessionToken, ...fields });
const sync = (list = seats) => Promise.all(list.map(p => call(p)));
const stat = (s, p) => s.battle.players.find(x => x.id === p.playerId);
async function barrier(predicate, list = seats, time = 70_000) {
  const deadline = Date.now() + time;
  while (Date.now() < deadline) {
    const states = await sync(list);
    if (states.every(predicate)) return states;
    await wait(2050);
  }
  throw Error('Barrier timed out');
}
try {
  for (let n = 2; n <= 8; ++n) {
    seats.push(await post(path + 'join', { displayName: '验收' + n, protocol: PROTOCOL }));
  }
  assert.equal(new Set(seats.map(s => s.playerId)).size, 8);
  assert(seats.every(s => s.source === 'web' && s.room.id === host.room.id));
  log('full-room', { room: host.room.id, seats: seats.length, distinctSteamAccounts: 0 });
  const others = seats.slice(1);
  await Promise.all(others.map(p => call(p, 'ready', { ready: true })));
  const [migrated] = await barrier(s => s.phase === 'room' && !s.players[0].connected && s.players[1].host, others, 30_000);
  const rejoin = await call(host);
  assert(rejoin.players[0].connected && rejoin.players[1].host && !rejoin.players[0].host);
  assert.equal(migrated.deadline, rejoin.deadline);
  log('host-migrated-and-returned', { newHostSeat: 2, oldHostSeat: 1, remainingSeconds: Math.ceil((rejoin.deadline - rejoin.serverTime) / 1000) });
  // No one calls start. The room itself must start after enough players are ready.
  const [began] = await barrier(s => s.phase === 'prep');
  assert.equal(began.players.length, 8);
  log('server-auto-start', { seats: began.players.length });
  const idle = seats[7], quitter = seats[4];
  let final, duels = 0, byes = 0, frames = 0;
  for (let round = 1; round <= 10; ++round) {
    // Give the lobby a normal preparation interval. All eight processes share one public IP.
    await wait(3100);
    if (round === 2) {
      await call(quitter, 'leave', { forfeit: true });
      log('forfeit', { seat: 5, round });
    }
    const before = await call(host);
    const active = seats.filter(p => stat(before, p).alive);
    const locking = active.filter(p => p !== idle);
    const preparations = await sync(locking);
    const offers = preparations[0].battle.offers;
    assert(preparations.every(s => isDeepStrictEqual(s.battle.offers, offers)));
    await Promise.all(locking.map(async (p, i) => {
      const { team, upgradeCost, shopLevel, capacity } = preparations[i].battle;
      const gold = stat(preparations[i], p).gold;
      if (round === 1) {
        await call(p, 'battle/pick', { round, offerId: offers[i % 4].id });
      } else if (team.length >= capacity && upgradeCost && gold >= upgradeCost && i % 2 === 0) {
        await call(p, 'battle/upgrade', { round, level: shopLevel + 1 });
      } else {
        const recruit = offers.find(o => o.kind === 'hero' && team.some(m => m.characterId === o.id && m.stars < 3)) ||
          (team.length < capacity && offers.find(o => o.kind === 'hero' && !team.some(m => m.characterId === o.id)));
        const offer = recruit || offers.find(o => o.kind === 'weapon' && !team[0].weaponId);
        if (offer && gold >= offer.price) {
          await call(p, 'battle/buy', { round, offerId: offer.id, target: team[0].characterId });
        }
      }
      await call(p, 'battle/submit', { round });
    }));
    const results = await barrier(s => s.phase === 'result' || s.phase === 'finished');
    const summary = results[0];
    const publicRanks = s => s.battle.players.map(({ gold, ...row }) => row);
    assert(results.every(s => s.battle.round === round && isDeepStrictEqual(publicRanks(s), publicRanks(summary))));
    assert.equal(stat(summary, idle).missed, Math.min(round, 3));
    if (round === 3) {
      assert.equal(stat(summary, idle).exit, 'idle');
      assert(summary.players.find(p => p.id === idle.playerId).connected);
      log('heartbeat-only-eliminated', { seat: 8, round, stillConnected: true });
    }
    if (round >= 2) assert.equal(stat(summary, quitter).exit, 'forfeit');
    const paired = new Set();
    let free = 0;
    for (let i = 0; i < seats.length; i++) {
      const a = results[i].battle.result;
      if (!a || (a.replayRound && a.replayRound !== round)) continue;
      if (a.outcome === 'bye') { free++; continue; }
      const j = seats.findIndex(s => s.playerId === a.opponentId);
      assert(j >= 0 && j !== i);
      const b = results[j].battle.result;
      assert(b.opponentId === seats[i].playerId && b.replayId === a.replayId && b.outcome !== a.outcome);
      if (i > j) continue;
      assert(!paired.has(a.replayId));
      paired.add(a.replayId);
      const [one, two] = await Promise.all([seats[i], seats[j]].map(p => call(p, 'battle/replay', { round, replayId: a.replayId })));
      assert(isDeepStrictEqual(one.playback.frames, two.playback.frames), 'Different frames for one pairing');
      assert.notEqual(one.playback.outcome, two.playback.outcome);
      frames += one.playback.frames.length;
    }
    assert.equal(paired.size * 2 + free, active.length - Number(round === 3));
    assert(free <= 1);
    duels += paired.size;
    byes += free;
    log('matched-round', { round, locked: locking.length, pairs: paired.size, byes: free, equalStandings: true,
      replayIds: [...paired], verifiedFramesTotal: frames });
    if (summary.phase === 'finished') { final = summary; break; }
    const eligible = seats.filter(p => stat(summary, p).alive && p !== idle);
    await wait(5500);
    await Promise.all(eligible.map(p => call(p, 'battle/ack', { round })));
    await barrier(s => s.phase === 'prep' && s.battle.round === round + 1);
  }
  assert(final?.battle.winnerId && duels && byes);
  const everyone = await sync();
  assert(everyone.every(s => s.phase === 'finished' && s.battle.winnerId === final.battle.winnerId &&
    isDeepStrictEqual(s.battle.players, final.battle.players)));
  log('complete', { seats: seats.length, round: final.battle.round, reason: final.battle.reason, duels, byes,
    verifiedFrames: frames, allStandingsMatch: true, winnerSeat: seats.findIndex(s => s.playerId === final.battle.winnerId) + 1 });
} finally {
  await Promise.allSettled(seats.map(p => call(p, 'leave', { forfeit: true })));
}
