// Isolated SQLite / validation tests. No network, Steam client or real media.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRooms, APP_ID, PROTOCOL } from '../rooms.mjs';
import { openLedger } from '../ledger.mjs';
import { createTactics } from '../../../release/auto-chess-server/tactics.mjs';
import { compare, verifyTracks } from './compare.mjs';

test('accept chapter metadata in the mux only, reject audio, extra views and incomplete chapters', () => {
  const video = { codec_type: 'video', codec_name: 'h264', width: 1366, height: 840, duration: '27.48' };
  const data = { codec_type: 'data', codec_name: 'bin_data' };
  const chapters = [{ tags: { title: '大厅' }, start_time: '0.0' }];
  const expected = [[0, '大厅']];
  assert.equal(verifyTracks({ streams: [video] }), 27480);
  assert.equal(verifyTracks({ streams: [video, data], chapters }, expected), 27480);
  assert.throws(() => verifyTracks({ streams: [video, data] }));
  assert.throws(() => verifyTracks({ streams: [video, { codec_type: 'audio' }], chapters }, expected));
  assert.throws(() => verifyTracks({ streams: [video, video] }));
  assert.throws(() => verifyTracks({ streams: [video], chapters }, [[0, '结算']]));
  assert.throws(() => verifyTracks({ streams: [video], chapters }, [[1200, '大厅']]));
  assert.throws(() => verifyTracks({ streams: [{ ...video, duration: 'N/A' }] }));
});

const sha = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const mode = '江湖棋局';
const mod = JSON.parse(fs.readFileSync(path.join(root, 'release/auto-chess-server/rules.json')));
const fakeIds = ['76561198000000001', '76561198000000002'];
const room = '109775243918058206';

test('offline fixture: compare independent seat histories, redacted ledger, clock skew and video boundaries', async t => {
  const scratch = fs.mkdtempSync(path.join(root, '.cache/qa-ledger-'));
  const file = path.join(scratch, 'rooms.json');
  const ledger = openLedger(file);
  t.after(() => {
    ledger.close();
    fs.rmSync(scratch, { recursive: true, force: true });
  });
  let now = 10000;
  const engine = createRooms({ tactics: createTactics(mod), now: () => now,
    settings: { maxRounds: 3 }, onChange: ledger.write });
  const sessions = [];
  const captures = ['host', 'guest'].map(side => ({ side, events: [], videoHash: sha(side) }));
  const log = (i, event, data = {}) => {
    const { events, side } = captures[i];
    const time = now + 5000 * i;
    events.push({ event, side, time, ...data });
    return time;
  };
  const use = (i, op = 'sync', data = {}) => {
    const { playerId, sessionToken } = sessions[i];
    return engine.command(room, op, { playerId, sessionToken, ...data });
  };
  const wallet = s => s.battle.players.find(p => p.id === s.playerId).gold;
  for (const [i, steamId] of fakeIds.entries()) {
    log(i, 'launch', { modHash: sha('mod'), executableHash: sha('exe') });
    log(i, 'boot'); log(i, 'capture'); log(i, 'video', { origin: now + i * 5000 }); log(i, 'lobby');
    log(i, 'identity', { appId: APP_ID, source: 'steam' });
    log(i, i ? 'join' : 'create', { room });
    // The owner creates a one-player Steam lobby. Its next sync advertises
    // the joining peer before the server will admit that peer's verified ticket.
    if (i) {
      const lobby = use(0, 'sync', { ownerId: fakeIds[0], members: fakeIds });
      assert.equal(lobby.players.length, 1);
    }
    sessions.push(await engine.steamAuth({ lobbyId: room, scope: PROTOCOL, appId: APP_ID, mode,
      ownerId: fakeIds[0], steamId, members: fakeIds.slice(0, i + 1), ticket: 'ab'.repeat(48) }, { verify: async () => 'verified' }));
    if (!i) assert.equal(sessions[0].canStart, false);
    log(i, 'seated', { seat: i + 1, room, confirmedAt: sessions[i].serverTime });
    now += 1000;
  }
  for (const i of [0, 1]) log(i, 'pair', { source: 'steam', members: 2, room });
  use(1, 'ready', { ready: true });
  log(1, 'ready');
  assert(use(0, 'sync', { ownerId: fakeIds[0], members: fakeIds }).canStart);
  use(0, 'start');
  log(0, 'start');
  for (let round = 1; round <= 3; round++) {
    for (const i of [0, 1]) {
      let s = use(i);
      const { offers, team } = s.battle;
      log(i, 'deal', { round, gold: wallet(s), offers: offers.map(o => [o.kind, o.id, o.price]) });
      if (round === 1) {
        const hero = offers[i * 2].id;
        s = use(i, 'battle/pick', { offerId: hero, round });
        log(i, 'draft', { round, hero, stars: 1 });
      } else if (i && round === 2) {
        log(i, 'bank', { round, gold: wallet(s), interest: s.battle.interest });
      } else if (round === 2 + i) {
        const id = team[0].characterId;
        if (i) {
          const before = wallet(s);
          s = use(i, 'battle/upgrade', { round, level: 2 });
          log(i, 'upgrade', { round, before, price: 8, gold: wallet(s), level: 2 });
        }
        const before = wallet(s);
        s = use(i, 'battle/buy', { round, offerId: id });
        log(i, 'purchase', { round, kind: 'hero', id, price: 4, before, gold: wallet(s), stars: 2 });
        const item = offers.find(o => o.kind === (i ? 'manual' : 'weapon'));
        const balance = wallet(s);
        s = use(i, 'battle/buy', { round, offerId: item.id, target: id });
        log(i, 'purchase', { round, kind: item.kind, id: item.id, recipient: id,
          price: item.price, before: balance, gold: wallet(s), stars: 2 });
      }
      log(i, 'lock', { round, team: s.battle.team.map(({ characterId, stars, weaponId, manualId, manualLevel }) =>
        ({ characterId, stars, ...(weaponId && { weaponId }), ...(manualId && { manualId, manualLevel }) })) });
      use(i, 'battle/submit', { round });
    }
    now += 900;
    for (const i of [0, 1]) {
      const { result, resolvedAt } = use(i).battle;
      const { replayId, playback } = use(i, 'battle/replay', { round, replayId: result.replayId });
      log(i, 'duel', { round, replayId, frames: playback.frames.length, frameHash: sha(playback.frames),
        outcome: playback.outcome, resolvedAt });
    }
    now += 1000;
    if (round < 3) for (const i of [0, 1]) use(i, 'battle/ack', { round });
  }
  const read = () => spawnSync(process.execPath, ['--no-warnings', 'scripts/auto-chess/verify-match.mjs', room], {
    env: { ...process.env, JYX3_AUTOCHESS_DATA: file }, cwd: root, encoding: 'utf8', windowsHide: true,
  });
  const query = read();
  assert.equal(query.status, 0, query.stderr);
  assert(!fakeIds.some(id => query.stdout.includes(id)));
  const receipt = JSON.parse(query.stdout);
  for (const i of [0, 1]) {
    const { reason, round, players } = use(i).battle;
    const standings = players.map(({ id, hp, wins, losses }, rank) =>
      ({ rank: rank + 1, seat: fakeIds.indexOf(id) + 1, hp, wins, losses }));
    log(i, 'settlement', { reason, round, room, standings, clocks: Array.from({ length: 4 }, (_, round) => ({ round, rtt: 80, offset: -5000 * i })) });
  }
  now += 9500;
  for (const [i, c] of captures.entries()) {
    c.duration = log(i, 'end', { round: 3, room }) - c.events[0].time;
    log(i, 'saved', { videoHash: c.videoHash });
  }
  const result = compare(receipt, ...captures);
  assert.deepEqual(result.delays, [0, 1000]);
  assert.deepEqual(result.starUps, [1, 1]);
  assert.equal(result.purchases, 4);
  assert.throws(() => compare(receipt, captures[0], captures[0]));
  assert.throws(() => compare({ ...receipt, finishedAt: new Date(now + 8000).toISOString() }, ...captures));
  assert.throws(() => compare({ ...receipt, source: 'web' }, ...captures));
  assert.throws(() => compare({ ...receipt, distinctSteamAccounts: 1 }, ...captures));
  const change = (type, values) => c => Object.assign(c.events.find(e => e.event === type), values);
  for (const corrupt of [
    change('seated', { confirmedAt: receipt.joinedAt[0] }), change('seated', { seat: 1 }),
    change('join', { room: '109775243918058207' }), change('bank', { interest: 0 }),
    change('upgrade', { level: 3 }), change('video', { origin: '12000' }),
    c => { c.events.find(e => e.event === 'settlement').clocks[3].offset += 1501; },
    c => { c.events.find(e => e.event === 'settlement').clocks[0].rtt = -1; },
    c => { c.events.find(e => e.kind === 'manual').recipient = 'other'; },
    change('draft', { hero: 'other' }), change('purchase', { stars: 1 }),
    change('purchase', { gold: 0 }), change('duel', { frameHash: sha('different') }),
    change('duel', { replayId: 'wrong' }), change('settlement', { standings: [] }),
    change('identity', { appId: 480 }), change('saved', { videoHash: sha('edited') }),
    c => { c.events = c.events.filter(e => e.event !== 'lock'); },
    c => { c.duration -= 4000; },
  ]) {
    const copy = structuredClone(captures[1]);
    corrupt(copy);
    assert.throws(() => compare(receipt, captures[0], copy));
  }
  const data = ledger.load();
  data.rooms[0].battle.history[0].inputs[fakeIds[0]] = 'auto';
  ledger.write(data);
  assert.notEqual(read().status, 0, 'Server timeout cannot qualify');
});
