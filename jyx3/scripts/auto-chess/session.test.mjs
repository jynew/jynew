// Run with pnpm exec tsx --test scripts/auto-chess/session.test.mjs.
// These transport fixtures never contact a real Steam client or service.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interpolate } from '../../src/core/i18n/engine.ts';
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
    start: () => { phase = 'prep'; version++; }, loseLobby: () => { failRead = true; },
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
  s.battle = { round: 2, result: { replayId: 'secret-result-id', opponentId: rival.id, outcome: 'defeat', damage: 18 },
    players: s.players.map(p => ({ ...p, alive: true, wins: 1, losses: 1, hp: 56, gold: 7 })),
    winnerId: rival.id, reason: 'last-standing' };
  const mp = { source: 'steam', snapshot: () => s, serverTime: () => 10 };
  for (const phase of ['result', 'finished']) {
    s.phase = phase;
    const hidden = panel(h.sdk, mp, {}, true);
    assert.match(hidden.title, /交锋在即/);
    assert.match(JSON.stringify(hidden), /远客/);
    assert.doesNotMatch(JSON.stringify(hidden), /战后悟道|胜|负|secret-result-id|服务器已结算|声望|名次|魁首|cardDraft|JhReward/);
    assert.equal(hidden.closable, false);
    assert.match(panel(h.sdk, mp, {}, false).title, phase === 'result' ? /战后悟道/ : /棋局终了/);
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
  const mp = { source: 'steam', snapshot: () => s, serverTime: () => 10 };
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
  const actions = new Map();
  let open = null, getPanel, wake, time = 10000;
  t.mock.method(performance, 'now', () => time);
  Object.assign(h.sdk, {
    log() {}, hook() {}, on() {},
    api: { register: (name, callback) => actions.set(name, callback) },
    ui: {
      panel: (_, callback) => { getPanel = callback; },
      getOpenPanelId: () => open, openPanel: (name) => { open = name; }, refreshPanel() {},
    },
  });
  h.sdk.game.delay = () => new Promise(resolve => { wake = resolve; });
  registerAutoChessUi(h.sdk);
  t.after(() => { h.signedOut(); wake?.(); });
  return { ...h, run: (name, ...args) => actions.get('Jh' + name)(...args), panel: () => getPanel(),
    advance: async (ms) => {
      time += ms;
      wake();
      await new Promise(resolve => setImmediate(resolve));
    } };
}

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
  await h.advance(6600);
  assert.doesNotMatch(JSON.stringify(h.panel()), /等待至少两人/);
  await h.run('Pause');
  assert(h.panel().widgets.some(w => w.action?.actionApi === 'JhResume'));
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
  const mp = { source: 'steam', serverTime: () => 0, saved: () => undefined, snapshot: () => null };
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
