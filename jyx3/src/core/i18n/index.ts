import './catalog';

export {
  LOCALE_META,
  SUPPORTED_LOCALES,
  type I18nSnapshot,
  type LocaleId,
  type LocaleMeta,
  type LocalePreference,
  type TranslationCatalog,
  type TranslationParams,
  type TranslationParamValue,
} from './types';

export {
  detectRuntimeLanguages,
  isLocalePreference,
  isSupportedLocale,
  normalizeLocaleTag,
  parseLocaleQueryParam,
  resolveLocaleFromLanguages,
} from './detectLocale';

export {
  ensureLocaleLoaded,
  formatCompactCount,
  formatDateTime,
  formatNumber,
  getDetectedSystemLocale,
  getI18nSnapshot,
  getLocale,
  getLocalePreference,
  getRegisteredCatalog,
  interpolate,
  isLocaleLoaded,
  preloadAllLocales,
  registerLocaleCatalog,
  registerLocaleLoader,
  setDetectedSystemLocale,
  setLocalePreference,
  setLocaleSync,
  setUiTermOverrides,
  subscribeI18n,
  t,
  tForLocale,
} from './engine';

export {
  ensureModLocaleLoaded,
  getActiveModI18nId,
  getModContentPackKeys,
  getRegisteredModCatalog,
  preloadAllModLocales,
  setActiveModI18nContext,
  setModI18nPlayerName,
  tMod,
  tModForLocale,
  type ModContentPackId,
} from './modContentI18n';
