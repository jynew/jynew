import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRooms, DEFAULTS, PROTOCOL, APP_ID } from './rooms.mjs';
import { createTactics } from '../../release/auto-chess-server/tactics.mjs';

const mod = JSON.parse(fs.readFileSync(new URL('../../release/auto-chess-server/rules.json', import.meta.url)));
const tactics = createTactics(mod);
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
const wallet = s => s.battle.players.find(p => p.id === s.playerId).gold;
const pick = (c, i, offerId, target, round = 1) => c(i, 'battle/pick', { round, offerId, target });
const buy = (c, i, offerId, target, round = 2) => c(i, 'battle/buy', { round, offerId, target });
const submit = (c, i, round = 1) => {
  if (round === 1) {
    const { team, offers } = c(i).battle;
    if (!team.length && offers.length) pick(c, i, offers[i % offers.length].id);
  }
  return c(i, 'battle/submit', { round });
};
const ack = (c, i, round = 1) => c(i, 'battle/ack', { round });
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
test('every recruit starts fresh and no manual duplicates an innate art', () => {
  const team = tactics.market.ids.map(characterId => ({ characterId, stars: 1 }));
  assert.equal(team.length, 12);
  const manuals = mod.items.filter(item => item.type === 'manual');
  for (const hero of tactics.party({ team })) {
    assert.equal(hero.level, 1);
    assert.equal(hero.exp, 0);
    assert(!hero.weaponId && !hero.armorId);
    assert(hero.skills.length && hero.skills.every(skill => skill.level === 1 && skill.exp === 0));
    assert(manuals.every(m => !hero.skills.some(s => s.skillId === m.teachesSkillId)));
  }
  for (const invalid of [{ level: 2 }, { exp: 1 }, { skillId: manuals[0].teachesSkillId }]) {
    const broken = structuredClone(mod);
    const recruit = broken.characters.find(c => c.id === team[0].characterId);
    Object.assign(recruit.skills[0], invalid);
    assert.throws(() => createTactics(broken), /Invalid starting character/);
  }
});

test('each player picks one of the same four level-one heroes, independently and for free', () => {
  const { call, start } = setup();
  const opening = start().battle.offers;
  assert.equal(opening.length, 4);
  assert.equal(new Set(opening.map(o => o.id)).size, 4);
  assert(opening.every(o => o.kind === 'hero' && !o.price));
  assert.deepEqual(call(1).battle.offers, opening);
  assert.throws(() => call(0, 'battle/submit', { round: 1 }), reject('pick-first'));
  assert.throws(() => call(0, 'battle/submit', { round: 1, power: 9000 }), reject('unexpected-stats'));
  assert.throws(() => pick(call, 0, '__proto__'), reject('unknown-offer'));
  assert.throws(() => buy(call, 0, opening[0].id, null, 1), reject('wrong-market'));
  const { id } = opening[0];
  assert.equal(pick(call, 0, id).battle.team.length, 1);
  assert.equal(wallet(pick(call, 0, id)), 4);
  assert.throws(() => pick(call, 0, opening[1].id), reject('invalid-pick'));
  assert.equal(pick(call, 0, opening[1].id, id).battle.team[0].characterId, opening[1].id);
  assert.equal(pick(call, 0, id, opening[1].id).battle.team[0].characterId, id);
  const peer = call(1);
  assert.deepEqual(peer.battle.team, []);
  assert.equal(peer.battle.players.find(p => p.id !== peer.playerId).gold, undefined);
  assert.deepEqual(pick(call, 1, id).battle.team, call(0).battle.team);
  submit(call, 0);
  assert.throws(() => pick(call, 0, id), reject('formation-locked'));
  const result = submit(call, 1);
  assert.equal(result.phase, 'result');
  const replay = call(0, 'battle/replay', { round: 1, replayId: result.battle.result.replayId });
  for (const { role } of replay.playback.initial.units) {
    assert.equal(role.characterId, id);
    assert.equal(role.level, 1);
    assert.equal(role.exp, 0);
    assert(role.skills.length && role.skills.every(s => s.level === 1 && s.exp === 0));
    assert.equal(role.weaponId, undefined);
  }
  const receipt = ack(call, 0);
  assert.equal(ack(call, 0).revision, receipt.revision);
  assert.equal(ack(call, 1).battle.round, 2);
  assert.throws(() => ack(call, 0), reject('round-mismatch'));
});

test('shared shop stock is independent, authoritative and persistent across purchases and restarts', () => {
  const { call, start, restart } = setup();
  const id = start().battle.offers[0].id;
  for (const i of [0, 1]) { pick(call, i, id); submit(call, i); }
  ack(call, 0);
  const next = ack(call, 1);
  const offers = next.battle.offers;
  assert.deepEqual(['hero','weapon','manual'].map(kind => offers.filter(o => o.kind === kind).length), [4,3,3]);
  assert.deepEqual(call(0).battle.offers, offers);
  const hero = offers.find(o => o.kind === 'hero' && o.id !== id);
  const weapon = offers.find(o => o.kind === 'weapon');
  const book = offers.find(o => o.kind === 'manual');
  const gold = wallet(call(0));
  assert.throws(() => buy(call, 0, '__proto__'), reject('unknown-offer'));
  assert.throws(() => buy(call, 0, weapon.id, hero.id), reject('unknown-target'));
  assert.throws(() => pick(call, 0, hero.id, id, 2), reject('wrong-market'));
  const one = call(0, 'battle/buy', { round: 2, offerId: hero.id, price: -80, stars: 99, gold: 9000 });
  assert.equal(one.battle.team.length, 2);
  assert.equal(one.battle.team[1].stars, 1);
  assert.equal(wallet(one), gold - hero.price);
  assert.equal(buy(call, 0, hero.id).revision, one.revision);
  const full = offers.find(o => o.kind === 'hero' && ![hero.id, id].includes(o.id));
  assert.throws(() => buy(call, 0, full.id), reject('team-full'));
  const two = buy(call, 0, weapon.id, hero.id);
  assert.throws(() => buy(call, 0, book.id, id), reject('insufficient-gold'));
  assert.deepEqual(call(1).battle.bought, []);
  assert.deepEqual(buy(call, 1, hero.id).battle.offers, offers);
  const learned = buy(call, 1, book.id, id);
  assert.equal(learned.battle.team[0].manualLevel, 1);
  restart();
  assert.deepEqual(call(0).battle.team, two.battle.team);
  assert.equal(wallet(buy(call, 0, weapon.id, id)), gold - hero.price - weapon.price);
  assert.equal(call(0).battle.team[1].weaponId, weapon.id);
  assert.deepEqual(call(1).battle.team, learned.battle.team);
  submit(call, 1, 2);
  assert.throws(() => buy(call, 1, full.id), reject('formation-locked'));
  const r = submit(call, 0, 2);
  const { playback } = call(0, 'battle/replay', { round: 2, replayId: r.battle.result.replayId });
  assert.equal(playback.initial.units.length, 4);
  const equipped = playback.initial.units.find(u => u.team === 'player' && u.role.characterId === hero.id).role;
  assert.equal(equipped.weaponId, weapon.id);
  const trained = playback.initial.units.find(u => u.team === 'enemy' && u.role.characterId === id).role;
  assert.equal(trained.skills.length, 2);
  assert(trained.skills.every(s => s.level === 1));
});

test('banking earns interest exactly once and upgrading the shop unlocks seats, never personal rerolls', () => {
  const { call, start, restart } = setup();
  start(); submit(call, 0); submit(call, 1); ack(call, 0); ack(call, 1);
  const before = call(0);
  const upgrade = level => call(0, 'battle/upgrade', { round: 2, level });
  assert.equal(before.battle.interest, 1);
  assert.throws(() => upgrade(3), reject('invalid-upgrade'));
  const after = upgrade(2);
  assert.equal(after.battle.capacity, 3);
  assert.equal(after.battle.interest, 0);
  assert.equal(wallet(after), wallet(before) - before.battle.upgradeCost);
  assert.equal(upgrade(2).revision, after.revision);
  assert.throws(() => upgrade(3), reject('insufficient-gold'));
  assert.deepEqual(after.battle.offers, call(1).battle.offers);
  const saved = wallet(call(1));
  submit(call, 0, 2); submit(call, 1, 2);
  const payout = call(1).battle.result;
  assert.equal(payout.interest, 1);
  assert.equal(call(0).battle.result.interest, 0);
  assert.equal(wallet(call(1)), saved + payout.base + payout.bonus + payout.interest);
  restart();
  assert.equal(wallet(submit(call, 1, 2)), saved + payout.rewardGold);
  ack(call, 0, 2); ack(call, 1, 2);
  assert.equal(call(0).battle.shopLevel, 2);
  assert.deepEqual(call(0).battle.offers, call(1).battle.offers);
  assert.throws(() => upgrade(3), reject('round-mismatch'));
  for (const [gold, expected] of [[0,0],[9,0],[10,1],[19,1],[20,2],[49,4],[50,5],[90,5]]) {
    assert.equal(tactics.market.income({ gold }, 'bye', 0).interest, expected);
  }
});

test('every starter returns by round 3 and duplicates raise actual stats and signature levels', () => {
  const { market } = tactics;
  for (let seed = 1; seed < 75; ++seed) {
    const [a,b,c] = [1,2,3].map(r => market.deal(r, seed, seed*r).filter(o => o.kind === 'hero').map(o => o.id));
    assert(a.every(id => Number(b.includes(id)) + Number(c.includes(id)) === 1));
  }
  for (const characterId of market.ids) {
    const p = { gold: 40, shopLevel: 1, team: [{ characterId, stars: 1 }], bought: [] };
    const stock = [{ kind: 'hero', id: characterId, price: 4 }];
    const before = tactics.party(p)[0];
    assert.equal(before.level, 1);
    assert(before.skills.every(s => s.level === 1));
    assert(before.maxHp >= 30 && before.maxHp <= 50 && before.maxMp >= 30 && before.maxMp <= 40);
    for (const n of ['attack','defence','qinggong']) assert(before[n] >= 20 && before[n] <= 30);
    for (const stars of [2,3]) {
      p.bought = [];
      assert.equal(market.trade(p, stock, 'battle/buy', { offerId: characterId }), true);
      const unit = tactics.party(p)[0];
      assert.equal(p.team.length, 1);
      assert.equal(unit.skills[0].level, stars);
      for (const k of ['attack','defence','qinggong','maxHp','maxMp']) assert(unit[k] > before[k]);
    }
    p.bought = [];
    assert.equal(market.trade(p, stock, 'battle/buy', { offerId: characterId }), 'max-stars');
    assert.equal(p.gold, 32);
    assert.equal(p.team[0].stars, 3);
  }
});

test('each star adds its own combat stats to the pristine fighter, never to the learned manual', () => {
  const book = mod.items.find(m => m.type === 'manual');
  const stats = ['maxHp', 'maxMp', 'attack', 'defence', 'qinggong', 'quanzhang', 'yujian', 'shuadao', 'qimen', 'anqi'];
  for (const characterId of tactics.market.ids) {
    const build = stars => tactics.party({ team: [{ characterId, stars, manualId: book.id, manualLevel: 1 }] })[0];
    const base = build(1);
    for (const invalid of [0, 1.5, 4]) assert.throws(() => build(invalid), /Invalid star count/);
    for (const [stars, bonus] of [[2, [7, 6, 2, 1, 2, 3, 3, 3, 3, 3]], [3, [20, 16, 6, 4, 5, 8, 8, 8, 8, 8]]]) {
      const unit = build(stars);
      assert.deepEqual(stats.map(stat => unit[stat] - base[stat]), bonus);
      assert.equal(unit.hp, unit.maxHp);
      assert.equal(unit.mp, unit.maxMp);
      assert.equal(unit.level, 1);
      assert.equal(unit.skills[0].level, stars);
      assert.equal(unit.skills.find(s => s.skillId === book.teachesSkillId).level, 1);
    }
    assert.deepEqual(build(1), base);
  }
});

test('a full party can replace a hero explicitly, keep gear, and study a new manual from level one', () => {
  const { market } = tactics;
  const p = { gold: 99, shopLevel: 1, team: [
    { characterId: 'hu_fei', stars: 2, weaponId: '109' }, { characterId: 'guo_jing', stars: 1 },
  ], bought: [] };
  const purchase = (kind, id, target) => {
    p.bought = [];
    return market.trade(p, [{ kind, id, price: 5 }], 'battle/buy', { offerId: id, target });
  };
  for (const level of [1,2,3]) {
    assert.equal(purchase('manual', '79', 'hu_fei'), true);
    assert.equal(tactics.party(p)[0].skills[1].level, level);
  }
  assert.equal(purchase('manual', '79', 'hu_fei'), 'manual-mastered');
  assert.equal(purchase('hero', 'huang_rong', 'hu_fei'), true);
  assert.deepEqual(p.team[0], { characterId: 'huang_rong', stars: 1, weaponId: '109', manualId: '79', manualLevel: 3 });
  assert.equal(purchase('weapon', '109', 'huang_rong'), 'already-equipped');
  assert.equal(purchase('manual', '55', 'huang_rong'), true);
  assert.equal(tactics.party(p)[0].skills[1].level, 1);
  assert.equal(market.trade(p, [], 'battle/upgrade', { level: 2 }), true);
  assert.equal(market.trade(p, [], 'battle/upgrade', { level: 3 }), true);
  assert.equal(market.describe(p).capacity, 4);
  assert.equal(market.trade(p, [], 'battle/upgrade', { level: 4 }), 'invalid-upgrade');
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
  assert.equal(a.playback.initial.units.length, 2);
  assert.notEqual(a.playback.initial.units[0].team, b.playback.initial.units[0].team);
  assert.ok(a.playback.frames.some((f) => f.path?.length));
  assert.ok(a.playback.frames.some((f) => f.cast?.skillId));
  assert.ok(a.playback.frames.some((f) => f.updates.some((u) => !u.alive)));
  assert.ok(a.playback.frames.some((f) => f.popups.some((p) => p.tone === 'damage')));
  assert.throws(() => call(0, 'battle/replay', { round: 1, replayId: 'other' }), reject('replay-unavailable'));
});
test('deterministic seeds yield identical full logs even after another battle', () => {
  const p = { team: [{ characterId: 'guo_jing', stars: 2 }, { characterId: 'duan_yu', stars: 1 }] };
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
  assert.equal(call(1).battle.acknowledged, true);
  assert.equal(ack(call, 0).battle.round, 2);
});
test('a transient error resolving one duel cannot affect another room or duplicate rewards', () => {
  const pools = [setup(4), setup(2)];
  pools.forEach(pool => pool.start());
  const saved = { version: 3, savedAt: 10000, rooms: pools.map(pool => pool.dump().rooms[0]) };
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
  assert(Object.values(saved.rooms[0].battle.stats).every(p => p.gold === 4 && p.missed === 0));
  server.tick();
  for (const { phase, battle } of saved.rooms) {
    assert.equal(phase, 'result');
    assert.equal(battle.history.length, 1);
    assert(Object.values(battle.stats).every(p => p.missed === 1 && p.wins + p.losses === 1 &&
      p.gold === (p.wins ? 11 : 10)));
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
  time += Math.max(DEFAULTS.prepMs, DEFAULTS.lobbyGraceMs) + 1;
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
  const shopping = buy(call, 1, s.battle.offers[0].id);
  assert.equal(shopping.deadline - shopping.serverTime, DEFAULTS.prepMs);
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

test('quick acknowledgements never erase a spectator’s defeat, even after restart', () => {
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

test('AFK with heartbeats and missing result ACK never blocks progress', () => {
  const { call, start, next } = setup();
  start();
  for (let i = 1; i <= 3; ++i) {
    submit(call, 0, i);
    for (let j = 0; j < DEFAULTS.prepMs && call(1).phase === 'prep'; j += 5000) { next(5000); call(1); }
    if (i === 3) break;
    assert.equal(call(1).battle.locked, 'auto');
    ack(call, 0, i);
    next(DEFAULTS.resultMs);
    assert.equal(call(1).battle.team.length, 1);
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
  for (let round = 1; round <= DEFAULTS.maxRounds && call(0).phase !== 'finished'; round++) {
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
  const recovered = buy(call, 2, short.battle.offers[0].id);
  assert.equal(recovered.deadline - recovered.serverTime, DEFAULTS.prepMs - 4000);
  assert.deepEqual(recovered.battle.bought, [short.battle.offers[0].id]);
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
