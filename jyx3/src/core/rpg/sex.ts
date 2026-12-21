import { t, tMod } from '../i18n';
import { CLASSIC_RULES, getModRules } from '../rules/modRules';
import { legacySexToInt, type SexDef, type SexKind } from '../schema/modSchema';

export type { SexDef, SexKind };

/** JYX2 `Sexual`: 0 male, 1 female, 2 eunuch. A MOD may define its own list in `rules.sexes`. */
export const CLASSIC_SEXES: readonly SexDef[] = CLASSIC_RULES.sexes;

/**
 * A role's sex as an int. Accepts the pre-2.0.10 strings (`'male'` / `'female'` / `'eunuch'`) that
 * older saves and MOD scripts may still write.
 */
export function normalizeSex(value: unknown): number {
  return legacySexToInt(value);
}

export function sexDefs(): readonly SexDef[] {
  return getModRules().sexes;
}

/** Engine meaning of a sex id (castration and the "woman in the party" story check use it). */
export function sexKind(value: unknown): SexKind {
  const id = normalizeSex(value);
  return sexDefs().find((s) => s.id === id)?.kind ?? 'other';
}

export function sexIdOfKind(kind: SexKind): number | undefined {
  return sexDefs().find((s) => s.kind === kind)?.id;
}

export function sexName(value: unknown): string {
  const id = normalizeSex(value);
  const def = sexDefs().find((s) => s.id === id);
  if (!def) return String(id);
  return CLASSIC_SEXES.some((s) => s.name === def.name) ? t(def.name) : tMod(def.name);
}

/** `ItemDef.needSexual`: a single sex id or a list of allowed ids; `undefined` allows everyone. */
export function matchesNeedSexual(value: unknown, need: number | number[] | undefined): boolean {
  if (need === undefined) return true;
  const id = normalizeSex(value);
  return Array.isArray(need) ? need.includes(id) : need === id;
}

/**
 * Saves written before 2.0.10 kept `sex` as `'male'` / `'female'` / `'eunuch'`; loading turns every
 * party / roster role's sex into its int id (0 / 1 / 2). Returns the same object when nothing changed.
 */
export function migrateSaveSexes<T extends { party?: Array<{ sex: unknown }>; allRoles?: Record<string, { sex: unknown }> }>(
  save: T
): T {
  const fix = <R extends { sex: unknown }>(r: R): R => (typeof r.sex === 'number' ? r : { ...r, sex: normalizeSex(r.sex) });
  const party = save.party?.map(fix);
  const allRoles = save.allRoles
    ? Object.fromEntries(Object.entries(save.allRoles).map(([k, r]) => [k, fix(r)]))
    : undefined;
  const changed =
    party?.some((r, i) => r !== save.party![i]) ||
    (allRoles && Object.keys(allRoles).some((k) => allRoles[k] !== save.allRoles![k]));
  return changed ? { ...save, ...(party ? { party } : {}), ...(allRoles ? { allRoles } : {}) } : save;
}
