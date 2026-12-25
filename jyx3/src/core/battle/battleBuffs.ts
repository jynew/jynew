/**
 * Battle buffs declared by a MOD (`data/buffs.json`, `ModPackage.buffs`).
 *
 * A unit holds stacks in `BattleUnit.buffs[id]` and, for buffs with a duration, the turns left in
 * `BattleUnit.buffTurns[id]`. The engine ticks declared buffs on their bearer's turn (per-turn HP / MP /
 * poison, countdown, expiry), adds their per-stack numbers to attack, defence, move and damage, and
 * shows them in the HUD. Stacks of an id with no definition belong to the MOD's scripts: the engine
 * never ticks them, and the HUD leaves them out (ids are not meant for players).
 */
import type { BuffDef, BuffStats } from '../schema/modSchema';

/** The slice of a battle unit buffs read and write (keeps this module free of the battle engine). */
export interface BuffBearer {
  buffs?: Record<string, number>;
  buffTurns?: Record<string, number>;
}

export const DEFAULT_BUFF_MAX_STACKS = 99;

let defsSource: () => readonly BuffDef[] | undefined = () => undefined;
let cache: { src: readonly BuffDef[] | undefined; byId: Map<string, BuffDef> } = { src: undefined, byId: new Map() };

/** Where buff definitions come from (the active MOD); set once by the game store. */
export function setBuffDefSource(source: () => readonly BuffDef[] | undefined): void {
  defsSource = source;
}

function byId(): Map<string, BuffDef> {
  const src = defsSource();
  if (src !== cache.src) cache = { src, byId: new Map((src ?? []).map((d) => [d.id, d])) };
  return cache.byId;
}

export function getBuffDef(buffId: string): BuffDef | undefined {
  return byId().get(String(buffId));
}

export function listBuffDefs(): BuffDef[] {
  return [...byId().values()];
}

export interface ApplyBuffOptions {
  /** Stacks to apply (default 1). */
  stacks?: number;
  /** Turns it lasts; default the definition's `duration`. 0 or less = until removed. */
  turns?: number;
}

/**
 * Applies a buff by its definition's rules: stacking (`add` / `max` / `replace`), the stack cap and the
 * duration (reset on every application). Returns the stacks now held.
 */
export function applyBuffToBearer(unit: BuffBearer, buffId: string, opts: ApplyBuffOptions = {}): number {
  const id = String(buffId);
  const def = getBuffDef(id);
  const add = Math.trunc(Number(opts.stacks ?? 1));
  if (!Number.isFinite(add) || add <= 0) return unit.buffs?.[id] ?? 0;
  const cur = unit.buffs?.[id] ?? 0;
  const mode = def?.stacking ?? 'add';
  const raw = mode === 'add' ? cur + add : mode === 'max' ? Math.max(cur, add) : add;
  const next = Math.min(def?.maxStacks ?? DEFAULT_BUFF_MAX_STACKS, raw);
  unit.buffs = { ...(unit.buffs ?? {}), [id]: next };
  setBuffTurnsOn(unit, id, opts.turns ?? def?.duration);
  return next;
}

/** Sets (or clears, with 0 / undefined) the turns left of a buff the unit holds. */
export function setBuffTurnsOn(unit: BuffBearer, buffId: string, turns: number | undefined | null): void {
  const id = String(buffId);
  const n = Math.trunc(Number(turns));
  if (Number.isFinite(n) && n > 0 && (unit.buffs?.[id] ?? 0) > 0) {
    unit.buffTurns = { ...(unit.buffTurns ?? {}), [id]: n };
  } else if (unit.buffTurns && id in unit.buffTurns) {
    const rest = { ...unit.buffTurns };
    delete rest[id];
    unit.buffTurns = Object.keys(rest).length ? rest : undefined;
  }
}

/** Drops countdowns of buffs the unit no longer holds. */
export function pruneBuffTurns(unit: BuffBearer): void {
  if (!unit.buffTurns) return;
  const kept = Object.fromEntries(Object.entries(unit.buffTurns).filter(([id, n]) => (unit.buffs?.[id] ?? 0) > 0 && n > 0));
  unit.buffTurns = Object.keys(kept).length ? kept : undefined;
}

export type BuffStatTotals = Required<
  Pick<BuffStats, 'attack' | 'defence' | 'qinggong' | 'movePoints' | 'damageDealtPct' | 'damageTakenPct'>
>;

export const EMPTY_BUFF_STATS: Readonly<BuffStatTotals> = Object.freeze({
  attack: 0,
  defence: 0,
  qinggong: 0,
  movePoints: 0,
  damageDealtPct: 0,
  damageTakenPct: 0,
});

/** Per-stack numbers of every declared buff the unit holds, multiplied by its stacks. */
export function sumBuffStats(unit: BuffBearer): BuffStatTotals {
  const out: BuffStatTotals = { ...EMPTY_BUFF_STATS };
  for (const [id, stacks] of Object.entries(unit.buffs ?? {})) {
    if (!(stacks > 0)) continue;
    const per = getBuffDef(id)?.perStack;
    if (!per) continue;
    for (const key of Object.keys(out) as (keyof BuffStatTotals)[]) out[key] += (per[key] ?? 0) * stacks;
  }
  return out;
}

/** Scales a skill's damage by the caster's dealt% and the target's taken% (never below 0). */
export function scaleDamageByBuffs(damage: number, dealtPct: number, takenPct: number): number {
  if (!dealtPct && !takenPct) return damage;
  const factor = Math.max(0, 100 + dealtPct + takenPct);
  const v = Math.trunc((damage * factor) / 100);
  return damage > 0 && factor > 0 ? Math.max(1, v) : Math.max(0, v);
}

/** What one buff does on a tick: deltas to apply and the stacks / turns it keeps afterwards. */
export interface BuffTickOutcome {
  hp: number;
  mp: number;
  poison: number;
  /** Stacks after the tick (0 removes the buff). */
  stacks: number;
  /** Turns left after the tick; `undefined` = no countdown. */
  turns?: number;
  /** The duration ran out on this tick. */
  expired: boolean;
}

/** The engine's default tick of a declared buff (per-turn effects, countdown, expiry). */
export function defaultBuffTick(def: BuffDef, stacks: number, turns: number | undefined): BuffTickOutcome {
  const per = def.perStack ?? {};
  const out: BuffTickOutcome = {
    hp: Math.trunc((per.hpPerTurn ?? 0) * stacks),
    mp: Math.trunc((per.mpPerTurn ?? 0) * stacks),
    poison: Math.trunc((per.poisonPerTurn ?? 0) * stacks),
    stacks,
    turns,
    expired: false,
  };
  if (turns === undefined) return out;
  const left = turns - 1;
  if (left > 0) {
    out.turns = left;
    return out;
  }
  out.expired = true;
  if (def.expire === 'oneStack' && stacks > 1) {
    out.stacks = stacks - 1;
    out.turns = def.duration;
  } else {
    out.stacks = 0;
    out.turns = undefined;
  }
  return out;
}

/** A buff as the HUD shows it. */
export interface BuffBadge {
  id: string;
  name: string;
  stacks: number;
  turns?: number;
  icon?: string;
  /** HUD text (rich, `$n` already replaced); an empty string shows nothing. */
  text?: string;
  /** Original unexpanded `BuffDef.text` template (for localization before `$n` substitution). */
  rawText?: string;
  /** Whether stack counts should be displayed (derived from `$n` when `BuffDef.text` is defined). */
  showStacks?: boolean;
  kind: 'buff' | 'debuff' | 'neutral';
  color?: string;
  description?: string;
  /** No definition: a script-managed id, not shown to players. */
  undeclared?: boolean;
}

const BUFF_COLOR_TAG_RE = /<color\s*=\s*(['"]?)([^'"\s>]+)\1\s*>/i;
const BUFF_RICH_TAG_RE = /<\/?(?:color|size|b|i)(?:=[^>]*)?>/gi;

/** Extracts the first `<color=...>` value from `BuffDef.text`, if any. */
export const extractBuffTextColor = (text: string | undefined): string | undefined => {
  if (!text) return undefined;
  const m = BUFF_COLOR_TAG_RE.exec(text);
  const val = m?.[2]?.trim();
  return val || undefined;
};

/** Strips Unity/Wuxia rich-text tags from a buff label. */
export const stripBuffRichText = (text: string): string => text.replace(BUFF_RICH_TAG_RE, '').trim();

/** True when `BuffDef.text` is explicitly defined and renders no visible characters. */
export const isEmptyBuffText = (text: string | undefined): boolean =>
  text !== undefined && stripBuffRichText(text) === '';

/** `BuffDef.text` with `$n` replaced by the stacks. */
export const fillBuffText = (text: string, stacks: number): string => text.replaceAll('$n', String(stacks));

/** Buffs a unit holds, in HUD order (declared ones first, hidden ones left out). */
export function listBuffBadges(unit: BuffBearer): BuffBadge[] {
  const badges: BuffBadge[] = [];
  for (const [id, stacks] of Object.entries(unit.buffs ?? {})) {
    if (!(stacks > 0)) continue;
    const def = getBuffDef(id);
    if (def?.hidden) continue;
    badges.push(
      def
        ? {
            id,
            name: def.name,
            stacks,
            turns: unit.buffTurns?.[id],
            icon: def.icon,
            ...(def.text !== undefined
              ? { text: fillBuffText(def.text, stacks), rawText: def.text }
              : {}),
            showStacks: def.text !== undefined ? def.text.includes('$n') : true,
            kind: def.kind ?? 'neutral',
            color: extractBuffTextColor(def.text) ?? def.color,
            description: def.description,
          }
        : { id, name: id, stacks, showStacks: true, kind: 'neutral', undeclared: true }
    );
  }
  return badges.sort((a, b) => Number(Boolean(a.undeclared)) - Number(Boolean(b.undeclared)));
}
