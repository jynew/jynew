import {
  detectRuntimeLanguages,
  getLocale,
  getLocalePreference,
  isLocalePreference,
  LOCALE_META,
  parseLocaleQueryParam,
  resolveLocaleFromLanguages,
  setDetectedSystemLocale,
  setLocalePreference,
  subscribeI18n,
  t,
  type LocaleId,
  type LocalePreference,
} from '../core/i18n';
import { isTauriRuntime } from './storage';

const LOCALE_STORAGE_KEY = 'jyx3.locale.v1';

let initialized = false;
let initPromise: Promise<LocaleId> | null = null;
let sessionQueryOverride: LocaleId | null = null;

function readSavedLocalePreference(): LocalePreference {
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocalePreference(raw)) return raw;
  } catch {
    // Private browsing or blocked storage
  }
  return 'auto';
}

function writeSavedLocalePreference(pref: LocalePreference): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, pref);
  } catch {
    // Ignore storage write errors
  }
}

async function detectTauriSystemLocale(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<string | null>('get_system_locale');
    return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

async function detectOsLocale(): Promise<LocaleId> {
  const candidates: string[] = [];
  const tauriLocale = await detectTauriSystemLocale();
  if (tauriLocale) {
    candidates.push(tauriLocale);
  }
  candidates.push(...detectRuntimeLanguages());
  return resolveLocaleFromLanguages(candidates, 'en');
}

function applyLocaleToDocument(locale: LocaleId): void {
  if (typeof document === 'undefined') return;
  const meta = LOCALE_META[locale];
  document.documentElement.lang = meta.htmlLang;
  document.documentElement.dir = meta.dir;
  document.documentElement.dataset.locale = locale;
  document.title = t('《群侠传，启动！》');
}

/**
 * Updates the user's persisted language preference (`'auto'` or explicit `LocaleId`).
 */
export async function changeAppLocalePreference(nextPref: LocalePreference): Promise<LocaleId> {
  let active: LocaleId;
  try {
    active = await setLocalePreference(nextPref);
  } catch (err) {
    // Keep the previous language (and its saved preference) when the bundle fails to load,
    // e.g. offline or a stale chunk after a redeploy.
    console.warn(`[i18n] Failed to switch locale to "${nextPref}":`, err);
    return getLocale();
  }
  // Only persist once the switch has actually been applied (a newer switch may have won).
  if (getLocalePreference() === nextPref) {
    sessionQueryOverride = null;
    writeSavedLocalePreference(nextPref);
  }
  applyLocaleToDocument(active);
  return active;
}

/**
 * Initializes JYX3 platform i18n BEFORE React mounts:
 * 1. Detects the OS / browser / Tauri locale.
 * 2. Honors explicit `?lang=` / `?locale=` URL overrides or saved user preference.
 * 3. Preloads the single active locale bundle so first paint has zero language flash.
 * 4. Syncs `<html lang>`, `document.title`, and subscribes to OS `languagechange`.
 */
export function initPlatformI18n(): Promise<LocaleId> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (typeof window === 'undefined') {
      return getLocale();
    }

    const systemLocale = await detectOsLocale();
    const queryLocale =
      parseLocaleQueryParam(window.location.search) ??
      parseLocaleQueryParam(window.location.hash);
    const savedPref = readSavedLocalePreference();

    await setDetectedSystemLocale(systemLocale);

    let active: LocaleId;
    if (queryLocale) {
      sessionQueryOverride = queryLocale;
      active = await setLocalePreference(queryLocale);
    } else {
      active = await setLocalePreference(savedPref);
    }

    applyLocaleToDocument(active);

    if (!initialized) {
      initialized = true;
      subscribeI18n(() => {
        const curLocale = getLocale();
        applyLocaleToDocument(curLocale);
        if (!sessionQueryOverride) {
          writeSavedLocalePreference(getLocalePreference());
        }
      });

      window.addEventListener('languagechange', () => {
        void detectOsLocale().then((nextSys) => setDetectedSystemLocale(nextSys));
      });
    }

    return active;
  })();

  return initPromise;
}
