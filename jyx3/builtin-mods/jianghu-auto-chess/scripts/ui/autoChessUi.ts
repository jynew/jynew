// @mod-owned
import type { BattlePlayback, Jyx3Sdk } from 'jyx3';
import { createMultiplayerSession, elapsedClock } from '../shared/multiplayerSession';
import { fetchPlayback, me, opponent, playbackTiming, remaining, type Battle, type Snapshot } from '../shared/authoritativeBattle';
import { PANEL, matchCurtain, panel, pingBadge, type PanelState } from './panels';

const errors: Record<string, string> = {
  'session-invalid': '席位已失效或已在另一设备接管，请从大厅重新进入。',
  'seat-not-found': '已不在本局名单中，请重新入席。',
  'room-not-found': '房间已解散或战报已过期。',
  'room-started': '对局已经开始，请选择其他房间。',
  'room-full': '房间已满，请选择其他房间。',
  'steam-required': '请使用 Steam 客户端进入。',
  'host-only': '房主已变更，只有当前房主可以开始对局。',
  'players-not-ready': '请等待至少两人准备并同步名单。',
  'wrong-session': '当前账号或房间已变化，请重新确认身份。',
  'membership-pending': '房主尚未同步成员名单，请稍后重新加入。',
  'owner-changed': '房主已更换，请刷新后重新加入。',
  'service-unavailable': '暂时无法连接对局服务器。',
  'origin-not-allowed': '当前网站未获对局服务器授权，请使用官方网页版或 Steam 版联机。',
  'server-full': '服务器房间已满，请稍后重试。',
  'steam-room-closed': '房间已经关闭，请刷新列表。',
  'steam-ticket-rejected': 'Steam 身份验证失败，请确认当前登录状态。',
  'steam-auth-unavailable': 'Steam 验证暂不可用，请稍后重试。',
  'steam-offline': 'Steam 已断开，请在客户端恢复登录后重试。',
  'rate-limited': '操作频繁，请稍候。',
  'not-active': '已进入下一阶段，正在同步战况。',
  'result-not-ready': '已进入下一阶段，正在同步战况。',
  'round-mismatch': '已进入下一阶段，正在同步战况。',
  'formation-locked': '本轮已经锁定，请等待结算。',
  'invalid-pick': '首发已变更，请重新选择。',
  'pick-first': '请先选择一名首发侠客。',
  'unknown-offer': '本轮没有这件商品。',
  'wrong-market': '本轮尚未开放这项操作。',
  'insufficient-gold': '银两不足。',
  'invalid-upgrade': '商店等级已变化。',
  'max-stars': '这名侠客已满星。',
  'team-full': '上阵已满，请升级商店或选择要替换的侠客。',
  'unknown-target': '请重新选择队中侠客。',
  'already-equipped': '已装备这件神兵。',
  'manual-mastered': '这本秘籍已满级。',
  'host-not-registered': '房主正在登记席位，请稍后重试。',
  'steam-not-in-lobby': '正在找回原 Steam 房间。',
  'steam-join-failed': 'Steam 房间暂时无法加入，请刷新列表。',
  'steam-already-in-lobby': '请先离开上一个 Steam 房间。',
  'steam-unavailable': '无法连接 Steam，请检查客户端是否已登录。',
  'steam-auth-failed': 'Steam 身份验证未完成，请重新连接。',
  'version-mismatch': '请更新到与房间相同的 MOD 版本。',
  'forfeit-confirmation-required': '对局已经开始，离席前需先确认。',
  'already-seated': '请先回到上次的棋局。',
};
const code = (e: unknown) => String((e as Error)?.message || e || '').replace(/^Error: /, '');
const terminal = (e: string) => ['session-invalid', 'seat-not-found', 'room-not-found', 'wrong-session'].includes(e);

export function registerAutoChessUi(sdk: Jyx3Sdk): void {
  const t = sdk.i18n.t;
  const ui: PanelState = { rooms: [], busy: false, error: '', failures: 0, alias: '', confirm: false, notice: '', retryReplay: false };
  const localName = () => {
    let name = sdk.storage.get<string>('jh.webName');
    if (!name) {
      name = t(['青衣', '白虹', '长风', '听雨', '逐月', '飞雪'][Math.floor(Math.random() * 6)]) +
        '·' + String(Math.floor(1000 + Math.random() * 9000));
      sdk.storage.set('jh.webName', name);
    }
    return name;
  };
  const alias = (id?: string) => id ? t('少侠·{id}', { id: id.slice(-4) }) : localName();
  const mp = createMultiplayerSession<Battle>({
    sdk, namespace: 'jh.v3', mode: '江湖棋局', protocol: 'jianghu-auto-chess/v3',
    baseUrl: 'https://kysol.xiastart.com/api/jyx3-auto-chess/v3', displayName: alias,
  });
  let operation = 0, keepErrorUntil = 0;
  let active = false, running = false, launching = false, syncing = false;
  let lastList = 0, nextSync = 0, lockAttempt = 0;
  let loadingSaved = false, lastPlayed = '', lastPhase = '';
  let playing: { title: string; round: number; replayId: string; playback: BattlePlayback; rival: string; room: string } | null = null;
  let presenting = false;
  function playbackKey(s: Snapshot | null) {
    const b = s?.battle;
    const replay = b?.result?.replayId;
    if (!s || !b || !replay || b.acknowledged) return '';
    return s.room.id + ':' + (b.result?.replayRound ?? b.round) + '/' + s.playerId + '/' + replay;
  }
  function pendingPlayback(s: Snapshot | null) {
    const key = playbackKey(s);
    if (!key) return '';
    return lastPlayed === key || sdk.storage.get<string>('jh.v3.lastPlayback') === key ? '' : key;
  }
  const current = () => sdk.game.isActive() && active;
  const close = () => { if (sdk.ui.getOpenPanelId() === PANEL) sdk.ui.closePanel(PANEL); };
  function draw() {
    if (!current() || launching || presenting || playing) return;
    if (sdk.ui.getOpenPanelId() === PANEL) sdk.ui.refreshPanel();
    else if (!sdk.ui.getOpenPanelId()) void sdk.ui.openPanel(PANEL, {});
  }
  function ok() {
    ui.failures = 0;
    if (ui.connectionError || elapsedClock() >= keepErrorUntil) ui.error = '';
    ui.connectionError = false;
    nextSync = elapsedClock() + 1050;
  }
  function resetRoomView() {
    loadingSaved = false;
    ui.confirm = false;
    ui.targetOffer = undefined;
    ui.notice = '';
    if (ui.retryReplay) lastPlayed = '';
    ui.retryReplay = false;
    ui.failures = 0;
    nextSync = 0;
    lockAttempt = 0;
    lastPhase = '';
  }
  function failure(e: unknown, polling = false) {
    const key = code(e);
    if (key === 'stale-request' || !current()) return;
    sdk.log('联机请求未完成 ' + key.slice(0, 96));
    // A successful heartbeat should clear transient disconnects immediately, but
    // must leave enough time to read an action rejection or a lost-seat notice.
    ui.connectionError = !errors[key] || ['steam-offline', 'steam-unavailable', 'steam-auth-unavailable', 'service-unavailable'].includes(key);
    keepErrorUntil = ui.connectionError ? 0 : elapsedClock() + 6500;
    if (terminal(key)) {
      lastList = elapsedClock();
      resetRoomView();
      if (mp.source === 'steam') {
        if (key === 'room-not-found' || key === 'seat-not-found') void mp.discard();
        else mp.detach();
      } else mp.forget();
    } else if (polling || ui.connectionError) {
      ++ui.failures;
      nextSync = elapsedClock() + Math.min(8000, 1000 * 2 ** Math.min(3, ui.failures - 1));
    }
    ui.error = errors[key] || (mp.source === 'steam' ?
      '暂时无法连接 Steam 或亚服，请确认 Steam 在线。' : '暂时无法连接亚服，请检查网络。');
  }
  async function list() {
    const version = operation;
    lastList = elapsedClock();
    const name = alias(await mp.identify());
    if (!current() || version !== operation) return;
    const rooms = await mp.listRooms();
    if (!current() || version !== operation) return;
    ui.alias = name;
    ui.rooms = rooms;
  }
  async function resume() {
    loadingSaved = true;
    await mp.resume();
  }
  async function pull() {
    if (!current() || syncing || ui.busy || launching) return;
    syncing = true;
    const version = operation;
    try {
      if (mp.snapshot()) await mp.sync();
      else if (loadingSaved) await resume();
      else await list();
      if (current() && version === operation) {
        loadingSaved = false;
        ok();
      }
    } catch (e) {
      if (version === operation) failure(e, true);
    } finally {
      syncing = false;
    }
  }

  async function present(s: Snapshot, key: string) {
    presenting = true;
    const id = s.battle!.result!.replayId!;
    const round = s.battle!.result!.replayRound ?? s.battle!.round;
    const sameDuel = (latest: Snapshot | null) => latest?.room.id === s.room.id && latest.playerId === s.playerId &&
      latest.battle?.result?.replayId === id && (latest.battle.result.replayRound ?? latest.battle.round) === round;
    try {
      // Panel renders can be triggered by the engine before our next poll, including
      // while the 3D scene is loading. Keep the outcome private until playback ends.
      if (sdk.ui.getOpenPanelId() === PANEL) sdk.ui.refreshPanel();
      const playback = await fetchPlayback(mp, s);
      const { waitMs } = playbackTiming(s.battle!.result!.replayAt ?? s.battle!.resolvedAt, mp.serverTime(), s.phase === 'finished');
      if (waitMs) await sdk.game.delay(waitMs);
      const latest = mp.snapshot();
      if (!current() || !latest?.battle || !sameDuel(latest) || latest.battle.acknowledged) return;
      const archived = latest.phase === 'finished' || !me(latest)?.alive;
      if (!archived && latest.deadline && remaining(mp, latest) <= 10) {
        lastPlayed = key;
        ui.notice = '本轮已临近结束，已同步服务器战果。';
        return;
      }
      playback.speed = 4;
      playback.maxDurationMs = latest.phase === 'finished' ? 60000 : 46000;
      playback.elapsedMs = playbackTiming(latest.battle.result?.replayAt ?? latest.battle.resolvedAt, mp.serverTime(), archived).elapsedMs;
      playing = { title: t('江湖棋局 · 第 {n} 轮', { n: round }), round, replayId: id, playback, room: s.room.id,
        rival: opponent(s)?.displayName || '对手' };
      close();
      sdk.state.setFlag('jh_replay_done', '');
      for (let i = 0; i < 8 && current(); i++) {
        if (await sdk.ui.runEvent('events/round')) break;
        await sdk.game.delay(300);
      }
      if (sdk.state.getFlag('jh_replay_done') !== id) throw new Error('playback-not-completed');
      lastPlayed = key;
      sdk.storage.set('jh.v3.lastPlayback', key);
      ui.retryReplay = false;
    } catch (e) {
      if (current() && sameDuel(mp.snapshot())) {
        sdk.log('未能播放战报 ' + code(e).slice(0, 96));
        lastPlayed = key;
        ui.retryReplay = true;
        ui.notice = '战斗画面未能载入，战果已由服务器确认。';
      }
    } finally {
      playing = null;
      presenting = false;
      if (current()) {
        await pull();
        render();
      }
    }
  }
  function render() {
    if (!current() || ui.busy || presenting || launching) return;
    const s = mp.snapshot();
    const b = s?.battle;
    if (s && b) {
      if (mp.source === 'steam' && elapsedClock() > lockAttempt && s.phase !== 'finished') {
        lockAttempt = elapsedClock() + 5000;
        void mp.lockLobby().catch(() => {});
      }
      if (!sdk.state.getParty().length) {
        launching = true;
        close();
        if (sdk.game.startNewGame({ params: { jhMode: 'autoChess', jhRoomId: s.room.id } })) return;
        launching = false;
        ui.connectionError = false;
        ui.error = '无法载入棋盘，请返回大厅重新连接。';
        mp.detach();
        draw();
        return;
      }
      const phase = s.room.id + '/' + s.phase + '/' + b.roundId;
      if (b.acknowledged && ui.retryReplay) { ui.retryReplay = false; ui.notice = ''; }
      if (phase !== lastPhase) {
        lastPhase = phase;
        if (!ui.connectionError) {
          keepErrorUntil = 0;
          ui.error = '';
        }
        ui.targetOffer = undefined;
        // A spectator's archived duel survives subsequent rounds and the final.
        if (!ui.retryReplay || !lastPlayed || lastPlayed !== playbackKey(s)) {
          ui.retryReplay = false;
          ui.notice = '';
        }
        ui.confirm = false;
      }
      const gold = me(s)?.gold;
      if (gold != null && sdk.state.getSilver() !== gold) sdk.state.setSilver(gold);
      const key = pendingPlayback(s);
      if (key) {
        void present(s, key);
        return;
      }
    }
    draw();
  }
  async function loop() {
    if (running) return;
    running = true;
    try {
      while (current()) {
        await sdk.game.delay(450);
        if (!current()) break;
        const s = mp.snapshot();
        const due = (s && (s.phase !== 'finished' || playing)) || loadingSaved || ui.failures > 0
          ? elapsedClock() >= nextSync : (!s && elapsedClock() - lastList > 6500);
        // Keep the clock and warning badge responsive while a heartbeat is in flight.
        // pull() owns the single-flight guard and the retry deadline.
        if (syncing || ui.busy) {
          if (s?.deadline || mp.connection().state === 'waiting') draw();
        } else if (due) {
          void pull().then(render).catch(e => failure(e, true));
        } else if (s?.deadline) render();
      }
    } catch (e) {
      if (current()) failure(e, true);
    } finally {
      running = false;
      if (current()) void loop();
    }
  }
  async function command(task: () => Promise<unknown>) {
    if (ui.busy || presenting || launching || !sdk.game.isActive()) return;
    ++operation;
    keepErrorUntil = 0;
    active = true;
    ui.busy = true;
    ui.error = '';
    ui.notice = '';
    void loop();
    draw();
    try {
      await task();
      loadingSaved = false;
      ok();
    } catch (e) {
      failure(e, loadingSaved);
      if (!loadingSaved && !ui.connectionError) nextSync = elapsedClock() + 800;
    } finally {
      ui.busy = false;
      render();
    }
  }
  async function lobby() {
    ui.confirm = false;
    loadingSaved = false;
    if (mp.snapshot()) return mp.sync();
    await list();
  }
  async function leave(forfeit = false) {
    await mp.leaveRoom(forfeit);
    resetRoomView();
    lastPlayed = '';
    return lobby();
  }
  function start(resuming: boolean) {
    launching = false;
    void command(async () => {
      if (mp.snapshot()) return mp.sync();
      if (resuming) await resume();
      else await list();
    });
  }
  const register = <T extends unknown[]>(id: string, fn: (...args: T) => Promise<unknown> | void) =>
    sdk.api.register('Jh' + id, (...a: T) => command(async () => fn(...a)), { detail: '江湖棋局 · ' + id, async: true });
  // Local navigation is not a heartbeat. In particular, canceling a forfeit
  // cannot unlock purchases or reset the backoff while the server is unreachable.
  const local = <T extends unknown[]>(id: string, fn: (...args: T) => void) =>
    sdk.api.register('Jh' + id, (...args: T) => {
      if (!current() || ui.busy || presenting || launching) return;
      fn(...args);
      render();
    }, { detail: '江湖棋局 · ' + id });
  sdk.ui.panel(PANEL, () => panel(sdk, mp, ui, presenting || !!pendingPlayback(mp.snapshot())), { id: 'jh_online_panel' });
  sdk.api.register('JhReplay', () => playing, { detail: '读取当前交锋的服务器战报' });
  sdk.api.register('JhClose', () => {
    if (ui.busy || mp.snapshot()) return;
    ++operation;
    active = false;
    loadingSaved = false;
    mp.detach();
  });
  register('OpenLobby', lobby);
  register('Refresh', list);
  register('Retry', () => mp.snapshot() ? mp.sync() : loadingSaved ? resume() : list());
  register('Resume', resume);
  register('Create', () => mp.createRoom((name) => {
    ui.alias = name;
    return t('{name} 的棋局', { name });
  }));
  register('Join', (id: string) => mp.joinRoom(id));
  register('Ready', (ready: boolean) => mp.setReady(ready));
  register('Start', () => mp.startMatch());
  local('Pause', () => {
    // End this seat's polling, but leave the saved seat available to resume.
    ++operation;
    resetRoomView();
    mp.detach();
    ui.error = '';
    ui.connectionError = false;
    keepErrorUntil = 0;
    ui.rooms = [];
    lastList = -Infinity;
  });
  register('Leave', () => leave());
  local('Confirm', () => { ui.confirm = true; });
  local('Cancel', () => { ui.confirm = false; });
  register('Forfeit', () => leave(true));
  local('Discard', () => { ui.confirm = true; });
  register('Forget', async () => { await mp.discard(); return lobby(); });
  const canShop = (s: Snapshot, round: number) => s.phase === 'prep' && s.battle?.round === round &&
    !s.battle.locked && !!me(s)?.alive;
  register('Pick', (round: number, offerId: string, previous: string) =>
    mp.confirmPost('battle/pick', { round, offerId, ...(previous ? { target: previous } : {}) },
      s => canShop(s, round) && (s.battle!.team[0]?.characterId || '') === previous));
  local('Target', (round: number, id: string) => {
    const s = mp.snapshot();
    if (s && canShop(s, round)) ui.targetOffer = id;
  });
  local('BackToShop', () => { ui.targetOffer = undefined; });
  register('Buy', async (round: number, offerId: string, target?: string) => {
    await mp.confirmPost('battle/buy', { round, offerId, ...(target ? { target } : {}) },
      s => canShop(s, round) && !s.battle!.bought.includes(offerId));
    ui.targetOffer = undefined;
  });
  register('Upgrade', (round: number, level: number) =>
    mp.confirmPost('battle/upgrade', { round, level }, s => canShop(s, round) && s.battle!.shopLevel === level - 1));
  register('Submit', (round: number) =>
    mp.confirmPost('battle/submit', { round }, s => canShop(s, round)));
  register('Continue', (round: number) =>
    mp.confirmPost('battle/ack', { round }, (s) => s.phase === 'result' &&
      s.battle?.round === round && !s.battle.acknowledged && !!me(s)?.alive));
  local('ReplayAgain', () => { lastPlayed = ''; ui.retryReplay = false; ui.notice = ''; });

  sdk.hook('ui.getTitleButtons', (ctx, next) => [...next(ctx), {
    id: 'jh_lobby', label: '联机大厅', actionApi: 'JhOpenLobby', hint: '创建房间、加入房间或重回棋局',
  }], { id: 'jh_lobby_title' });
  sdk.hook('game.beforeNewGame', (ctx, next) => ctx.params?.jhMode === 'autoChess'
    ? { skipSetup: true, params: ctx.params } : next(ctx), { id: 'jh_online_setup' });
  sdk.hook('ui.getLoadingScreen', (ctx, next) => ctx.kind === 'scene' || ctx.kind === 'battle'
    ? matchCurtain(mp.snapshot(), ctx.kind === 'battle', t) : next(ctx), { id: 'jh_match_loading' });
  sdk.hook('ui.getMainHudExtra', () => {
    const s = mp.snapshot();
    const mine = s && me(s);
    return {
      difficultyBadge: s?.battle ? t('第 {n} 轮', { n: s.battle.round }) : '江湖棋局',
      statusText: mine ? t('声望 {hp}　银两 {gold}', { hp: mine.hp, gold: mine.gold }) : '联机自走棋',
      quickButtons: [{ id: 'jh_menu', label: '联机大厅', actionApi: 'JhOpenLobby' }],
    };
  }, { id: 'jh_online_hud' });
  sdk.hook('ui.getBattleHudExtra', () => !playing ? {} : ({
    title: '亚服交锋',
    badges: [{ label: '对手', value: playing.rival, color: '#e6bd78' },
      { label: '战报', value: playing.replayId.slice(-6), color: '#8eb7a2' },
      pingBadge(mp.connection(), t)],
  }), { id: 'jh_online_duel' });
  sdk.on('game.onNewGame', (ctx) => start(ctx.params?.jhMode === 'autoChess'));
  sdk.on('game.onLoad', () => start(false));
}
