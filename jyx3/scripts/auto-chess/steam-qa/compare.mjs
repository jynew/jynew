// Compare two independently recorded game windows to an operator receipt.
// Only anonymous seat numbers and public gameplay data belong in this check.
import assert from 'node:assert/strict';

export function verifyTracks({ streams, chapters = [] }, expectedChapters = []) {
  // MP4 muxers may store the chapter index in an additional bin_data track.
  const videos = streams.filter(s => s.codec_type === 'video');
  assert(videos.length === 1 && videos[0].codec_name === 'h264' &&
    videos[0].width >= 960 && videos[0].height >= 600, 'Missing or invalid game video');
  assert(streams.every(s => s.codec_type === 'video' ||
    (expectedChapters.length && s.codec_type === 'data' && s.codec_name === 'bin_data')), 'Unexpected media track');
  assert.deepEqual(chapters.map(c => c.tags.title), expectedChapters.map(([, name]) => name));
  assert(chapters.every((c, i) => Math.abs(Number(c.start_time) * 1000 - expectedChapters[i][0]) < 5));
  const duration = Math.floor(1000 * Number(videos[0].duration));
  assert(Number.isSafeInteger(duration) && duration > 0, 'Missing video duration');
  return duration;
}

function checkSide(receipt, capture, seat) {
  const { events, duration, videoHash } = capture;
  const { round, roomId, standings, reason } = receipt;
  const side = seat === 1 ? 'host' : 'guest';
  let cursor = 0;
  const take = name => {
    const e = events[cursor++];
    assert.equal(e?.event, name, side + ' missing or out of order: ' + name);
    return e;
  };
  for (const [i, e] of events.entries()) {
    assert.equal(e.side, side);
    assert(Number.isSafeInteger(e.time) && (!i || e.time >= events[i - 1].time), 'Non-monotonic capture');
    if (e.room != null) assert.equal(e.room, roomId);
    if (e.source != null) assert.equal(e.source, 'steam');
  }
  const build = take('launch');
  take('boot');
  const start = take('capture').time;
  const video = take('video');
  assert(Number.isSafeInteger(video.origin) && video.origin >= start && video.origin <= video.time);
  take('lobby');
  const id = take('identity');
  assert(id.source === 'steam' && id.appId === 2098790);
  const entry = take(seat === 1 ? 'create' : 'join');
  if (seat === 2) assert.equal(entry.room, roomId);
  const seated = take('seated');
  assert(seated.seat === seat && seated.room === roomId);
  assert(Number.isSafeInteger(seated.confirmedAt) && seated.confirmedAt >= receipt.joinedAt[seat - 1] &&
    seated.confirmedAt <= receipt.startedAt, 'Seat confirmation outside this lobby');
  const pair = take('pair');
  assert(pair.source === 'steam' && pair.room === roomId && pair.members === 2);
  take(seat === 1 ? 'start' : 'ready');
  const team = [], deals = [], duels = [];
  let gold = 4, shopLevel = 1, upgrades = 0, purchases = 0;
  for (let n = 1; n <= round; n++) {
    const inRound = name => {
      const e = take(name);
      assert.equal(e.round, n);
      return e;
    };
    const deal = inRound('deal');
    assert.equal(deal.gold, gold);
    const stock = new Map(deal.offers.map(([kind, id, price]) => [id, { kind, price }]));
    assert.equal(stock.size, n === 1 ? 4 : 10);
    assert.equal(stock.size, deal.offers.length);
    deals.push(deal.offers);
    if (n === 1) {
      const pick = inRound('draft');
      assert.equal(pick.stars, 1);
      assert.deepEqual(stock.get(pick.hero), { kind: 'hero', price: 0 });
      team.push({ characterId: pick.hero, stars: 1 });
    } else {
      while (['bank', 'upgrade', 'purchase'].includes(events[cursor]?.event)) {
        const e = inRound(events[cursor].event);
        if (e.event === 'bank') {
          assert(e.gold === gold && e.interest > 0 && e.interest === Math.min(5, Math.floor(gold / 10)));
          continue;
        }
        assert(e.before === gold && Number.isInteger(e.price) && e.price > 0 && e.price <= gold);
        gold -= e.price;
        assert.equal(e.gold, gold);
        if (e.event === 'upgrade') {
          assert.equal(e.price, [8, 12][shopLevel - 1]);
          assert.equal(e.level, ++shopLevel);
          continue;
        }
        purchases++;
        assert.deepEqual(stock.get(e.id), { kind: e.kind, price: e.price });
        stock.delete(e.id);
        if (e.kind === 'hero') {
          const prior = team.find(m => m.characterId === e.id);
          assert(!e.recipient && e.stars === (prior?.stars ?? 0) + 1 && e.stars <= 3);
          if (prior) { prior.stars++; upgrades++; }
          else team.push({ characterId: e.id, stars: 1 });
          assert(team.length <= shopLevel + 1);
        } else {
          const unit = team.find(m => m.characterId === e.recipient);
          assert(unit && ['manual', 'weapon'].includes(e.kind) && e.stars === unit.stars);
          if (e.kind === 'manual') unit.manualLevel = unit.manualId === e.id ? unit.manualLevel + 1 : 1;
          unit[e.kind + 'Id'] = e.id;
        }
      }
    }
    assert.deepEqual(inRound('lock').team, team);
    const fight = inRound('duel');
    const result = receipt.rounds[n - 1];
    assert.equal(fight.resolvedAt, result.at);
    assert.equal(fight.outcome, result.winner === seat ? 'victory' : 'defeat');
    assert.equal(fight.replayId, receipt.replayIds[n - 1]);
    assert(Number.isInteger(fight.frames) && fight.frames > 0 && /^[a-f0-9]{64}$/.test(fight.frameHash));
    duels.push([fight.replayId, fight.frames, fight.frameHash]);
    gold += result.income[seat - 1];
  }
  assert(upgrades > 0, side + ' has no confirmed duplicate purchase');
  assert.deepEqual({ team, shopLevel, gold }, receipt.economy[seat - 1]);
  const end = take('settlement');
  assert(end.room === roomId && end.round === round && end.reason === reason);
  assert.deepEqual(end.standings, standings);
  assert.deepEqual(end.clocks.map(c => c.round), Array.from({ length: round + 1 }, (_, i) => i));
  assert(end.clocks.every(c => Number.isSafeInteger(c.offset) && Number.isSafeInteger(c.rtt) && c.rtt >= 0 && c.rtt < 3000));
  const offsets = end.clocks.map(c => c.offset).sort((a, b) => a - b);
  assert(offsets.at(-1) - offsets[0] <= 1500, 'Unstable client clock');
  const offset = offsets[Math.floor(offsets.length / 2)];
  const stop = take('end');
  assert(stop.room === roomId && stop.round === round && stop.time >= end.time + 8000);
  assert(Number.isFinite(duration) && duration >= end.time - video.origin + 8000, 'Truncated result');
  assert(Math.abs(duration - (stop.time - video.origin)) < 3000, 'Recording clock mismatch');
  assert.match(videoHash, /^[a-f0-9]{64}$/);
  assert.equal(take('saved').videoHash, videoHash);
  assert.equal(cursor, events.length);
  const settlementLag = end.time + offset - Date.parse(receipt.finishedAt);
  assert(settlementLag >= -1500 && settlementLag <= 110000, 'Wrong settlement time');
  const admissionLag = seated.time + offset - seated.confirmedAt;
  assert(admissionLag >= -1500 && admissionLag < 10000, 'Wrong admission time');
  const arrivals = events.filter(e => e.event === 'duel').map(e => {
    const skew = e.time + offset - e.resolvedAt;
    assert(skew >= -1500 && skew < 20000, 'Recording does not match the server clock');
    return e.time + offset;
  });
  return { origin: video.origin + offset, offset, duration, deals, duels, arrivals, upgrades, purchases,
    mod: build.modHash, exe: build.executableHash, entry: entry.time + offset };
}

export function compare(receipt, host, guest) {
  assert(receipt.source === 'steam' && receipt.distinctSteamAccounts === 2 && receipt.distinctSeats === 2,
    'Expected a two-account Steam receipt');
  assert(/^\d{18}$/.test(receipt.roomId) && BigInt(receipt.roomId) >> 52n === 24n);
  assert(receipt.joinedAt.length === 2 && receipt.joinedAt.every(Number.isSafeInteger) &&
    receipt.joinedAt[0] <= receipt.joinedAt[1] && receipt.joinedAt[1] <= receipt.startedAt);
  assert(receipt.hostSeat === 1 && ['last-standing', 'round-limit'].includes(receipt.reason));
  assert(Number.isInteger(receipt.round) && receipt.round >= 3 && receipt.round <= 10);
  assert(receipt.rounds.length === receipt.round && receipt.replayIds.length === receipt.round);
  assert.notEqual(host.videoHash, guest.videoHash);
  const a = checkSide(receipt, host, 1), b = checkSide(receipt, guest, 2);
  assert.match(a.mod, /^[0-9a-f]{64}$/);
  assert.match(a.exe, /^[0-9a-f]{64}$/);
  assert(a.exe === b.exe && a.mod === b.mod, 'Build mismatch');
  assert(a.entry < b.entry && b.entry <= receipt.startedAt + 1500, 'Room sequence mismatch');
  assert.deepEqual(a.deals, b.deals, 'Shared stock mismatch');
  assert.deepEqual(a.duels, b.duels, 'Battle frames differ');
  assert(a.arrivals.every((time, i) => Math.abs(time - b.arrivals[i]) < 10000), 'Views out of sync');
  const start = Math.min(a.origin, b.origin);
  const delays = [a.origin - start, b.origin - start];
  const duration = Math.max(delays[0] + a.duration, delays[1] + b.duration);
  const actions = [host, guest].flatMap((c, i) => c.events.map(e =>
    ({ ...e, at: e.time + [a, b][i].offset - start }))).sort((x, y) => x.at - y.at);
  return { start, delays, duration, actions, purchases: a.purchases + b.purchases,
    starUps: [a.upgrades, b.upgrades], matchingFrames: a.duels.reduce((s, [, count]) => s + count, 0) };
}
