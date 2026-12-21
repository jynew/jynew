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
const stats = ({ wins, losses, hp }) => ({ wins, losses, hp });
assert.deepEqual(end.standings.map(stats), r.standings.map(stats));
console.log(JSON.stringify({ ...r, recordingCompared: true, matchingFrames: duels.reduce((n, d) => n + d.frames, 0),
  ...(events('first-screen').length && { battleFirstChecks: events('first-screen').length }) }));
