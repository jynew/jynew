export const SUPPORTED_LOCALES = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko'] as const;

export type LocaleId = (typeof SUPPORTED_LOCALES)[number];

export type LocalePreference = 'auto' | LocaleId;

export interface LocaleMeta {
  readonly id: LocaleId;
  readonly bcp47: string;
  readonly htmlLang: string;
  readonly nativeName: string;
  readonly englishName: string;
  readonly shortLabel: string;
  readonly dir: 'ltr' | 'rtl';
}

export const LOCALE_META: Readonly<Record<LocaleId, LocaleMeta>> = {
  'zh-CN': {
    id: 'zh-CN',
    bcp47: 'zh-CN',
    htmlLang: 'zh-CN',
    nativeName: '简体中文',
    englishName: 'Simplified Chinese',
    shortLabel: '简中',
    dir: 'ltr',
  },
  'zh-TW': {
    id: 'zh-TW',
    bcp47: 'zh-TW',
    htmlLang: 'zh-TW',
    nativeName: '繁體中文',
    englishName: 'Traditional Chinese',
    shortLabel: '繁中',
    dir: 'ltr',
  },
  en: {
    id: 'en',
    bcp47: 'en-US',
    htmlLang: 'en',
    nativeName: 'English',
    englishName: 'English',
    shortLabel: 'EN',
    dir: 'ltr',
  },
  ja: {
    id: 'ja',
    bcp47: 'ja-JP',
    htmlLang: 'ja',
    nativeName: '日本語',
    englishName: 'Japanese',
    shortLabel: '日本語',
    dir: 'ltr',
  },
  ko: {
    id: 'ko',
    bcp47: 'ko-KR',
    htmlLang: 'ko',
    nativeName: '한국어',
    englishName: 'Korean',
    shortLabel: '한국어',
    dir: 'ltr',
  },
};

export type TranslationParamValue = string | number | boolean | null | undefined;
export type TranslationParams = Record<string, TranslationParamValue>;
export type TranslationCatalog = Record<string, string>;

export interface I18nSnapshot {
  readonly locale: LocaleId;
  readonly preference: LocalePreference;
  readonly detectedSystemLocale: LocaleId;
  readonly version: number;
}
