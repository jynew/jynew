// Offline check of a redacted --web receipt against record-web.mjs. Do not send recordings to the server.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const [receipt, evidence] = process.argv.slice(2);
if (!receipt || !evidence) throw Error('Expected a --web receipt JSON and an evidence JSONL');
const r = JSON.parse(readFileSync(receipt, 'utf8'));
const lines = readFileSync(evidence, 'utf8').trim().split(/\r?\n/).map(l => JSON.parse(l));
const events = type => lines.filter(l => l.event === type);
assert.equal(r.source, 'web');
assert.equal(r.distinctSteamAccounts, 0);
assert.equal(r.distinctSeats, 2);
assert.equal(events('verified-finish').length, 1);
const [end] = events('verified-finish');
assert(end.source === r.source && end.room === r.roomId && end.reason === r.reason && end.sameStandings);
assert(!lines.some(l => ['failure', 'page-error', 'network-error', 'client-warning'].includes(l.event)));
assert.equal(events('join')[0].room, r.roomId);
assert.equal(end.round, r.round);
assert.equal(end.replayId, r.replayIds.at(-1));
assert.equal(r.replayIds.length, r.round);
const duels = events('verified-duel');
assert.deepEqual(duels.map(d => d.replayId), r.replayIds);
assert(duels.every((d, i) => d.sameFrames && d.round === i + 1 && d.frames > 0));
for (const [seatIndex, player] of ['host', 'guest'].entries()) {
  if (events('first-screen').length || events('loss-recovered').length) {
    const screens = events('first-screen').filter(e => e.id === player);
    assert.deepEqual(screens.map(e => e.round), duels.map(d => d.round));
    assert(screens.every(e => e.first === 'battle'), 'Reward or result appeared before the battle HUD');
  }
  const logs = events('tactical-replay').filter(e => e.id === player);
  assert.deepEqual(logs.map(l => l.replayId), r.replayIds);
  assert.deepEqual(logs.map(l => l.frames), duels.map(d => d.frames));
  const position = r.standings.find(p => p.seat === seatIndex + 1);
  assert.equal(position.wins, logs.filter(l => l.outcome === 'victory').length);
  assert.equal(position.losses, logs.filter(l => l.outcome === 'defeat').length);
  assert(events('snapshot').some(l => l.id === player && l.room === r.roomId && l.phase === 'finished'));
  assert.equal(events('click').filter(l => l.id === player && l.label === '锁定出战').length, r.round);
}
const deals = events('same-stock');
assert.deepEqual(deals.map(d => d.round), duels.map(d => d.round));
assert(deals.every(({ round, offers }) =>
  offers.length === (round === 1 ? 4 : 10) && new Set(offers.map(([, id]) => id)).size === offers.length));
for (const seat of ['host', 'guest']) {
  const [pick] = events('draft').filter(e => e.id === seat);
  assert(pick?.stars === 1 && pick.options.includes(pick.hero));
  assert.deepEqual(pick.options, deals[0].offers.map(([, id]) => id));
  const bought = new Set();
  for (const event of events('purchase').filter(e => e.id === seat)) {
    const key = event.round + ':' + event.offer;
    assert(!bought.has(key));
    bought.add(key);
    assert(deals[event.round - 1].offers.some(([kind, id, price]) =>
      event.kind === kind && event.offer === id && event.price === price));
    assert(event.gold >= 0 && event.interest === Math.min(5, Math.floor(event.gold / 10)));
  }
}
if (events('relaunch').length) {
  assert(events('fresh-sync').some(e => e.id === 'guest' && e.room === r.roomId && e.round === 3));
  assert(events('rejoined').some(e => e.samePlayer && e.sameTeam && e.sameGold && e.sameShop));
}
const purchases = events('purchase');
assert(purchases.some(e => e.kind === 'hero' && e.stars > 1));
assert(purchases.some(e => e.kind === 'weapon') && purchases.some(e => e.kind === 'manual'));
assert(events('bank').some(e => e.interest > 0) && events('upgrade').some(e => e.level > 1));
const stats = ({ wins, losses, hp }) => ({ wins, losses, hp });
assert.deepEqual(end.standings.map(stats), r.standings.map(stats));
console.log(JSON.stringify({ ...r, recordingCompared: true, sharedDeals: deals.length,
  purchases: purchases.length, upgradedHeroes: purchases.filter(e => e.kind === 'hero' && e.stars > 1).length,
  matchingFrames: duels.reduce((n, d) => n + d.frames, 0),
  ...(events('first-screen').length && { battleFirstChecks: events('first-screen').length }) }));
