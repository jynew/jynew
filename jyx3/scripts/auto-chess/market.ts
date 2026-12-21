import type { ModPackage } from '../../src/core/schema/modSchema';
import {
  MAX_MANUAL_LEVEL, MAX_STARS, interestOn,
  type Fighter, type Offer, type Income,
} from '../../builtin-mods/jianghu-auto-chess/scripts/shared/market';

type Account = {
  gold: number;
  team: Fighter[];
  shopLevel: number;
  bought: string[];
};
type Order = { offerId?: unknown; target?: unknown; level?: unknown };
const UPGRADE_COSTS = [8, 12];
const capacity = (p: Account) => p.shopLevel + 1;
const upgradeCost = (p: Account) => UPGRADE_COSTS[p.shopLevel - 1] ?? null;

export function randomFor(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let z = Math.imul(x ^ (x >>> 15), x | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], roll: () => number) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(roll() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createMarket(mod: ModPackage) {
  const npcIds = new Set(mod.scenes.flatMap(s => s.npcs.map(npc => npc.characterId)));
  const ids = mod.characters.filter(c => !npcIds.has(c.id)).map(c => c.id);
  const weapons = mod.items.filter(i => i.type === 'weapon');
  const manuals = mod.items.filter(i => i.type === 'manual');
  const pool = [...ids, ...weapons.map(i => i.id), ...manuals.map(i => i.id)];
  if (ids.length < 6 || weapons.length < 3 || manuals.length < 3 || new Set(pool).size !== pool.length ||
    manuals.some(m => !mod.skills.some(s => s.id === m.teachesSkillId))) {
    throw Error('Invalid roster, weapon or manual pool');
  }

  function deal(round: number, openingSeed: number, roundSeed: number): Offer[] {
    // Same faces, prices and chances for every seat. Each opener is guaranteed to
    // return exactly once across rounds 2 and 3, even if nobody picked that hero.
    const roster = shuffled(ids, randomFor(openingSeed));
    const roll = randomFor(roundSeed);
    const heroes = (names: string[], price: number): Offer[] =>
      names.map(id => ({ id, kind: 'hero', price }));
    if (round === 1) return heroes(roster.slice(0, 4), 0);
    const names = round <= 3 ? shuffled([
      ...roster.slice((round - 2) * 2, (round - 1) * 2),
      ...shuffled(roster.slice(4), roll).slice(0, 2),
    ], roll) : shuffled(roster, roll).slice(0, 4);
    return [
      ...heroes(names, 4),
      ...shuffled(weapons, roll).slice(0, 3).map(({ id, price }) => ({ kind: 'weapon' as const, id, price })),
      ...shuffled(manuals, roll).slice(0, 3).map(({ id, price }) => ({ kind: 'manual' as const, id, price })),
    ];
  }
  return { ids, deal, trade, describe, income };
}

function describe(p: Account) {
  return {
    bought: [...p.bought], shopLevel: p.shopLevel, capacity: capacity(p),
    upgradeCost: upgradeCost(p), interest: interestOn(p.gold),
  };
}

// Orders name a server offer or the exact next shop level. Returning false is
// an idempotent replay. All rejects precede mutation, including lost-ACK retries.
function trade(p: Account, offers: Offer[], action: string, order: Order): true | false | string {
  if (action === 'battle/upgrade') {
    if (order.level === p.shopLevel) return false;
    const cost = upgradeCost(p);
    if (cost == null || order.level !== p.shopLevel + 1) return 'invalid-upgrade';
    if (p.gold < cost) return 'insufficient-gold';
    p.gold -= cost;
    p.shopLevel++;
    return true;
  }
  const offer = offers.find(o => o.id === order.offerId);
  if (!offer) return 'unknown-offer';
  const { id, kind, price } = offer;
  if (action === 'battle/pick') {
    if (p.team[0]?.characterId === id) return false;
    if (kind !== 'hero' || price !== 0 || p.team[0]?.characterId !== order.target) return 'invalid-pick';
    p.team = [{ characterId: id, stars: 1 }];
    return true;
  }
  if (p.bought.includes(id)) return false;
  if (p.gold < price) return 'insufficient-gold';
  const recipient = p.team.find(m => m.characterId === order.target);
  if (kind === 'hero') {
    const member = p.team.find(m => m.characterId === id);
    if (member) {
      if (member.stars >= MAX_STARS) return 'max-stars';
      member.stars++;
    } else if (p.team.length < capacity(p)) {
      p.team.push({ characterId: id, stars: 1 });
    } else {
      // The seat retains its gear and studied manual. Its old hero and stars leave.
      if (!recipient) return 'team-full';
      recipient.characterId = id;
      recipient.stars = 1;
    }
  } else {
    if (!recipient) return 'unknown-target';
    if (kind === 'weapon') {
      if (recipient.weaponId === id) return 'already-equipped';
      recipient.weaponId = id;
    } else {
      const level = recipient.manualId === id ? (recipient.manualLevel ?? 0) + 1 : 1;
      if (level > MAX_MANUAL_LEVEL) return 'manual-mastered';
      recipient.manualId = id;
      recipient.manualLevel = level;
    }
  }
  p.bought.push(id);
  p.gold -= price;
  return true;
}

// Interest sees the unspent prep balance, before income or bonuses. Losses earn
// a small catch-up bonus instead of amplifying an early win into a shopping lead.
function income(p: Account, outcome: 'victory' | 'defeat' | 'bye', lossStreak: number): Income {
  const base = 6;
  const interest = interestOn(p.gold);
  const bonus = outcome === 'victory' ? 1 : outcome === 'defeat' ? Math.min(2, Math.max(0, lossStreak - 1)) : 0;
  const rewardGold = base + interest + bonus;
  p.gold += rewardGold;
  return { base, interest, bonus, rewardGold };
}
