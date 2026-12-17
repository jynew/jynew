import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import {
  resolveDefaultModPosterUrl,
  resolveLoadingScreenState,
} from '../extensions/loadingScreen';
import { isKnownCoreHook } from '../extensions/coreHookRegistry';
import { TsModRuntime } from '../runtime/tsModRuntime';

describe('Customizable MOD Loading Screen & Default Poster', () => {
  it('registers ui.getLoadingScreen as an official core hook', () => {
    expect(isKnownCoreHook('ui.getLoadingScreen')).toBe(true);
  });

  it('uses the MOD poster image (jyx2Meta.titleBgUrl or built-in banner) by default', () => {
    const mod = createBlankMod();
    mod.meta.id = 'custom-wuxia';
    mod.meta.name = '剑影江湖';
    mod.jyx2Meta = {
      ...(mod.jyx2Meta ?? {
        assetHeadPrefix: 'head',
        moneyItemId: '174',
        worldMapSceneId: '1000',
        titleMusicId: '16',
        defaultRoleName: '小虾米',
        useJyx2Roller: false,
      }),
      titleBgUrl: 'assets/ui/custom-poster.png',
      titleLogoUrl: 'assets/ui/custom-logo.png',
    };

    expect(resolveDefaultModPosterUrl(mod)).toBe('assets/ui/custom-poster.png');

    const sceneLoading = resolveLoadingScreenState({
      mod,
      kind: 'scene',
      sceneId: '1',
      sceneName: '南贤居',
    });
    expect(sceneLoading.backgroundUrl).toBe('assets/ui/custom-poster.png');
    expect(sceneLoading.hasCustomBackground).toBe(false);
    expect(sceneLoading.backgroundFit).toBe('contain');
    expect(sceneLoading.logoUrl).toBe('assets/ui/custom-logo.png');
    expect(sceneLoading.title).toBe('南贤居');
    expect(sceneLoading.subtitle).toBe('剑影江湖');
    expect(sceneLoading.seal).toBeUndefined();
    expect(sceneLoading.theme).toBe('poster');
    expect(sceneLoading.loadingText).toBe('载入中…');

    // Built-in MOD without explicit titleBgUrl falls back to its official descriptor banner
    const builtinMod = createBlankMod();
    builtinMod.meta.id = 'jyx2-remake';
    builtinMod.meta.name = '金庸群侠传3D复刻版';
    delete builtinMod.jyx2Meta?.titleBgUrl;
    expect(resolveDefaultModPosterUrl(builtinMod)).toBe('/assets/jyx2/ui/jyx2-banner.png');
  });

  it('allows TypeScript MOD scripts to programmatically customize loading screen via ui.getLoadingScreen', async () => {
    const mod = createBlankMod();
    mod.meta.id = 'ts-loading-test';
    mod.meta.name = '沧海一笑';
    mod.jyx2Meta = {
      ...(mod.jyx2Meta ?? {
        assetHeadPrefix: 'head',
        moneyItemId: '174',
        worldMapSceneId: '1000',
        titleMusicId: '16',
        defaultRoleName: '小虾米',
        useJyx2Roller: false,
      }),
      titleBgUrl: 'assets/ui/default-poster.png',
    };
    mod.scripts = {
      index: `
import { defineMod } from 'jyx3';

export default defineMod({
  setup(sdk) {
    sdk.hook('ui.getLoadingScreen', (ctx) => {
      if (ctx.kind === 'battle') {
        return {
          backgroundUrl: 'assets/ui/battle-poster.jpg',
          theme: 'cinematic',
          seal: '决战',
          title: '决战 · ' + (ctx.battleName || '演武'),
          subtitle: '刀光剑影，一决雌雄',
          tip: '提示：背击与连击可大幅提高输出。',
          accentColor: '#e05a47',
          loadingText: '列阵中…',
        };
      }
      if (ctx.sceneId === 'secret') {
        return {
          backgroundUrl: '',
          logoUrl: '',
          seal: '',
          theme: 'minimal',
          title: '幽冥秘境',
          tips: ['心如止水，剑随心动。', '莫忘随身携带解毒丹。'],
          hideProgressBar: true,
        };
      }
      return {
        subtitle: '海报默认背景保留，仅替换副标题',
      };
    });
  },
});
`,
    };

    const rt = await TsModRuntime.create(mod);

    // 1. Battle loading override
    const battleState = resolveLoadingScreenState({
      mod,
      kind: 'battle',
      battleId: 'b1',
      battleName: '思过崖切磋',
      sceneId: '10',
      sceneName: '华山思过崖',
      hooks: rt,
    });
    expect(battleState.backgroundUrl).toBe('assets/ui/battle-poster.jpg');
    expect(battleState.hasCustomBackground).toBe(true);
    expect(battleState.theme).toBe('cinematic');
    expect(battleState.seal).toBe('决战');
    expect(battleState.title).toBe('决战 · 思过崖切磋');
    expect(battleState.subtitle).toBe('刀光剑影，一决雌雄');
    expect(battleState.tip).toBe('提示：背击与连击可大幅提高输出。');
    expect(battleState.accentColor).toBe('#e05a47');
    expect(battleState.loadingText).toBe('列阵中…');

    // 2. Minimal override hiding poster/logo/seal/progress bar and selecting a deterministic tip
    const secretState = resolveLoadingScreenState({
      mod,
      kind: 'scene',
      sceneId: 'secret',
      sceneName: '秘境',
      hooks: rt,
      seed: 'secret-seed-1',
    });
    expect(secretState.backgroundUrl).toBeUndefined();
    expect(secretState.logoUrl).toBeUndefined();
    expect(secretState.seal).toBeUndefined();
    expect(secretState.theme).toBe('minimal');
    expect(secretState.hideProgressBar).toBe(true);
    expect(['心如止水，剑随心动。', '莫忘随身携带解毒丹。']).toContain(secretState.tip);

    // 3. Partial override preserves default poster image
    const normalState = resolveLoadingScreenState({
      mod,
      kind: 'scene',
      sceneId: '1',
      sceneName: '南贤居',
      hooks: rt,
    });
    expect(normalState.backgroundUrl).toBe('assets/ui/default-poster.png');
    expect(normalState.hasCustomBackground).toBe(false);
    expect(normalState.subtitle).toBe('海报默认背景保留，仅替换副标题');
    expect(normalState.title).toBe('南贤居');

    rt.dispose();
  });
});
