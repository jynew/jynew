// A UI-only driver for a throw-away copy of the packaged game. No game actions
// over IPC or HTTP. Do not import this file into a MOD or a shipping bundle.
export async function driveMatch({ side, target, service, report, identify, verifyLobby }) {
  const host = side === 'host' || side === 'room-probe';
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (ok, code) => { if (!ok) throw Error(code); };
  const text = () => document.body?.innerText ?? '';
  const visible = el => el?.getBoundingClientRect().width && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const panel = (name, prefix = 'action') => document.querySelector(
    '[data-testid="custom-panel-' + prefix + '-' + CSS.escape(name) + '"]');
  let state, room, account, seats, failure;
  const clocks = new Map();
  const now = () => Math.round(performance.timeOrigin + performance.now());
  const records = new Map();
  const wait = async (test, code, timeout = 20000, interval = 100) => {
    const end = performance.now() + timeout;
    while (performance.now() < end) {
      if (failure) throw failure;
      const value = await test();
      if (value) return value;
      await delay(interval);
    }
    throw Error(code);
  };
  // Hit-test each control. A disabled button behind a transition does not count.
  const button = (find, code, timeout) => wait(() => {
    const node = find();
    if (!visible(node) || node.matches(':disabled,[aria-disabled=true]')) return;
    node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    const rect = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) && node;
  }, code, timeout);
  const press = async (name, prefix, timeout) => {
    const el = await button(() => panel(name, prefix), 'control-' + name.split('_')[0], timeout);
    el.click();
  };
  const tab = async name => {
    await press(name + state.battle.round, 'tab');
    await delay(850);
  };
  const battle = () => state.battle;
  const gold = () => battle().players.find(p => p.id === account).gold;
  const roster = () => battle().team.map(({ characterId, stars, weaponId, manualId, manualLevel }) =>
    ({ characterId, stars, weaponId, manualId, manualLevel }));
  const digest = async frames => {
    const bytes = new TextEncoder().encode(JSON.stringify(frames));
    const sum = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(sum), n => n.toString(16).padStart(2, '0')).join('');
  };

  const realFetch = window.fetch.bind(window);
  // Observe only successful room replies from the intended service. Never read
  // authentication payloads, request bodies, headers or other clients' traffic.
  window.fetch = async (...args) => {
    const start = now();
    const response = await realFetch(...args);
    if (response.status === 403 && response.url.startsWith(service + 'rooms/')) failure = Error('seat-lost');
    if (response.ok && response.url.startsWith(service + 'rooms/')) {
      const end = now();
      response.clone().json().then(({ ok, data }) => {
        if (!ok || !data || !account) return;
        if (data.playback) {
          check(data.roomId === room, 'replay-room');
          records.set(data.round, data);
          return;
        }
        if (!data.room || (state && (data.revision < state.revision ||
          (data.revision === state.revision && data.serverTime < state.serverTime)))) return;
        check(data.source === 'steam' && data.room.source === 'steam' && data.playerId === account,
          'wrong-native-seat');
        check(/^\d{18}$/.test(data.room.id) && (!room || data.room.id === room) &&
          (!target || data.room.id === target), 'wrong-lobby');
        room = data.room.id;
        const ids = data.players.map(p => p.id);
        check(ids.length <= 2 && ids.includes(account) && new Set(ids).size === ids.length &&
          ids.every(id => /^76561\d{12}$/.test(id)), 'unexpected-members');
        check(host || data.players[0]?.id !== account, 'same-account');
        check(data.players[host ? 0 : 1]?.id === account && data.players[0].host, 'wrong-role');
        if (ids.length === 2 && !seats) seats = ids;
        if (seats) check(ids.join() === seats.join(), 'changed-members');
        const round = data.battle?.round ?? 0;
        if (end >= start && end - start < (clocks.get(round)?.rtt ?? Infinity)) {
          clocks.set(round, { round, rtt: end - start, offset: data.serverTime - Math.round((start + end) / 2) });
        }
        state = data;
      }).catch(e => { failure = e; });
    }
    return response;
  };

  const card = () => [...document.querySelectorAll('.library-card')].find(el => el.querySelector('img[src*="autochess-banner"]'));
  const startButton = () => [...(card()?.querySelectorAll('button') ?? [])].find(el => el.innerText.includes('进入游戏'));
  (await button(startButton, 'missing-mod', 60000)).click();
  const lobby = () => [...document.querySelectorAll('button')].find(el => el.innerText.includes('联机大厅'));
  await button(lobby, 'title-screen', 60000);
  // Windows Graphics Capture emits a frame only when the window changes.
  // Keep the title and the full, otherwise static settlement hold on the clock.
  const timer = document.createElement('div');
  timer.style.cssText = 'position:fixed;bottom:3px;left:4px;padding:1px 5px;z-index:2147483647;' +
    'font:12px Consolas,monospace;color:#f1dcb6;background:#171816b8;pointer-events:none;border-radius:3px';
  const began = performance.now();
  document.body.append(timer);
  setInterval(() => {
    const ms = performance.now() - began;
    timer.textContent = (side.endsWith('probe') ? '预检' : host ? '房主' : '客方') + '  ' +
      String(Math.floor(ms / 60000)).padStart(2, '0') + ':' + ((ms % 60000) / 1000).toFixed(1).padStart(4, '0');
  }, 100);
  await report('capture');
  await delay(2100);
  (await button(lobby, 'title-screen')).click();
  await wait(() => text().includes('Steam · 亚服'), 'not-steam');
  await report('lobby');
  await delay(1900);
  account = await identify();
  await report('identity', { appId: 2098790, source: 'steam' });
  if (side === 'probe') {
    await delay(2200);
    await report('probe-only');
    return;
  }
  check(!panel('Resume_'), 'previous-seat');
  if (host) {
    await press('Create_');
    await report('create');
  } else {
    await button(() => panel('Join_' + target), 'room-not-listed', 90000);
    await delay(1800);
    await press('Join_' + target);
    await report('join', { room: target });
  }
  await wait(() => state?.phase === 'room' && visible(panel('Leave_')), 'seat-not-confirmed', 30000);
  // Match the SDK identity in memory, retain only the server's seat index.
  await report('seated', { room, seat: state.players.findIndex(p => p.id === account) + 1,
    confirmedAt: state.serverTime });
  if (side === 'room-probe') {
    check(!state.canStart && state.players.length === 1 && panel('Start_')?.disabled, 'solo-start');
    await delay(7000);
    await press('Leave_');
    await button(() => panel('Create_'), 'probe-leave');
    await delay(1800);
    await report('probe-only');
    return;
  }
  try {
    await wait(() => seats?.length === 2 && state.players.every(p => p.connected), 'peer-not-present', 240000);
  } catch (e) {
    if (!failure && state?.phase === 'room' && visible(panel('Leave_'))) {
      await press('Leave_');
      await button(() => panel('Create_'), 'lobby-leave');
    }
    throw e;
  }
  await wait(() => verifyLobby(room, seats, account), 'native-members-mismatch', 15000, 400);
  await report('pair', { room, source: 'steam', members: 2 });
  await delay(1750);
  if (host) {
    await wait(() => state.canStart && state.players.every(p => p.ready), 'peer-not-ready', 35000);
    await delay(1850);
    await press('Start_');
    await report('start');
  } else {
    await press('Ready_true');
    await wait(() => state.players[1].ready, 'ready-rejected');
    await report('ready');
  }

  async function purchase(offer, recipient) {
    const { round, team } = battle();
    const { id, kind, price } = offer;
    const before = gold();
    check(before >= price && !battle().bought.includes(id), 'invalid-order');
    const previous = team.find(m => m.characterId === id)?.stars ?? 0;
    if (recipient) {
      await tab(kind);
      await press('Target_' + round + '_' + id);
      await delay(1300);
    }
    await press('Buy_' + round + '_' + id + (recipient ? '_' + recipient : ''));
    await wait(() => battle().bought.includes(id), 'buy-rejected');
    const unit = battle().team.find(m => m.characterId === (recipient || id));
    check(gold() === before - price && unit && (kind === 'hero' ?
      unit.stars === previous + 1 : unit[kind + 'Id'] === id), 'purchase-mismatch');
    await report('purchase', { round, kind, id, recipient, price, before, gold: gold(), stars: unit.stars });
    await delay(previous ? 2300 : 1300);
  }
  async function shop(round) {
    const { offers } = battle();
    const fresh = kind => offers.filter(o => o.kind === kind && !battle().bought.includes(o.id) && gold() >= o.price);
    const copy = () => fresh('hero').find(o => battle().team.some(m => m.characterId === o.id && m.stars < 3));
    const recruit = () => battle().team.length < battle().capacity &&
      fresh('hero').find(o => !battle().team.some(m => m.characterId === o.id));
    if (round === 2 && !host) {
      await tab('manual');
      await delay(1200);
      await tab('hero');
      check(battle().interest > 0, 'no-interest');
      await report('bank', { round, gold: gold(), interest: battle().interest });
    } else {
      const { shopLevel, upgradeCost } = battle();
      if (upgradeCost && gold() >= upgradeCost + 4 && ((!host && round === 3) || round >= 4)) {
        const before = gold();
        await press('Upgrade_' + round + '_' + (shopLevel + 1));
        await wait(() => battle().shopLevel === shopLevel + 1, 'upgrade-rejected');
        check(gold() === before - upgradeCost, 'upgrade-mismatch');
        await report('upgrade', { round, before, price: upgradeCost, gold: gold(), level: shopLevel + 1 });
        await delay(1400);
      }
      const first = copy() || recruit();
      if (first) await purchase(first);
      if (round >= 3 && recruit() && (host || round !== 3)) await purchase(recruit());
      const kind = round % 2 === 0 ? 'weapon' : 'manual';
      const member = battle().team.find(m => !m[kind + 'Id']);
      const gear = fresh(kind).at(host ? 0 : -1);
      if (member && gear) await purchase(gear, member.characterId);
    }
    await tab('team');
    await delay(1800);
  }

  for (let round = 1; round <= 10; round++) {
    await wait(() => state.phase === 'prep' && battle().round === round, 'missing-prep', 65000);
    const { offers } = battle();
    const chosen = offers[host ? 0 : 2].id;
    const first = round === 1 ? 'Pick_1_' + chosen + '_' : 'Submit_' + round;
    await button(() => panel(first), 'prep-not-visible', 35000);
    await report('deal', { round, gold: gold(), offers: offers.map(o => [o.kind, o.id, o.price]) });
    await delay(round === 1 ? (host ? 2900 : 4050) : 2000);
    if (round === 1) {
      await press(first);
      await wait(() => battle().team[0]?.characterId === chosen, 'draft-rejected');
      check(battle().team.length === 1 && battle().team[0].stars === 1, 'wrong-opener');
      await report('draft', { round, hero: chosen, stars: 1 });
      await delay(2000);
    } else {
      await shop(round);
    }
    const team = roster();
    await press('Submit_' + round);
    await wait(() => battle().locked === 'player', 'lock-rejected');
    await report('lock', { round, team });
    await wait(() => {
      check(!/战后休整|棋局终了|服务器已结算/.test(text()), 'result-before-battle');
      return visible(document.querySelector('.battle-top'));
    }, 'battle-not-visible', 65000, 50);
    const duel = await wait(() => records.get(round), 'missing-replay');
    const { frames, initial, outcome } = duel.playback;
    check(frames.length && battle().result.replayId === duel.replayId, 'wrong-replay');
    const friendly = initial.units.filter(u => u.team === 'player');
    check(friendly.length === team.length && friendly.every(({ role }) => {
      const member = team.find(m => m.characterId === role.characterId);
      return member && role.level === 1 && role.skills[0]?.level === member.stars &&
        role.weaponId === member.weaponId && role.skills.length === (member.manualId ? 2 : 1) &&
        (!member.manualId || role.skills[1].level === member.manualLevel);
    }), 'wrong-fighter');
    await report('duel', { round, replayId: duel.replayId, outcome, frames: frames.length,
      frameHash: await digest(frames), resolvedAt: battle().resolvedAt });
    const ended = state.phase === 'finished';
    const back = ended ? 'Leave_' : 'Continue_' + round;
    await button(() => panel(back), 'result-not-visible', 85000);
    check(!visible(panel('ReplayAgain_')) && !text().includes('未能载入'), 'replay-failed');
    if (!ended) {
      await delay(host ? 2700 : 3900);
      await press(back);
      continue;
    }
    check(battle().players.length === 2 && seats[0] !== seats[1], 'bad-ranking');
    const standings = battle().players.map(({ id, displayName, wins, losses, hp, missed }, i) => {
      check(!missed && text().includes(displayName) && text().includes(wins + ' 胜 ' + losses + ' 负'), 'missing-ranking');
      return { rank: i + 1, seat: seats.indexOf(id) + 1, wins, losses, hp };
    });
    const complete = () => ['棋局终了', '服务器已结算', '已验证 2 名玩家', room, duel.replayId].every(s => text().includes(s));
    check(complete() && ['last-standing', 'round-limit'].includes(battle().reason), 'missing-settlement');
    await report('settlement', { room, round, reason: battle().reason, standings, clocks: [...clocks.values()] });
    for (let n = 0; n < 19; n++) {
      await delay(500);
      check(!failure && complete() && !document.hidden, 'settlement-interrupted');
    }
    await report('end', { room, round });
    return;
  }
  throw Error('no-settlement');
}

// This function and driveMatch run before the real application starts, inside
// an isolated WebView2 profile. Only read-only Steam queries are allowed here.
export async function nativeRun(drive, { side, target, endpoint }) {
  const send = window.fetch.bind(window);
  const report = async (event, fields) => {
    const response = await send(endpoint, { method: 'POST', body: JSON.stringify({ event, ...fields }),
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(16000) });
    if (!response.ok) throw Error('capture-stopped');
  };
  const get = path => {
    if (window.__JYX3_STEAM_LOBBIES__ !== true || !window.__TAURI_INTERNALS__) throw Error('not-native');
    return window.__TAURI_INTERNALS__.invoke('steam_lobby_request', {
      request: { path, method: 'GET', body: { scope: 'jianghu-auto-chess/v3', mode: '江湖棋局' } },
    });
  };
  try {
    await report('boot');
    await drive({ side, target, report, service: 'https://kysol.xiastart.com/api/jyx3-auto-chess/v3/',
      async identify() {
        const me = await get('identity');
        if (me.appId !== 2098790 || !/^76561\d{12}$/.test(me.playerId)) throw Error('bad-steam-identity');
        return me.playerId;
      },
      async verifyLobby(room, seats, account) {
        const native = await get('rooms/' + room);
        if (native.source !== 'steam' || native.room.id !== room || native.playerId !== account ||
          native.ownerId !== seats[0] || native.players.some(p => !seats.includes(p.id))) {
          throw Error('native-members-mismatch');
        }
        return native.players.length === 2 && seats.every(id => native.players.some(p => p.id === id));
      },
    });
  } catch (e) {
    const code = String(e?.message || e);
    await report('failure', { reason: /^[A-Za-z-]{2,60}$/.test(code) ? code : 'unexpected-client-error' });
  }
}
