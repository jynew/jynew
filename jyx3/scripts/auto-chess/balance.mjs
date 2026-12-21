// Run after build-server.ts. Offline seeded combat only, no public rooms or simulated network seats.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTactics } from '../../release/auto-chess-server/tactics.mjs';

const mod = JSON.parse(fs.readFileSync(new URL('../../release/auto-chess-server/rules.json', import.meta.url)));
const t = createTactics(mod);
const samples = Number(process.argv[2] ?? 64);
assert(Number.isInteger(samples) && samples > 0 && samples <= 2000);
const { ids } = t.market;
const counts = () => new Map(ids.map(id => [id, { wins: 0, games: 0 }]));
const solo = counts(), teams = counts();
const fighter = (characterId, extras = {}) => ({ characterId, stars: 1, ...extras });
let capped = 0, duels = 0, frames = 0;

function battle(left, right, seed) {
  const d = t.fight({ team: left }, { team: right }, seed);
  duels++;
  frames += d.playback.frames.length;
  if (d.capped) capped++;
  return d.leftWon;
}

function compare(table, left, right, seed) {
  const first = battle(left, right, seed);
  for (const squad of [left, right]) {
    for (const unit of squad) {
      const c = table.get(unit.characterId);
      c.games++;
      if (first === (squad === left)) c.wins++;
    }
  }
}

// All ordered pairs so no hero monopolizes an initiative tie. The 2v2 check uses
// four distinct heroes in a shuffled order and alternates the sides every draw.
for (const [a, id] of ids.entries()) for (const [b, other] of ids.entries()) {
  if (a === b) continue;
  for (let i = 0; i < samples; i++) {
    const seed = a * 313 + b * 229 + i * 1009 + 8380;
    compare(solo, [fighter(id)], [fighter(other)], seed);
  }
}
for (let i = 0; i < samples * ids.length * 2; i++) {
  const draft = t.market.deal(1, 3 + i * 117, 0).map(o => fighter(o.id));
  const two = draft.slice(0, 2), other = draft.slice(2);
  compare(teams, two, other, i + 1);
  compare(teams, other, two, i + 1);
}
const rate = ({ wins, games }) => (100 * wins / games).toFixed(1) + '%';
console.table(ids.map(id => ({
  id, hero: mod.characters.find(c => c.id === id).name, solo: rate(solo.get(id)), team: rate(teams.get(id)),
})));
const growth = [];
for (const item of [null, ...mod.items]) {
  const extra = item == null ? { stars: 2 } : item.type === 'weapon' ?
    { weaponId: item.id } : { manualId: item.id, manualLevel: 1 };
  let wins = 0, games = 0;
  for (const [a, id] of ids.entries()) for (let n = 0; n < samples; n++) {
    const seed = 271 * a + 1069 * n;
    const right = ids[(a + 1 + n % (ids.length - 1)) % ids.length];
    const upgraded = [fighter(id, extra)], plain = [fighter(right)];
    if (battle(upgraded, plain, seed)) wins++;
    if (!battle(plain, upgraded, seed)) wins++;
    games += 2;
  }
  growth.push({ upgrade: item?.name ?? '二星', games, wins: rate({ wins, games }) });
}
console.table(growth);
// Mirror each comparison with the same seed. An unarmed one-star opponent
// alone cannot tell us whether a duplicate crowds out the other purchases.
const weapons = mod.items.filter(i => i.type === 'weapon');
const manuals = mod.items.filter(i => i.type === 'manual');
// Cycle through all ordered pairs without the upgraded hero. The first
// opponent rotates every sample and the gap changes after every full rotation.
const targets = ids.map(hero => ids.filter(id => id !== hero));
function matchup(a, n) {
  const pool = targets[a];
  const first = n % pool.length;
  const gap = 1 + Math.floor(n / pool.length) % (pool.length - 1);
  return [pool[first], pool[(first + gap) % pool.length]];
}
for (const [a, pool] of targets.entries()) {
  const count = pool.length * (pool.length - 1);
  const pairs = new Set();
  for (let n = 0; n < count; n++) {
    const pair = matchup(a, n);
    assert.equal(new Set([ids[a], ...pair]).size, 3);
    pairs.add(JSON.stringify(pair));
  }
  assert.equal(pairs.size, count);
}
const comparisons = [
  ['二星对一星神兵', 2, (id, _, n) => [fighter(id, { weaponId: weapons[n % weapons.length].id })]],
  ['二星对一星秘籍', 2, (id, _, n) => [fighter(id, { manualId: manuals[n % manuals.length].id, manualLevel: 1 })]],
  ['二星对两名一星', 2, (id, other) => [fighter(id), fighter(other)]],
  ['三星对两名一星', 3, (id, other) => [fighter(id), fighter(other)]],
];
console.table(comparisons.map(([scenario, stars, opponents]) => {
  let wins = 0, games = 0;
  for (const [a, id] of ids.entries()) for (let n = 0; n < samples; n++) {
    const seed = a * 137 + n * 325;
    const right = opponents(...matchup(a, n), n);
    const left = [fighter(id, { stars })];
    if (battle(left, right, seed)) wins++;
    if (!battle(right, left, seed)) wins++;
    games += 2;
  }
  return { scenario, games, wins: rate({ wins, games }) };
}));
console.log({ duels, capped, frames });
assert.equal(capped, 0, 'Check for unreachable opponents or exhausted skills');
