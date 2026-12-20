import { describe, expect, it } from 'vitest';
import pkg from '../../../package.json';
import { CHANGELOG } from '../meta/changelog';
import en from '../i18n/locales/en';
import ja from '../i18n/locales/ja';
import ko from '../i18n/locales/ko';
import zhTW from '../i18n/locales/zh-TW';

describe('store home changelog (更新日志)', () => {
  it('has an entry for the current app version at the top', () => {
    expect(CHANGELOG[0]?.version).toBe(pkg.version);
  });

  it('lists versions newest first, each once, with dates and items', () => {
    const versions = CHANGELOG.map((e) => e.version);
    expect(new Set(versions).size).toBe(versions.length);
    const cmp = (a: string, b: string) => {
      const pa = a.split('.').map(Number);
      const pb = b.split('.').map(Number);
      for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
      return 0;
    };
    for (let i = 1; i < versions.length; i++) {
      expect(cmp(versions[i - 1], versions[i])).toBeGreaterThan(0);
    }
    for (const entry of CHANGELOG) {
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.items.length).toBeGreaterThan(0);
    }
  });

  it('translates every item and UI label in all four catalogs', () => {
    const keys = ['更新日志', '最新', '版本 {version}', ...CHANGELOG.flatMap((e) => e.items)];
    for (const [locale, catalog] of Object.entries({ en, ja, ko, 'zh-TW': zhTW })) {
      for (const key of keys) {
        expect(catalog[key], `${locale}: ${key}`).toBeTruthy();
      }
    }
  });
});
