import type { ModPackage } from '../core/schema/modSchema';
import { computeScriptsContentHash } from '../core/runtime/triggerResolver';
import {
  detectRuntimePlatform,
  normalizePermissions,
  type ModTrustSource,
  type RuntimePlatform,
} from '../core/runtime/enginePermissionPolicy';
import { isTauriRuntime } from './storage';

/**
 * Engine permission grants, kept apart from the ordinary script trust store so an old
 * "run scripts" approval can never be read as an engine grant. A grant matches only while the
 * MOD id, script hash and requested permissions all stay the same.
 */
export const ENGINE_TRUST_STORAGE_KEY = 'jyx3_engine_trust_v1';
export const ALLOW_ONLINE_ENGINE_MODS_KEY = 'jyx3_allow_online_engine_mods_v1';

export interface EngineTrustRecord {
  scriptHash: string;
  permissions: string[];
  grantedAt: string;
  modName?: string;
}

function readMap(): Record<string, EngineTrustRecord> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ENGINE_TRUST_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, EngineTrustRecord>) : {};
  } catch {
    return {};
  }
}

function writeMap(map: Record<string, EngineTrustRecord>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ENGINE_TRUST_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // storage full or unavailable: the grant simply is not remembered
  }
}

const permsKey = (perms: readonly string[] | undefined) => normalizePermissions(perms).join(',');

export function isEngineTrusted(mod: ModPackage): boolean {
  const rec = readMap()[mod.meta.id];
  if (!rec) return false;
  return (
    rec.scriptHash === computeScriptsContentHash(mod.scripts) &&
    permsKey(rec.permissions) === permsKey(mod.meta.permissions)
  );
}

export function rememberEngineTrust(mod: ModPackage): void {
  const map = readMap();
  map[mod.meta.id] = {
    scriptHash: computeScriptsContentHash(mod.scripts),
    permissions: normalizePermissions(mod.meta.permissions),
    grantedAt: new Date().toISOString(),
    modName: mod.meta.name,
  };
  writeMap(map);
}

export function getEngineTrust(modId: string): EngineTrustRecord | null {
  return readMap()[modId] ?? null;
}

export function revokeEngineTrust(modId: string): boolean {
  const map = readMap();
  if (!map[modId]) return false;
  delete map[modId];
  writeMap(map);
  return true;
}

export function readAllowOnlineEngineMods(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(ALLOW_ONLINE_ENGINE_MODS_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeAllowOnlineEngineMods(allow: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (allow) localStorage.setItem(ALLOW_ONLINE_ENGINE_MODS_KEY, '1');
    else localStorage.removeItem(ALLOW_ONLINE_ENGINE_MODS_KEY);
  } catch {
    // ignore
  }
}

export function getRuntimePlatform(): RuntimePlatform {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  return detectRuntimePlatform({
    isTauri: isTauriRuntime(),
    userAgent: nav?.userAgent ?? '',
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
  });
}

/** Maps the active MOD origin onto the trust categories of the permission policy. */
export function resolveModTrustSource(
  origin: { sourceKind?: string; binding?: { clonedFrom?: unknown } } | null | undefined
): ModTrustSource {
  if (!origin) return 'external';
  if (origin.sourceKind === 'builtin') return 'builtin';
  if (origin.sourceKind === 'local') return origin.binding?.clonedFrom ? 'local-cloned' : 'local';
  return 'external';
}
