/** Pure helpers of the MOD role sheet (`RoleSheet.tsx`). */
import {
  toLuaArray,
  type RolePanelExtraTab,
  type RoleSheetAttr,
  type RoleSheetExtra,
  type RoleSheetSkillView,
} from '../../core/extensions/coreHookTypes';

/** `attrs` → grid cells; drops malformed entries (Lua tables, missing labels). */
export function sheetAttrs(extra: RoleSheetExtra | null | undefined): RoleSheetAttr[] {
  return toLuaArray<RoleSheetAttr>(extra?.attrs).filter(
    (a) => a && typeof a === 'object' && (a.label != null || a.wide)
  );
}

/** Pages of the sheet: the martial-arts list (`null` id) and the MOD `tabs`. */
export function sheetPages(extra: RoleSheetExtra | null | undefined): RolePanelExtraTab[] {
  return toLuaArray<RolePanelExtraTab>(extra?.tabs).filter((t) => t && t.id != null);
}

export function sheetSkillViews(extra: RoleSheetExtra | null | undefined): RoleSheetSkillView[] {
  return toLuaArray<RoleSheetSkillView>(extra?.skillViews).filter((v) => v && v.id != null);
}

/** Next enabled page after `current` (`null` = martial arts), wrapping around. */
export function nextSheetPage(pages: RolePanelExtraTab[], current: string | null, withSkills = true): string | null {
  const ids: Array<string | null> = [
    ...(withSkills ? [null] : []),
    ...pages.filter((p) => !p.disabled).map((p) => String(p.id)),
  ];
  if (!ids.length) return null;
  const at = ids.indexOf(current);
  return ids[(at + 1) % ids.length];
}

/** Slices a list of skills into pages; `pageSize <= 0` disables pagination. */
export function paginateSkills<T>(
  items: readonly T[],
  page: number,
  pageSize: number
): { items: T[]; page: number; totalPages: number } {
  if (!Number.isFinite(pageSize) || pageSize <= 0) {
    return { items: [...items], page: 0, totalPages: 1 };
  }
  const size = Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  const clamped = Math.max(0, Math.min(totalPages - 1, Math.floor(Number(page) || 0)));
  return {
    items: items.slice(clamped * size, clamped * size + size),
    page: clamped,
    totalPages,
  };
}
