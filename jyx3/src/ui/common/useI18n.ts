import { useCallback, useSyncExternalStore } from 'react';
import {
  formatCompactCount,
  formatDateTime,
  formatNumber,
  getI18nSnapshot,
  subscribeI18n,
  t,
  type LocalePreference,
  type TranslationParams,
} from '../../core/i18n';
import { changeAppLocalePreference } from '../../platform/i18nPlatform';

export function useI18n() {
  const snapshot = useSyncExternalStore(subscribeI18n, getI18nSnapshot, getI18nSnapshot);

  const setPreference = useCallback((pref: LocalePreference) => {
    void changeAppLocalePreference(pref);
  }, []);

  const translate = useCallback(
    (key: string, params?: TranslationParams) => {
      // Reference snapshot.version so memoized callers recalculate when locale updates.
      void snapshot.version;
      return t(key, params);
    },
    [snapshot.version]
  );

  return {
    locale: snapshot.locale,
    preference: snapshot.preference,
    detectedSystemLocale: snapshot.detectedSystemLocale,
    setPreference,
    t: translate,
    formatNumber: (value: number, options?: Intl.NumberFormatOptions) =>
      formatNumber(value, options, snapshot.locale),
    formatDateTime: (input: number | string | Date, options?: Intl.DateTimeFormatOptions) =>
      formatDateTime(input, options, snapshot.locale),
    formatCompactCount: (n: number | undefined) => formatCompactCount(n, snapshot.locale),
  };
}

export function useLocale() {
  return useSyncExternalStore(subscribeI18n, getI18nSnapshot, getI18nSnapshot).locale;
}

export function useT() {
  const snapshot = useSyncExternalStore(subscribeI18n, getI18nSnapshot, getI18nSnapshot);
  return useCallback(
    (key: string, params?: TranslationParams) => {
      void snapshot.version;
      return t(key, params);
    },
    [snapshot.version]
  );
}
