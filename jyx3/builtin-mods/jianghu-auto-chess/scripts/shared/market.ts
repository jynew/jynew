// @mod-owned
// Shared by the MOD panels and the authority. Only the server accepts changes to a lineup.
export type StockKind = 'hero' | 'weapon' | 'manual';
export interface Offer {
  kind: StockKind;
  id: string;
  price: number;
}
export interface Fighter {
  characterId: string;
  stars: number;
  weaponId?: string;
  manualId?: string;
  manualLevel?: number;
}
export interface TeamMember extends Fighter {
  maxHp: number;
  maxMp: number;
  attack: number;
  defence: number;
  qinggong: number;
}
export interface MarketView {
  offers: Offer[];
  bought: string[];
  team: TeamMember[];
  shopLevel: number;
  capacity: number;
  upgradeCost: number | null;
  interest: number;
}
export interface Income {
  base: number;
  interest: number;
  bonus: number;
  rewardGold: number;
}

// Per-purchase increments. Every opener has an early repeat, so its first
// upgrade leaves room for a weapon or manual to compete in the early rounds.
export const STAR_GAINS = [
  { hp: 7, mp: 6, attack: 2, defence: 1, qinggong: 2, proficiency: 3 },
  { hp: 13, mp: 10, attack: 4, defence: 3, qinggong: 3, proficiency: 5 },
] as const;
export const MAX_STARS = 1 + STAR_GAINS.length;
export const MAX_MANUAL_LEVEL = 3;
export const interestOn = (gold: number) => Math.max(0, Math.min(5, Math.floor(gold / 10)));
