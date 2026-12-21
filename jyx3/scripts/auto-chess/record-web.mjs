// Local video QA. Uses separate Chrome processes, real UI clicks, two WEB seats and a live v3 server.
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
const service = 'https://kysol.xiastart.com/api/jyx3-auto-chess/v3/';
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
    const intended = id === 'host' ? action === 'buy' || action === 'pick' : action === 'submit' || action === 'ack';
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
const mine = c => c.state.battle.players.find(v => v.id === c.state.playerId);
// Verify the new /sync request itself. A cached pre-disconnect snapshot could
// otherwise satisfy both the UI wait and the roster/credit comparisons.
async function rejoin(c, original) {
  const sync = service + 'rooms/' + original.room.id + '/sync';
  c.state = null;
  const [request] = await Promise.all([
    c.p.waitForRequest(r => r.url() === sync && r.method() === 'POST', { timeout: 15000 }),
    c.click('重回棋局'),
  ]);
  const response = await request.response();
  assert(response?.ok(), 'No successful recovery response');
  const { ok, data } = await response.json();
  assert(ok && data.source === 'web' && data.phase === 'prep');
  assert.equal(data.playerId, original.playerId);
  assert.equal(data.room.id, original.room.id);
  assert.equal(data.battle.roundId, original.battle.roundId);
  assert(data.serverTime >= original.serverTime && data.revision >= original.revision);
  for (const key of ['team', 'bought', 'shopLevel', 'offers', 'interest']) {
    assert.deepEqual(data.battle[key], original.battle[key]);
  }
  assert.equal(data.battle.players.find(p => p.id === data.playerId)?.gold,
    original.battle.players.find(p => p.id === original.playerId)?.gold);
  await until(() => c.state?.room.id === original.room.id && c.state.serverTime >= data.serverTime);
  await c.p.getByRole('button', { name: '锁定出战', exact: true }).click({ trial: true, timeout: 15000 });
  log('fresh-sync', { id: c.id, room: original.room.id, round: data.battle.round, revision: data.revision });
}
const control = async (c, id) => {
  const button = c.p.getByTestId('custom-panel-action-' + id);
  await button.click();
  log('action', { id: c.id, button: id });
};
const tab = async (c, kind) => {
  await c.p.getByTestId('custom-panel-tab-' + kind + c.state.battle.round).click();
  await sleep(480);
};
const draft = async (c, slot) => {
  const b = c.state.battle;
  const hero = b.offers[slot].id;
  assert.equal(b.round, 1);
  assert.equal(b.offers.length, 4);
  const previous = b.team[0]?.characterId ?? '';
  const before = mine(c).gold;
  await control(c, 'Pick_1_' + hero + '_' + previous);
  await until(() => c.state.battle.team[0]?.characterId === hero);
  assert.equal(c.state.battle.team.length, 1);
  assert.equal(c.state.battle.team[0].stars, 1);
  assert.equal(mine(c).gold, before);
  log(previous ? 'repick' : 'draft', { id: c.id, hero, options: b.offers.map(o => o.id), stars: 1 });
};
const buy = async (c, offer, target) => {
  const b = c.state.battle, gold = mine(c).gold;
  const { id, price, kind } = offer;
  assert(!b.bought.includes(id) && gold >= price);
  const existing = b.team.find(m => m.characterId === id);
  if (kind !== 'hero') {
    await tab(c, kind);
    await c.screen(kind + '-' + b.round);
    await sleep(1250);
    await control(c, 'Target_' + b.round + '_' + id);
    await c.p.getByText(/分配「/).first().waitFor();
    await sleep(1050);
    await c.screen('assign-' + kind + '-' + b.round);
  }
  await control(c, 'Buy_' + b.round + '_' + id + (target ? '_' + target : ''));
  await until(() => c.state.battle.bought.includes(id));
  const unit = c.state.battle.team.find(m => m.characterId === (target || id));
  assert.equal(mine(c).gold, gold - price);
  assert.equal(c.state.battle.interest, Math.min(5, Math.floor((gold - price) / 10)));
  if (kind === 'hero') assert.equal(unit.stars, (existing?.stars ?? 0) + 1);
  else assert.equal(unit[kind + 'Id'], id);
  log('purchase', { id: c.id, round: b.round, kind, offer: id, target, stars: unit.stars,
    price, gold: mine(c).gold, interest: c.state.battle.interest });
  await sleep(950);
  if (existing) await c.screen('star-' + b.round);
};
const upgrade = async c => {
  const { round, shopLevel, upgradeCost, capacity, offers } = c.state.battle;
  const gold = mine(c).gold;
  assert(upgradeCost && gold >= upgradeCost);
  await control(c, 'Upgrade_' + round + '_' + (shopLevel + 1));
  await until(() => c.state.battle.shopLevel === shopLevel + 1);
  assert.equal(mine(c).gold, gold - upgradeCost);
  assert.equal(c.state.battle.capacity, capacity + 1);
  assert.deepEqual(c.state.battle.offers, offers);
  log('upgrade', { id: c.id, round, level: shopLevel + 1, capacity: capacity + 1, price: upgradeCost });
  await sleep(1150);
  await c.screen('upgrade-' + round);
};
async function shop(c, round) {
  const state = () => c.state.battle;
  const { offers } = state();
  const fresh = kind => offers.filter(o => o.kind === kind && !state().bought.includes(o.id));
  const copy = () => fresh('hero').find(o => state().team.some(m => m.characterId === o.id && m.stars < 3));
  const recruit = () => state().team.length < state().capacity &&
    fresh('hero').find(o => !state().team.some(m => m.characterId === o.id));
  const spend = async offer => {
    if (offer && mine(c).gold >= offer.price) await buy(c, offer);
  };
  const gear = async kind => {
    const member = state().team.find(m => !m[kind + 'Id']);
    const offer = fresh(kind)[c.id === 'host' ? 0 : 1];
    if (member && offer && mine(c).gold >= offer.price) await buy(c, offer, member.characterId);
  };
  if (round === 2) {
    if (c.id === 'guest') {
      await tab(c, 'manual');
      await c.screen('manual-2');
      await sleep(1550);
      await tab(c, 'team');
      await sleep(1250);
      await tab(c, 'hero');
      log('bank', { id: c.id, round, gold: mine(c).gold, interest: state().interest });
      assert.equal(state().interest, 1);
      return;
    }
    await spend(copy() || recruit());
    await gear('weapon');
  } else if (round === 3) {
    if (c.id === 'guest') await upgrade(c);
    await spend(copy() || recruit());
    if (c.id === 'guest') await gear('manual');
    else await spend(recruit());
  } else {
    if (round % 2 === 0 && state().upgradeCost && mine(c).gold >= state().upgradeCost) await upgrade(c);
    await spend(copy() || recruit());
    if (mine(c).gold >= 4 && state().team.length < state().capacity) await spend(recruit());
    if (state().shopLevel === 3 || round >= 6) {
      await gear(c.id === 'host' ? 'manual' : 'weapon');
      await gear(c.id === 'guest' ? 'manual' : 'weapon');
    }
  }
  await tab(c, 'team');
  await c.screen('team-' + round);
  await sleep(1450);
}
function verifyRoles(c, round) {
  const friendly = c.records.get(round).playback.initial.units.filter(u => u.team === 'player');
  assert.equal(friendly.length, c.state.battle.team.length);
  if (round === 1) assert.equal(friendly.length, 1);
  for (const { role } of friendly) {
    const m = c.state.battle.team.find(r => r.characterId === role.characterId);
    assert(m);
    assert.equal(role.level, 1);
    assert.equal(role.skills[0].level, m.stars);
    assert.equal(role.maxHp, m.maxHp);
    assert.equal(role.weaponId, m.weaponId);
    assert.equal(role.skills.length, m.manualId ? 2 : 1);
    if (m.manualId) assert.equal(role.skills[1].level, m.manualLevel);
  }
}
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
      assert.equal(mine(host).missed, round - 1);
      assert.equal(mine(guest).missed, 0);
      assert.ok(guest.state.players.find(p => p.id === host.state.playerId)?.connected);
      await sleep(1800);
      if (round > 1) await host.text(new RegExp('已连续缺席 ' + (round - 1) + ' 轮')).waitFor();
      if (round === 1) await draft(guest, 1);
      if (round === 2) await buy(guest, guest.state.battle.offers[0]);
      await sleep(1100);
      await guest.click('锁定出战');
      await until(() => host.state.battle.submittedCount === 1);
      const remaining = host.state.deadline - host.state.serverTime;
      assert.ok(remaining > 0 && remaining <= (round === 1 ? 55000 : 12000));
      log('idle-deadline', { round, remaining, hostConnected: true, missed: round - 1 });
      await both(c => c.screen('waiting-' + round));
      if (round === 3) break;
      await until(() => clients.every(c => c.records.has(round)), 69000);
      const a = host.records.get(round), b = guest.records.get(round);
      assert.equal(host.state.battle.locked, 'auto');
      assert.equal(guest.state.battle.locked, 'player');
      assert.equal(a.replayId, b.replayId);
      assert.deepEqual(a.playback.frames, b.playback.frames);
      assert.notEqual(a.playback.outcome, b.playback.outcome);
      log('auto-battle', { round, replayId: a.replayId, frames: a.playback.frames.length, sameFrames: true });
      await both(c => c.text('前往商店').waitFor({ timeout: 63000 }));
      await host.text(/本轮自动出战/).waitFor();
      await sleep(2200);
      await guest.click('前往商店');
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
      winner: 'guest', sameStandings: true, autoSelected: host.state.battle.team.length === 1 });
    await sleep(8500);
  } else await host.click('开始对局');
  for (let round = 1; !idle && round <= 10; round++) {
    await both(c => c.text('锁定出战').waitFor({ timeout: 28000 }));
    await until(() => clients.every(c => c.state?.battle?.round === round));
    const { offers } = host.state.battle;
    assert.deepEqual(offers, guest.state.battle.offers);
    log('same-stock', { round, offers: offers.map(o => [o.kind, o.id, o.price]) });
    // The custom panel can mount underneath the scene's loading screen. Wait for a
    // usable choice, including the initial card animation, before starting the hold.
    if (round === 1) await both(c => c.p.getByTestId('custom-panel-action-Pick_1_' + offers[0].id + '_')
      .click({ trial: true, timeout: 22000 }));
    await sleep(round === 1 ? 3300 : 1800);
    if (round === 1) {
      await both(c => c.screen('draft'));
      await draft(host, 0);
      await sleep(1200);
      if (!loss && !disconnect) {
        await draft(guest, 0);
        await until(() => host.state.battle.team[0].characterId === guest.state.battle.team[0].characterId);
        await sleep(1450);
        await both(c => c.screen('same-pick'));
      }
      await draft(guest, 2);
      assert.notEqual(host.state.battle.team[0].characterId, guest.state.battle.team[0].characterId);
      await sleep(1450);
      await both(c => c.screen('chosen'));
    } else {
      if (round <= 4) await both(c => c.screen('shop-' + round));
      await both(c => shop(c, round));
    }
    if (loss && round === 2) {
      assert.deepEqual([...dropped].sort(), ['ack', 'buy', 'pick', 'submit']);
      assert.equal(host.state.battle.bought.length, 2);
      assert.equal(mine(guest).missed, 0);
      log('loss-recovered', { bought: 2, missed: 0 });
    }
    if (disconnect && round === 2) {
      const before = host.state;
      await host.context.setOffline(true);
      log('offline', { id: host.id });
      await sleep(17500);
      assert.equal(guest.state.players.find(x => x.id === host.state.playerId)?.connected, false);
      await guest.p.getByText(/人重连中/).first().waitFor({ timeout: 4000 });
      await both(c => c.screen('offline'));
      await host.click('认输');
      assert(await host.p.getByRole('button', { name: '确定认输', exact: true }).isDisabled());
      await sleep(1200);
      await host.click('继续对局');
      assert(await host.p.getByRole('button', { name: '锁定出战', exact: true }).isDisabled());
      await host.text(/正在自动重连/).waitFor();
      log('offline-lock', { id: 'host', forfeit: 'blocked', submit: 'blocked' });
      await host.context.setOffline(false);
      await until(() => guest.state.players.find(x => x.id === host.state.playerId)?.connected, 13000);
      log('online', { id: 'host' });
      await host.p.getByRole('button', { name: '锁定出战', exact: true }).click({ trial: true, timeout: 10000 });
      await host.click('暂离');
      await host.text('重回棋局').waitFor();
      await sleep(1700);
      await rejoin(host, before);
      log('restored', { id: 'host', room: roomId, teamPreserved: true, goldPreserved: true });
      await sleep(1400);
      await host.click('认输');
      await sleep(1300);
      await host.click('确定认输');
      await guest.text('棋局终了').waitFor();
      assert.equal(guest.state.battle.reason, 'forfeit');
      assert.equal(guest.state.battle.winnerId, guest.state.playerId);
      log('recovery-finish', { room: roomId, source: 'web', reason: 'forfeit', purchasesConfirmed: true });
      await sleep(5400);
      break;
    }
    if (relaunch && round === 3) {
      const original = guest.state;
      log('relaunch', { id: guest.id });
      await guest.p.goto('http://127.0.0.1:1420/?mute=1&relaunch=1#/title/jianghu-auto-chess',
        { waitUntil: 'domcontentloaded' });
      await guest.lobby();
      await rejoin(guest, original);
      await tab(guest, 'team');
      await guest.screen('relaunch');
      log('rejoined', { id: guest.id, samePlayer: true, sameTeam: true, sameGold: true, sameShop: true });
    }
    await sleep(1250);
    await host.click('锁定出战');
    await sleep(1200);
    // Observe every animation frame at the transition. A store update during reload must
    // not reveal a result or the final ranking before the battle HUD is mounted.
    const screenAt = {};
    const firstScreens = both(async c => {
      const shown = await c.p.waitForFunction(() => {
        if (/战后休整|棋局终了|服务器已结算/.test(document.body.innerText)) return 'early-result';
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
    for (const c of clients) verifyRoles(c, round);
    await sleep(Math.min(5800, Math.max(1200, 245 * a.playback.frames.length)));
    await both((c) => c.screen('fight-' + round));
    await both(async (c) => {
      // On a cached scene there need not be a loading overlay. When one is displayed,
      // its labels must still refer to the current round, not the title menu.
      const transition = await c.p.waitForFunction(() => {
        if (document.querySelector('.battle-top')?.getBoundingClientRect().width) return null;
        const veil = document.querySelector('.game-loading-screen[data-loading-phase="visible"]');
        if (veil) return { mode: veil.dataset.loadingMode, theme: veil.dataset.loadingTheme, text: veil.innerText };
        return /战后休整|棋局终了/.test(document.body.innerText) ? { mode: 'direct' } : null;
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
    await both((c) => c.p.getByText(/^(棋局终了|前往商店)$/).first().waitFor({ timeout: 65000 }));
    const nextButton = host.state.phase === 'finished' ? '返回大厅' : '前往商店';
    await both(c => c.p.getByRole('button', { name: nextButton, exact: true })
      .click({ trial: true, timeout: 15000 }));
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
    await both(c => c.screen('income-' + round));
    if (round === 2) assert.equal(guest.state.battle.result.interest, 1);
    await host.click('前往商店');
    await sleep(1250);
    await guest.click('前往商店');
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
