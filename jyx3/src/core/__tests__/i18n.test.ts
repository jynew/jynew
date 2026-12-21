import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  formatCompactCount,
  getDetectedSystemLocale,
  getI18nSnapshot,
  getLocale,
  getLocalePreference,
  getRegisteredCatalog,
  getRegisteredModCatalog,
  LOCALE_META,
  normalizeLocaleTag,
  parseLocaleQueryParam,
  preloadAllLocales,
  preloadAllModLocales,
  resolveLocaleFromLanguages,
  setActiveModI18nContext,
  setDetectedSystemLocale,
  setLocalePreference,
  setLocaleSync,
  setModI18nPlayerName,
  subscribeI18n,
  SUPPORTED_LOCALES,
  t,
  tForLocale,
  tMod,
  tModForLocale,
  type LocaleId,
  type ModContentPackId,
} from '../i18n';
import { getLocalizedAppMeta } from '../meta/appMeta';
import { getLocalizedCreditPurpose, OPEN_SOURCE_CREDITS } from '../meta/openSourceCredits';
import { deserializeProjectFilesToMod, serializeModToProjectFiles } from '../mod/modProjectFormat';
import { formatSaveSlotTitle } from '../save/saveIsolation';
import { BUILTIN_MOD_DESCRIPTORS, localizeModDisplayFields } from '../store/builtinModsMeta';
import { formatSteamCount } from '../store/steamWorkshop';
import { createBlankMod } from '../../data/blankMod';
import { registerBeforeLocaleChangeHook } from '../i18n/engine';
import { createClonedModPackage } from '../store/modSourceSchema';
import { TEST_MOD } from './fixtures/testModFixture';

function extractPlaceholders(str: string): string[] {
  const out = new Set<string>();
  for (const m of str.matchAll(/\{([a-zA-Z0-9_]+)\}/g)) {
    out.add(m[1]);
  }
  return [...out].sort();
}

function extractColorTags(str: string): { open: string[]; close: number } {
  const open = [...str.matchAll(/<color=([^>]+)>/gi)].map((m) => m[1].toLowerCase());
  const close = (str.match(/<\/color>/gi) || []).length;
  return { open, close };
}

describe('JYX3 Multi-Language (i18n) System', () => {
  beforeAll(async () => {
    await Promise.all([preloadAllLocales(), preloadAllModLocales()]);
  });

  afterEach(async () => {
    setLocaleSync('zh-CN', 'auto');
    await setActiveModI18nContext(null, undefined);
  });

  it('keeps the close action on MOD details and lobby panels distinct from the off switch', () => {
    for (const [locale, close, off] of [
      ['en', 'Close', 'Off'], ['ja', '閉じる', 'オフ'], ['ko', '닫기', '끔'],
    ] as const) {
      expect(tForLocale(locale, '关闭')).toBe(close);
      expect(tForLocale(locale, '关')).toBe(off);
    }
  });

  describe('OS / Browser / POSIX / URL Locale Detection', () => {
    it('normalizes BCP-47, POSIX, and short alias tags cleanly', () => {
      expect(normalizeLocaleTag('zh-CN')).toBe('zh-CN');
      expect(normalizeLocaleTag('zh_CN.UTF-8')).toBe('zh-CN');
      expect(normalizeLocaleTag('zh-Hans-SG')).toBe('zh-CN');
      expect(normalizeLocaleTag('zh')).toBe('zh-CN');
      expect(normalizeLocaleTag('zh-TW')).toBe('zh-TW');
      expect(normalizeLocaleTag('zh_TW.UTF-8')).toBe('zh-TW');
      expect(normalizeLocaleTag('zh-HK')).toBe('zh-TW');
      expect(normalizeLocaleTag('zh-MO')).toBe('zh-TW');
      expect(normalizeLocaleTag('zh-Hant')).toBe('zh-TW');
      expect(normalizeLocaleTag('en')).toBe('en');
      expect(normalizeLocaleTag('en-US')).toBe('en');
      expect(normalizeLocaleTag('en_GB.UTF-8')).toBe('en');
      expect(normalizeLocaleTag('ja')).toBe('ja');
      expect(normalizeLocaleTag('ja-JP')).toBe('ja');
      expect(normalizeLocaleTag('ja_JP.UTF-8')).toBe('ja');
      expect(normalizeLocaleTag('ko')).toBe('ko');
      expect(normalizeLocaleTag('ko-KR')).toBe('ko');
      expect(normalizeLocaleTag('ko_KR.UTF-8')).toBe('ko');
      expect(normalizeLocaleTag('fr-FR')).toBeNull();
      expect(normalizeLocaleTag('de-DE')).toBeNull();
      expect(normalizeLocaleTag('POSIX')).toBeNull();
      expect(normalizeLocaleTag('C')).toBeNull();
      expect(normalizeLocaleTag('')).toBeNull();
    });

    it('resolves ordered OS language lists and defaults unknown locales to en', () => {
      expect(resolveLocaleFromLanguages(['fr-FR', 'ja-JP', 'en-US'])).toBe('ja');
      expect(resolveLocaleFromLanguages(['zh-HK', 'en-US'])).toBe('zh-TW');
      expect(resolveLocaleFromLanguages(['zh-SG', 'en-US'])).toBe('zh-CN');
      expect(resolveLocaleFromLanguages(['ko-KR'])).toBe('ko');
      expect(resolveLocaleFromLanguages(['de-DE', 'es-ES'])).toBe('en');
      expect(resolveLocaleFromLanguages([])).toBe('en');
    });

    it('parses ?lang= and ?locale= query parameters from search or hash', () => {
      expect(parseLocaleQueryParam('?lang=en')).toBe('en');
      expect(parseLocaleQueryParam('?mute=1&locale=ja-JP')).toBe('ja');
      expect(parseLocaleQueryParam('#/store?lang=zh-TW')).toBe('zh-TW');
      expect(parseLocaleQueryParam('?lang=ko')).toBe('ko');
      expect(parseLocaleQueryParam('?mute=1')).toBeNull();
    });
  });

  describe('Reactive Locale Engine, Interpolation & Localized Domain Helpers', () => {
    it('follows detected system locale in auto mode and honors manual overrides', async () => {
      const seen: LocaleId[] = [];
      const unsub = subscribeI18n(() => seen.push(getLocale()));

      await setLocalePreference('auto');
      await setDetectedSystemLocale('ja');
      expect(getLocale()).toBe('ja');
      expect(getLocalePreference()).toBe('auto');
      expect(getDetectedSystemLocale()).toBe('ja');

      await setLocalePreference('en');
      expect(getLocale()).toBe('en');
      expect(getLocalePreference()).toBe('en');

      // System locale change should NOT override explicit manual preference
      await setDetectedSystemLocale('ko');
      expect(getLocale()).toBe('en');
      expect(getDetectedSystemLocale()).toBe('ko');

      // Switching back to auto immediately activates detected ko
      await setLocalePreference('auto');
      expect(getLocale()).toBe('ko');

      unsub();
      expect(seen.length).toBeGreaterThanOrEqual(3);
      expect(getI18nSnapshot().locale).toBe('ko');
    });

    it('localizes save slot titles, compact counts, app metadata, builtin MODs, and credits across all 5 locales', () => {
      for (const loc of SUPPORTED_LOCALES) {
        expect(LOCALE_META[loc].nativeName.length).toBeGreaterThan(0);
      }

      setLocaleSync('zh-CN');
      expect(formatSaveSlotTitle('autosave')).toBe('自动档');
      expect(formatSaveSlotTitle('slot_2')).toBe('存档二');
      expect(formatSteamCount(31745)).toBe('3.2万');

      setLocaleSync('zh-TW');
      expect(formatSaveSlotTitle('autosave')).not.toBe('自动档');
      expect(formatCompactCount(31745)).toBe('3.2萬');

      setLocaleSync('en');
      expect(formatSaveSlotTitle('autosave')).not.toMatch(/[\u4e00-\u9fff]/);
      expect(formatSaveSlotTitle('slot_2')).not.toMatch(/[\u4e00-\u9fff]/);
      expect(formatSteamCount(31745)).toBe('31.7K');
      expect(getLocalizedAppMeta().productName).not.toMatch(/[\u4e00-\u9fff]/);
      expect(getLocalizedCreditPurpose(OPEN_SOURCE_CREDITS[0])).not.toMatch(/[\u4e00-\u9fff]/);
      const enChess = localizeModDisplayFields(BUILTIN_MOD_DESCRIPTORS.autochess);
      expect(enChess.name).toBe('Jianghu Auto Chess');
      expect([enChess.subtitle, enChess.description, ...enChess.tags].join(' ')).not.toMatch(/[\u4e00-\u9fff]/);
      const enSample = localizeModDisplayFields(BUILTIN_MOD_DESCRIPTORS.sample);
      expect(enSample.name).not.toMatch(/[\u4e00-\u9fff]/);
      expect(enSample.description).not.toMatch(/[\u4e00-\u9fff]/);

      setLocaleSync('ja');
      expect(formatCompactCount(31745)).toBe('3.2万');
      expect(t('游戏设置')).not.toBe('游戏设置');

      setLocaleSync('ko');
      expect(formatCompactCount(31745)).toBe('3.2만');
      expect(formatSaveSlotTitle('autosave')).not.toMatch(/[\u4e00-\u9fff]/);
      expect(getLocalizedAppMeta().productName).not.toMatch(/[\u4e00-\u9fff]/);
    });

    it('creates localized blank MOD projects based on active locale and round-trips mod.locales in multi-file format', () => {
      setLocaleSync('en');
      const enBlank = createBlankMod();
      expect(enBlank.meta.name).not.toMatch(/[\u4e00-\u9fff]/);
      expect(enBlank.scenes[0].name).not.toMatch(/[\u4e00-\u9fff]/);

      const withLocales = {
        ...enBlank,
        locales: {
          en: { 'greeting.hero': 'Welcome, hero!' },
          ja: { 'greeting.hero': 'ようこそ、侠客よ！' },
        },
      };
      const files = serializeModToProjectFiles(withLocales);
      expect(files['locales/en.json']).toBeDefined();
      expect(files['locales/ja.json']).toBeDefined();

      const packed = deserializeProjectFilesToMod(files);
      expect(packed.ok).toBe(true);
      if (packed.ok) {
        expect(packed.mod.locales?.en?.['greeting.hero']).toBe('Welcome, hero!');
        expect(packed.mod.locales?.ja?.['greeting.hero']).toBe('ようこそ、侠客よ！');
      }
    });
  });

  describe('Translation Catalog Completeness & Placeholder Integrity', () => {
    const TARGET_LOCALES: LocaleId[] = ['zh-TW', 'en', 'ja', 'ko'];

    it('ensures all 4 target locales have identical complete key sets (>3500 keys), zero empty strings, and 100% placeholder parity', () => {
      const enCatalog = getRegisteredCatalog('en');
      expect(enCatalog).toBeDefined();
      const canonicalKeys = Object.keys(enCatalog!).sort();
      expect(canonicalKeys.length).toBeGreaterThan(3500);

      for (const loc of TARGET_LOCALES) {
        const cat = getRegisteredCatalog(loc);
        expect(cat, `Catalog for ${loc} must be loaded`).toBeDefined();
        const keys = Object.keys(cat!).sort();
        expect(keys.length, `${loc} key count must match en`).toBe(canonicalKeys.length);

        const missing = canonicalKeys.filter((k) => !Object.prototype.hasOwnProperty.call(cat!, k));
        expect(missing, `${loc} missing keys`).toEqual([]);

        for (const key of canonicalKeys) {
          const val = cat![key];
          expect(val.trim().length, `${loc}["${key}"] must not be empty`).toBeGreaterThan(0);

          const expectedParams = extractPlaceholders(key);
          const actualParams = extractPlaceholders(val);
          expect(
            actualParams,
            `${loc}["${key}"] placeholder mismatch (value: "${val}")`
          ).toEqual(expectedParams);

          if (loc === 'en' || loc === 'ko') {
            expect(
              /[\u4e00-\u9fff]/.test(val),
              `${loc}["${key}"] leaked CJK character: "${val}"`
            ).toBe(false);
          }
        }
      }

      // Spot-check interpolation across locales
      expect(tForLocale('en', '下载中 {pct}%', { pct: 42 })).toContain('42');
      expect(tForLocale('ja', '下载中 {pct}%', { pct: 42 })).toContain('42');
      expect(tForLocale('ko', '下载中 {pct}%', { pct: 42 })).toContain('42');
    });
  });

  describe('Multilingual Project READMEs (Default English)', () => {
    const jyx3Root = process.cwd();
    const repoRoot = path.resolve(jyx3Root, '..');
    const readmeFiles = ['README.md', 'README.zh-CN.md', 'README.zh-TW.md', 'README.ja.md', 'README.ko.md'];

    it('provides English default README.md plus zh-CN, zh-TW, ja, ko READMEs at both repo root and jyx3/', () => {
      for (const baseDir of [repoRoot, jyx3Root]) {
        for (const file of readmeFiles) {
          const full = path.join(baseDir, file);
          expect(fs.existsSync(full), `Missing ${full}`).toBe(true);
          const content = fs.readFileSync(full, 'utf8');
          expect(content.length).toBeGreaterThan(500);
          // Every README links to the other language variants
          for (const sibling of readmeFiles) {
            if (sibling === file) continue;
            expect(content.includes(sibling), `${full} should link to ${sibling}`).toBe(true);
          }
        }
        // Default README.md must be English
        const defaultReadme = fs.readFileSync(path.join(baseDir, 'README.md'), 'utf8');
        expect(defaultReadme).toContain('**English**');
        expect(defaultReadme).toContain('Quick Start');
      }
    });
  });

  describe('Built-in MOD Content Packs & Story Localization (tMod)', () => {
    const TARGET_LOCALES: LocaleId[] = ['zh-TW', 'en', 'ja', 'ko'];
    const PACKS: ModContentPackId[] = ['shared', 'roguelike', 'sample', 'jyx2'];

    it('ensures all 4 MOD content packs have 100% key, placeholder, and color-tag parity and zero CJK leaks in en/ko', () => {
      for (const pack of PACKS) {
        const enCat = getRegisteredModCatalog(pack, 'en');
        expect(enCat, `${pack}/en must be preloaded`).toBeDefined();
        const canonicalKeys = Object.keys(enCat!).sort();
        expect(canonicalKeys.length, `${pack} must have entries`).toBeGreaterThan(0);

        for (const loc of TARGET_LOCALES) {
          const cat = getRegisteredModCatalog(pack, loc);
          expect(cat, `${pack}/${loc} must be preloaded`).toBeDefined();
          const keys = Object.keys(cat!).sort();
          expect(keys.length, `${pack}/${loc} key count must match en`).toBe(canonicalKeys.length);

          const missing = canonicalKeys.filter((k) => !Object.prototype.hasOwnProperty.call(cat!, k));
          expect(missing, `${pack}/${loc} missing keys`).toEqual([]);

          for (const key of canonicalKeys) {
            const val = cat![key];
            expect(val.trim().length, `${pack}/${loc}["${key}"] must not be empty`).toBeGreaterThan(0);

            expect(
              extractPlaceholders(val),
              `${pack}/${loc}["${key}"] placeholder mismatch`
            ).toEqual(extractPlaceholders(key));

            expect(
              extractColorTags(val),
              `${pack}/${loc}["${key}"] color tag mismatch`
            ).toEqual(extractColorTags(key));

            if (loc === 'en' || loc === 'ko') {
              expect(
                /[\u4e00-\u9fff]/.test(val),
                `${pack}/${loc}["${key}"] leaked CJK character: "${val}"`
              ).toBe(false);
            }
          }
        }
      }
    });

    it('localizes xiastart-roguelike UI, HUD patterns, characters, and story dialogues across all 5 locales', async () => {
      await setActiveModI18nContext('xiastart-roguelike');

      const keysToCheck = [
        '无限肉鸽武侠 DEMO',
        '知大虾',
        '陶六一',
        '气运阁',
        '第1层 · 最高0层',
        '成就：1/9 · 斩敌：0',
        '无名老头',
        '年轻人，你来了。',
        '已铭刻',
        '进行中',
      ];

      // zh-CN preserves canonical text
      expect(tModForLocale('zh-CN', '无限肉鸽武侠 DEMO')).toBe('无限肉鸽武侠 DEMO');
      expect(tModForLocale('zh-CN', '第1层 · 最高0层')).toBe('第1层 · 最高0层');

      for (const loc of ['zh-TW', 'en', 'ja', 'ko'] as const) {
        for (const k of keysToCheck) {
          const out = tModForLocale(loc, k);
          expect(out.length, `${loc} tMod("${k}") empty`).toBeGreaterThan(0);
          if (loc === 'en' || loc === 'ko') {
            expect(/[\u4e00-\u9fff]/.test(out), `${loc} tMod("${k}") leaked CJK: "${out}"`).toBe(false);
          }
        }
      }

      setLocaleSync('en');
      expect(tMod('第1层 · 最高0层')).toContain('1');
      expect(tMod('第1层 · 最高0层')).toContain('0');
      expect(tMod('成就：1/9 · 斩敌：0')).toContain('1/9');
      expect(tMod('无名谷试炼 · 战境 3')).toContain('3');
      expect(tMod('无名谷无限武侠 · 成就 1/9（最高第 2 层）')).toContain('1/9');
    });

    it('localizes jyx2-sample-ducheng and jyx2-remake stories and dynamic home names across locales', async () => {
      await setActiveModI18nContext('jyx2-sample-ducheng');
      expect(tModForLocale('en', '这……这不是我吗？')).not.toMatch(/[\u4e00-\u9fff]/);
      expect(tModForLocale('ko', '这……这不是我吗？')).not.toMatch(/[\u4e00-\u9fff]/);
      expect(tModForLocale('zh-TW', '渡城残魂传')).toBe('渡城殘魂傳');

      await setActiveModI18nContext('jyx2-remake');
      expect(tModForLocale('en', '胡斐')).toBe('Hu Fei');
      expect(tModForLocale('en', '小虾米居')).not.toMatch(/[\u4e00-\u9fff]/);
      expect(tModForLocale('en', '小虾米居')).toContain('Xiao Xiami');
      expect(tModForLocale('en', '请问你是胡斐胡大哥吗？')).not.toMatch(/[\u4e00-\u9fff]/);
      expect(tModForLocale('ko', '请问你是胡斐胡大哥吗？')).not.toMatch(/[\u4e00-\u9fff]/);
    });
  });
});

describe('i18n review regressions (PR 1526)', () => {
  beforeAll(async () => {
    await preloadAllLocales();
    await preloadAllModLocales();
  });

  afterEach(() => {
    setLocaleSync('zh-CN', 'auto');
    setModI18nPlayerName(null);
  });

  it('parses POSIX locales that carry both an encoding and a modifier', () => {
    expect(normalizeLocaleTag('zh_TW.UTF-8@stroke')).toBe('zh-TW');
    expect(normalizeLocaleTag('zh_HK.UTF-8@radical')).toBe('zh-TW');
    expect(normalizeLocaleTag('ja_JP.eucJP@euro')).toBe('ja');
    expect(normalizeLocaleTag('ko_KR.UTF-8')).toBe('ko');
  });

  it('lets the latest locale switch win when an earlier one resolves later', async () => {
    let releaseJa: () => void = () => {};
    const jaGate = new Promise<void>((resolve) => {
      releaseJa = resolve;
    });
    const unregister = registerBeforeLocaleChangeHook((locale) =>
      locale === 'ja' ? jaGate : Promise.resolve()
    );
    try {
      const slow = setLocalePreference('ja');
      await setLocalePreference('en');
      expect(getLocale()).toBe('en');
      releaseJa();
      await slow;
      expect(getLocale()).toBe('en');
      expect(getLocalePreference()).toBe('en');
    } finally {
      unregister();
    }
  });

  it('does not stack the local-clone tag when cloning a clone in another language', () => {
    setLocaleSync('en');
    const first = createClonedModPackage(TEST_MOD, { newId: 'clone-a', newName: 'A' });
    const second = createClonedModPackage(first, { newId: 'clone-b', newName: 'B' });
    const cloneTag = tForLocale('en', '本地克隆');
    expect(second.meta.tags?.filter((tag) => tag === cloneTag)).toHaveLength(1);

    setLocaleSync('ja');
    const third = createClonedModPackage(second, { newId: 'clone-c', newName: 'C' });
    const variants = new Set(SUPPORTED_LOCALES.map((loc) => tForLocale(loc, '本地克隆')));
    expect(third.meta.tags?.filter((tag) => variants.has(tag))).toHaveLength(1);
  });

  it('only applies the {name}居 template to known owners', async () => {
    await setActiveModI18nContext('jyx2-remake');
    expect(tModForLocale('en', '小虾米居')).toContain('Xiao Xiami');
    expect(tModForLocale('en', '邻居')).toBe('邻居');

    setModI18nPlayerName('阿飞');
    expect(tModForLocale('en', '阿飞居')).toBe(
      tModForLocale('en', '{name}居', { name: '阿飞' })
    );
    expect(tModForLocale('en', '阿飞居')).not.toBe('阿飞居');
  });

  it('localizes canonical save labels at display time', async () => {
    await setActiveModI18nContext('jyx2-remake');
    expect(tModForLocale('en', '自动存档')).toBe(tForLocale('en', '自动存档'));
    const label = tModForLocale('en', '5级 · 江湖 · 队伍:3人');
    expect(label).toContain('5');
    expect(label).toContain('3');
    expect(label).not.toMatch(/[\u4e00-\u9fff]/);
    expect(tModForLocale('zh-CN', '5级 · 江湖 · 队伍:3人')).toBe('5级 · 江湖 · 队伍:3人');
  });
});

/**
 * Enforces the canonical renderings in docs/I18N_GLOSSARY.md across every engine and
 * built-in MOD catalog, plus the banned wording in user-facing docs.
 */
describe('glossary consistency (docs/I18N_GLOSSARY.md)', () => {
  const PACKS: ModContentPackId[] = ['shared', 'roguelike', 'sample', 'jyx2'];
  type Rule = { term: string; locales: LocaleId[]; expected: RegExp; maxKeyLength?: number; except?: string[] };
  const GLOSSARY_RULES: Rule[] = [
    { term: '侠启', locales: ['en', 'ja', 'ko'], expected: /XiaStart/ },
    { term: '群侠传，启动', locales: ['en'], expected: /Wuxia GO!/ },
    { term: '武侠', locales: ['en'], expected: /Wuxia/ },
    { term: '小虾米', locales: ['en'], expected: /Xiao Xiami/ },
    // UI labels & proper nouns only; long entries are free-form narrative.
    { term: '江湖', locales: ['en'], expected: /Jianghu/, maxKeyLength: 16, except: ['继续江湖', '笑傲江湖', '《笑傲江湖》！'] },
    { term: '武林盟主', locales: ['en'], expected: /Wulin Alliance Leader/, maxKeyLength: 16 },
    { term: '轻功', locales: ['en'], expected: /Agility/i, maxKeyLength: 16 },
    { term: '银两', locales: ['en'], expected: /silver/i, maxKeyLength: 16 },
  ];
  const BANNED: Partial<Record<LocaleId, RegExp>> = {
    en: /Xiaqi|XiaQi|\bXQ\b|Xiao Xiaomi|Xiaoxiami|\blightness\b|\btaels?\b|lightness[ -]skill|Legend of Jin Yong Heroes|Heroes' Chronicles|Jin Yong: Launch|Martial Alliance|Grand Chief of the Martial World/i,
    ja: /侠啓|Xiaqi/,
    ko: /협계|Xiaqi/,
  };

  function allEntries(locale: LocaleId): [string, string][] {
    const out: [string, string][] = Object.entries(getRegisteredCatalog(locale) ?? {});
    for (const pack of PACKS) out.push(...Object.entries(getRegisteredModCatalog(pack, locale) ?? {}));
    return out;
  }

  beforeAll(async () => {
    await preloadAllLocales();
    await preloadAllModLocales();
  });

  it('renders glossary terms consistently in every catalog', () => {
    const violations: string[] = [];
    for (const rule of GLOSSARY_RULES) {
      for (const locale of rule.locales) {
        for (const [key, value] of allEntries(locale)) {
          if (!key.includes(rule.term)) continue;
          if (rule.maxKeyLength !== undefined && key.length > rule.maxKeyLength) continue;
          if (rule.except?.includes(key)) continue;
          if (!rule.expected.test(value)) violations.push(`[${locale}] ${key} -> ${value}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('contains no banned legacy renderings', () => {
    const violations: string[] = [];
    for (const [locale, pattern] of Object.entries(BANNED) as [LocaleId, RegExp][]) {
      for (const [key, value] of allEntries(locale)) {
        if (pattern.test(value)) violations.push(`[${locale}] ${key} -> ${value.slice(0, 80)}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps "next-generation" wording and legacy brand spellings out of user-facing docs', () => {
    const repoRoot = path.resolve(process.cwd(), '..');
    const docs = [
      ...['README.md', 'README.zh-CN.md', 'README.zh-TW.md', 'README.ja.md', 'README.ko.md', 'AGENTS.md', 'CONTRIBUTING.md'].map(
        (f) => path.join(repoRoot, f)
      ),
      ...['README.md', 'README.zh-CN.md', 'README.zh-TW.md', 'README.ja.md', 'README.ko.md', 'AGENTS.md', 'package.json'].map(
        (f) => path.join(repoRoot, 'jyx3', f)
      ),
      ...fs
        .readdirSync(path.join(repoRoot, 'jyx3', 'docs'))
        .filter((f) => f.endsWith('.md') && f !== 'I18N_GLOSSARY.md')
        .map((f) => path.join(repoRoot, 'jyx3', 'docs', f)),
    ];
    const banned = /下一代|新一代|次世代|차세대|next[- ]gen|Jin Yong: Launch|Xiaqi|XiaQi|侠啓|협계 STUDIO|Xiao Xiaomi/i;
    const violations: string[] = [];
    for (const file of docs) {
      if (!fs.existsSync(file)) continue;
      fs.readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, idx) => {
          if (banned.test(line)) violations.push(`${path.relative(repoRoot, file)}:${idx + 1}`);
        });
    }
    expect(violations).toEqual([]);
  });

  it('presents the product by its brand name only (no "JYX3", no "Web-First") in READMEs', () => {
    const repoRoot = path.resolve(process.cwd(), '..');
    const readmes = ['README.md', 'README.zh-CN.md', 'README.zh-TW.md', 'README.ja.md', 'README.ko.md'].flatMap((f) => [
      path.join(repoRoot, f),
      path.join(repoRoot, 'jyx3', f),
    ]);
    const violations = readmes.flatMap((file) =>
      fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, idx) => (/JYX3/.test(line) || /web[- ]?first|web ?优先|web ?優先|webファースト|웹 우선/i.test(line) ? [`${path.relative(repoRoot, file)}:${idx + 1}`] : []))
    );
    expect(violations).toEqual([]);
  });

  it('never describes the project itself as MIT-licensed or open-source (see root LICENSE)', () => {
    const repoRoot = path.resolve(process.cwd(), '..');
    const files = [
      ...['README.md', 'README.zh-CN.md', 'README.zh-TW.md', 'README.ja.md', 'README.ko.md', 'AGENTS.md'].map((f) =>
        path.join(repoRoot, f)
      ),
      path.join(repoRoot, 'jyx3', 'src-tauri', 'Cargo.toml'),
    ];
    const projectOpenSource =
      /open-source wuxia|open-source, community|开源武侠|開源武俠|オープンソースの武侠|오픈소스 무협|jynew开源|jynew開源|开源、纯粹|開源、純粹|無料・オープンソース|무료 오픈소스|open-source project homepages/i;
    const projectMit =
      /license-MIT|MIT (License|协议|授權|開源|开源|라이선스)|(覆盖|覆蓋|overrides|supersedes|overriding) MIT|MIT に優先|MIT보다|license = "MIT"/;
    const violations = files.flatMap((file) =>
      fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, idx) => (projectMit.test(line) || projectOpenSource.test(line) ? [`${path.relative(repoRoot, file)}:${idx + 1}`] : []))
    );
    expect(violations).toEqual([]);
  });
});
