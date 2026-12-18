import type { ModPackage } from '../schema/modSchema';
import { overridable } from './engineOverrides';

export interface ParsedScriptTrigger {
  kind: 'disabled' | 'api' | 'script' | 'eventGraph';
  raw: string;
  scriptKey?: string;
  exportName?: string;
  apiName?: string;
  eventGraphId?: string;
}

/**
 * Normalizes a script key by stripping leading `./` or `/` and trailing `.ts`/`.lua`.
 */
export function normalizeScriptKey(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/|\/)+/, '')
    .replace(/^scripts\//i, '')
    .replace(/\.(ts|tsx|js|lua)$/i, '');
}

/**
 * Returns the active TypeScript script map of a MOD.
 */
export function getModScriptsMap(mod: Pick<ModPackage, 'scripts'>): Record<string, string> {
  return mod.scripts ?? {};
}

/**
 * Resolves the boot entry script key for a MOD (`mod.entryScript` or `'index'` if present).
 */
export function resolveModEntryScriptKey(
  mod: Pick<ModPackage, 'scripts' | 'entryScript'>
): string | null {
  const scripts = mod.scripts ?? {};
  if (mod.entryScript && mod.entryScript.trim()) {
    return normalizeScriptKey(mod.entryScript);
  }
  if (typeof scripts['index'] === 'string') {
    return 'index';
  }
  return null;
}

/**
 * Resolves an event trigger string from SceneNpc / SceneTrigger / SceneChest / ItemDef.
 *
 * Supported formats (100% backward compatible with legacy JYX2/JYX3 scene JSONs):
 * - `""` / `"-1"` / `"lua:-1"` / `"ts:-1"` -> disabled
 * - `"api:OpenFortunePavilion"` -> custom API invocation
 * - `"ts:events/wumingshangu#talkNanXian"` -> TS script `events/wumingshangu`, export `talkNanXian`
 * - `"events/wumingshangu#talkNanXian"` -> TS script `events/wumingshangu`, export `talkNanXian`
 * - `"lua:0"` -> resolves to `events/0` (or `0` fallback), export `run`
 * - `"lua:wumingshangu.TalkNanXian"` / `"lua:wumingshangu:TalkNanXian"` -> resolves to
 *   `events/wumingshangu` (or `wumingshangu`), export `TalkNanXian`
 * - Any other non-empty ID -> EventGraph ID (if present in `mod.eventGraphs`)
 */
function parseEventTriggerRefImpl(
  rawRef: string | undefined | null,
  availableScripts?: Record<string, string>,
  availableEventGraphIds?: Set<string>
): ParsedScriptTrigger {
  const raw = String(rawRef ?? '').trim();
  if (!raw || raw === '-1' || raw === 'lua:-1' || raw === 'ts:-1') {
    return { kind: 'disabled', raw };
  }

  if (raw.startsWith('api:')) {
    const apiName = raw.slice(4).trim();
    return apiName ? { kind: 'api', raw, apiName } : { kind: 'disabled', raw };
  }

  const pickExistingKey = (candidate: string): string => {
    const norm = normalizeScriptKey(candidate);
    if (!availableScripts) return norm;
    if (norm in availableScripts) return norm;
    const withEvents = norm.startsWith('events/') ? norm : `events/${norm}`;
    if (withEvents in availableScripts) return withEvents;
    const withoutEvents = norm.startsWith('events/') ? norm.slice('events/'.length) : norm;
    if (withoutEvents in availableScripts) return withoutEvents;
    return norm;
  };

  // Explicit `ts:` prefix or `#export` syntax
  if (raw.startsWith('ts:') || raw.includes('#')) {
    const body = raw.startsWith('ts:') ? raw.slice(3).trim() : raw;
    if (!body || body === '-1') return { kind: 'disabled', raw };
    const hashIdx = body.indexOf('#');
    if (hashIdx >= 0) {
      const keyPart = body.slice(0, hashIdx).trim();
      const exportPart = body.slice(hashIdx + 1).trim();
      return {
        kind: 'script',
        raw,
        scriptKey: pickExistingKey(keyPart),
        exportName: exportPart || undefined,
      };
    }
    return {
      kind: 'script',
      raw,
      scriptKey: pickExistingKey(body),
    };
  }

  // Legacy `lua:<key>` / `lua:<key>:<fn>` / `lua:<key>.<fn>`
  if (raw.startsWith('lua:')) {
    const body = raw.slice(4).trim();
    if (!body || body === '-1') return { kind: 'disabled', raw };
    const colonIdx = body.indexOf(':');
    if (colonIdx > 0) {
      return {
        kind: 'script',
        raw,
        scriptKey: pickExistingKey(body.slice(0, colonIdx)),
        exportName: body.slice(colonIdx + 1).trim() || undefined,
      };
    }
    const dotIdx = body.indexOf('.');
    if (dotIdx > 0) {
      const keyPart = body.slice(0, dotIdx);
      const exportPart = body.slice(dotIdx + 1).trim();
      return {
        kind: 'script',
        raw,
        scriptKey: pickExistingKey(keyPart),
        exportName: exportPart || undefined,
      };
    }
    return {
      kind: 'script',
      raw,
      scriptKey: pickExistingKey(body),
    };
  }

  // EventGraph match takes precedence for plain IDs
  if (availableEventGraphIds?.has(raw)) {
    return { kind: 'eventGraph', raw, eventGraphId: raw };
  }

  // Direct script key match (e.g. "events/intro")
  if (availableScripts) {
    const norm = normalizeScriptKey(raw);
    if (norm in availableScripts || `events/${norm}` in availableScripts) {
      return { kind: 'script', raw, scriptKey: pickExistingKey(norm) };
    }
  }

  return { kind: 'eventGraph', raw, eventGraphId: raw };
}

/** Overridable by engine-level MODs as `events.parseTriggerRef`. */
export const parseEventTriggerRef = overridable('events.parseTriggerRef', parseEventTriggerRefImpl);

/**
 * Deterministic 64-bit FNV-1a hex hash of all MOD scripts for trust verification & change detection.
 */
export function computeScriptsContentHash(scripts: Record<string, string> | undefined): string {
  if (!scripts) return 'empty';
  const keys = Object.keys(scripts).sort();
  if (keys.length === 0) return 'empty';
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const feed = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= c + ((i & 0xff) << 1);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
  };
  for (const k of keys) {
    feed(k);
    feed('\0');
    feed(scripts[k] ?? '');
    feed('\u0001');
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}
