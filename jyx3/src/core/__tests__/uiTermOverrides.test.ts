import { afterEach, describe, expect, it } from 'vitest';
import { setActiveModI18nContext, setUiTermOverrides, t, tForLocale } from '../i18n';
import { deserializeProjectFilesToMod, serializeModToProjectFiles } from '../mod/modProjectFormat';
import { TEST_MOD } from './fixtures/testModFixture';

describe('MOD uiTerms (engine UI term overrides)', () => {
  afterEach(async () => {
    setUiTermOverrides(undefined);
    await setActiveModI18nContext(null, undefined);
  });

  it('overrides engine keys per locale while the MOD is active and clears afterwards', async () => {
    expect(t('武力')).toBe('武力');
    await setActiveModI18nContext('x', undefined, { 'zh-CN': { 武力: '攻击', 奇门: '指法' }, en: { 奇门: 'Finger Arts' } });
    expect(tForLocale('zh-CN', '武力')).toBe('攻击');
    expect(tForLocale('zh-CN', '奇门')).toBe('指法');
    expect(tForLocale('en', '奇门')).toBe('Finger Arts');
    // Locales without an override keep the engine catalog.
    expect(tForLocale('zh-CN', '轻功')).toBe('轻功');
    await setActiveModI18nContext(null, undefined);
    expect(tForLocale('zh-CN', '武力')).toBe('武力');
  });

  it('round-trips uiTerms and storyIdHeadFixes through the project format', () => {
    const mod = structuredClone(TEST_MOD);
    mod.uiTerms = { 'zh-CN': { 武力: '攻击' } };
    mod.jyx2Meta = { ...(mod.jyx2Meta ?? {}), storyIdHeadFixes: { '6001': 'assets/head/6001.png' } } as typeof mod.jyx2Meta;
    const res = deserializeProjectFilesToMod(serializeModToProjectFiles(mod));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.mod.uiTerms).toEqual({ 'zh-CN': { 武力: '攻击' } });
    expect(res.mod.jyx2Meta?.storyIdHeadFixes).toEqual({ '6001': 'assets/head/6001.png' });
  });
});
