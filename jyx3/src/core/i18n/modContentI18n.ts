import {
  getLocale,
  getRegisteredCatalog,
  interpolate,
  notifyI18nCatalogUpdated,
  registerBeforeLocaleChangeHook,
  setUiTermOverrides,
} from './engine';
import type { LocaleId, TranslationCatalog, TranslationParams } from './types';

export type ModContentPackId = 'shared' | 'roguelike' | 'sample' | 'jyx2';

const TARGET_LOCALES: readonly Exclude<LocaleId, 'zh-CN'>[] = ['zh-TW', 'en', 'ja', 'ko'];
const ALL_PACKS: readonly ModContentPackId[] = ['shared', 'roguelike', 'sample', 'jyx2'];

type ModPackLoader = () => Promise<TranslationCatalog>;

const modLoaders: Record<ModContentPackId, Partial<Record<LocaleId, ModPackLoader>>> = {
  shared: {
    'zh-TW': () => import('./modLocales/shared/zh-TW').then((m) => m.default),
    en: () => import('./modLocales/shared/en').then((m) => m.default),
    ja: () => import('./modLocales/shared/ja').then((m) => m.default),
    ko: () => import('./modLocales/shared/ko').then((m) => m.default),
  },
  roguelike: {
    'zh-TW': () => import('./modLocales/roguelike/zh-TW').then((m) => m.default),
    en: () => import('./modLocales/roguelike/en').then((m) => m.default),
    ja: () => import('./modLocales/roguelike/ja').then((m) => m.default),
    ko: () => import('./modLocales/roguelike/ko').then((m) => m.default),
  },
  sample: {
    'zh-TW': () => import('./modLocales/sample/zh-TW').then((m) => m.default),
    en: () => import('./modLocales/sample/en').then((m) => m.default),
    ja: () => import('./modLocales/sample/ja').then((m) => m.default),
    ko: () => import('./modLocales/sample/ko').then((m) => m.default),
  },
  jyx2: {
    'zh-TW': () => import('./modLocales/jyx2/zh-TW').then((m) => m.default),
    en: () => import('./modLocales/jyx2/en').then((m) => m.default),
    ja: () => import('./modLocales/jyx2/ja').then((m) => m.default),
    ko: () => import('./modLocales/jyx2/ko').then((m) => m.default),
  },
};

const modCatalogs: Record<ModContentPackId, Partial<Record<LocaleId, TranslationCatalog>>> = {
  shared: {},
  roguelike: {},
  sample: {},
  jyx2: {},
};

const pendingModLoads = new Map<string, Promise<TranslationCatalog>>();

let activeModId: string | null = null;
let activeModInlineLocales: Record<string, Record<string, string>> | undefined = undefined;
/** Names whose "{name}居" home labels should be localized even without a catalog entry (e.g. the player's custom name). */
const knownResidenceOwners = new Set<string>();

/**
 * Registers the current player's name so its "{name}居" home label is localized
 * through the `{name}居` template even when the name itself has no translation.
 */
export function setModI18nPlayerName(name: string | null | undefined): void {
  knownResidenceOwners.clear();
  const trimmed = (name ?? '').trim();
  if (trimmed) knownResidenceOwners.add(trimmed);
}

/**
 * Resolves which built-in localization content packs apply to a MOD ID
 * (including cloned local projects whose IDs start with the official prefix).
 */
export function getModContentPackKeys(modId: string | null | undefined): ModContentPackId[] {
  const id = (modId ?? '').trim().toLowerCase();
  if (!id) return [];
  if (id === 'xiastart-roguelike' || id.startsWith('xiastart-roguelike-')) {
    return ['roguelike', 'shared'];
  }
  if (id === 'jyx2-sample-ducheng' || id.startsWith('jyx2-sample-ducheng-')) {
    return ['sample', 'shared'];
  }
  if (id === 'jyx2-remake' || id.startsWith('jyx2-remake-')) {
    return ['jyx2', 'shared'];
  }
  return [];
}

async function ensurePackLocaleLoaded(pack: ModContentPackId, locale: LocaleId): Promise<void> {
  if (locale === 'zh-CN' || modCatalogs[pack][locale]) return;
  const loader = modLoaders[pack]?.[locale];
  if (!loader) return;
  const cacheKey = `${pack}:${locale}`;
  let pending = pendingModLoads.get(cacheKey);
  if (!pending) {
    pending = loader()
      .then((catalog) => {
        modCatalogs[pack][locale] = catalog;
        pendingModLoads.delete(cacheKey);
        return catalog;
      })
      .catch((err) => {
        pendingModLoads.delete(cacheKey);
        throw err;
      });
    pendingModLoads.set(cacheKey, pending);
  }
  await pending;
}

export async function ensureModLocaleLoaded(
  modId: string | null | undefined,
  locale: LocaleId
): Promise<void> {
  if (locale === 'zh-CN') return;
  const packs = getModContentPackKeys(modId);
  if (packs.length === 0) return;
  await Promise.all(packs.map((pack) => ensurePackLocaleLoaded(pack, locale)));
}

export async function preloadAllModLocales(): Promise<void> {
  const tasks: Promise<void>[] = [];
  for (const pack of ALL_PACKS) {
    for (const locale of TARGET_LOCALES) {
      tasks.push(ensurePackLocaleLoaded(pack, locale));
    }
  }
  await Promise.all(tasks);
}

export function getRegisteredModCatalog(
  pack: ModContentPackId,
  locale: LocaleId
): TranslationCatalog | undefined {
  return modCatalogs[pack]?.[locale];
}

export function getActiveModI18nId(): string | null {
  return activeModId;
}

export async function setActiveModI18nContext(
  modId: string | null,
  inlineLocales?: Record<string, Record<string, string>>,
  uiTerms?: Record<string, Record<string, string>>
): Promise<void> {
  setUiTermOverrides(uiTerms);
  const prevId = activeModId;
  const prevInline = activeModInlineLocales;
  activeModId = modId;
  activeModInlineLocales = inlineLocales;

  const locale = getLocale();
  const packs = getModContentPackKeys(modId);
  const needsLoad =
    locale !== 'zh-CN' && packs.some((pack) => !modCatalogs[pack][locale]);

  await ensureModLocaleLoaded(modId, locale);

  if (needsLoad || prevId !== modId || prevInline !== inlineLocales) {
    notifyI18nCatalogUpdated();
  }
}

function lookupRawModKey(locale: LocaleId, key: string): string | undefined {
  const inlineHit = activeModInlineLocales?.[locale]?.[key];
  if (inlineHit !== undefined) return inlineHit;

  const packs = getModContentPackKeys(activeModId);
  for (const pack of packs) {
    const hit = modCatalogs[pack]?.[locale]?.[key];
    if (hit !== undefined) return hit;
  }

  const engineHit = getRegisteredCatalog(locale)?.[key];
  if (engineHit !== undefined) return engineHit;

  if (locale !== 'en') {
    const inlineEn = activeModInlineLocales?.en?.[key];
    if (inlineEn !== undefined) return inlineEn;
  }
  return undefined;
}

function lookupTrimmedModKey(locale: LocaleId, raw: string): string | undefined {
  const exact = lookupRawModKey(locale, raw);
  if (exact !== undefined) return exact;

  const trimmed = raw.trim();
  if (!trimmed || trimmed === raw) return undefined;
  const hit = lookupRawModKey(locale, trimmed);
  if (hit === undefined) return undefined;

  const lead = raw.slice(0, raw.indexOf(trimmed[0]));
  const tail = raw.slice(raw.lastIndexOf(trimmed[trimmed.length - 1]) + 1);
  return `${lead}${hit}${tail}`;
}

function matchDynamicModPattern(locale: LocaleId, raw: string): string | undefined {
  let m = /^第(\d+)层 · 最高(\d+)层$/.exec(raw);
  if (m) {
    return tModForLocale(locale, '第{floor}层 · 最高{best}层', {
      floor: m[1],
      best: m[2],
    });
  }

  m = /^成就：(\d+)\/(\d+) · 斩敌：(\d+)$/.exec(raw);
  if (m) {
    return tModForLocale(locale, '成就：{unlocked}/{total} · 斩敌：{kills}', {
      unlocked: m[1],
      total: m[2],
      kills: m[3],
    });
  }

  m = /^无名谷无限武侠 · 成就 (\d+)\/(\d+)（最高第 (\d+) 层）$/.exec(raw);
  if (m) {
    return tModForLocale(locale, '无名谷无限武侠 · 成就 {unlocked}/{total}（最高第 {best} 层）', {
      unlocked: m[1],
      total: m[2],
      best: m[3],
    });
  }

  m = /^无名谷试炼 · 战境 (\d+)$/.exec(raw);
  if (m) {
    return tModForLocale(locale, '无名谷试炼 · 战境 {n}', { n: m[1] });
  }

  m = /^(\d+)级 · (.+) · 队伍:(\d+)人$/.exec(raw);
  if (m) {
    return tModForLocale(locale, '{lv}级 · {val} · 队伍:{partyCount}人', {
      lv: m[1],
      val: tModForLocale(locale, m[2]),
      partyCount: m[3],
    });
  }

  if (raw.length >= 2 && raw.endsWith('居')) {
    // Only treat "X居" as "X's residence" when X is a known owner: a translated name or the
    // current player's (possibly custom) name. Ordinary words such as 邻居 / 故居 stay untouched.
    const prefix = raw.slice(0, -1);
    const translatedOwner = lookupTrimmedModKey(locale, prefix);
    const isKnownOwner = translatedOwner !== undefined || knownResidenceOwners.has(prefix.trim());
    const tpl = isKnownOwner ? lookupRawModKey(locale, '{name}居') : undefined;
    if (tpl !== undefined) {
      return interpolate(tpl, { name: translatedOwner ?? prefix });
    }
  }

  return undefined;
}

export function tModForLocale(
  locale: LocaleId,
  raw: string | undefined | null,
  params?: TranslationParams
): string {
  if (!raw) return '';
  if (locale === 'zh-CN') {
    const inlineZh = activeModInlineLocales?.['zh-CN']?.[raw];
    return interpolate(inlineZh ?? raw, params);
  }

  const direct = lookupTrimmedModKey(locale, raw);
  if (direct !== undefined) {
    return interpolate(direct, params);
  }

  const dynamicHit = matchDynamicModPattern(locale, raw);
  if (dynamicHit !== undefined) {
    return interpolate(dynamicHit, params);
  }

  return interpolate(raw, params);
}

export function tMod(raw: string | undefined | null, params?: TranslationParams): string {
  return tModForLocale(getLocale(), raw, params);
}

registerBeforeLocaleChangeHook((locale) => ensureModLocaleLoaded(activeModId, locale));
