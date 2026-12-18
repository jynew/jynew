/**
 * Who may grant the `engine` permission, per platform and MOD source
 * (design: `docs/ENGINE_MOD_PERMISSION_DESIGN.md` §4 and §11.2).
 *
 * The UI only reads this table, so platform policy changes happen in one place. Pure TS.
 */

export const MOD_PERMISSIONS = ['engine'] as const;
export type ModPermission = (typeof MOD_PERMISSIONS)[number];

/** Runtime platform. All of them share the same frontend bundle. */
export type RuntimePlatform = 'web' | 'desktop' | 'android' | 'ios';

/**
 * Where the running MOD came from, from the trust point of view:
 * - `builtin`: shipped with the game;
 * - `local`: a local workspace authored on this device;
 * - `local-cloned`: a local workspace cloned from an online MOD (`clonedFrom` set);
 * - `external`: remote catalog, imported file, IndexedDB package or Steam Workshop.
 */
export type ModTrustSource = 'builtin' | 'local' | 'local-cloned' | 'external';

/**
 * - `auto`: grant without asking;
 * - `prompt`: show the engine permission dialog;
 * - `disabled-by-setting`: the user has not enabled online engine MODs (dialog offers only
 *   standard mode and points to the setting);
 * - `blocked-by-platform`: never grantable on this platform (setting hidden).
 */
export type EnginePermissionDecision = 'auto' | 'prompt' | 'disabled-by-setting' | 'blocked-by-platform';

export interface EnginePermissionContext {
  platform: RuntimePlatform;
  source: ModTrustSource;
  /** Global setting "allow online MODs to request engine permission" (default off). */
  allowOnlineEngineMods: boolean;
}

/**
 * Platforms where engine MODs from outside the device are never allowed. iOS: App Review
 * Guideline 2.5.2 forbids downloading code that changes the app's features; check the
 * current guideline text before shipping.
 */
const BLOCK_DOWNLOADED_ENGINE_MODS: ReadonlySet<RuntimePlatform> = new Set(['ios']);

export function platformAllowsOnlineEngineMods(platform: RuntimePlatform): boolean {
  return !BLOCK_DOWNLOADED_ENGINE_MODS.has(platform);
}

export function decideEnginePermission(ctx: EnginePermissionContext): EnginePermissionDecision {
  switch (ctx.source) {
    case 'builtin':
    case 'local':
      return 'auto';
    case 'local-cloned':
      return platformAllowsOnlineEngineMods(ctx.platform) ? 'prompt' : 'blocked-by-platform';
    case 'external':
      if (!platformAllowsOnlineEngineMods(ctx.platform)) return 'blocked-by-platform';
      return ctx.allowOnlineEngineMods ? 'prompt' : 'disabled-by-setting';
  }
}

export function normalizePermissions(list: readonly string[] | undefined | null): ModPermission[] {
  const allowed = new Set<string>(MOD_PERMISSIONS);
  return [...new Set((list ?? []).filter((p) => allowed.has(p)))].sort() as ModPermission[];
}

export function hasEnginePermission(list: readonly string[] | undefined | null): boolean {
  return normalizePermissions(list).includes('engine');
}

/**
 * Detects the platform from Tauri presence and the user agent. Pure function so it is
 * testable; callers pass `navigator.userAgent` and touch support.
 */
export function detectRuntimePlatform(input: {
  isTauri: boolean;
  userAgent: string;
  maxTouchPoints?: number;
}): RuntimePlatform {
  const ua = input.userAgent || '';
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (input.maxTouchPoints ?? 0) > 1);
  const isAndroid = /Android/i.test(ua);
  if (input.isTauri) {
    if (isIos) return 'ios';
    if (isAndroid) return 'android';
    return 'desktop';
  }
  // A plain browser on any device follows the web policy, except iOS Safari which shares
  // the iOS build's constraints only when packaged; the web build is not an App Store app.
  return 'web';
}
