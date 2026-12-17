import { SUPPORTED_LOCALES, type LocaleId, type LocalePreference } from './types';

const SUPPORTED_SET = new Set<string>(SUPPORTED_LOCALES);

export function isSupportedLocale(value: unknown): value is LocaleId {
  return typeof value === 'string' && SUPPORTED_SET.has(value);
}

export function isLocalePreference(value: unknown): value is LocalePreference {
  return value === 'auto' || isSupportedLocale(value);
}

/**
 * Normalizes any BCP-47, POSIX (`zh_TW.UTF-8`, `ja_JP@euro`), or friendly alias
 * locale identifier into one of JYX3's supported locales, or `null` if unsupported.
 */
export function normalizeLocaleTag(raw: string | null | undefined): LocaleId | null {
  if (!raw || typeof raw !== 'string') return null;
  // Strip POSIX encoding/modifier suffixes (e.g. ".UTF-8", "@euro") and normalize separators.
  const cleaned = raw
    .trim()
    // POSIX order is lang_REGION.encoding@modifier: drop the modifier first, then the encoding.
    .replace(/@[a-z0-9_-]+$/i, '')
    .replace(/\.[a-z0-9_-]+$/i, '')
    .replace(/_/g, '-')
    .toLowerCase();
  if (!cleaned || cleaned === 'c' || cleaned === 'posix') return null;

  // Short aliases (useful for ?lang= query params)
  if (cleaned === 'sc' || cleaned === 'cn' || cleaned === 'chs') return 'zh-CN';
  if (cleaned === 'tc' || cleaned === 'tw' || cleaned === 'hk' || cleaned === 'cht') return 'zh-TW';
  if (cleaned === 'jp') return 'ja';
  if (cleaned === 'kr') return 'ko';

  const parts = cleaned.split('-').filter(Boolean);
  const lang = parts[0];
  if (!lang) return null;

  if (lang === 'zh') {
    const rest = new Set(parts.slice(1));
    if (rest.has('hant') || rest.has('tw') || rest.has('hk') || rest.has('mo')) {
      return 'zh-TW';
    }
    if (rest.has('hans') || rest.has('cn') || rest.has('sg')) {
      return 'zh-CN';
    }
    return 'zh-CN';
  }
  if (lang === 'ja') return 'ja';
  if (lang === 'ko') return 'ko';
  if (lang === 'en') return 'en';

  return null;
}

/**
 * Resolves the best supported locale from an ordered list of preferred language tags
 * (e.g. OS locale + `navigator.languages` + `Intl` locale).
 * Defaults to `'en'` when no supported language matches.
 */
export function resolveLocaleFromLanguages(
  languages: readonly (string | null | undefined)[],
  fallback: LocaleId = 'en'
): LocaleId {
  for (const tag of languages) {
    const matched = normalizeLocaleTag(tag);
    if (matched) return matched;
  }
  return fallback;
}

/**
 * Parses an explicit `?lang=` or `?locale=` query parameter from a URL search or hash string.
 */
export function parseLocaleQueryParam(searchOrHash: string): LocaleId | null {
  if (!searchOrHash) return null;
  const queryIndex = searchOrHash.indexOf('?');
  const rawQuery = queryIndex >= 0 ? searchOrHash.slice(queryIndex + 1) : searchOrHash;
  if (!rawQuery) return null;
  const params = new URLSearchParams(rawQuery);
  const candidate = params.get('lang') ?? params.get('locale');
  return normalizeLocaleTag(candidate);
}

/**
 * Collects candidate language tags from the JS runtime (`navigator` + `Intl`) without
 * assuming DOM globals exist (safe in headless Node/Vitest).
 */
export function detectRuntimeLanguages(): string[] {
  const candidates: string[] = [];
  const nav =
    typeof globalThis !== 'undefined'
      ? (globalThis as { navigator?: { languages?: readonly string[]; language?: string } }).navigator
      : undefined;

  if (nav) {
    if (Array.isArray(nav.languages)) {
      for (const l of nav.languages) {
        if (typeof l === 'string' && l.trim()) candidates.push(l);
      }
    }
    if (typeof nav.language === 'string' && nav.language.trim()) {
      candidates.push(nav.language);
    }
  }

  try {
    const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;
    if (typeof intlLocale === 'string' && intlLocale.trim()) {
      candidates.push(intlLocale);
    }
  } catch {
    // Ignore restricted Intl environments.
  }

  return candidates;
}
