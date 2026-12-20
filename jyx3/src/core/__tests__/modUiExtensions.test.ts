import { describe, expect, it, vi } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import { createStoryContext, type StoryBridgeHost } from '../../sdk';
import { isKnownCoreHook } from '../extensions/coreHookRegistry';
import {
  effectiveHotkey,
  findModHotkey,
  formatKeyName,
  hotkeyForAction,
  gridCellPosition,
  hotkeyMatchesScope,
  matchPanelKeyBindings,
  modSettingStorageKey,
  normalizeKeyName,
  normalizeModSettingEntries,
  panelClosesOnEsc,
  readHotkeyOverrides,
  resolveModSettingValue,
  resolvePanelTickMs,
  sanitizeHotkeySpec,
  writeHotkeyOverride,
} from '../extensions/modUiInput';
import { rollProtagonistStats } from '../rpg/roleLogic';
import { TsModRuntime } from '../runtime';
import { createPanelResultBroker } from '../runtime/panelResultBroker';
import type { ModPackage } from '../schema/modSchema';
import { ModAssetFormatSchema } from '../schema/modSchema';
import { inferAssetCategoryFromPath, inferAssetFormatFromPath } from '../mod/modProjectFormat';
import { finishModVideo, playModVideo, registerVideoOverlay, useMediaStore } from '../../store/mediaStore';

function modWithEntry(source: string): ModPackage {
  const mod = createBlankMod();
  mod.scripts = { index: source };
  return mod;
}

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  };
}

describe('awaitable custom panels', () => {
  it('broker resolves waiters with the stored result once, then forgets it', async () => {
    const broker = createPanelResultBroker();
    const a = broker.wait('chess');
    const b = broker.wait('chess');
    expect(broker.pendingCount('chess')).toBe(2);
    broker.setResult('chess', { winner: 'black' });
    broker.settle('chess');
    await expect(a).resolves.toEqual({ winner: 'black' });
    await expect(b).resolves.toEqual({ winner: 'black' });
    const c = broker.wait('chess');
    broker.settle('chess');
    await expect(c).resolves.toBeUndefined();
    const d = broker.wait('other');
    broker.settleAll();
    await expect(d).resolves.toBeUndefined();
  });

  it('sdk.ui.openPanel resolves with closePanel(id, result); replacing a panel settles the old one', async () => {
    const rt = await TsModRuntime.create(modWithEntry(`
      import { defineMod } from 'jyx3';
      export default defineMod(() => {});
    `));
    try {
      const sdk = rt.getSdk();
      const first = sdk.ui.openPanel('minigame', { level: 1 });
      expect(sdk.ui.getOpenPanelId()).toBe('minigame');
      sdk.ui.closePanel('other', 'ignored');
      expect(sdk.ui.getOpenPanelId()).toBe('minigame');
      sdk.ui.closePanel('minigame', { score: 42 });
      await expect(first).resolves.toEqual({ score: 42 });

      const replaced = sdk.ui.openPanel('a');
      void sdk.ui.openPanel('b');
      await expect(replaced).resolves.toBeUndefined();
      expect(sdk.ui.getOpenPanelId()).toBe('b');
    } finally {
      rt.dispose();
    }
  });

  it('StoryContext forwards playVideo / openPanel / closePanel to the host', async () => {
    const closePanel = vi.fn();
    const host = {
      playVideo: vi.fn(async () => 'skipped' as const),
      openPanel: vi.fn(async (_id: string, params?: Record<string, unknown>) => ({ got: params?.x })),
      closePanel,
    } as unknown as StoryBridgeHost;
    const ctx = createStoryContext(host);
    await expect(ctx.playVideo('assets/video/intro.mp4', { skippable: false })).resolves.toBe('skipped');
    await expect(ctx.openPanel('chess', { x: 7 })).resolves.toEqual({ got: 7 });
    ctx.closePanel('chess', 3);
    expect(closePanel).toHaveBeenCalledWith('chess', 3);

    const bare = createStoryContext({} as StoryBridgeHost);
    await expect(bare.playVideo('x.mp4')).resolves.toBe('error');
    await expect(bare.openPanel('p')).resolves.toBeUndefined();
  });
});

describe('custom panel spec helpers', () => {
  it('ticks only with an API and a positive interval (min 50 ms)', () => {
    expect(resolvePanelTickMs(16, 'Tick')).toBe(50);
    expect(resolvePanelTickMs(200, 'Tick')).toBe(200);
    expect(resolvePanelTickMs(200, '')).toBeNull();
    expect(resolvePanelTickMs(0, 'Tick')).toBeNull();
    expect(resolvePanelTickMs('abc', 'Tick')).toBeNull();
  });

  it('matches key bindings by normalized key and phase, ignoring auto-repeat on down', () => {
    const bindings = [
      { key: 'Space', actionApi: 'Jump' },
      { key: 'a', actionApi: 'LeftUp', on: 'up' as const },
      { key: 'A', actionApi: 'LeftDown' },
      { key: 'x', actionApi: '' },
    ];
    expect(matchPanelKeyBindings(bindings, ' ', 'down').map((b) => b.actionApi)).toEqual(['Jump']);
    expect(matchPanelKeyBindings(bindings, ' ', 'down', true)).toEqual([]);
    expect(matchPanelKeyBindings(bindings, 'a', 'up').map((b) => b.actionApi)).toEqual(['LeftUp']);
    expect(matchPanelKeyBindings(bindings, 'a', 'down').map((b) => b.actionApi)).toEqual(['LeftDown']);
    expect(matchPanelKeyBindings(bindings, 'x', 'down')).toEqual([]);
    // Lua-style tables ({1 = ..., 2 = ...}) are accepted too.
    expect(matchPanelKeyBindings({ 1: { key: 'q', actionApi: 'Q' } }, 'q', 'down')).toHaveLength(1);
  });

  it('closes on Esc like `closable` unless closeOnEsc says otherwise; maps grid indexes', () => {
    expect(panelClosesOnEsc({})).toBe(true);
    expect(panelClosesOnEsc({ closable: false })).toBe(false);
    expect(panelClosesOnEsc({ closable: false, closeOnEsc: true })).toBe(true);
    expect(panelClosesOnEsc({ closeOnEsc: false })).toBe(false);
    expect(gridCellPosition(0, 7)).toEqual({ row: 0, col: 0 });
    expect(gridCellPosition(9, 7)).toEqual({ row: 1, col: 2 });
  });
});

describe('MOD hotkeys', () => {
  it('normalizes keys and validates specs', () => {
    expect(normalizeKeyName('Space')).toBe(' ');
    expect(normalizeKeyName('Esc')).toBe('escape');
    expect(normalizeKeyName('F2')).toBe('f2');
    expect(formatKeyName(' ')).toBe('Space');
    expect(formatKeyName('x')).toBe('X');
    expect(formatKeyName('arrowleft')).toBe('ArrowLeft');
    expect(sanitizeHotkeySpec({ id: 'q', key: 'Q', actionApi: 'QuickUse' })).toEqual({
      id: 'q',
      key: 'q',
      actionApi: 'QuickUse',
      context: 'world',
      actionArgs: undefined,
      label: undefined,
    });
    expect(sanitizeHotkeySpec({ id: 'q', key: '', actionApi: 'A' })).toBeNull();
    expect(sanitizeHotkeySpec({ id: 'q', key: 'x', context: ['bag', 'nope'], actionApi: 'A' })?.context).toBe('bag');
  });

  it('matches by game scope and honours player rebinding', () => {
    const hotkeys = [
      sanitizeHotkeySpec({ id: 'use', key: 'u', context: ['world', 'bag'], actionApi: 'Use' })!,
      sanitizeHotkeySpec({ id: 'any', key: 'F3', context: 'any', actionApi: 'Any' })!,
    ];
    expect(hotkeyMatchesScope('battle', 'tactical')).toBe(true);
    expect(hotkeyMatchesScope('rolePanel', 'team')).toBe(true);
    expect(findModHotkey(hotkeys, 'U', 'world')?.id).toBe('use');
    expect(findModHotkey(hotkeys, 'u', 'bag')?.id).toBe('use');
    expect(findModHotkey(hotkeys, 'u', 'tactical')).toBeUndefined();
    expect(findModHotkey(hotkeys, 'f3', 'tactical')?.id).toBe('any');
    expect(findModHotkey(hotkeys, 'f3', 'custom-panel')).toBeUndefined();
    expect(findModHotkey(hotkeys, 'u', 'world', { use: 'k' })).toBeUndefined();
    expect(findModHotkey(hotkeys, 'k', 'world', { use: 'k' })?.id).toBe('use');
    expect(effectiveHotkey(hotkeys[0], { use: 'Space' })).toBe(' ');
  });

  it('finds the key hint for a MOD button API (hotkeyForAction)', () => {
    const hotkeys = [
      sanitizeHotkeySpec({ id: 'mc', key: 'r', context: 'world', actionApi: 'ry.openCarriage' })!,
      sanitizeHotkeySpec({ id: 'any', key: 'F3', context: 'any', actionApi: 'Any' })!,
    ];
    expect(hotkeyForAction(hotkeys, 'ry.openCarriage', 'world')).toBe('R');
    expect(hotkeyForAction(hotkeys, 'ry.openCarriage', 'world', { mc: 'j' })).toBe('J');
    expect(hotkeyForAction(hotkeys, 'ry.openCarriage', 'battle')).toBeUndefined();
    expect(hotkeyForAction(hotkeys, 'Any', 'bag')).toBe('F3');
    expect(hotkeyForAction(hotkeys, 'nope', 'world')).toBeUndefined();
  });

  it('persists rebinding per MOD and resets it', () => {
    const storage = memoryStorage();
    expect(writeHotkeyOverride('modA', 'use', 'K', storage)).toEqual({ use: 'k' });
    expect(readHotkeyOverrides('modA', storage)).toEqual({ use: 'k' });
    expect(readHotkeyOverrides('modB', storage)).toEqual({});
    expect(writeHotkeyOverride('modA', 'use', null, storage)).toEqual({});
    expect(storage.map.size).toBe(0);
  });

  it('runtime keeps registered hotkeys until reload / dispose', async () => {
    const rt = await TsModRuntime.create(modWithEntry(`
      import { defineMod } from 'jyx3';
      export default defineMod((sdk) => {
        sdk.api.register('QuickUse', () => 1);
        sdk.ui.registerHotkey({ id: 'quickUse', key: 'Q', context: 'world', actionApi: 'QuickUse', label: '快速用药' });
        sdk.ui.registerHotkey({ id: 'bad', key: '', actionApi: 'QuickUse' });
      });
    `));
    try {
      expect(rt.getHotkeys().map((h) => [h.id, h.key])).toEqual([['quickUse', 'q']]);
      expect(rt.getSdk().ui.unregisterHotkey('quickUse')).toBe(true);
      expect(rt.getHotkeys()).toEqual([]);
    } finally {
      rt.dispose();
    }
  });
});

describe('MOD settings, VFX switch, title flow', () => {
  it('normalizes settings entries and resolves values', () => {
    const entries = normalizeModSettingEntries([
      { id: 'vfx', label: '战斗特效', type: 'toggle', default: true },
      { id: 'speed', label: '速度', type: 'select', options: [{ value: 1, label: '1x' }, { value: 2, label: '2x' }] },
      { id: 'broken', label: '坏', type: 'select', options: [] },
      { id: 'vfx', label: 'dup', type: 'toggle' },
      { label: 'no id', type: 'toggle' },
    ]);
    expect(entries.map((e) => e.id)).toEqual(['vfx', 'speed']);
    expect(resolveModSettingValue(entries[0], undefined)).toBe(true);
    expect(resolveModSettingValue(entries[0], false)).toBe(false);
    expect(resolveModSettingValue(entries[1], 2)).toBe(2);
    expect(resolveModSettingValue(entries[1], 9)).toBe(1);
    expect(modSettingStorageKey('vfx')).toBe('settings.vfx');
  });

  it('getSetting / setSetting store per MOD and fire game.onSettingChange; setVfxEnabled reaches the host', async () => {
    const rt = await TsModRuntime.create(modWithEntry(`
      import { defineMod } from 'jyx3';
      export default defineMod((sdk) => {
        sdk.hook('ui.getSettingsExtra', () => [
          { id: 'vfx', label: '战斗特效', type: 'toggle', default: true },
        ]);
        sdk.on('game.onSettingChange', (ctx) => {
          if (ctx.id === 'vfx') sdk.battle.setVfxEnabled(Boolean(ctx.value));
        });
      });
    `));
    try {
      const sdk = rt.getSdk();
      expect(rt.getSettingEntries().map((e) => e.id)).toEqual(['vfx']);
      expect(sdk.game.getSetting('vfx')).toBe(true);
      expect(sdk.battle.isVfxEnabled()).toBe(true);
      rt.applySettingChange('vfx', false);
      expect(sdk.storage.get('settings.vfx')).toBe(false);
      expect(sdk.game.getSetting('vfx')).toBe(false);
      expect(sdk.battle.isVfxEnabled()).toBe(false);
      sdk.game.setSetting('vfx', true);
      expect(sdk.battle.isVfxEnabled()).toBe(true);
      // Headless host: no video layer and no title screen.
      await expect(sdk.media.playVideo('assets/video/op.mp4')).resolves.toBe('error');
      expect(sdk.game.startNewGame({ params: { ng: 2 } })).toBe(false);
    } finally {
      rt.dispose();
    }
  });

  it('merges editor-authored declarative settings with script settings', async () => {
    const mod = modWithEntry(`
      import { defineMod } from 'jyx3';
      export default defineMod(() => {});
    `);
    mod.settings = [
      { id: 'save_slots', label: '存档数量', type: 'select', options: [{ value: 3, label: '3' }, { value: 5, label: '5' }], default: 3 },
      { id: 'hard_mode', label: '困难模式', type: 'toggle', default: false },
    ];
    const rt = await TsModRuntime.create(mod);
    try {
      expect(rt.getSettingEntries().map((entry) => entry.id)).toEqual(['save_slots', 'hard_mode']);
      expect(rt.getSdk().game.getSetting('save_slots')).toBe(3);
      rt.applySettingChange('save_slots', 5);
      expect(rt.getSdk().game.getSetting('save_slots')).toBe(5);
    } finally {
      rt.dispose();
    }
  });

  it('new-game params reach rpg.onRollProtagonist; new hooks are registered', async () => {
    const mod = modWithEntry(`
      import { defineMod } from 'jyx3';
      export default defineMod((sdk) => {
        sdk.hook('rpg.onRollProtagonist', (ctx, next) => ({ ...next(ctx), iq: Number(ctx.params?.ng ?? 0) * 10 }));
      });
    `);
    const rt = await TsModRuntime.create(mod);
    try {
      expect(rollProtagonistStats(mod.characters[0], undefined, Math.random, false, rt, { ng: 3 }).iq).toBe(30);
      expect(rollProtagonistStats(mod.characters[0], undefined, Math.random, false, rt).iq).toBe(0);
    } finally {
      rt.dispose();
    }
    for (const name of [
      'game.beforeNewGame',
      'game.onSettingChange',
      'ui.getTitleButtons',
      'ui.getRollPanelExtra',
      'ui.getSettingsExtra',
    ]) {
      expect(isKnownCoreHook(name)).toBe(true);
    }
  });
});

describe('MOD video', () => {
  it('accepts mp4 / webm as MOD assets under assets/video/', () => {
    expect(ModAssetFormatSchema.options).toEqual(expect.arrayContaining(['mp4', 'webm']));
    expect(inferAssetFormatFromPath('assets/video/op.MP4')).toBe('mp4');
    expect(inferAssetCategoryFromPath('assets/video/op.webm')).toBe('video');
    expect(inferAssetCategoryFromPath('assets/misc/clip.mp4')).toBe('video');
  });

  it('fails fast without an overlay and resolves with the overlay outcome otherwise', async () => {
    await expect(playModVideo('assets/video/op.mp4')).resolves.toBe('error');
    const release = registerVideoOverlay();
    try {
      const first = playModVideo('assets/video/a.mp4', { muteBgm: false });
      const firstId = useMediaStore.getState().activeVideo!.id;
      const second = playModVideo('assets/video/b.webm', { skippable: false, muteBgm: false });
      await expect(first).resolves.toBe('skipped');
      const active = useMediaStore.getState().activeVideo!;
      expect(active.path).toBe('assets/video/b.webm');
      expect(active.skippable).toBe(false);
      finishModVideo(firstId, 'ended'); // stale id: ignored
      finishModVideo(active.id, 'ended');
      await expect(second).resolves.toBe('ended');
      expect(useMediaStore.getState().activeVideo).toBeNull();
    } finally {
      release();
    }
  });
});
