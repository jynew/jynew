// Run with pnpm exec tsx --test scripts/auto-chess/session.test.mjs.
// These transport fixtures never contact a real Steam client or service.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { interpolate } from '../../src/core/i18n/engine.ts';
import { createConnectionQuality } from '../../builtin-mods/jianghu-auto-chess/scripts/shared/connectionQuality.ts';
import { createMultiplayerSession } from '../../builtin-mods/jianghu-auto-chess/scripts/shared/multiplayerSession.ts';
import { registerAutoChessUi } from '../../builtin-mods/jianghu-auto-chess/scripts/ui/autoChessUi.ts';
import { matchCurtain, panel } from '../../builtin-mods/jianghu-auto-chess/scripts/ui/panels.ts';
import { fetchPlayback, playbackTiming } from '../../builtin-mods/jianghu-auto-chess/scripts/shared/authoritativeBattle.ts';

test('early, late and recovering peers use one server clock, archived finals remain watchable', () => {
  const resolvedAt = 1_000_000;
  for (const lag of [40, 770, 1420, 1800, 2100, 6700, 27500]) {
    const { waitMs, elapsedMs } = playbackTiming(resolvedAt, resolvedAt + lag, false);
    assert.equal(lag + waitMs - elapsedMs, 1800);
    assert(waitMs >= 0 && waitMs <= 1800 && elapsedMs >= 0);
  }
  assert.equal(playbackTiming(resolvedAt, resolvedAt + 3200, true).elapsedMs, 1400);
  assert.equal(playbackTiming(resolvedAt, resolvedAt + 180000, true).elapsedMs, 0);
});

const connection = () => ({ state: 'normal', pingMs: 80 });

function harness() {
  const store = new Map();
  const calls = [];
  let user = '10000000000000001', room = 'lobby', phase = 'room', version = 0;
  let failRead = false, sdkActive = true, nativeRoom;
  const make = () => ({
    playerId: user, ownerId: user, phase, serverTime: 3, revision: version, source: 'steam',
    room: { id: room, mode: 'fixture', source: 'steam', status: 'waiting' },
    players: [{ id: user, host: true, ready: true, connected: true }],
    battle: phase === 'room' ? null : { round: 1 },
  });
  const steam = async (path, method, body) => {
    calls.push({ path, method, body });
    if (path === 'identity') return { playerId: user, lobbyId: nativeRoom };
    if (path.endsWith('/leave')) nativeRoom = undefined;
    if ((path === 'rooms' && method === 'POST') || path.endsWith('/join')) nativeRoom = room;
    if (path === 'rooms' && method === 'GET') return [make().room];
    if (path === 'authenticate') return { ...make(), sessionToken: 'seat-' + (++version) };
    if (path === 'rooms/lobby' && failRead) throw new Error('steam-not-in-lobby');
    if (path.endsWith('/join')) { failRead = false; return { ...make(), players: [{ id: user, ready: false }] }; }
    return make();
  };
  const request = async ({ url, body }) => {
    calls.push({ path: url, observe: body?.observe });
    return { ok: true, text: JSON.stringify({ ok: true, data: make() }) };
  };
  const sdk = { i18n: { t: interpolate }, game: { isActive: () => sdkActive }, net: { steam: { request: steam }, request },
    storage: { get: (k) => store.get(k), set: (k, v) => store.set(k, v), remove: (k) => store.delete(k) } };
  const session = () => createMultiplayerSession({ sdk, mode: 'fixture', protocol: 'fixture/v2', namespace: 'test',
    baseUrl: 'https://fixture.invalid', displayName: () => 'seat' });
  return { session, sdk, store, calls, make, signedOut: () => { sdkActive = false; },
    start: () => { phase = 'prep'; version++; }, loseLobby: () => { failRead = true; nativeRoom = undefined; },
    moveTo: id => { room = nativeRoom = id; },
    switchUser: () => { user = '10000000000000002'; nativeRoom = undefined; } };
}
test('scene and battle transitions show the current duel instead of title art or results', () => {
  const s = harness().make();
  assert.equal(matchCurtain(null, false, interpolate).subtitle, '整军备战');
  s.battle = { round: 4, result: { opponentId: 'rival', outcome: 'defeat', replayId: 'private' },
    players: [{ id: 'rival', displayName: '白虹', wins: 4 }] };
  for (const entering of [true, false]) {
    const view = matchCurtain(s, entering, interpolate);
    assert.equal(view.theme, 'minimal');
    assert.equal(view.title, '第 4 轮');
    assert.equal(view.subtitle, '对手 · 白虹');
    assert.match(view.loadingText, entering ? /进入战场/ : /返回棋局/);
    assert.doesNotMatch(JSON.stringify(view), /名次|战果|胜|负|defeat|private/);
  }
});
test('before playback neither rewards nor the final result are rendered, even on a store refresh', () => {
  const h = harness();
  const s = h.make();
  const rival = { id: 'peer', displayName: '远客', host: false, ready: true, connected: true };
  s.players.push(rival);
  s.deadline = 10000;
  s.battle = { round: 2, result: { replayId: 'secret-result-id', opponentId: rival.id, outcome: 'defeat', damage: 18,
      base: 6, interest: 1, bonus: 0, rewardGold: 7 },
    players: s.players.map(p => ({ ...p, alive: true, wins: 1, losses: 1, hp: 56, maxHp: 100, gold: 17 })),
    winnerId: rival.id, reason: 'last-standing' };
  const mp = { connection, source: 'steam', snapshot: () => s, serverTime: () => 10 };
  for (const phase of ['result', 'finished']) {
    s.phase = phase;
    const hidden = panel(h.sdk, mp, {}, true);
    assert.match(hidden.title, /交锋在即/);
    assert.match(JSON.stringify(hidden), /远客/);
    assert.doesNotMatch(JSON.stringify(hidden), /战后休整|胜|负|secret-result-id|服务器已结算|声望|名次|魁首|底银|利息|cardDraft|JhContinue/);
    assert.equal(hidden.closable, false);
    const shown = panel(h.sdk, mp, { retryReplay: true }, false);
    assert.match(shown.title, phase === 'result' ? /战后休整/ : /棋局终了/);
    assert(shown.footerActions.some(a => a.actionApi === 'JhReplayAgain'));
    if (phase === 'result') {
      assert.match(JSON.stringify(shown), /底银 6　利息 1　奖励 0/);
      assert(shown.footerActions.some(a => a.actionApi === 'JhContinue'));
      s.battle.acknowledged = true;
      const done = panel(h.sdk, mp, { retryReplay: true }, false);
      assert(!done.footerActions.some(a => a.actionApi === 'JhReplayAgain'));
      s.battle.acknowledged = false;
    }
  }
});
test('Steam resume uses fresh native proof, never stores a bearer, and recovers membership and readiness', async () => {
  const h = harness();
  const mp = h.session();
  await mp.createRoom('test');
  assert.equal('sessionToken' in mp.snapshot(), false);
  assert.equal('sessionToken' in mp.saved(), false);
  h.loseLobby();
  const recovered = h.session();
  await recovered.resume();
  assert.equal(h.calls.filter((c) => c.path === 'authenticate').length, 2);
  assert.ok(h.calls.some((c) => c.path.endsWith('/join')));
  assert.ok(h.calls.some((c) => c.path.endsWith('/ready')));
  assert.ok(h.calls.some((c) => c.observe));
  assert.equal(recovered.snapshot().phase, 'room');
});
test('locked Steam lobby after a disconnect rejoins the active game without joining a new room', async () => {
  const h = harness(), mp = h.session();
  await mp.createRoom('test');
  h.loseLobby();
  h.start();
  assert.equal((await mp.sync()).phase, 'prep');
  assert.ok(h.calls.some((c) => c.observe));
  assert.equal(h.calls.some((c) => c.path.endsWith('/join')), false);
  await mp.lockLobby();
  await mp.lockLobby();
  assert.equal(h.calls.filter((c) => c.path.endsWith('/lock')).length, 1);
});
test('a promoted native owner can lock admission after a match starts', async () => {
  const h = harness(), mp = h.session();
  await mp.createRoom('test');
  h.start();
  await mp.sync();
  mp.snapshot().players[0].host = false;
  const native = h.sdk.net.steam.request;
  let denied = true;
  h.sdk.net.steam.request = async (...args) => {
    if (args[0].endsWith('/lock') && denied) throw Error('steam-not-owner');
    return native(...args);
  };
  await assert.rejects(mp.lockLobby(), /steam-not-owner/);
  denied = false;
  await mp.lockLobby();
  await mp.lockLobby();
  assert.equal(h.calls.filter(c => c.path.endsWith('/lock')).length, 1);
});

test('account changes before room entry do not invalidate the new account’s own request', async () => {
  const h = harness(), mp = h.session();
  await mp.identify();
  h.switchUser();
  const room = await mp.createRoom('test');
  assert.equal(room.playerId, '10000000000000002');
});

test('an eliminated spectator requests the archived duel’s round after the game advances', async () => {
  const h = harness(), s = h.make();
  s.phase = 'prep';
  s.battle = { round: 5, result: { replayRound: 3, replayId: 'old', outcome: 'defeat' },
    players: [{ id: s.playerId, alive: false, outRound: 3, exit: 'defeat' }] };
  const mp = { connection, source: 'steam', snapshot: () => s, serverTime: () => 10 };
  for (const entering of [true, false]) assert.equal(matchCurtain(s, entering, interpolate).title, '第 3 轮');
  assert.equal(panel(h.sdk, mp, {}, true).title, '交锋在即 · 第 3 轮');
  assert.equal(panel(h.sdk, mp, {}, false).title, '本局止步 · 第 3 轮');
  const response = await fetchPlayback({ request: async (path, args) => {
    assert.equal(path, 'battle/replay');
    assert.deepEqual(args, { round: 3, replayId: 'old' });
    return { roomId: s.room.id, ...args, playback: { outcome: 'defeat', frames: [{}] } };
  } }, s);
  assert.equal(response.outcome, 'defeat');
  s.battle.result = null;
  for (const exit of ['idle', 'forfeit']) {
    s.battle.players[0].exit = exit;
    assert.equal(matchCurtain(s, false, interpolate).title, '第 3 轮');
    assert.equal(panel(h.sdk, mp, {}, false).title, '本局止步 · 第 3 轮');
  }
});

test('switching accounts cannot recover someone else’s saved seat; Steam errors cannot create web rooms', async () => {
  const h = harness(), mp = h.session();
  await mp.createRoom('test');
  h.switchUser();
  await mp.identify();
  assert.equal(mp.saved(), undefined);
  assert.equal(mp.snapshot(), null);
  await assert.rejects(mp.resume(), /seat-not-found/);
  h.sdk.net.steam.request = async () => { throw Error('steam-offline'); };
  await assert.rejects(mp.createRoom('test'), /steam-offline/);
  assert.equal(h.calls.filter((c) => c.path.startsWith('https:')).length, 0);
});
function uiHarness(t) {
  const h = harness();
  const actions = new Map(), hooks = new Map();
  let open = null, getPanel, wake, time = 10000;
  t.mock.method(performance, 'now', () => time);
  Object.assign(h.sdk, {
    log() {}, hook(name, callback) { hooks.set(name, callback); }, on() {},
    api: { register: (name, callback) => actions.set(name, callback) },
    ui: {
      panel: (_, callback) => { getPanel = callback; },
      getOpenPanelId: () => open, openPanel: (name) => { open = name; }, refreshPanel() {},
    },
  });
  h.sdk.game.delay = () => new Promise(resolve => { wake = resolve; });
  registerAutoChessUi(h.sdk);
  t.after(() => { h.signedOut(); wake?.(); });
  return { ...h, hooks, elapse: ms => { time += ms; }, run: (name, ...args) => actions.get('Jh' + name)(...args), panel: () => getPanel(),
    advance: async (ms) => {
      time += ms;
      wake();
      await new Promise(resolve => setImmediate(resolve));
    } };
}

function shoppingFixture(h, gold = 10) {
  const table = name => JSON.parse(fs.readFileSync(new URL(
    '../../builtin-mods/jianghu-auto-chess/data/' + name + '.json', import.meta.url)));
  const list = table('characters').filter(c => c.id !== 'nanxian');
  const items = table('items');
  const index = rows => Object.fromEntries(rows.map(row => [row.id, row]));
  h.sdk.data = { characters: index(list), skills: index(table('skills')), items: index(items) };
  h.sdk.state = { getParty: () => ['player'], getSilver: () => gold, setSilver() {} };
  const snapshot = h.make();
  const goods = items.filter(i => i.type === 'weapon' || i.type === 'manual');
  const ids = list.slice(0, 4).map(c => c.id);
  const b = {
    roundId: 'round-2', round: 2, missedLimit: 3, locked: null, requiredCount: 2, submittedCount: 0,
    offers: [...ids.map(id => ({ id, kind: 'hero', price: 4 })),
      ...goods.map(i => ({ id: i.id, kind: i.type, price: i.price }))],
    team: [{ ...list[0], characterId: ids[0], stars: 1 }], capacity: 2, shopLevel: 1, upgradeCost: 8,
    bought: [], interest: Math.floor(gold / 10), result: null,
    players: [{ ...snapshot.players[0], displayName: '甲', gold, hp: 100, maxHp: 100, alive: true, missed: 0 }],
  };
  Object.assign(snapshot, { revision: 12, deadline: 55000, phase: 'prep', battle: b });
  const mp = { connection, snapshot: () => snapshot, serverTime: () => 100, source: 'steam' };
  const view = state => panel(h.sdk, mp, { busy: false, failures: 0, ...state });
  return { snapshot, ids, b, view, gear: goods.find(i => i.type === 'weapon') };
}

test('the draft marks just the current pick and permits changing it before lock', () => {
  const { view, b, ids } = shoppingFixture(harness());
  b.round = 1;
  b.offers = b.offers.filter(o => o.kind === 'hero').map(o => ({ ...o, price: 0 }));
  const cards = view().widgets.find(w => w.kind === 'cardDraft').cards;
  assert.equal(cards.length, 4);
  assert.equal(cards[0].action.label, '已选择');
  assert(cards[0].action.disabled && !cards[0].disabled);
  for (const card of cards.slice(1)) {
    assert.equal(card.action.label, '改选');
    assert.deepEqual(card.action.actionArgs, [1, card.id, ids[0]]);
    assert(!card.action.disabled);
  }
  b.team = [];
  assert(view().footerActions.find(a => a.actionApi === 'JhSubmit').disabled);
});

test('duplicate cards preview the next star only and stop advertising bonuses at the cap', () => {
  const { b, view } = shoppingFixture(harness());
  const card = () => view().tabs[0].widgets.find(w => w.kind === 'cards').items[0];
  assert.equal(card().description, '血 +7　攻 +2　防 +1　轻 +2　绝技 +1 级');
  b.team[0].stars = 2;
  b.bought = [b.team[0].characterId];
  assert.equal(card().action.label, '本轮已购');
  assert(card().action.disabled);
  assert.doesNotMatch(card().description, /绝技|\+/);
  b.bought = [];
  assert.equal(card().description, '血 +13　攻 +4　防 +3　轻 +3　绝技 +1 级');
  assert.match(card().action.label, /升至 3 星/);
  b.team[0].stars = 3;
  assert.equal(card().action.label, '已满星');
  assert(card().action.disabled);
  assert.doesNotMatch(card().description, /绝技|\+/);
});

test('shop previews account for interest thresholds and an updated balance on the target screen', () => {
  const { view, gear, b } = shoppingFixture(harness());
  const card = view().tabs[0].widgets.find(w => w.kind === 'cards').items[0];
  assert.match(card.action.label, /升至 2 星/);
  assert.match(card.meta, /余 6 两 · 息 \+0/);
  assert(view().footerActions.some(a => a.actionApi === 'JhUpgrade' && a.actionArgs[1] === 2));
  b.players[0].gold = 3;
  const target = view({ targetOffer: gear.id });
  assert.match(target.footerHint, /还差 2 两/);
  assert(target.widgets.find(w => w.kind === 'cards').items[0].action.disabled);
  b.players[0].gold = 15;
  const assigned = view({ targetOffer: gear.id });
  assert.match(assigned.footerHint, /购买后余 10 两，本轮利息 \+1/);
  b.bought = [gear.id];
  assert.match(view({ targetOffer: gear.id }).title, /江湖商店/);
});

test('passive ping filters spikes, separates authority work and discards stale responses', () => {
  let now = 0;
  const q = createConnectionQuality(() => now);
  const sample = (ms, timing) => {
    const finish = q.begin();
    now += ms;
    finish(undefined, timing);
    return q.read();
  };
  assert.equal(q.read().pingMs, null);
  assert.equal(sample(490).state, 'normal');
  assert.deepEqual(sample(71), { state: 'normal', pingMs: 71 });
  assert.equal(sample(320).state, 'normal');
  assert.equal(sample(309).state, 'slow');
  assert.equal(sample(210).state, 'slow');
  assert.equal(sample(99).state, 'normal');
  assert.equal(sample(1200).state, 'slow');
  assert.equal(sample(650, { processingMs: 590 }).state, 'busy');
  assert.equal(sample(41, { busy: true }).state, 'busy');
  assert.equal(sample(91).state, 'busy');
  assert.equal(sample(71).state, 'normal');
  const old = q.begin();
  sample(99);
  old('offline');
  assert.equal(q.read().pingMs, 99);
  now += 12_001;
  assert.equal(q.read().pingMs, null);
  const previousSeat = q.begin();
  q.reset();
  previousSeat(undefined, { busy: true });
  assert.deepEqual(q.read(), { state: 'normal', pingMs: null });
});

test('the shop shows live ping without extra requests or disabling actions on a slow link', async t => {
  const h = uiHarness(t);
  const { snapshot } = shoppingFixture(h);
  await h.run('Create');
  const ping = () => h.panel().headerBadges.find(b => b.label === 'Ping').value;
  assert.equal(ping(), '—');
  let latency = 340, busy = false, calls = 0, unavailable = false;
  h.sdk.net.request = async () => {
    calls++;
    h.elapse(latency);
    if (unavailable) return { ok: false, status: 503, text: '' };
    return { ok: true, status: 200, text: JSON.stringify({ ok: true, data: snapshot, timing: { busy } }) };
  };
  await h.advance(1200);
  assert.equal(ping(), '340 ms');
  await h.advance(1200);
  assert.equal(ping(), '340 ms · 高延迟');
  assert.equal(calls, 2);
  assert(!h.panel().footerActions.find(a => a.actionApi === 'JhSubmit').disabled);
  busy = true;
  latency = 83;
  await h.advance(1200);
  assert.equal(ping(), '83 ms · 服务器繁忙');
  await h.run('Confirm');
  assert.equal(ping(), '83 ms · 服务器繁忙');
  await h.run('Cancel');
  unavailable = true;
  await h.advance(1200);
  assert.equal(ping(), '— · 服务异常');
  assert.match(JSON.stringify(h.panel()), /暂时无法连接对局服务器/);
  unavailable = busy = false;
  await h.advance(1200);
  assert.equal(ping(), '83 ms');
  await h.run('Pause');
  assert(!h.panel().headerBadges.some(b => b.label === 'Ping'));
});

test('a delayed sync shows a pending badge without sending duplicate polls', async t => {
  const h = uiHarness(t);
  await h.run('Create');
  let reply, count = 0;
  h.sdk.net.request = () => new Promise(resolve => { count++; reply = resolve; });
  await h.advance(1200);
  await h.advance(1600);
  assert.equal(count, 1);
  assert.equal(h.panel().headerBadges.at(-1).value, '— · 等待响应');
  reply({ ok: true, status: 200, text: JSON.stringify({ ok: true, data: h.make() }) });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.panel().headerBadges.at(-1).value, '1600 ms · 高延迟');
});

test('battle HUD uses the latest sync ping, excluding the replay download', async t => {
  const h = uiHarness(t);
  const { snapshot, b } = shoppingFixture(h);
  snapshot.phase = 'result';
  b.result = { replayId: 'duel', replayAt: 0, outcome: 'victory', base: 6, interest: 1, bonus: 1, rewardGold: 8 };
  snapshot.serverTime = 3000;
  snapshot.room.id = 'lobby';
  h.sdk.state.setFlag = () => {};
  h.sdk.state.getFlag = () => 'duel';
  h.sdk.ui.closePanel = () => {};
  let hud;
  h.sdk.ui.runEvent = async () => {
    hud = h.hooks.get('ui.getBattleHudExtra')();
    return true;
  };
  await h.run('Create');
  h.sdk.net.request = async ({ url }) => {
    const replay = url.endsWith('/battle/replay');
    h.elapse(replay ? 2400 : 68);
    const data = replay ? { roomId: snapshot.room.id, round: 2, replayId: 'duel',
      playback: { outcome: 'victory', frames: [{}] } } : snapshot;
    return { ok: true, status: 200, text: JSON.stringify({ ok: true, data }) };
  };
  await h.advance(1200);
  assert.equal(hud.badges.find(x => x.label === 'Ping').value, '68 ms');
  assert.equal(h.panel().headerBadges.find(x => x.label === 'Ping').value, '68 ms');
});

test('an offline panel stays locked after local actions, then recovers on a successful poll', async t => {
  const h = uiHarness(t);
  const { snapshot, gear } = shoppingFixture(h);
  await h.run('Create');
  let offline = false, requests = 0;
  h.sdk.net.request = async () => {
    requests++;
    return offline ? { ok: false, status: 0, text: '', error: 'network' }
      : { ok: true, text: JSON.stringify({ ok: true, data: snapshot }) };
  };
  await h.advance(1200);
  await h.run('Target', 2, gear.id);
  assert.match(h.panel().title, /分配/);
  offline = true;
  await h.advance(1200);
  await h.run('BackToShop');
  await h.run('Confirm');
  assert.match(JSON.stringify(h.panel()), /正在自动重连/);
  assert(h.panel().footerActions.find(a => a.actionApi === 'JhForfeit').disabled);
  await h.run('Cancel');
  assert(h.panel().footerActions.find(a => a.actionApi === 'JhSubmit').disabled);
  assert.equal(requests, 2);
  offline = false;
  await h.advance(1100);
  assert.equal(requests, 3);
  assert(!h.panel().footerActions.find(a => a.actionApi === 'JhSubmit').disabled);
  assert.doesNotMatch(JSON.stringify(h.panel()), /重连/);
});

test('a racing forfeit transitions to the final standings without a stale connection warning', async t => {
  const h = uiHarness(t);
  const { snapshot, b, ids } = shoppingFixture(h);
  await h.run('Create');
  h.sdk.net.request = async ({ url }) => url.endsWith('/battle/buy')
    ? { ok: false, status: 409, text: '{"error":"not-active"}' }
    : { ok: true, text: JSON.stringify({ ok: true, data: snapshot }) };
  await h.advance(1200);
  await h.run('Buy', 2, ids[1]);
  assert.match(JSON.stringify(h.panel()), /同步战况/);
  assert.doesNotMatch(JSON.stringify(h.panel()), /检查连接|检查网络|请确认 Steam 在线|JhRetry/);
  snapshot.phase = 'finished';
  b.winnerId = snapshot.playerId;
  b.reason = 'forfeit';
  snapshot.revision++;
  await h.advance(900);
  assert.match(h.panel().title, /棋局终了/);
  assert.doesNotMatch(JSON.stringify(h.panel()), /同步战况|检查连接|检查网络|JhRetry/);
});

test('busy room entry cannot be closed and a successful heartbeat keeps action rejections readable', async t => {
  const h = uiHarness(t);
  await h.run('OpenLobby');
  const enter = h.run('Create');
  assert.equal(h.panel().closable, false);
  h.run('Close');
  await enter;
  assert(h.panel().footerActions.some(a => a.actionApi === 'JhReady'));
  const send = h.sdk.net.request;
  h.sdk.net.request = req => req.url.endsWith('/ready')
    ? { ok: false, status: 409, text: '{"error":"players-not-ready"}' } : send(req);
  await h.run('Ready', false);
  await h.advance(1100);
  assert.match(JSON.stringify(h.panel()), /等待至少两人/);
  assert.doesNotMatch(JSON.stringify(h.panel()), /请检查连接|JhRetry/);
  await h.advance(6600);
  assert.doesNotMatch(JSON.stringify(h.panel()), /等待至少两人/);
  await h.run('Pause');
  assert(h.panel().widgets.some(w => w.action?.actionApi === 'JhResume'));
});

test('pausing clears seat-only messages and leaves the disconnected lobby free to refresh', async t => {
  const h = uiHarness(t);
  await h.run('Create');
  const request = h.sdk.net.request;
  h.sdk.net.request = async () => ({ ok: false, status: 409, text: '{"error":"players-not-ready"}' });
  await h.run('Ready', false);
  assert.match(JSON.stringify(h.panel()), /等待至少两人/);
  await h.run('Pause');
  assert.doesNotMatch(JSON.stringify(h.panel()), /等待至少两人/);
  h.sdk.net.request = request;
  await h.run('Resume');
  h.sdk.net.request = async () => ({ ok: false, status: 0, text: '', error: 'network' });
  await h.advance(1200);
  await h.advance(1500);
  const room = h.panel();
  assert(room.footerActions.find(a => a.actionApi === 'JhLeave').disabled);
  assert(!room.footerActions.find(a => a.actionApi === 'JhPause').disabled);
  const count = () => h.calls.filter(c => c.path === 'rooms' && c.method === 'GET').length;
  const before = count();
  await h.run('Pause');
  assert.doesNotMatch(JSON.stringify(h.panel()), /检查连接|JhRetry/);
  await h.advance(500);
  assert.equal(count(), before + 1);
});

test('a lost session clears pending equipment and forfeit choices before returning to the same shop', async t => {
  const h = uiHarness(t);
  const { snapshot, gear } = shoppingFixture(h);
  await h.run('Create');
  const sync = async () => ({ ok: true, text: JSON.stringify({ ok: true, data: snapshot }) });
  h.sdk.net.request = sync;
  await h.advance(1200);
  await h.run('Target', 2, gear.id);
  assert.match(h.panel().title, /分配/);
  await h.run('Confirm');
  assert.match(h.panel().title, /确定认输/);
  h.sdk.net.request = async () => ({ ok: false, status: 401, text: '{"error":"session-invalid"}' });
  await h.advance(1200);
  assert.match(JSON.stringify(h.panel()), /席位已失效/);
  assert(h.panel().widgets.some(w => w.action?.actionApi === 'JhResume'));
  assert.doesNotMatch(JSON.stringify(h.panel()), /JhForfeit|JhForget|JhRetry/);
  h.sdk.net.request = sync;
  await h.run('Resume');
  assert.match(h.panel().title, /江湖商店/);
  assert.doesNotMatch(JSON.stringify(h.panel()), /席位已失效|JhBackToShop|JhForfeit/);
});

test('reauthentication retries a failed replay instead of carrying its last attempt into the recovered seat', async t => {
  const h = uiHarness(t);
  const { snapshot, b } = shoppingFixture(h);
  snapshot.phase = 'result';
  b.result = { replayId: 'duel', outcome: 'victory', base: 6, interest: 1, bonus: 1, rewardGold: 8 };
  await h.run('Create');
  let attempts = 0, expired = false;
  h.sdk.net.request = async ({ url }) => {
    if (url.endsWith('/battle/replay')) {
      attempts++;
      return { ok: false, status: 0, error: 'network', text: '' };
    }
    return expired ? { ok: false, status: 401, text: '{"error":"session-invalid"}' }
      : { ok: true, text: JSON.stringify({ ok: true, data: snapshot }) };
  };
  await h.advance(1200);
  assert.equal(attempts, 1);
  assert.match(JSON.stringify(h.panel()), /战斗画面未能载入/);
  expired = true;
  await h.advance(1200);
  assert.match(JSON.stringify(h.panel()), /席位已失效/);
  assert.doesNotMatch(JSON.stringify(h.panel()), /JhReplayAgain|战斗画面未能载入/);
  expired = false;
  await h.run('Resume');
  await h.advance(500);
  assert.equal(attempts, 2);
  assert(h.panel().footerActions.some(a => a.actionApi === 'JhReplayAgain'));
});

test('offline spectators can pause but only finished matches may be discarded offline', () => {
  const { snapshot, view, b } = shoppingFixture(harness());
  b.players[0].alive = false;
  const offline = view({ failures: 2 });
  assert(offline.footerActions.find(a => a.actionApi === 'JhLeave').disabled);
  assert(!offline.footerActions.find(a => a.actionApi === 'JhPause').disabled);
  assert(view({ busy: true }).footerActions.find(a => a.actionApi === 'JhLeave').disabled);
  snapshot.phase = 'finished';
  assert(!view({ failures: 2 }).footerActions.find(a => a.actionApi === 'JhLeave').disabled);
});

test('offline resume backs off across retries and a user can close the disconnected lobby', async t => {
  const h = uiHarness(t);
  await h.run('Create');
  await h.run('Pause');
  let attempts = 0;
  h.sdk.net.steam.request = async () => { attempts++; throw Error('steam-offline'); };
  await h.run('Resume');
  await h.advance(900);
  assert.equal(attempts, 1);
  await h.advance(200);
  assert.equal(attempts, 2);
  await h.advance(1200);
  assert.equal(attempts, 2);
  assert.equal(h.panel().closable, true);
  h.run('Close');
  await h.advance(9000);
  assert.equal(attempts, 2);
});

test('detaching during native entry frees the lobby without requesting a server ticket', async () => {
  const h = harness(), mp = h.session();
  const invoke = h.sdk.net.steam.request;
  h.sdk.net.steam.request = async (...args) => {
    const result = await invoke(...args);
    if (args[0] === 'rooms') mp.detach();
    return result;
  };
  await assert.rejects(mp.createRoom('test'), /stale-request/);
  assert.equal(h.calls.filter(c => c.path === 'authenticate').length, 0);
  assert.equal(h.calls.filter(c => c.path === 'rooms/lobby/leave').length, 1);
  assert.equal(mp.saved(), undefined);
});

test('a canceled join cannot leave the same native lobby during a new admission', async () => {
  const h = harness(), mp = h.session();
  const invoke = h.sdk.net.steam.request;
  let finishFirst, finishSecond;
  h.sdk.net.steam.request = async (...args) => {
    const reply = await invoke(...args);
    if (args[0] === 'authenticate') await new Promise(resolve => {
      if (!finishFirst) finishFirst = resolve;
      else finishSecond = resolve;
    });
    return reply;
  };
  const first = mp.joinRoom('lobby');
  await new Promise(resolve => setImmediate(resolve));
  mp.detach();
  const second = mp.joinRoom('lobby');
  await new Promise(resolve => setImmediate(resolve));
  finishFirst();
  await assert.rejects(first, /stale-request/);
  assert.equal(h.calls.some(c => c.path.endsWith('/leave')), false);
  finishSecond();
  assert.equal((await second).room.id, 'lobby');
  assert.equal(mp.saved().roomId, 'lobby');
});

for (const next of ['resume', 'identity-failure', 'canceled', 'join-failure', 'joined']) {
  test('pending Steam proof cleanup survives a replacement: ' + next, async () => {
    const h = harness(), mp = h.session();
    const invoke = h.sdk.net.steam.request;
    let finishFirst, once = false;
    h.sdk.net.steam.request = async (...args) => {
      if (finishFirst && !once && args[0] === 'identity') {
        once = true;
        if (next === 'canceled') mp.detach();
        if (next === 'identity-failure') throw Error('steam-offline');
      }
      if (finishFirst && next === 'join-failure' && args[0].endsWith('/join')) throw Error('join-failed');
      const reply = await invoke(...args);
      if (!finishFirst && args[0] === 'authenticate') await new Promise(resolve => { finishFirst = resolve; });
      return reply;
    };
    const first = mp.joinRoom('lobby');
    await new Promise(resolve => setImmediate(resolve));
    mp.detach();
    const replacement = next === 'resume' ? mp.resume() : mp.joinRoom('lobby');
    if (next === 'joined') await replacement;
    else await assert.rejects(replacement, /seat-not-found|stale-request|steam-offline|join-failed/);
    finishFirst();
    await assert.rejects(first, /stale-request/);
    assert.equal(h.calls.filter(c => c.path.endsWith('/leave')).length, next === 'joined' ? 0 : 1);
    assert.equal((await invoke('identity')).lobbyId, next === 'joined' ? 'lobby' : undefined);
  });
}

// A canceled join can surface after the *next* native /join, not just after
// authenticate(). The new admission must own cleanup even when it fails.
for (const outcome of ['success', 'failed-proof', 'failed-join']) {
  test('a delayed native join hands its lobby to a later admission: ' + outcome, async () => {
    const h = harness(), mp = h.session();
    const invoke = h.sdk.net.steam.request;
    let deliver, finish, joins = 0;
    h.sdk.net.steam.request = async (...args) => {
      if (args[0].endsWith('/join')) {
        if (++joins === 1) {
          const initial = await invoke(...args);
          await new Promise(resolve => { deliver = resolve; });
          return initial;
        }
        if (outcome === 'failed-join') {
          await new Promise(resolve => { finish = resolve; });
          throw Error('join-failed');
        }
      }
      if (args[0] === 'authenticate') {
        await new Promise(resolve => { finish = resolve; });
        if (outcome === 'failed-proof') throw Error('steam-auth-failed');
      }
      return invoke(...args);
    };
    const old = mp.joinRoom('lobby');
    await new Promise(resolve => setImmediate(resolve));
    mp.detach();
    const newer = mp.joinRoom('lobby');
    await new Promise(resolve => setImmediate(resolve));
    deliver();
    await assert.rejects(old, /stale-request/);
    assert.equal((await invoke('identity')).lobbyId, 'lobby');
    finish();
    if (outcome === 'success') assert.equal((await newer).room.id, 'lobby');
    else await assert.rejects(newer, /join-failed|steam-auth-failed/);
    assert.equal(h.calls.filter(c => c.path.endsWith('/leave')).length, outcome === 'success' ? 0 : 1);
  });
}

test('an old proof cannot evict a new admission after an intervening create attempt', async () => {
  const h = harness(), mp = h.session();
  const invoke = h.sdk.net.steam.request;
  const proofs = [];
  h.sdk.net.steam.request = async (...args) => {
    if (args[0] === 'rooms' && args[1] === 'POST') throw Error('steam-offline');
    if (args[0] === 'authenticate') await new Promise(resolve => proofs.push(resolve));
    return invoke(...args);
  };
  const first = mp.joinRoom('lobby');
  await new Promise(resolve => setImmediate(resolve));
  mp.detach();
  await assert.rejects(mp.createRoom('test'), /steam-offline/);
  const latest = mp.joinRoom('lobby');
  await new Promise(resolve => setImmediate(resolve));
  proofs[0]();
  await assert.rejects(first, /stale-request/);
  assert.equal((await invoke('identity')).lobbyId, 'lobby');
  proofs[1]();
  await latest;
  assert.equal((await invoke('identity')).lobbyId, 'lobby');
});

test('a failed native admission cannot inherit cleanup from an older join after entering catch', async () => {
  const h = harness(), mp = h.session();
  const invoke = h.sdk.net.steam.request;
  // Deliver both SDK callbacks in the same batch, newest failure first.
  let releaseOlder, rejectNewer;
  h.sdk.net.steam.request = (path, method, body) => {
    if (!path.endsWith('/join')) return invoke(path, method, body);
    if (!releaseOlder) return new Promise(resolve => {
      releaseOlder = () => { h.moveTo('lobby'); resolve(h.make()); };
    });
    return new Promise((_, reject) => { rejectNewer = reject; });
  };
  const first = mp.joinRoom('lobby');
  await new Promise(resolve => setImmediate(resolve));
  mp.detach();
  const second = mp.joinRoom('lobby');
  await new Promise(resolve => setImmediate(resolve));
  rejectNewer(Error('join-failed'));
  releaseOlder();
  await Promise.all([assert.rejects(second, /join-failed/), assert.rejects(first, /stale-request/)]);
  assert.equal((await invoke('identity')).lobbyId, undefined);
  assert.equal(h.calls.filter(c => c.path.endsWith('/leave')).length, 1);
});

test('another join of the same lobby while leaving needs a fresh Steam identity check', async () => {
  const h = harness(), mp = h.session();
  await mp.createRoom('test');
  h.loseLobby();
  const invoke = h.sdk.net.steam.request;
  let deliverJoin, deliverIdentity, delayOnce = false;
  h.sdk.net.steam.request = async (...args) => {
    if (args[0].endsWith('/join')) await new Promise(resolve => { deliverJoin = resolve; });
    const result = await invoke(...args);
    if (args[0] === 'identity' && delayOnce) {
      delayOnce = false;
      await new Promise(resolve => { deliverIdentity = resolve; });
    }
    return result;
  };
  const recovering = mp.sync();
  await new Promise(resolve => setImmediate(resolve));
  delayOnce = true;
  const leaving = mp.leaveRoom();
  await new Promise(resolve => setImmediate(resolve));
  deliverJoin();
  await new Promise(resolve => setImmediate(resolve));
  deliverIdentity();
  await Promise.all([leaving, assert.rejects(recovering, /stale-request/)]);
  assert.equal((await invoke('identity')).lobbyId, undefined);
  assert.deepEqual(h.calls.filter(c => c.path.endsWith('/leave')).map(c => c.path),
    ['https://fixture.invalid/rooms/lobby/leave', 'rooms/lobby/leave']);
  assert.equal(h.store.size, 0);
});

test('a real abandoned native lobby supersedes a stale pending leave marker', async () => {
  const h = harness(), mp = h.session();
  const account = h.make().playerId;
  h.store.set('test.pendingLeave.steam.' + account, 'older');
  h.moveTo('abandoned');
  await mp.createRoom('next');
  const writes = h.calls.filter(c => c.method === 'POST').map(c => c.path);
  assert.deepEqual(writes, ['rooms/abandoned/leave', 'rooms', 'authenticate']);
  assert.equal(h.store.has('test.pendingLeave.steam.' + account), false);
});

test('leaving twice while an earlier identity check runs drains both cleanup markers', async () => {
  const h = harness(), mp = h.session();
  const name = 'test.pendingLeave.steam.' + h.make().playerId;
  const saved = 'test.resume.steam.' + h.make().playerId;
  await mp.createRoom('test');
  const invoke = h.sdk.net.steam.request;
  let unblock;
  h.sdk.net.steam.request = async (...args) => {
    if (args[0] === 'identity' && !unblock) await new Promise(resolve => { unblock = resolve; });
    return invoke(...args);
  };
  const first = mp.discard();
  h.moveTo('second');
  h.store.set(saved, { roomId: 'second', playerId: h.make().playerId });
  const second = mp.discard();
  unblock();
  await Promise.all([first, second]);
  assert.equal(h.store.has(name), false);
  assert.equal((await invoke('identity')).lobbyId, undefined);
  assert.deepEqual(h.calls.filter(c => c.path.endsWith('/leave')).map(c => c.path), ['rooms/second/leave']);
});

for (const transition of ['leave', 'switch', 'pause']) {
  test('late Steam lobby recovery follows the current seat after ' + transition, async () => {
    const h = harness(), mp = h.session();
    await mp.createRoom('test');
    h.loseLobby();
    const invoke = h.sdk.net.steam.request;
    let deliver;
    h.sdk.net.steam.request = async (...args) => {
      if (args[0].endsWith('/join')) await new Promise(resolve => { deliver = resolve; });
      return invoke(...args);
    };
    const pending = mp.sync();
    await new Promise(resolve => setImmediate(resolve));
    if (transition === 'leave') await mp.leaveRoom();
    else if (transition === 'switch') h.switchUser();
    else mp.detach();
    deliver();
    await assert.rejects(pending, /wrong-session|stale-request/);
    assert.equal((await invoke('identity')).lobbyId, transition === 'pause' ? 'lobby' : undefined);
  });
}

test('a user switch during native entry releases only the new account’s unclaimed lobby', async () => {
  const h = harness(), mp = h.session();
  const invoke = h.sdk.net.steam.request;
  h.sdk.net.steam.request = async (...args) => {
    if (args[0] === 'rooms' && args[1] === 'POST') h.switchUser();
    return invoke(...args);
  };
  await assert.rejects(mp.createRoom('test'), /wrong-session/);
  assert.equal(h.calls.filter(c => c.path === 'authenticate').length, 0);
  assert.equal(h.calls.filter(c => c.path === 'rooms/lobby/leave').length, 1);
  assert.equal(h.store.size, 0);
});

test('native cleanup finishes before re-entry even with a delayed identity check', async () => {
  const h = harness(), mp = h.session();
  await mp.createRoom('test');
  const original = h.sdk.net.steam.request;
  let unblock;
  h.sdk.net.steam.request = async (...args) => {
    if (args[0] === 'identity' && !unblock) await new Promise(resolve => { unblock = resolve; });
    return original(...args);
  };
  const cleanup = mp.discard();
  const enter = mp.createRoom(alias => alias + ' match');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.filter(c => c.path === 'rooms').length, 1);
  unblock();
  await Promise.all([cleanup, enter]);
  const requests = h.calls.filter(c => c.method === 'POST');
  assert.deepEqual(requests.map(c => c.path), ['rooms', 'authenticate', 'rooms/lobby/leave', 'rooms', 'authenticate']);
  assert.equal(requests[3].body.name, 'seat match');
  assert.equal(mp.saved().roomId, 'lobby');
});

test('a failed native leave is retried after reload without touching a different Steam account', async () => {
  for (const switchUser of [false, true]) {
    const h = harness(), mp = h.session();
    await mp.createRoom('test');
    const original = h.sdk.net.steam.request;
    let failed = 0;
    h.sdk.net.steam.request = async (...args) => {
      if (args[0].endsWith('/leave') && failed++ === 0) throw Error('steam-offline');
      return original(...args);
    };
    await mp.leaveRoom();
    assert.equal(mp.snapshot(), null);
    assert.equal(mp.saved(), undefined);
    if (switchUser) h.switchUser();
    await h.session().createRoom('next');
    assert.equal(h.calls.filter(c => c.path === 'rooms/lobby/leave').length, switchUser ? 0 : 1);
  }
});

test('a finished seat can exit offline, active players keep their resumable seat', async () => {
  for (const phase of ['room', 'prep', 'finished']) {
    const h = harness(), mp = h.session();
    await mp.createRoom('test');
    h.sdk.net.request = async () => ({ ok: true, text: JSON.stringify({ ok: true, data: {
      ...h.make(), phase, battle: phase === 'room' ? null : { round: 1 },
    } }) });
    await mp.post('sync');
    h.sdk.net.request = async () => { throw Error('network'); };
    if (phase === 'finished') {
      await mp.leaveRoom();
      assert.equal(mp.saved(), undefined);
      assert.equal(mp.snapshot(), null);
    } else {
      await assert.rejects(mp.leaveRoom(), /network/);
      assert.equal(mp.saved().roomId, 'lobby');
      mp.detach();
      assert.equal(mp.saved().roomId, 'lobby');
    }
  }
});

test('an initial lobby error never claims a running battle and offline waiting players can detach', () => {
  const h = harness();
  const ui = { busy: true, failures: 1, error: 'steam-offline', rooms: [] };
  const mp = { connection, source: 'steam', serverTime: () => 0, saved: () => undefined, snapshot: () => null };
  const lobby = panel(h.sdk, mp, ui);
  assert.equal(lobby.closable, false);
  assert.doesNotMatch(JSON.stringify(lobby), /推进对局/);
  const room = panel(h.sdk, { ...mp, snapshot: h.make }, { ...ui, busy: false });
  assert(room.footerActions.some(a => a.actionApi === 'JhPause' && !a.disabled));
});

test('local clock corrections cannot skip an authoritative replay or freeze the countdown', async () => {
  const h = harness(), mp = h.session();
  await mp.createRoom('test');
  const start = mp.serverTime();
  const now = Date.now;
  try {
    Date.now = () => now() + 3600000;
    assert(mp.serverTime() - start < 500);
    Date.now = () => now() - 3600000;
    assert(mp.serverTime() >= start);
  } finally { Date.now = now; }
});

test('a delayed response cannot revive a detached, replaced, or disposed session', async () => {
  for (const stop of ['detach', 'forget', 'signedOut']) {
    const h = harness(), mp = h.session();
    await mp.createRoom('test');
    h.start();
    let send;
    h.sdk.net.request = () => new Promise((resolve) => { send = resolve; });
    const pending = mp.post('sync');
    if (stop === 'signedOut') h.signedOut();
    else mp[stop]();
    send({ ok: true, text: JSON.stringify({ ok: true, data: h.make() }) });
    await assert.rejects(pending, /stale-request/);
    assert.notEqual(mp.snapshot()?.phase, 'prep');
    assert.equal(!!mp.saved(), stop !== 'forget');
  }
});
test('a same-revision out-of-order heartbeat never moves the countdown backwards', async () => {
  const h = harness(), mp = h.session();
  await mp.createRoom('test');
  const pending = [];
  h.sdk.net.request = () => new Promise((resolve) => pending.push((time) => resolve({
    ok: true, text: JSON.stringify({ ok: true, data: { ...h.make(), serverTime: time } }),
  })));
  const a = mp.post('sync'), b = mp.post('sync');
  pending[1](4200);
  await b;
  pending[0](1100);
  await a;
  assert.equal(mp.snapshot().serverTime, 4200);
  await mp.discard();
  assert.equal(mp.saved(), undefined);
  assert.equal(mp.snapshot(), null);
});
for (const interruption of ['before-send', 'lost-reply', 'round-advanced', 'detached', 'rejected', 'both-attempts-lost']) {
  test('reconcile a versioned action before retrying: ' + interruption, async () => {
    const h = harness(), mp = h.session();
    await mp.createRoom('test');
    h.start();
    await mp.sync();
    const sent = [];
    let committed = 0;
    h.sdk.net.request = async ({ url, body }) => {
      const action = url.split('/').at(-1);
      sent.push(action);
      if (action === 'buy') {
        assert.equal(body.offerId, '109');
        if (interruption === 'rejected') return { ok: false, status: 409, text: '{"ok":false,"error":"insufficient-gold"}' };
        if (interruption === 'detached') mp.detach();
        if (interruption === 'lost-reply' || sent.length > 1) committed++;
        if (sent.length === 1 || interruption === 'both-attempts-lost') {
          return { ok: false, status: 0, text: '', error: interruption === 'lost-reply' ? 'timeout' : 'network' };
        }
      }
      const data = h.make();
      data.battle = { round: interruption === 'round-advanced' ? 3 : 2, bought: committed ? ['109'] : [] };
      return { ok: true, text: JSON.stringify({ ok: true, data }) };
    };
    const response = mp.confirmPost('battle/buy', { round: 2, offerId: '109', target: 'guo_jing' },
      s => s.battle.round === 2 && !s.battle.bought.includes('109'));
    if (interruption === 'detached' || interruption === 'rejected') {
      await assert.rejects(response, interruption === 'detached' ? /stale-request/ : /insufficient-gold/);
      assert.deepEqual(sent, ['buy']);
    } else if (interruption === 'both-attempts-lost') {
      await assert.rejects(response, /network/);
      assert.deepEqual(sent, ['buy', 'sync', 'buy']);
    } else {
      const latest = await response;
      assert.equal(latest.battle.bought.length, interruption === 'round-advanced' ? 0 : 1);
      assert.deepEqual(sent, interruption === 'before-send' ? ['buy', 'sync', 'buy'] : ['buy', 'sync']);
    }
    assert(committed <= 1);
  });
}
