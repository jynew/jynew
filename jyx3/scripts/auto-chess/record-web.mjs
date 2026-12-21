// Local video QA. Uses separate Chrome processes, real UI clicks, two WEB seats and a live v2 server.
// --loss selectively drops traffic. No state injection, synthetic responses, replay mocks or Steam credentials.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

if (!process.argv.includes('--kysol')) throw Error('Use --kysol to opt in to two real Web clients on the Asia service.');
const disconnect = process.argv.includes('--disconnect');
const relaunch = process.argv.includes('--relaunch');
const loss = process.argv.includes('--loss');
const idle = process.argv.includes('--idle-host');
const dropped = new Set();
if (loss && disconnect) throw Error('Use separate runs for --loss and --disconnect');
if (idle && (loss || disconnect || relaunch)) throw Error('Run --idle-host separately');
const out = path.resolve('.cache/jhqa', (idle ? 'idle-' : disconnect ? 'recovery-' : 'match-') + Date.now());
const { chromium } = createRequire(path.resolve('.cache/jhqa/package.json'))('playwright-core');
fs.mkdirSync(out, { recursive: true });
console.log(out);
const size = { width: 1440, height: 920 };
const log = (event, attrs = {}) => {
  const line = JSON.stringify({ time: new Date().toISOString(), event, ...attrs });
  fs.appendFileSync(path.join(out, 'evidence.jsonl'), line + '\n');
  console.log(line);
};
const clients = [];
const both = (fn) => Promise.all(clients.map(fn));
const url = 'http://127.0.0.1:1420/?mute=1';
const service = 'https://kysol.xiastart.com/api/jyx3-auto-chess/';
const start = async (id) => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: [
    '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ] });
  const context = await browser.newContext({ locale: 'zh-CN', viewport: size });
  const p = await context.newPage();
  p.setDefaultTimeout(15000);
  const text = (s) => p.getByText(s, { exact: typeof s === 'string' }).first();
  const click = async (s, index = 0) => {
    await p.getByText(s, { exact: true }).nth(index).click();
    log('click', { id, label: s, index });
  };
  const screen = async (name) => p.screenshot({ path: path.join(out, id + '-' + name + '.png') });
  const client = { browser, context, p, id, click, text, screen, state: null, recording: false, records: new Map() };
  clients.push(client);
  if (loss) await p.route(service + 'rooms/*/battle/*', async route => {
    const request = route.request();
    const action = request.url().split('/').at(-1);
    const intended = id === 'host' ? action === 'train' : action === 'submit' || action === 'ack';
    if (!intended || request.method() !== 'POST' || dropped.has(action)) return route.continue();
    dropped.add(action);
    if (action === 'submit') {
      log('dropped-request', { id, action });
    } else {
      const upstream = await route.fetch({ timeout: 12000, maxRetries: 0, maxRedirects: 0 });
      const value = await upstream.json();
      assert(upstream.ok() && value.ok && value.data?.source === 'web');
      log('dropped-reply', { id, action, round: value.data.battle.round, revision: value.data.revision });
      await upstream.dispose();
    }
    await route.abort('connectionreset');
  });
  p.on('pageerror', (e) => log('page-error', { id, error: e.name }));
  p.on('console', (m) => {
    if (m.text().includes('未能播放战报') || m.text().includes('联机请求未完成')) log('client-warning', { id, message: m.text().slice(0, 85) });
  });
  p.on('response', async (res) => {
    if (!res.url().startsWith(service) || res.request().method() === 'OPTIONS') return;
    const payload = await res.json().catch(() => undefined);
    const action = res.url().split('/').at(-1);
    if (!payload?.ok) {
      log('network-error', { id, action, status: res.status(), reason: payload?.error });
      return;
    }
    const { data } = payload;
    if (action === 'replay') {
      client.records.set(data.round, data);
      log('tactical-replay', { id, round: data.round, replayId: data.replayId, frames: data.playback.frames.length,
        outcome: data.playback.outcome });
    } else if (data?.room && (!client.state || data.revision >= client.state.revision)) {
      const old = client.state;
      client.state = data;
      if (old?.revision !== data.revision || old?.phase !== data.phase) log('snapshot', {
        id, source: data.source, room: data.room.id, phase: data.phase, revision: data.revision,
        seats: data.players.length, round: data.battle?.round, wins: data.battle?.players.find((v) => v.id === data.playerId)?.wins,
        gold: data.battle?.players.find((v) => v.id === data.playerId)?.gold,
      });
    }
  });
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  const card = p.locator('.library-card').filter({ hasText: '江湖棋局' });
  await card.locator('img[src*="autochess-banner"]').evaluate((img) => img.decode());
  await card.getByRole('button', { name: /进入游戏/ }).click();
  log('builtin-launch', { id });
  const lobby = p.getByRole('button', { name: /联机大厅/ });
  await lobby.waitFor({ timeout: 30000 });
  client.lobby = async () => { await lobby.click(); log('lobby', { id }); };
  return client;
};
const until = async (predicate, ms = 19000) => {
  const end = Date.now() + ms;
  while (!predicate() && Date.now() < end) await sleep(120);
  if (!predicate()) throw Error('Missing expected live state');
};
try {
  const [host, guest] = await Promise.all([start('host'), start('guest')]);
  await sleep(1000);
  await both(async (c) => {
    const file = path.join(out, c.id + '.webm');
    await c.p.screencast.start({ path: file, size, quality: 92, fps: 25 });
    c.recording = true;
    log('capture-start', { id: c.id, width: size.width, height: size.height });
  });
  await sleep(1700);
  await host.lobby();
  await host.text('创建房间').waitFor();
  await sleep(1700);
  await host.click('创建房间');
  await host.text('离开房间').waitFor();
  await until(() => host.state?.room?.name);
  assert.equal(host.state.source, 'web');
  assert.equal(host.state.players.length, 1);
  const roomId = host.state.room.id;
  await sleep(1700);
  await guest.lobby();
  const row = guest.p.locator('.cp-list-row').filter({ hasText: host.state.room.name });
  await row.waitFor();
  await sleep(2000);
  await row.getByRole('button', { name: '加入房间' }).click();
  log('join', { id: guest.id, room: roomId });
  await guest.text('准备').waitFor();
  await until(() => guest.state?.room.id === roomId);
  assert.equal(guest.state.source, 'web');
  assert.notEqual(host.state.playerId, guest.state.playerId);
  await sleep(2000);
  await guest.click('准备');
  await until(() => host.state?.canStart);
  await both((c) => c.screen('room'));
  assert.equal(host.state.players.length, 2);
  await sleep(1400);
  if (idle) {
    // No host interaction from room creation to settlement. Heartbeats continue as in
    // an unattended client. Only the guest plays, through ordinary on-screen controls.
    log('waiting-for-start', { idle: 'host', room: roomId });
    await until(() => clients.every(c => c.state?.phase === 'prep'), 55000);
    log('auto-started', { room: roomId });
    for (let round = 1; round <= 3; round++) {
      await both(c => c.text('锁定出战').waitFor({ timeout: 18000 }));
      await until(() => clients.every(c => c.state?.battle?.round === round));
      assert.equal(host.state.battle.boons.defence, round - 1);
      assert.equal(guest.state.battle.boons.attack, round - 1);
      assert.ok(guest.state.players.find(p => p.id === host.state.playerId)?.connected);
      await sleep(1800);
      if (round > 1) await host.text(new RegExp('已连续缺席 ' + (round - 1) + ' 轮')).waitFor();
      await guest.click('修炼 · 2 两', 1);
      await until(() => guest.state.battle.trained.guo_jing === round);
      await sleep(1100);
      await guest.click('锁定出战');
      await until(() => host.state.battle.submittedCount === 1);
      const remaining = host.state.deadline - host.state.serverTime;
      assert.ok(remaining > 0 && remaining <= (round === 1 ? 40000 : 12000));
      log('idle-deadline', { round, remaining, hostConnected: true, defaultRewards: round - 1 });
      await both(c => c.screen('waiting-' + round));
      if (round === 3) break;
      await until(() => clients.every(c => c.records.has(round)), 51000);
      const a = host.records.get(round), b = guest.records.get(round);
      assert.equal(host.state.battle.locked, 'auto');
      assert.equal(guest.state.battle.locked, 'player');
      assert.equal(a.replayId, b.replayId);
      assert.deepEqual(a.playback.frames, b.playback.frames);
      assert.notEqual(a.playback.outcome, b.playback.outcome);
      log('auto-battle', { round, replayId: a.replayId, frames: a.playback.frames.length, sameFrames: true });
      await both(c => c.text('破阵诀').waitFor({ timeout: 63000 }));
      await host.text(/本轮自动出战/).waitFor();
      await sleep(2200);
      await guest.click('破阵诀');
    }
    await both(c => c.text('棋局终了').waitFor({ timeout: 22000 }));
    assert.deepEqual(host.state.battle.players, guest.state.battle.players);
    assert.equal(host.state.battle.winnerId, guest.state.playerId);
    const inactive = guest.state.battle.players.find(p => p.id === host.state.playerId);
    assert.equal(inactive.exit, 'idle');
    assert.equal(inactive.missed, 3);
    await both(async c => {
      assert.equal(c.state.battle.reason, 'idle');
      assert.equal(c.records.size, 2);
      const shown = await c.p.locator('body').innerText();
      assert.ok(shown.includes(roomId) && shown.includes('连续缺席判离') && shown.includes('服务器已结算'));
      await c.screen('final');
    });
    log('idle-finish', { room: roomId, source: 'web', reason: 'idle', missed: inactive.missed,
      winner: 'guest', sameStandings: true, defaultRewards: host.state.battle.boons.defence });
    await sleep(8500);
  } else await host.click('开始对局');
  for (let round = 1; !idle && round <= 8; round++) {
    await both((c) => c.text('锁定出战').waitFor({ timeout: 25000 }));
    await until(() => clients.every((c) => c.state?.battle?.round === round));
    if (loss && round === 2) {
      assert.deepEqual([...dropped].sort(), ['ack', 'submit', 'train']);
      assert.equal(host.state.battle.trained.guo_jing, 2);
      assert.equal(guest.state.battle.boons.defence, 1);
      assert.equal(guest.state.battle.players.find(p => p.id === guest.state.playerId).missed, 0);
      log('loss-recovered', { trainingCount: 2, guestRewardCount: 1, missed: 0 });
    }
    await sleep(round === 1 ? 3100 : 1300);
    if (round === 1) await both((c) => c.screen('prep'));
    if (disconnect && round === 1) {
      await guest.click('修炼 · 2 两', 2);
      await until(() => guest.state.battle.trained.huang_rong === 1);
      await guest.context.setOffline(true);
      log('offline', { id: 'guest' });
      await sleep(17500);
      assert.equal(host.state.players.find((x) => x.id === guest.state.playerId)?.connected, false);
      await host.p.getByText(/人重连中/).first().waitFor({ timeout: 3000 });
      await both((c) => c.screen('offline'));
      await guest.context.setOffline(false);
      await until(() => host.state.players.find((x) => x.id === guest.state.playerId)?.connected, 8500);
      assert.equal(guest.state.battle.trained.huang_rong, 1);
      log('online', { id: 'guest', trainingPreserved: true });
      await host.click('锁定出战');
      await sleep(1700);
      await guest.click('锁定出战');
      await until(() => clients.every((c) => c.records.has(round)));
      assert.deepEqual(host.records.get(round).playback.frames, guest.records.get(round).playback.frames);
      await both((c) => c.text('破阵诀').waitFor({ timeout: 65000 }));
      await sleep(2400);
      await host.click('破阵诀');
      await guest.click('金钟罩');
      await both((c) => c.text('锁定出战').waitFor());
      await sleep(1400);
      await guest.click('暂离');
      await guest.text('重回棋局').waitFor();
      await sleep(2100);
      await guest.click('重回棋局');
      await guest.text('锁定出战').waitFor();
      assert.equal(guest.state.room.id, roomId);
      assert.equal(guest.state.battle.trained.huang_rong, 1);
      assert.equal(guest.state.battle.boons.defence, 1);
      log('restored', { id: 'guest', room: roomId, trainingPreserved: true, rewardPreserved: true });
      await sleep(1600);
      await host.click('认输');
      await sleep(1500);
      await host.click('确定认输');
      await guest.text('棋局终了').waitFor();
      assert.equal(guest.state.battle.reason, 'forfeit');
      assert.equal(guest.state.battle.winnerId, guest.state.playerId);
      log('recovery-finish', { room: roomId, source: 'web', reason: 'forfeit', awardConfirmed: true });
      await sleep(5400);
      break;
    }
    const train = async (c, index) => {
      const before = c.state.battle.players.find((p) => p.id === c.state.playerId).gold;
      if (before < 2) return;
      await c.click('修炼 · 2 两', index);
      await until(() => c.state.battle.players.find((p) => p.id === c.state.playerId).gold === before - 2);
    };
    await train(host, round % 2 ? 1 : 0);
    await sleep(800);
    await train(guest, round % 2 ? 2 : 3);
    if (relaunch && round === 1) {
      const originalId = guest.state.playerId;
      const originalGold = guest.state.battle.players.find((p) => p.id === originalId).gold;
      log('relaunch', { id: guest.id });
      await guest.p.goto('http://127.0.0.1:1420/?mute=1&relaunch=1#/title/jianghu-auto-chess',
        { waitUntil: 'domcontentloaded' });
      await guest.lobby();
      await guest.click('重回棋局');
      await guest.text('锁定出战').waitFor();
      assert.equal(guest.state.playerId, originalId);
      assert.equal(guest.state.room.id, roomId);
      assert.equal(guest.state.battle.trained.huang_rong, 1);
      assert.equal(guest.state.battle.players.find((p) => p.id === originalId).gold, originalGold);
      await guest.screen('relaunch');
      log('rejoined', { id: guest.id, samePlayer: true, sameTraining: true, sameGold: true });
    }
    await sleep(800);
    await train(host, 1);
    await sleep(1000);
    await host.click('锁定出战');
    await sleep(1200);
    // Observe every animation frame at the transition. A store update during reload must
    // not reveal a reward or the final ranking before the battle HUD is mounted.
    const screenAt = {};
    const firstScreens = both(async c => {
      const shown = await c.p.waitForFunction(() => {
        if (/战后悟道|棋局终了|服务器已结算/.test(document.body.innerText)) return 'early-result';
        if (document.querySelector('.battle-top')?.getBoundingClientRect().width) return 'battle';
        return null;
      }, undefined, { polling: 'raf', timeout: 26000 });
      const first = await shown.jsonValue();
      screenAt[c.id] = Date.now();
      await shown.dispose();
      log('first-screen', { id: c.id, round, first });
      return first;
    }).catch(error => [error.name]);
    await guest.click('锁定出战');
    await until(() => clients.every((c) => c.records.has(round)), 18000);
    const a = host.records.get(round), b = guest.records.get(round);
    assert.equal(a.replayId, b.replayId);
    assert.deepEqual(a.playback.frames, b.playback.frames);
    assert.notEqual(a.playback.outcome, b.playback.outcome);
    log('verified-duel', { round, replayId: a.replayId, frames: a.playback.frames.length, sameFrames: true });
    assert.deepEqual(await firstScreens, ['battle', 'battle']);
    log('hud-arrival', { round, skewMs: Math.abs(screenAt.host - screenAt.guest) });
    await sleep(9300);
    await both((c) => c.screen('fight-' + round));
    await both(async (c) => {
      // On a cached scene there need not be a loading overlay. When one is displayed,
      // its labels must still refer to the current round, not the title menu.
      const transition = await c.p.waitForFunction(() => {
        if (document.querySelector('.battle-top')?.getBoundingClientRect().width) return null;
        const veil = document.querySelector('.game-loading-screen[data-loading-phase="visible"]');
        if (veil) return { mode: veil.dataset.loadingMode, theme: veil.dataset.loadingTheme, text: veil.innerText };
        return /战后悟道|棋局终了/.test(document.body.innerText) ? { mode: 'direct' } : null;
      }, undefined, { polling: 'raf', timeout: 65000 });
      const view = await transition.jsonValue();
      await transition.dispose();
      if (view.mode !== 'direct') {
        assert.equal(view.mode, 'custom');
        assert.equal(view.theme, 'minimal');
        assert.ok(view.text.includes('第 ' + round + ' 轮'));
        const peer = c.state.players.find(p => p.id !== c.state.playerId);
        assert.ok(peer && view.text.includes(peer.displayName));
        if (round === 1) await c.screen('return');
      }
      log('round-transition', { id: c.id, round, mode: view.mode });
    });
    await both((c) => c.p.getByText(/^(棋局终了|破阵诀)$/).first().waitFor({ timeout: 65000 }));
    await sleep(2800);
    if (host.state.phase === 'finished') {
      await both((c) => c.text('棋局终了').waitFor());
      assert.equal(guest.state.phase, 'finished');
      assert.equal(host.state.battle.winnerId, guest.state.battle.winnerId);
      assert.deepEqual(host.state.battle.players, guest.state.battle.players);
      assert.ok(['last-standing', 'round-limit'].includes(host.state.battle.reason));
      const standings = host.state.battle.players.map(({ displayName, wins, losses, hp, missed, exit }) =>
        ({ displayName, wins, losses, hp, missed, exit }));
      assert.ok(standings.every((s) => !s.missed && s.wins + s.losses === round));
      assert.equal(clients[0].records.size, round);
      assert.equal(clients[1].records.size, round);
      await both(async (c) => {
        const shown = await c.p.locator('body').innerText();
        assert.ok(shown.includes('服务器已结算') && shown.includes(roomId) && shown.includes(a.replayId));
        for (const s of standings) assert.ok(shown.includes(s.displayName) && shown.includes(s.wins + ' 胜 ' + s.losses + ' 负'));
        assert.ok(!shown.includes('未能载入'));
        await c.screen('final');
      });
      log('verified-finish', { room: roomId, source: 'web', distinctSeats: 2, round, standings, sameStandings: true,
        reason: host.state.battle.reason, replayId: a.replayId });
      await sleep(8500);
      break;
    }
    assert.equal(host.state.phase, 'result');
    if (round === 1) await both((c) => c.screen('reward'));
    await host.click(round === 3 ? '金钟罩' : '破阵诀');
    await sleep(1500);
    await guest.click(round === 2 ? '破阵诀' : '金钟罩');
  }
  if (!disconnect) assert.equal(host.state.phase, 'finished');
} catch (error) {
  log('failure', { name: error.name, reason: String(error.message).slice(0, 145) });
  await Promise.allSettled(clients.map(async (c) => {
    await c.screen('failed');
    console.error(c.id, (await c.p.locator('body').innerText()).slice(-450));
  }));
  process.exitCode = 1;
} finally {
  await Promise.allSettled(clients.map(async (c) => {
    if (c.recording) { await c.p.screencast.stop(); log('capture-end', { id: c.id }); }
  }));
  for (const c of clients) {
    try {
      if (await c.text('返回大厅').isVisible()) await c.click('返回大厅');
      else if (await c.text('离开房间').isVisible()) await c.click('离开房间');
    } catch { /* a detached client is cleaned by the live server */ }
  }
  await sleep(650);
  await both((c) => c.browser.close());
}
