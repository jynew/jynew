import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRooms, DEFAULTS, PROTOCOL, APP_ID } from './rooms.mjs';
import { createTactics } from '../../release/auto-chess-server/tactics.mjs';

const tactics = createTactics(JSON.parse(fs.readFileSync(new URL('../../release/auto-chess-server/rules.json', import.meta.url))));
const reject = (name) => (err) => err.message === name;
function setup(n = 2, settings = {}) {
  let time = 10_000;
  let saved;
  const create = () => createRooms({ tactics, now: () => time, settings, saved,
    onChange: (data) => { saved = structuredClone(data); } });
  let rooms = create();
  const a = rooms.webCreate({ displayName: 'A' });
  const id = a.room.id;
  const seats = [a, ...Array.from({ length: n - 1 }, (_, i) => rooms.webJoin(id, { displayName: 'B' + i }))];
  const call = (index, action = 'sync', options = {}) => rooms.command(id, action, {
    playerId: seats[index].playerId, sessionToken: seats[index].sessionToken, ...options,
  });
  const start = () => {
    seats.forEach((_, i) => { if (i) call(i, 'ready', { ready: true }); });
    return call(0, 'start');
  };
  return { call, start, id, seats, rooms, next: (ms) => { time += ms; rooms.tick(); },
    advanceWithoutRequests: (ms) => { time += ms; },
    restart: () => { rooms = create(); }, dump: () => saved };
}
const submit = (c, i, round = 1) => c(i, 'battle/submit', { round });
const ack = (c, i, round = 1, reward = 'attack') => c(i, 'battle/ack', { round, reward });
test('one player cannot start; no numeric lobby auto-creation, global result or forged seat', () => {
  const { call, id, rooms, seats, dump } = setup(1);
  assert.throws(() => call(0, 'start'), reject('players-not-ready'));
  assert.throws(() => rooms.command('109775243918058206', 'sync', {}), reject('room-not-found'));
  assert.throws(() => rooms.command(id, 'sync', { playerId: seats[0].playerId }), reject('session-invalid'));
  assert.equal(JSON.stringify(dump()).includes(seats[0].sessionToken), false);
  assert.equal(JSON.stringify(rooms.list()).includes(seats[0].playerId), false);
  assert.equal(JSON.stringify(call(0)).includes('auth'), false);
});
test('only the host can start, the roster locks, duplicates and stale commands cannot reset a match', () => {
  const { call, start, id, rooms } = setup();
  assert.throws(() => call(1, 'start'), reject('host-only'));
  start();
  assert.throws(() => rooms.webJoin(id, {}), reject('room-started'));
  assert.throws(() => submit(call, 1, 2), reject('round-mismatch'));
  const replay = submit(call, 0);
  assert.equal(submit(call, 0).revision, replay.revision);
  assert.equal(call(0, 'start').battle.submittedCount, 1);
  assert.equal(call(0, 'ready', { ready: false }).phase, 'prep');
  assert.throws(() => call(0, 'leave'), reject('forfeit-confirmation-required'));
});
test('Kysol computes progression from the current wallet and approved units only', () => {
  const { call, start } = setup();
  start();
  const train = (count, characterId = 'guo_jing') => call(0, 'battle/train', { round: 1, characterId, count });
  assert.throws(() => train(1, '__proto__'), reject('unknown-character'));
  assert.throws(() => train(2), reject('invalid-training'));
  assert.throws(() => call(0, 'battle/submit', { round: 1, power: 9000 }), reject('unexpected-stats'));
  assert.equal(train(1).battle.players.find((p) => p.id === call(0).playerId).gold, 8);
  assert.equal(train(1).battle.trained.guo_jing, 1);
  for (let n = 2; n <= 5; n++) train(n);
  assert.throws(() => train(6), reject('invalid-training'));
  submit(call, 0);
  assert.throws(() => train(1, 'huang_rong'), reject('formation-locked'));
  const result = submit(call, 1);
  assert.equal(result.phase, 'result');
  assert.equal(result.battle.players.length, 2);
  assert.equal(ack(call, 0).battle.boons.attack, 1);
  assert.equal(ack(call, 0, 1, 'hp').battle.boons.hp, 0);
  const next = ack(call, 1);
  assert.equal(next.battle.round, 2);
  assert.equal(call(0).battle.trained.guo_jing, 5);
  assert.throws(() => ack(call, 0), reject('round-mismatch'));
});
test('tactical replay contains real paths, casts and damage, identical on both peers', () => {
  const { call, start } = setup();
  start(); submit(call, 0); submit(call, 1);
  const replay = (i) => {
    const result = call(i).battle.result;
    const data = call(i, 'battle/replay', { round: 1, replayId: result.replayId });
    assert.equal(result.outcome, data.playback.outcome);
    return data;
  };
  const a = replay(0), b = replay(1);
  assert.equal(a.replayId, b.replayId);
  assert.deepEqual(a.playback.frames, b.playback.frames);
  assert.notEqual(a.playback.outcome, b.playback.outcome);
  assert.equal(a.playback.initial.units.length, 8);
  assert.notEqual(a.playback.initial.units[0].team, b.playback.initial.units[0].team);
  assert.ok(a.playback.frames.some((f) => f.path?.length && f.cast?.skillId));
  assert.ok(a.playback.frames.some((f) => f.updates.some((u) => !u.alive)));
  assert.ok(a.playback.frames.some((f) => f.popups.some((p) => p.tone === 'damage')));
  assert.throws(() => call(0, 'battle/replay', { round: 1, replayId: 'other' }), reject('replay-unavailable'));
});
test('deterministic seeds yield identical full logs even after another battle', () => {
  const p = { trained: {}, boons: { hp: 0, defence: 0, attack: 0 } };
  const first = tactics.fight(p, p, 123);
  tactics.fight(p, p, 321);
  assert.deepEqual(first, tactics.fight(p, p, 123));
});
test('disconnect visibly changes presence, recovery from disk preserves submissions, replay and rewards', () => {
  const { call, start, next, restart } = setup();
  start();
  submit(call, 1);
  next(18_000);
  assert.equal(call(0).players[1].connected, false);
  restart();
  assert.equal(call(1).players[1].connected, true);
  assert.equal(call(1).battle.locked, 'player');
  const replayId = submit(call, 0).battle.result.replayId;
  restart();
  assert.equal(call(1).battle.result.replayId, replayId);
  ack(call, 1);
  restart();
  assert.equal(call(1).battle.acknowledged, 'attack');
  assert.equal(ack(call, 0).battle.round, 2);
});
test('a transient error resolving one duel cannot affect another room or duplicate rewards', () => {
  const pools = [setup(4), setup(2)];
  pools.forEach(pool => pool.start());
  const saved = { version: 2, savedAt: 10000, rooms: pools.map(pool => pool.dump().rooms[0]) };
  const errors = [];
  let time = saved.savedAt, fights = 0;
  const server = createRooms({ saved, now: () => time, onTickError: e => errors.push(e.message),
    tactics: { ...tactics, fight: (...args) => {
      if (++fights === 2) throw Error('duel unavailable');
      return tactics.fight(...args);
    } } });
  time += DEFAULTS.prepMs;
  server.tick();
  assert.deepEqual(errors, ['duel unavailable']);
  assert.equal(saved.rooms[0].phase, 'prep');
  assert.equal(saved.rooms[1].phase, 'result');
  assert.equal(saved.rooms[0].battle.history.length, 0);
  assert(Object.values(saved.rooms[0].battle.stats).every(p => p.gold === 10 && p.missed === 0));
  server.tick();
  for (const { phase, battle } of saved.rooms) {
    assert.equal(phase, 'result');
    assert.equal(battle.history.length, 1);
    assert(Object.values(battle.stats).every(p => p.missed === 1 && p.wins + p.losses === 1 &&
      p.gold === (p.wins ? 15 : 13)));
  }
});

test('transient ledger errors retry the changed room and expired deletions without another request', () => {
  const { dump, start, id } = setup();
  const waiting = setup(1);
  start();
  const saved = dump();
  saved.rooms.push(waiting.dump().rooms[0]);
  const failures = [], written = new Map(), tried = new Set();
  let time = saved.savedAt;
  const server = createRooms({ tactics, saved, now: () => time,
    onTickError: error => failures.push(error.message),
    onChange: (data, key) => {
      if (!tried.has(key)) { tried.add(key); throw Error('ledger unavailable'); }
      written.set(key, data.rooms.find(r => r.id === key)?.phase);
    } });
  time += DEFAULTS.lobbyGraceMs + 1;
  server.tick();
  assert.deepEqual(failures, ['ledger unavailable', 'ledger unavailable']);
  assert.equal(written.size, 0);
  server.tick();
  assert.equal(written.get(id), 'result');
  assert(written.has(waiting.id) && !written.get(waiting.id));
});

test('server restart grants grace instead of auto-losing multiple turns', () => {
  const { call, start, advanceWithoutRequests, restart } = setup();
  start();
  advanceWithoutRequests(900_000);
  restart();
  const s = call(1);
  assert.equal(s.phase, 'prep');
  assert.equal(s.deadline - s.serverTime, 20_000);
  assert.equal(s.battle.players[0].missed, 0);
});
test('a near-timeout restart grants recovery and does not immediately shorten an AFK window', () => {
  const { call, start, next, advanceWithoutRequests, restart } = setup();
  start();
  submit(call, 0);
  next(DEFAULTS.prepMs);
  ack(call, 0);
  next(DEFAULTS.resultMs);
  advanceWithoutRequests(DEFAULTS.prepMs - 500);
  restart();
  const s = submit(call, 0, 2);
  assert.equal(s.deadline - s.serverTime, DEFAULTS.recoveryMs);
  const trained = call(1, 'battle/train', { round: 2, characterId: 'guo_jing', count: 1 });
  assert.equal(trained.deadline - trained.serverTime, DEFAULTS.prepMs);
  submit(call, 1, 2);
  advanceWithoutRequests(DEFAULTS.resultMs - 500);
  restart();
  const restored = call(0);
  assert.equal(restored.phase, 'result');
  assert.equal(restored.battle.resolvedAt, restored.serverTime);
  assert(restored.deadline - restored.serverTime >= DEFAULTS.recoveryMs);
});

test('a lobby cannot auto-start on a stale pre-restart roster', () => {
  const { call, next, advanceWithoutRequests, restart } = setup();
  call(1, 'ready', { ready: true });
  for (let i = 0; i < 4; ++i) { next(10000); call(0); call(1); }
  advanceWithoutRequests(30000);
  restart();
  next(6000);
  const view = call(0);
  assert.equal(view.phase, 'room');
  assert.equal(view.deadline, 0);
  assert.equal(view.canStart, false);
  assert.equal(view.players[1].connected, false);
  call(1);
  assert.equal(call(0).canStart, true);
});

test('a short outage does not exhaust the lifetime of a live old lobby', () => {
  const { call, next, advanceWithoutRequests, restart } = setup(1);
  for (let i = 0; i < 36; ++i) { next(10000); call(0); }
  advanceWithoutRequests(300000);
  restart();
  assert.equal(call(0).phase, 'room');
});

test('forfeits remove both locked and unlocked players from the current prep count', () => {
  const { call, start } = setup(4);
  start();
  submit(call, 0);
  submit(call, 1);
  call(1, 'leave', { forfeit: true });
  call(2, 'leave', { forfeit: true });
  const s = call(0);
  assert.equal(s.battle.submittedCount, 1);
  assert.equal(s.battle.requiredCount, 2);
});

test('fast reward picks never erase a spectator’s defeat, even after restart', () => {
  const { call, start, seats, restart, dump } = setup(4);
  start();
  for (const stats of Object.values(dump().rooms[0].battle.stats)) stats.hp = 1;
  restart();
  for (let i = 0; i < 4; ++i) submit(call, i);
  const isAlive = i => call(i).battle.players.find(p => p.id === seats[i].playerId).alive;
  const out = [0,1,2,3].filter(i => !isAlive(i));
  const alive = [0,1,2,3].filter(i => isAlive(i));
  assert.equal(out.length, 2);
  const replayId = call(out[0]).battle.result.replayId;
  const get = i => call(i, 'battle/replay', { round: 1, replayId });
  const before = get(out[0]);
  for (const i of alive) ack(call, i);
  restart();
  const spec = call(out[0]);
  assert.equal(spec.battle.round, 2);
  assert.equal(spec.battle.result.replayRound, 1);
  assert.equal(spec.battle.result.replayId, replayId);
  assert.deepEqual(get(out[0]), before);
  assert.throws(() => get(out[1]), reject('replay-unavailable'));
  assert.throws(() => get(alive[0]), reject('round-mismatch'));
});

test('AFK with heartbeats and missing reward ACK never blocks progress', () => {
  const { call, start, next } = setup();
  start();
  for (let i = 1; i <= 3; ++i) {
    submit(call, 0, i);
    for (let j = 0; j < 4; ++j) { next(10_000); call(1); }
    if (i === 3) break;
    assert.equal(call(1).battle.locked, 'auto');
    ack(call, 0, i);
    next(DEFAULTS.resultMs);
    assert.equal(call(1).battle.boons.defence, i);
    assert.equal(call(1).battle.round, i + 1);
  }
  const end = call(0);
  assert.equal(end.phase, 'finished');
  assert.equal(end.battle.reason, 'idle');
  assert.equal(end.battle.winnerId, end.playerId);
  assert.equal(end.battle.players[1].exit, 'idle');
});
test('lobby host migration, pre-game AFK and unready seats cannot stall a ready pair', () => {
  const { call, next } = setup(4);
  call(1, 'ready', { ready: true });
  call(2, 'ready', { ready: true });
  assert.equal(call(0).canStart, false);
  for (let i = 0; i < 5; ++i) { call(1); call(2); next(10_000); }
  const game = call(1);
  assert.equal(game.phase, 'prep');
  assert.equal(game.battle.players.length, 2);
  assert.equal(game.players[0].host, true);
  assert.throws(() => call(0), reject('session-invalid'));
});
test('a disappearing or explicitly departing player cannot stall either barrier', () => {
  const { call, start } = setup(3);
  start(); submit(call, 0); submit(call, 1);
  call(2, 'leave', { forfeit: true });
  assert.equal(call(1).phase, 'result');
  assert.throws(() => submit(call, 2), reject('not-active'));
  call(0, 'leave', { forfeit: true });
  assert.equal(call(1).battle.winnerId, call(1).playerId);
  assert.equal(call(1).battle.players.length, 3);
});
test('everyone offline terminates without inventing a winner. Results expire independently', () => {
  const { call, start, next, rooms } = setup();
  start();
  for (let n = 0; n < 5; ++n) next(90_000);
  assert.equal(call(0).phase, 'finished');
  assert.equal(call(0).battle.winnerId, null);
  rooms.webCreate({});
  assert.equal(call(1).battle.winnerId, null);
  next(DEFAULTS.retentionMs);
  assert.throws(() => call(0), reject('room-not-found'));
});
for (const n of [2, 3, 4, 5, 6, 7, 8]) test(n + ' seats reach one immutable server result', () => {
  const { call, seats, start, rooms, id } = setup(n);
  if (n === 8) assert.throws(() => rooms.webJoin(id, {}), reject('room-full'));
  start();
  for (let round = 1; round <= 8 && call(0).phase !== 'finished'; round++) {
    const living = () => seats.map((s, i) => call(i).battle.players.find((p) => p.id === s.playerId).alive ? i : -1).filter((i) => i >= 0);
    for (const i of living()) submit(call, i, round);
    if (call(0).phase === 'finished') break;
    assert.equal(call(0).phase, 'result');
    for (const i of living()) ack(call, i, round);
  }
  const final = call(0);
  assert.equal(final.phase, 'finished');
  assert.equal(final.battle.players.length, n);
  assert.equal(final.battle.winnerId, final.battle.players[0].id);
  for (let i = 0; i < n; ++i) {
    assert.deepEqual(call(i).battle.players, final.battle.players);
    assert.equal(call(i).battle.winnerId, final.battle.winnerId);
    call(i, 'leave', { forfeit: true });
  }
  assert.deepEqual(call(0).battle.players, final.battle.players);
});
test('Steam verification boundary: synthetic identities are used ONLY in this isolated unit test', async () => {
  const { rooms } = setup(1);
  const a = '76561198000000001', b = '76561198000000002', id = '109775243918058206';
  const body = { scope: PROTOCOL, appId: APP_ID, lobbyId: id, ownerId: a, members: [a, b], ticket: 'aa'.repeat(64) };
  const login = (steamId, status = 'verified') => rooms.steamAuth({ ...body, steamId }, { verify: async () => status });
  await assert.rejects(login(a, 'rejected'), reject('steam-ticket-rejected'));
  await assert.rejects(login(a, 'unavailable'), reject('steam-auth-unavailable'));
  await assert.rejects(login(b), reject('host-not-registered'));
  const old = await login(a), host = await login(a);
  assert.equal(host.players.length, 1);
  assert.throws(() => rooms.command(id, 'sync', old), reject('session-invalid'));
  assert.throws(() => rooms.command(id, 'start', host), reject('players-not-ready'));
  assert.throws(() => rooms.webJoin(id, {}), reject('steam-required'));
  const guest = await login(b);
  assert.throws(() => rooms.command(id, 'ready', { ...guest, playerId: a, ready: true }), reject('session-invalid'));
  rooms.command(id, 'ready', { ...guest, ready: true });
  const match = rooms.command(id, 'start', host);
  assert.deepEqual(match.players.map((p) => p.id), [a, b]);
  assert.equal(match.source, 'steam');
  assert.equal(rooms.list().some((r) => r.id === id), false);
});
function steamHarness(settings = {}) {
  let time = 1;
  const rooms = createRooms({ tactics, now: () => time, settings: { memberWaitMs: 0, ...settings } });
  const ids = Array.from({ length: 8 }, (_, i) => '7656119800000000' + (i + 1));
  const id = '109775243918058206';
  const login = (i, members, room = id) => rooms.steamAuth({
    lobbyId: room, steamId: ids[i], scope: PROTOCOL, appId: APP_ID,
    ownerId: ids[0], members: members?.map(j => ids[j]), resume: !members, ticket: 'ab'.repeat(48),
  }, { verify: async () => 'verified' });
  const call = (s, action = 'sync', params = {}) =>
    rooms.command(s.room.id, action, { playerId: s.playerId, sessionToken: s.sessionToken, ...params });
  const tick = ms => { time += ms; rooms.tick(); };
  return { rooms, id, ids, login, call, tick, elapse: ms => { time += ms; } };
}

test('an authenticated but unconfirmed Steam account never occupies a seat', async () => {
  const { login, call, ids } = steamHarness();
  const host = await login(0, [0]);
  await assert.rejects(login(1, [0,1]), reject('membership-pending'));
  const lobby = call(host, 'sync', { members: ids.slice(0, 2), ownerId: ids[0] });
  assert.equal(lobby.players.length, 1);
  const guest = await login(1, [0,1]);
  assert.equal(guest.players.length, 2);
});

test('ticket renewal and repeated ready calls cannot keep stale Steam membership present', async () => {
  const { login, call, ids, tick } = steamHarness();
  const host = await login(0, [0,1]);
  const guest = await login(1, [0,1]);
  call(guest, 'ready', { ready: true });
  tick(DEFAULTS.onlineMs - 1);
  const members = { members: ids.slice(0, 2), ownerId: ids[0] };
  assert.equal(call(host, 'sync', members).canStart, true);
  const renewed = await login(1);
  call(renewed, 'ready', { ready: true });
  assert.equal(call(host, 'sync', members).canStart, false);
  tick(2);
  assert.equal(call(host, 'sync', members).players[1].connected, false);
  call(renewed, 'sync', members);
  assert.equal(call(host, 'sync', members).canStart, true);
});

test('an omitted Steam seat is distinct from a valid seat taken over by another device', async () => {
  const { login, call, tick } = steamHarness({ readyWaitMs: 1 });
  const old = await login(0, [0,1,2]);
  const host = await login(0, [0,1,2]);
  const guest = await login(1, [0,1,2]);
  const waiting = await login(2, [0,1,2]);
  call(guest, 'ready', { ready: true });
  tick(2);
  assert.equal(call(host, 'start').players.length, 2);
  assert.throws(() => call(old), reject('session-invalid'));
  assert.throws(() => call(waiting), reject('seat-not-found'));
});

test('a late native join is admitted only once the host sync confirms it', async () => {
  const { login, call, ids } = steamHarness({ memberWaitMs: 1200 });
  const host = await login(0, [0]);
  const waiting = login(1, [0,1]);
  await new Promise(resolve => setImmediate(resolve));
  call(host, 'sync', { members: ids.slice(0, 2), ownerId: ids[0] });
  assert.equal((await waiting).players.length, 2);
});

test('a stale first guest cannot veto a larger, mutually confirmed Steam group', async () => {
  const { login, call, ids, tick } = steamHarness({ readyWaitMs: 1 });
  const host = await login(0, [0,1,2,3]);
  for (const i of [1,2,3]) {
    const s = await login(i, i === 1 ? [0,1] : [0,2,3]);
    call(s, 'ready', { ready: true });
  }
  tick(2);
  assert.deepEqual(call(host, 'start').players.map(p => p.id), [ids[0], ids[2], ids[3]]);
});

test('an owner may register an expired Steam lobby afresh before the next tick', async () => {
  const { login, elapse } = steamHarness();
  const first = await login(0, [0]);
  elapse(DEFAULTS.lobbyGraceMs + 1);
  const next = await login(0, [0]);
  assert.equal(next.phase, 'room');
  assert.notEqual(next.sessionToken, first.sessionToken);
});

test('per-origin and per-account quotas leave room for other players and transports', async () => {
  const { rooms, login } = steamHarness({ capacity: 4, webRoomsPerOrigin: 1, steamRoomsPerAccount: 1 });
  rooms.webCreate({}, 'A');
  assert.throws(() => rooms.webCreate({}, 'A'), reject('rate-limited'));
  rooms.webCreate({}, 'B'); rooms.webCreate({}, 'C');
  assert.throws(() => rooms.webCreate({}, 'D'), reject('server-full'));
  await login(0, [0]);
  const other = steamHarness({ steamRoomsPerAccount: 1 });
  await other.login(0, [0]);
  await assert.rejects(other.login(0, [0], '109775243918058207'), reject('rate-limited'));
});

test('an unready host cannot accidentally start outside its own roster; the ready pair still starts', () => {
  const { call, next } = setup(3);
  call(0, 'ready', { ready: false });
  for (let i = 1; i < 3; i++) call(i, 'ready', { ready: true });
  for (let i = 0; i < 3; ++i) { next(10_000); call(0); call(1); call(2); }
  assert.equal(call(0).canStart, false);
  assert.throws(() => call(0, 'start'), reject('players-not-ready'));
  next(10_000);
  call(0); call(1); call(2);
  next(5000);
  assert.equal(call(1).phase, 'prep');
  assert.equal(call(1).players.length, 2);
  assert.throws(() => call(0), reject('session-invalid'));
});
test('once the active players are done the clock shortens only for repeat AFK, and recovery cancels it', () => {
  const { call, start, next } = setup(3);
  start();
  submit(call, 0); submit(call, 1);
  next(DEFAULTS.prepMs);
  const full = ack(call, 0);
  assert.equal(full.deadline - full.serverTime, DEFAULTS.resultMs);
  const shortened = ack(call, 1);
  assert.equal(shortened.deadline - shortened.serverTime, DEFAULTS.idleGraceMs);
  next(DEFAULTS.idleGraceMs);
  const normal = submit(call, 0, 2);
  assert.equal(normal.deadline - normal.serverTime, DEFAULTS.prepMs);
  const short = submit(call, 1, 2);
  assert.equal(short.deadline - short.serverTime, DEFAULTS.idleGraceMs);
  next(4_000);
  const recovered = call(2, 'battle/train', { round: 2, characterId: 'duan_yu', count: 1 });
  assert.equal(recovered.deadline - recovered.serverTime, DEFAULTS.prepMs - 4000);
  assert.equal(recovered.battle.boons.defence, 1);
  const result = submit(call, 2, 2);
  assert.equal(result.phase, 'result');
  assert.equal(result.battle.players.find((p) => p.id === result.playerId).missed, 0);
});
test('a full archive never blocks active capacity or evicts a running room', () => {
  const { rooms, call, start } = setup(2, { capacity: 1, archiveCapacity: 1 });
  start();
  assert.throws(() => rooms.webCreate({}), reject('server-full'));
  call(1, 'leave', { forfeit: true });
  const next = rooms.webCreate({});
  assert.equal(next.phase, 'room');
  assert.throws(() => call(0), reject('room-not-found'));
});
test('passive observation never keeps disconnected lobby members falsely online', () => {
  const { call, next } = setup(2);
  next(10_000);
  call(1);
  call(0, 'sync', { observe: true });
  next(7000);
  const observed = call(0, 'sync', { observe: true });
  assert.equal(observed.players[0].connected, false);
  assert.equal(observed.players[1].host, true);
  assert.equal(call(1).players[0].connected, false);
  assert.equal(call(0).players[0].connected, true);
});
