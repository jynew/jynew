// Read-only operator check for a specified completed match on the v3 service.
// Output deliberately omits account IDs, account names, tokens, Steam tickets and the battle seed.
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const web = args.includes('--web');
const roomId = args.find((s) => !s.startsWith('--'));
if (typeof roomId !== 'string' || !(web ? /^room_[0-9a-f]{20}$/ : /^\d{18}$/).test(roomId)) {
  throw Error('Specify a native Steam lobby ID, or use --web explicitly with a web room ID.');
}
const path = (process.env.JYX3_AUTOCHESS_DATA || '/var/lib/jyx3-auto-chess-v3/rooms.json') + '.sqlite';
const db = new DatabaseSync(path, { readOnly: true });
const found = db.prepare('SELECT payload FROM rooms WHERE id=?').get(roomId);
db.close();
if (!found) throw Error('Room missing or retention period expired');
const r = JSON.parse(found.payload);
const fail = (ok, msg) => { if (!ok) throw Error(msg); };
fail(r.source === (web ? 'web' : 'steam') && r.id === roomId, 'Transport mismatch');
fail(r.phase === 'finished' && r.battle?.final?.length === 2, 'Need a completed two-player match');
const b = r.battle;
const ids = r.players.map((p) => p.id);
fail(ids.length === 2 && (new Set(ids)).size === 2, 'Distinct seats required');
if (!web) {
  fail(BigInt(roomId) >> 52n === 24n && ids.every(id => /^76561\d{12}$/.test(id) &&
    BigInt(id) >> 32n === 0x1100001n), 'Expected a native Steam lobby and two verified Steam accounts');
  fail(r.players.every(p => ids.every(id => p.members.includes(id))), 'No mutual Steam membership at start');
}
fail(['last-standing', 'round-limit'].includes(b.reason) && b.winnerId === b.final[0].id, 'Not a regular finished match');
fail(b.round > 0 && b.history.length === b.round, 'Round history incomplete');
fail(new Set(b.final.map(p => p.id)).size === 2, 'Duplicate final rank');
const wins = [0, 0];
const replayIds = b.history.map((h, i) => {
  fail(h.round === i + 1 && ids.every((id) => h.inputs[id] === 'player'), 'Non-player or missing input at round ' + (i + 1));
  const [a, c] = ids.map((id) => h.results[id]);
  fail(a?.replayId && a.replayId === c?.replayId && a.opponentId === ids[1] && c.opponentId === ids[0],
    'Mismatched duel at round ' + (i + 1));
  assert.deepEqual([a.outcome, c.outcome].sort(), ['defeat', 'victory']);
  wins[a.outcome === 'victory' ? 0 : 1]++;
  return a.replayId;
});
const standings = b.final.map((p, i) => {
  const n = ids.indexOf(p.id);
  fail(n >= 0 && p.wins === wins[n] && p.wins + p.losses === b.round && p.missed === 0, 'Result or presence mismatch');
  return { rank: i + 1, seat: n + 1, wins: p.wins, losses: p.losses, hp: p.hp };
});
const evidence = args.find((s) => s.startsWith('--evidence='));
if (evidence) {
  fail(web, 'Use steam-qa/finish.mjs with two independent recordings for Steam');
  const lines = readFileSync(evidence.slice(11), 'utf8').trim().split(/\r?\n/).map((s) => JSON.parse(s));
  const final = lines.find((l) => l.event === 'verified-finish');
  fail(final?.source === r.source && final?.room === roomId && final?.round === b.round, 'Wrong recording');
  for (const side of ['host', 'guest']) {
    const events = lines.filter((l) => l.event === 'tactical-replay' && l.id === side);
    assert.deepEqual(events.map((l) => l.replayId), replayIds);
  }
  assert.deepEqual(final.standings.map(({ wins, losses, hp }) => ({ wins, losses, hp })),
    standings.map(({ wins, losses, hp }) => ({ wins, losses, hp })));
}
console.log(JSON.stringify({ roomId, source: r.source, distinctSeats: ids.length,
  distinctSteamAccounts: web ? 0 : ids.length, round: b.round, reason: b.reason, standings, replayIds,
  ...(!web && {
    hostSeat: ids.indexOf(r.host) + 1,
    seatRefs: ids.map(id => createHash('sha256').update(JSON.stringify([roomId, id])).digest('hex')),
    startedAt: b.startedAt,
    rounds: b.history.map(h => ({ at: h.at, winner: ids.findIndex(id => h.results[id].outcome === 'victory') + 1,
      income: ids.map(id => h.results[id].rewardGold) })),
    economy: ids.map(id => {
      const { team, shopLevel, gold } = b.stats[id];
      return { shopLevel, gold, team: team.map(({ characterId, stars, weaponId, manualId, manualLevel }) =>
        ({ characterId, stars, weaponId, manualId, manualLevel })) };
    }),
  }),
  recordingCompared: !!evidence, finishedAt: new Date(b.finishedAt).toISOString() }));
