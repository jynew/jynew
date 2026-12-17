import { describe, expect, it } from 'vitest';
import {
  bumpSemver,
  formatAspectRatioInfo,
  inferEditorTabFromValidationPath,
  mergeModTags,
  PROJECT_SETTINGS_SECTIONS,
  searchProjectSettings,
} from '../projectSettingsSearch';

describe('projectSettingsSearch', () => {
  it('returns all sections when query is empty', () => {
    const res = searchProjectSettings('');
    expect(res.matchingSections).toEqual(PROJECT_SETTINGS_SECTIONS.map((s) => s.id));
    expect(res.matchingEntries).toEqual([]);
  });

  it('finds branding settings by banner or schema field name', () => {
    const byBanner = searchProjectSettings('banner');
    expect(byBanner.matchingSections).toContain('branding');
    expect(byBanner.matchingEntries.some((e) => e.field === 'jyx2Meta.titleBgUrl')).toBe(true);

    const byField = searchProjectSettings('storyIdNameFixes');
    expect(byField.matchingSections).toEqual(['assets']);
    expect(byField.matchingEntries[0]?.id).toBe('storyIdNameFixes');
  });

  it('supports multi-token Chinese queries', () => {
    const res = searchProjectSettings('自动 战斗');
    expect(res.matchingSections).toContain('gameplay');
    expect(res.matchingEntries.some((e) => e.id === 'autoBattleOnly')).toBe(true);
  });

  it('bumps SemVer versions cleanly', () => {
    expect(bumpSemver('1.2.3', 'patch')).toBe('1.2.4');
    expect(bumpSemver('1.2.3', 'minor')).toBe('1.3.0');
    expect(bumpSemver('1.2.3', 'major')).toBe('2.0.0');
    expect(bumpSemver('beta', 'patch')).toBe('1.0.1');
  });

  it('formats common aspect ratios and orientation labels', () => {
    const hd = formatAspectRatioInfo(1920, 1080);
    expect(hd.ratioText).toBe('16:9');
    expect(hd.orientation).toBe('landscape');
    expect(hd.orientationLabel).toBe('横向宽屏');

    const sq = formatAspectRatioInfo(512, 512);
    expect(sq.ratioText).toBe('1:1');
    expect(sq.orientation).toBe('square');

    const tall = formatAspectRatioInfo(720, 1280);
    expect(tall.ratioText).toBe('9:16');
    expect(tall.orientation).toBe('portrait');

    const ultrawide = formatAspectRatioInfo(2560, 1080);
    expect(ultrawide.ratioText).toBe('21:9');
    expect(ultrawide.orientationLabel).toBe('超宽横幅');
  });

  it('merges and deduplicates tags across separators', () => {
    const next = mergeModTags(['wuxia', 'RPG'], 'rpg, 肉鸽，自动战斗; 武侠');
    expect(next).toEqual(['wuxia', 'RPG', '肉鸽', '自动战斗', '武侠']);
  });

  it('infers editor tabs from validation issue paths', () => {
    expect(inferEditorTabFromValidationPath('scenes.0.npcs')).toBe('scene');
    expect(inferEditorTabFromValidationPath('characters.1.skills')).toBe('characters');
    expect(inferEditorTabFromValidationPath('items.10.teachesSkillId')).toBe('items');
    expect(inferEditorTabFromValidationPath('scripts.index')).toBe('events');
    expect(inferEditorTabFromValidationPath('startSceneId')).toBe('meta');
  });
});
