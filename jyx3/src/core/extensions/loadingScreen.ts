import { t, tMod } from '../i18n';
import type { ModPackage } from '../schema/modSchema';
import { BUILTIN_MOD_DESCRIPTORS } from '../store/builtinModsMeta';
import {
  toLuaArray,
  type CoreHookInvoker,
  type LoadingScreenConfig,
  type LoadingScreenContext,
  type LoadingScreenKind,
  type LoadingScreenTheme,
} from './coreHookTypes';

export interface ResolvedLoadingScreenState {
  backgroundUrl?: string;
  /** True when a custom background was supplied by `ui.getLoadingScreen`, scene/battle `loadingImageUrl`, or MOD loading image pools. */
  hasCustomBackground: boolean;
  backgroundFit: 'cover' | 'contain';
  backgroundColor: string;
  overlayOpacity: number;
  logoUrl?: string;
  title: string;
  subtitle?: string;
  seal?: string;
  tip?: string;
  loadingText: string;
  theme: LoadingScreenTheme;
  accentColor: string;
  hideProgressBar: boolean;
}

/**
 * Resolves the default poster image URL for a MOD:
 * 1. Explicit `jyx2Meta.titleBgUrl` on the MOD package (supports custom local assets like `assets/ui/poster.png`)
 * 2. Matching built-in descriptor `coverUrl` (`jyx2-banner.png` / `sample-banner.png` / `roguelike-banner.png`)
 */
export function resolveDefaultModPosterUrl(mod: ModPackage): string | undefined {
  const explicitBg = mod.jyx2Meta?.titleBgUrl?.trim();
  if (explicitBg) return explicitBg;

  const modIdLower = (mod.meta.id || '').trim().toLowerCase();
  for (const desc of Object.values(BUILTIN_MOD_DESCRIPTORS)) {
    if (
      desc.id.toLowerCase() === modIdLower ||
      modIdLower.startsWith(`${desc.id.toLowerCase()}-`)
    ) {
      if (desc.coverUrl) return desc.coverUrl;
    }
  }
  return undefined;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp01(val: number, fallback: number): number {
  return Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : fallback;
}

/**
 * Resolves the final loading screen presentation by combining sensible poster-first defaults
 * with any programmatic override returned by the MOD's `'ui.getLoadingScreen'` hook.
 */
export function resolveLoadingScreenState(params: {
  mod: ModPackage;
  kind: LoadingScreenKind;
  sceneId?: string;
  sceneName?: string;
  battleId?: string;
  battleName?: string;
  runtime?: Record<string, unknown>;
  hooks?: CoreHookInvoker | null;
  seed?: string;
}): ResolvedLoadingScreenState {
  const { mod, kind, sceneId, sceneName, battleId, battleName, runtime, hooks, seed } = params;
  const defaultPosterUrl = resolveDefaultModPosterUrl(mod);

  const ctx: LoadingScreenContext = {
    kind,
    sceneId,
    sceneName,
    battleId,
    battleName,
    defaultPosterUrl,
    mod: {
      id: mod.meta.id,
      name: mod.meta.name,
      version: mod.meta.version,
      author: mod.meta.author,
      description: mod.meta.description,
    },
    runtime,
  };

  let custom: LoadingScreenConfig | null | undefined = null;
  if (hooks?.hasHook('ui.getLoadingScreen')) {
    custom = hooks.invokeHookSync(
      'ui.getLoadingScreen',
      ctx as unknown as Record<string, unknown>,
      () => null
    ) as LoadingScreenConfig | null | undefined;
  }

  const theme: LoadingScreenTheme =
    custom?.theme === 'minimal' || custom?.theme === 'cinematic' || custom?.theme === 'poster'
      ? custom.theme
      : 'poster';

  const sceneObj = sceneId ? mod.scenes.find((s) => s.id === sceneId) : undefined;
  const battleObj = battleId ? mod.battles.find((b) => b.id === battleId) : undefined;
  const battleSceneObj =
    kind === 'battle' && battleObj?.sceneId
      ? mod.scenes.find((s) => s.id === battleObj.sceneId)
      : sceneObj;

  const dedicatedBg = (
    kind === 'battle'
      ? battleObj?.loadingImageUrl?.trim() ||
        (battleSceneObj?.isBattleScene ? battleSceneObj.loadingImageUrl?.trim() : undefined)
      : kind === 'scene'
        ? sceneObj?.loadingImageUrl?.trim()
        : undefined
  ) || undefined;

  const cleanList = (arr?: readonly string[]): string[] =>
    (arr ?? []).map((x) => String(x ?? '').trim()).filter(Boolean);

  const kindPool =
    kind === 'battle'
      ? cleanList(mod.meta.battleLoadingImages)
      : kind === 'scene'
        ? cleanList(mod.meta.sceneLoadingImages)
        : [];
  const generalPool = cleanList(mod.meta.loadingImages);
  const pool = kindPool.length > 0 ? kindPool : generalPool;
  const resolvedSeed = seed || `${mod.meta.id}:${kind}:${sceneId || battleId || ''}`;
  const poolBg = pool.length > 0 ? pool[hashSeed(resolvedSeed) % pool.length] : undefined;

  const hookHasBg = custom?.backgroundUrl !== undefined;
  const configBg = dedicatedBg || poolBg;
  const backgroundUrl = hookHasBg
    ? custom!.backgroundUrl!.trim() || undefined
    : configBg
      ? configBg
      : theme === 'minimal'
        ? undefined
        : defaultPosterUrl;
  const hasCustomBackground = hookHasBg || Boolean(configBg);

  const logoUrl =
    custom?.logoUrl !== undefined
      ? custom.logoUrl.trim() || undefined
      : mod.jyx2Meta?.titleLogoUrl?.trim() || undefined;

  const seal =
    custom?.seal !== undefined ? custom.seal.trim() || undefined : undefined;

  const modName = tMod(mod.meta.name);
  const modAuthor = mod.meta.author ? tMod(mod.meta.author) : undefined;
  const locSceneName = sceneName ? tMod(sceneName) : undefined;
  const locBattleName = battleName ? tMod(battleName) : undefined;

  const defaultTitle =
    kind === 'battle'
      ? locBattleName || locSceneName || modName
      : kind === 'scene'
        ? locSceneName || modName
        : modName;
  const title = custom?.title !== undefined ? tMod(custom.title) : defaultTitle;

  const defaultSubtitle =
    kind === 'battle'
      ? locSceneName && locSceneName !== defaultTitle
        ? `${modName} · ${locSceneName}`
        : modName
      : kind === 'scene' && locSceneName && locSceneName !== modName
        ? modName
        : modAuthor || undefined;
  const rawSubtitle =
    custom?.subtitle !== undefined ? custom.subtitle.trim() || undefined : defaultSubtitle;
  const subtitle = rawSubtitle ? tMod(rawSubtitle) : undefined;

  let tip: string | undefined;
  if (custom?.tip !== undefined) {
    tip = custom.tip.trim() || undefined;
  } else if (custom?.tips) {
    const tipsArr = toLuaArray<string>(custom.tips)
      .map((t) => String(t ?? '').trim())
      .filter(Boolean);
    if (tipsArr.length > 0) {
      const idx = hashSeed(seed || `${mod.meta.id}:${kind}:${sceneId || battleId || ''}`) % tipsArr.length;
      tip = tipsArr[idx];
    }
  }

  return {
    backgroundUrl,
    hasCustomBackground,
    backgroundFit: custom?.backgroundFit === 'cover' ? 'cover' : 'contain',
    backgroundColor: custom?.backgroundColor?.trim() || '#11100e',
    overlayOpacity: clamp01(custom?.overlayOpacity ?? 0.42, 0.42),
    logoUrl,
    title,
    subtitle,
    seal: seal ? tMod(seal) : undefined,
    tip: tip ? tMod(tip) : undefined,
    loadingText: custom?.loadingText?.trim() ? tMod(custom.loadingText.trim()) : t('载入中…'),
    theme,
    accentColor: custom?.accentColor?.trim() || '#f2cf87',
    hideProgressBar: Boolean(custom?.hideProgressBar),
  };
}
