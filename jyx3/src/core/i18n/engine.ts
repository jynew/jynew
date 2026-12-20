import {
  LOCALE_META,
  SUPPORTED_LOCALES,
  type I18nSnapshot,
  type LocaleId,
  type LocalePreference,
  type TranslationCatalog,
  type TranslationParams,
} from './types';

type LocaleLoader = () => Promise<TranslationCatalog>;

let preference: LocalePreference = 'auto';
/**
 * Defaults to `'zh-CN'` in pure headless Node/Vitest before `initPlatformI18n()` runs.
 * In browser / Tauri runtimes, `initPlatformI18n()` immediately detects the OS locale
 * before React mounts.
 */
let detectedSystemLocale: LocaleId = 'zh-CN';
let activeLocale: LocaleId = 'zh-CN';
let snapshotVersion = 0;
/** Incremented on every locale switch request so a slower, older request cannot win. */
let localeRequestSeq = 0;

const catalogs: Partial<Record<LocaleId, TranslationCatalog>> = {};
const loaders: Partial<Record<LocaleId, LocaleLoader>> = {};
const pendingLoads: Partial<Record<LocaleId, Promise<TranslationCatalog>>> = {};
const listeners = new Set<() => void>();
const beforeLocaleChangeHooks = new Set<(locale: LocaleId) => Promise<void>>();

let cachedSnapshot: I18nSnapshot = {
  locale: activeLocale,
  preference,
  detectedSystemLocale,
  version: snapshotVersion,
};

function computeEffectiveLocale(): LocaleId {
  return preference === 'auto' ? detectedSystemLocale : preference;
}

function emitChange(): void {
  activeLocale = computeEffectiveLocale();
  snapshotVersion += 1;
  cachedSnapshot = {
    locale: activeLocale,
    preference,
    detectedSystemLocale,
    version: snapshotVersion,
  };
  for (const listener of listeners) {
    listener();
  }
}

export function getLocale(): LocaleId {
  return activeLocale;
}

export function getLocalePreference(): LocalePreference {
  return preference;
}

export function getDetectedSystemLocale(): LocaleId {
  return detectedSystemLocale;
}

export function getI18nSnapshot(): I18nSnapshot {
  return cachedSnapshot;
}

export function subscribeI18n(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function registerBeforeLocaleChangeHook(hook: (locale: LocaleId) => Promise<void>): () => void {
  beforeLocaleChangeHooks.add(hook);
  return () => {
    beforeLocaleChangeHooks.delete(hook);
  };
}

export function notifyI18nCatalogUpdated(): void {
  emitChange();
}

export function registerLocaleLoader(locale: LocaleId, loader: LocaleLoader): void {
  loaders[locale] = loader;
}

export function registerLocaleCatalog(locale: LocaleId, catalog: TranslationCatalog): void {
  catalogs[locale] = catalog;
  if (activeLocale === locale) {
    emitChange();
  }
}

export function getRegisteredCatalog(locale: LocaleId): TranslationCatalog | undefined {
  return catalogs[locale];
}

export function isLocaleLoaded(locale: LocaleId): boolean {
  return locale === 'zh-CN' || Boolean(catalogs[locale]);
}

export async function ensureLocaleLoaded(locale: LocaleId): Promise<void> {
  if (locale === 'zh-CN' || catalogs[locale]) return;
  const loader = loaders[locale];
  if (!loader) return;
  let pending = pendingLoads[locale];
  if (!pending) {
    pending = loader()
      .then((catalog) => {
        catalogs[locale] = catalog;
        delete pendingLoads[locale];
        return catalog;
      })
      .catch((err) => {
        delete pendingLoads[locale];
        throw err;
      });
    pendingLoads[locale] = pending;
  }
  await pending;
}

export async function preloadAllLocales(): Promise<void> {
  await Promise.all(SUPPORTED_LOCALES.map((loc) => ensureLocaleLoaded(loc)));
}

/**
 * Sets the user's locale preference (`'auto'` or an explicit `LocaleId`).
 * Loads the target locale catalog BEFORE emitting React updates so UI never flashes.
 */
export async function setLocalePreference(nextPref: LocalePreference): Promise<LocaleId> {
  const requestId = ++localeRequestSeq;
  const targetLocale: LocaleId = nextPref === 'auto' ? detectedSystemLocale : nextPref;
  await Promise.all([
    ensureLocaleLoaded(targetLocale),
    ...[...beforeLocaleChangeHooks].map((hook) => hook(targetLocale)),
  ]);
  // A newer switch started while this one was loading: let the latest request win.
  if (requestId !== localeRequestSeq) return activeLocale;
  const changed = preference !== nextPref || activeLocale !== targetLocale;
  preference = nextPref;
  activeLocale = targetLocale;
  if (changed) {
    emitChange();
  }
  return activeLocale;
}

/**
 * Updates the detected OS/system locale. If the current preference is `'auto'`,
 * loads the new locale bundle and switches immediately.
 */
export async function setDetectedSystemLocale(nextSystemLocale: LocaleId): Promise<LocaleId> {
  const willActivate = preference === 'auto';
  if (willActivate) {
    const requestId = ++localeRequestSeq;
    await Promise.all([
      ensureLocaleLoaded(nextSystemLocale),
      ...[...beforeLocaleChangeHooks].map((hook) => hook(nextSystemLocale)),
    ]);
    if (requestId !== localeRequestSeq) {
      // Superseded by a newer switch; still record the OS locale without activating it.
      if (detectedSystemLocale !== nextSystemLocale) {
        detectedSystemLocale = nextSystemLocale;
        emitChange();
      }
      return activeLocale;
    }
  }
  const changed =
    detectedSystemLocale !== nextSystemLocale ||
    (willActivate && activeLocale !== nextSystemLocale);
  detectedSystemLocale = nextSystemLocale;
  if (changed) {
    emitChange();
  }
  return activeLocale;
}

/**
 * Synchronous locale switch (primarily for unit tests after `preloadAllLocales()`
 * or `registerLocaleCatalog()`).
 */
export function setLocaleSync(nextLocale: LocaleId, nextPref: LocalePreference = nextLocale): void {
  localeRequestSeq += 1;
  preference = nextPref;
  if (nextPref === 'auto') {
    detectedSystemLocale = nextLocale;
  }
  activeLocale = nextLocale;
  emitChange();
}

let uiTermOverrides: Partial<Record<string, Record<string, string>>> | undefined;

/**
 * Installs the active MOD's `uiTerms` (per-locale overrides of engine message keys, e.g. a MOD
 * renaming the attribute `武力` to `攻击`). Pass `undefined` to clear.
 */
export function setUiTermOverrides(
  overrides: Partial<Record<string, Record<string, string>>> | undefined
): void {
  const next = overrides && Object.keys(overrides).length > 0 ? overrides : undefined;
  if (next === uiTermOverrides) return;
  uiTermOverrides = next;
  emitChange();
}

export function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token: string) => {
    if (!Object.prototype.hasOwnProperty.call(params, token)) return match;
    const val = params[token];
    if (val === undefined || val === null) return '';
    return String(val);
  });
}

/**
 * Translates a canonical message key for a specific locale with optional `{param}` interpolation.
 */
export function tForLocale(
  locale: LocaleId,
  key: string,
  params?: TranslationParams
): string {
  const override = uiTermOverrides?.[locale]?.[key];
  if (override !== undefined) return interpolate(override, params);
  let resolved: string | undefined;
  if (locale === 'zh-CN') {
    resolved = catalogs['zh-CN']?.[key] ?? key;
  } else {
    resolved = catalogs[locale]?.[key] ?? catalogs.en?.[key] ?? key;
  }
  return interpolate(resolved, params);
}

/**
 * Translates a canonical message key using the currently active locale.
 */
export function t(key: string, params?: TranslationParams): string {
  return tForLocale(activeLocale, key, params);
}

export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  locale: LocaleId = activeLocale
): string {
  try {
    return new Intl.NumberFormat(LOCALE_META[locale].bcp47, options).format(value);
  } catch {
    return String(value);
  }
}

export function formatDateTime(
  input: number | string | Date,
  options?: Intl.DateTimeFormatOptions,
  locale: LocaleId = activeLocale
): string {
  try {
    const date = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(date.getTime())) return String(input);
    return new Intl.DateTimeFormat(LOCALE_META[locale].bcp47, options).format(date);
  } catch {
    return String(input);
  }
}

/**
 * Formats large counts concisely per locale:
 * - `zh-CN`: `3.2万`, `13万`
 * - `zh-TW`: `3.2萬`, `13萬`
 * - `ja`: `3.2万`, `13万`
 * - `ko`: `3.2만`, `13만`
 * - `en`: `31.7K`, `125K`, `1.2M`
 */
export function formatCompactCount(n: number | undefined, locale: LocaleId = activeLocale): string {
  if (!n || n <= 0) return '0';
  if (locale === 'en') {
    if (n >= 1_000_000) {
      const m = n / 1_000_000;
      return `${m >= 100 ? Math.round(m) : m.toFixed(1).replace(/\.0$/, '')}M`;
    }
    if (n >= 1_000) {
      const k = n / 1_000;
      return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}K`;
    }
    return String(n);
  }
  const unit = locale === 'zh-TW' ? '萬' : locale === 'ko' ? '만' : '万';
  if (n >= 10_000) {
    const w = n / 10_000;
    return `${w >= 100 ? Math.round(w) : w >= 10 ? Math.round(w) : w.toFixed(1)}${unit}`;
  }
  return n.toLocaleString(LOCALE_META[locale].bcp47);
}
