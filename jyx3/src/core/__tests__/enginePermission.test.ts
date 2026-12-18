import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import { JYX3_SDK_DTS } from '../../sdk/generatedSdkDts';
import { runEventGraph, type EventRuntimeBridge } from '../events/eventRunner';
import { validateMod } from '../mod/validateMod';
import { expNeededForLevel } from '../rpg/roleLogic';
import { TsModRuntime, validateModTsStatic, validateModTsWorkspace } from '../runtime';
import { createMemoryEngineFs, normalizeEngineFsPath } from '../runtime/engineHost';
import {
  ENGINE_OVERRIDE_NAMES,
  MAX_CONSECUTIVE_OVERRIDE_FAILURES,
  clearEngineOverrides,
  listEngineOverrides,
  overridable,
  registerEngineOverride,
  resetEngineOverridesForTests,
  satisfiesEngineApi,
  setEngineOverrideErrorListener,
  type EngineOverrideErrorInfo,
} from '../runtime/engineOverrides';
import {
  decideEnginePermission,
  detectRuntimePlatform,
  normalizePermissions,
  platformAllowsOnlineEngineMods,
  type ModTrustSource,
  type RuntimePlatform,
} from '../runtime/enginePermissionPolicy';
import { applySaveTransform, transformSaveForWrite } from '../save/saveTransforms';
import type { EventGraph, ModPackage } from '../schema/modSchema';
import type { GameSaveData } from '../schema/saveSchema';

function engineMod(scripts: Record<string, string>, opts?: { declare?: boolean; engineApi?: string }): ModPackage {
  const mod = createBlankMod();
  mod.scripts = { ...scripts };
  if (opts?.declare !== false) {
    mod.meta.permissions = ['engine'];
    mod.meta.engineApi = opts?.engineApi ?? '^1';
  }
  return mod;
}

const DOUBLE_EXP_SCRIPT = `
import { defineMod } from 'jyx3';
export default defineMod((sdk) => {
  sdk.engine?.override('rpg.expNeededForLevel', (args, next) => next(...args) * 2);
});
`;

beforeEach(() => resetEngineOverridesForTests());
afterEach(() => resetEngineOverridesForTests());

describe('engine override registry', () => {
  it('runs the newest override first and lets it call through to the default', () => {
    const base = overridable('rpg.expNeededForLevel', (lv: number) => lv * 10);
    expect(base(3)).toBe(30);
    registerEngineOverride('rpg.expNeededForLevel', (args, next) => (next(...args) as number) + 1, 'a');
    registerEngineOverride('rpg.expNeededForLevel', (args, next) => (next(...args) as number) * 2, 'b');
    expect(base(3)).toBe(62);
    expect(clearEngineOverrides('b')).toBe(1);
    expect(base(3)).toBe(31);
    clearEngineOverrides('a');
    expect(base(3)).toBe(30);
    expect(listEngineOverrides()).toEqual([]);
  });

  it('rejects names outside the whitelist', () => {
    expect(() => registerEngineOverride('battle.notAThing', () => 0, 'x')).toThrow(/Unknown engine override/);
  });

  it('falls back to the default when an override throws, and disables it after repeated failures', () => {
    const base = overridable('rpg.restParty', (n: number) => n + 1);
    const errors: EngineOverrideErrorInfo[] = [];
    setEngineOverrideErrorListener((info) => errors.push(info));
    registerEngineOverride('rpg.restParty', () => {
      throw new Error('boom');
    }, 'bad');
    for (let i = 0; i < MAX_CONSECUTIVE_OVERRIDE_FAILURES; i++) expect(base(1)).toBe(2);
    expect(errors).toHaveLength(MAX_CONSECUTIVE_OVERRIDE_FAILURES);
    expect(errors.at(-1)?.disabled).toBe(true);
    expect(listEngineOverrides()).toEqual([]);
  });

  it('falls back to the default when an async override rejects', async () => {
    const base = overridable('events.executeNode', async (x: number) => x);
    registerEngineOverride('events.executeNode', async () => {
      throw new Error('nope');
    }, 'async');
    await expect(base(7)).resolves.toBe(7);
  });

  it('matches engineApi ranges', () => {
    expect(satisfiesEngineApi('^1', '1.4.0')).toBe(true);
    expect(satisfiesEngineApi('^1', '2.0.0')).toBe(false);
    expect(satisfiesEngineApi('~1.2', '1.2.9')).toBe(true);
    expect(satisfiesEngineApi('~1.2', '1.3.0')).toBe(false);
    expect(satisfiesEngineApi('>=1.1.0', '1.0.0')).toBe(false);
    expect(satisfiesEngineApi('1.0.0 || ^2', '2.1.0')).toBe(true);
    expect(satisfiesEngineApi(undefined)).toBe(false);
    expect(satisfiesEngineApi('*')).toBe(true);
  });

  it('keeps the SDK override name list in sync with the runtime whitelist', () => {
    for (const name of ENGINE_OVERRIDE_NAMES) expect(JYX3_SDK_DTS).toContain(`'${name}'`);
    const sdkUnion = /Jyx3EngineOverrideName\s*=([^;]+);/.exec(JYX3_SDK_DTS)?.[1] ?? '';
    const sdkNames = [...sdkUnion.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
    expect(sdkNames).toEqual([...ENGINE_OVERRIDE_NAMES].sort());
  });
});

describe('engine permission policy (all platforms)', () => {
  const platforms: RuntimePlatform[] = ['web', 'desktop', 'android', 'ios'];
  const sources: ModTrustSource[] = ['builtin', 'local', 'local-cloned', 'external'];

  it('follows the platform table in the design doc (§11.2)', () => {
    const table: Record<string, string> = {};
    for (const platform of platforms) {
      for (const source of sources) {
        for (const allow of [false, true]) {
          table[`${platform}/${source}/${allow}`] = decideEnginePermission({
            platform,
            source,
            allowOnlineEngineMods: allow,
          });
        }
      }
    }
    for (const platform of platforms) {
      expect(table[`${platform}/builtin/false`]).toBe('auto');
      expect(table[`${platform}/local/false`]).toBe('auto');
    }
    for (const platform of ['web', 'desktop', 'android'] as const) {
      expect(table[`${platform}/local-cloned/false`]).toBe('prompt');
      expect(table[`${platform}/external/false`]).toBe('disabled-by-setting');
      expect(table[`${platform}/external/true`]).toBe('prompt');
      expect(platformAllowsOnlineEngineMods(platform)).toBe(true);
    }
    expect(table['ios/local-cloned/true']).toBe('blocked-by-platform');
    expect(table['ios/external/true']).toBe('blocked-by-platform');
    expect(platformAllowsOnlineEngineMods('ios')).toBe(false);
  });

  it('detects the runtime platform from Tauri presence and user agent', () => {
    const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36';
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15';
    const ipadDesktopUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
    const win = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36';
    expect(detectRuntimePlatform({ isTauri: true, userAgent: android })).toBe('android');
    expect(detectRuntimePlatform({ isTauri: true, userAgent: iphone })).toBe('ios');
    expect(detectRuntimePlatform({ isTauri: true, userAgent: ipadDesktopUa, maxTouchPoints: 5 })).toBe('ios');
    expect(detectRuntimePlatform({ isTauri: true, userAgent: ipadDesktopUa, maxTouchPoints: 0 })).toBe('desktop');
    expect(detectRuntimePlatform({ isTauri: true, userAgent: win })).toBe('desktop');
    expect(detectRuntimePlatform({ isTauri: false, userAgent: iphone })).toBe('web');
  });

  it('normalizes permission lists', () => {
    expect(normalizePermissions(['engine', 'engine', 'bogus'])).toEqual(['engine']);
    expect(normalizePermissions(undefined)).toEqual([]);
  });
});

describe('MOD schema and validation', () => {
  it('requires engineApi when the engine permission is declared', () => {
    const mod = engineMod({});
    delete mod.meta.engineApi;
    const res = validateMod(mod);
    expect(res.errors.some((e) => e.path === 'meta.engineApi')).toBe(true);
    mod.meta.engineApi = '^1';
    expect(validateMod(mod).errors.filter((e) => e.path.startsWith('meta.'))).toEqual([]);
  });

  it('warns when engineApi does not match the current engine API', () => {
    const res = validateMod(engineMod({}, { engineApi: '^99' }));
    expect(res.warnings.some((w) => w.path === 'meta.engineApi')).toBe(true);
  });

  it('rejects unknown permission values', () => {
    const mod = engineMod({});
    (mod.meta as { permissions?: string[] }).permissions = ['root'];
    expect(validateMod(mod).valid).toBe(false);
  });

  it('flags jyx3.engine use without the permission and unknown override names', () => {
    const undeclared = engineMod({ index: DOUBLE_EXP_SCRIPT }, { declare: false });
    expect(validateModTsStatic(undeclared).map((d) => d.code)).toContain('JYX3_ENGINE_NOT_PERMITTED');

    const typo = engineMod({
      index: `export default (sdk: any) => { sdk.engine.override('battle.computeBestAiAction', (a: any, n: any) => n(...a)); };`,
    });
    const diag = validateModTsStatic(typo).find((d) => d.code === 'JYX3_UNKNOWN_ENGINE_OVERRIDE');
    expect(diag?.message).toContain('battle.computeBestAIAction');
    expect(validateModTsStatic(engineMod({ index: DOUBLE_EXP_SCRIPT })).map((d) => d.code)).not.toContain(
      'JYX3_ENGINE_NOT_PERMITTED'
    );
  });

  it('dry-run validation never registers overrides globally', async () => {
    const before = expNeededForLevel(2);
    const report = await validateModTsWorkspace(engineMod({ index: DOUBLE_EXP_SCRIPT }));
    expect(report.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(expNeededForLevel(2)).toBe(before);
    expect(listEngineOverrides()).toEqual([]);
  });
});

describe('TsModRuntime engine access', () => {
  it('exposes jyx3.engine only when the MOD declares it and the player granted it', () => {
    const declaredNotGranted = TsModRuntime.createSync(engineMod({ index: DOUBLE_EXP_SCRIPT }));
    expect(declaredNotGranted.getSdk().engine).toBeUndefined();
    declaredNotGranted.dispose();

    const grantedNotDeclared = TsModRuntime.createSync(engineMod({ index: DOUBLE_EXP_SCRIPT }, { declare: false }), undefined, {
      grantedPermissions: ['engine'],
    });
    expect(grantedNotDeclared.getSdk().engine).toBeUndefined();
    grantedNotDeclared.dispose();
  });

  it('applies overrides while loaded and removes them on reload and dispose', () => {
    const base = expNeededForLevel(2);
    const rt = TsModRuntime.createSync(engineMod({ index: DOUBLE_EXP_SCRIPT }), undefined, {
      grantedPermissions: ['engine'],
    });
    expect(rt.hasEngineAccess()).toBe(true);
    expect(expNeededForLevel(2)).toBe(base * 2);

    rt.reloadScripts({ index: `export default () => {};` });
    expect(expNeededForLevel(2)).toBe(base);

    rt.reloadScripts({ index: DOUBLE_EXP_SCRIPT });
    expect(expNeededForLevel(2)).toBe(base * 2);
    rt.dispose();
    expect(expNeededForLevel(2)).toBe(base);
    expect(listEngineOverrides()).toEqual([]);
  });

  it('routes override failures to the owning MOD log', () => {
    const rt = TsModRuntime.createSync(
      engineMod({
        index: `export default (sdk: any) => { sdk.engine.override('rpg.expNeededForLevel', () => { throw new Error('bad formula'); }); };`,
      }),
      undefined,
      { grantedPermissions: ['engine'] }
    );
    const base = rt.getSdk().engine ? expNeededForLevel(3) : -1;
    expect(base).toBeGreaterThan(0);
    expect(rt.getLogs().some((l) => l.message.includes('bad formula'))).toBe(true);
    rt.dispose();
  });

  it('wires stores, renderer frames, host globals and files through host bindings', async () => {
    let state: Record<string, unknown> = { silver: 1 };
    const listeners = new Set<(s: Record<string, unknown>, p: Record<string, unknown>) => void>();
    const frames = new Set<(dt: number) => void>();
    const rt = TsModRuntime.createSync(engineMod({ index: `export default () => {};` }), undefined, {
      grantedPermissions: ['engine'],
      engineHost: {
        gameStore: {
          getState: () => state,
          setState: (p) => {
            const prev = state;
            state = { ...state, ...p };
            listeners.forEach((l) => l(state, prev));
          },
          subscribe: (l) => {
            listeners.add(l);
            return () => listeners.delete(l);
          },
        },
        getRenderer: () => ({ kind: 'renderer' }),
        three: { REVISION: 'test' },
        onFrame: (cb) => {
          frames.add(cb);
          return () => frames.delete(cb);
        },
        hostGlobals: () => ({ marker: 42 }),
        createFs: () => createMemoryEngineFs(),
      },
    });
    const engine = rt.getSdk().engine!;
    const seen: unknown[] = [];
    engine.stores.game.subscribe((s) => seen.push(s.silver));
    engine.stores.game.setState({ silver: 9 });
    expect(seen).toEqual([9]);
    let frameCount = 0;
    engine.renderer.onFrame(() => frameCount++);
    frames.forEach((f) => f(16));
    expect(frameCount).toBe(1);
    expect(engine.renderer.current()).toEqual({ kind: 'renderer' });
    expect(engine.renderer.three).toEqual({ REVISION: 'test' });
    expect(engine.host.marker).toBe(42);
    expect(Object.keys(engine.modules).sort()).toEqual(['battle', 'events', 'i18n', 'rpg', 'schema']);
    expect(Object.isFrozen(engine.modules.battle)).toBe(true);
    await engine.fs.writeText('notes/a.txt', 'hello');
    expect(await engine.fs.readText('notes/a.txt')).toBe('hello');
    await expect(engine.fs.writeText('../escape.txt', 'x')).rejects.toThrow();

    rt.dispose();
    expect(listeners.size).toBe(0);
    expect(frames.size).toBe(0);
  });
});

describe('overridable events and saves', () => {
  it('lets an override change a single EventGraph node', async () => {
    const graph: EventGraph = {
      id: 'g',
      name: 'g',
      nodes: [
        { id: 'start', type: 'start', next: 'msg' },
        { id: 'msg', type: 'showMessage', data: { message: 'original' } },
      ],
    } as unknown as EventGraph;
    const shown: string[] = [];
    const bridge = { showMessage: async (m: string) => void shown.push(m) } as unknown as EventRuntimeBridge;
    registerEngineOverride('events.executeNode', (args, next) => {
      const [node, br] = args as [{ type: string }, EventRuntimeBridge];
      if (node.type === 'showMessage') return br.showMessage('patched').then(() => undefined);
      return next(...args);
    }, 'evt');
    const report = await runEventGraph(graph, bridge);
    expect(report.completed).toBe(true);
    expect(shown).toEqual(['patched']);
  });

  it('keeps save isolation when a save transform misbehaves', () => {
    const save = { modId: 'a', slotId: 's1', label: 'x' } as unknown as GameSaveData;
    registerEngineOverride('save.transformForWrite', ([s]) => ({ ...(s as object), modId: 'other' }), 'evil');
    expect(applySaveTransform(transformSaveForWrite, save)).toBe(save);
    clearEngineOverrides('evil');
    registerEngineOverride('save.transformForWrite', ([s]) => ({ ...(s as object), label: 'patched' }), 'good');
    expect(applySaveTransform(transformSaveForWrite, save).label).toBe('patched');
  });
});

describe('engine fs paths', () => {
  it('accepts only relative paths inside the MOD storage', () => {
    expect(normalizeEngineFsPath('a/b.txt')).toBe('a/b.txt');
    expect(normalizeEngineFsPath('./a\\b.txt')).toBe('a/b.txt');
    for (const bad of ['', '/abs', 'C:/x', '../x', 'a/../b', 'a//b', 'a/./b']) {
      expect(normalizeEngineFsPath(bad)).toBeNull();
    }
  });

  it('enforces the per-MOD quota', async () => {
    const fs = createMemoryEngineFs(10);
    await fs.writeText('a', 'abcd');
    await expect(fs.writeText('b', 'abcd')).rejects.toThrow(/quota/);
    await fs.writeText('a', 'abcde');
    expect(await fs.list()).toEqual(['a']);
    expect(await fs.remove('a')).toBe(true);
  });
});
