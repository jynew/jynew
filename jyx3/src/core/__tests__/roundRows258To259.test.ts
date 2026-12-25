import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { TEST_MOD } from './fixtures/testModFixture';
import { isKnownCoreHook } from '../extensions/coreHookRegistry';
import {
  applyExpAndLevelUp,
  createRoleInstance,
  getManualStepExpNeeded,
  isManualSkillMaxed,
} from '../rpg/roleLogic';
import type { CoreHookInvoker } from '../extensions/coreHookTypes';
import { ModPackageSchema } from '../schema/modSchema';
import { buildEntryFromModPackage, ModCatalogEntrySchema } from '../store/modSourceSchema';
import { planModAssets } from '../store/modAssetPlan';
import {
  getDefaultModLoadMode,
  isMobileWebEnvironment,
  readModLoadMode,
  writeModLoadMode,
} from '../../platform/modLoadMode';
import {
  formatElapsedTime,
  resolvePreloadCarouselSlides,
} from '../../ui/store/ModInstallStatus';
import {
  installOfflineCopy,
  OFFLINE_COPY_SCHEMA,
  type OfflineCopyManifest,
} from '../store/offlineCopy';
import { createMemoryModInstallStorage, installOrUpdateMod, type ModInstallProgress } from '../store/modInstaller';
import { TsModRuntime } from '../runtime/tsModRuntime';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  };
}

function makeFakeCaches(): CacheStorage {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string): Promise<Cache> => {
    let map = stores.get(name);
    if (!map) {
      map = new Map();
      stores.set(name, map);
    }
    return {
      match: async (req: RequestInfo | URL) => {
        const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
        const found = map!.get(key);
        return found ? found.clone() : undefined;
      },
      put: async (req: RequestInfo | URL, res: Response) => {
        const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
        map!.set(key, res.clone());
      },
      delete: async (req: RequestInfo | URL) => {
        const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
        return map!.delete(key);
      },
      keys: async () => [...map!.keys()].map((u) => new Request(u)),
    } as unknown as Cache;
  };
  return {
    open,
    has: async (name: string) => stores.has(name),
    delete: async (name: string) => stores.delete(name),
    keys: async () => [...stores.keys()],
    match: async () => undefined,
  } as unknown as CacheStorage;
}

describe('Row 258: rpg.getManualStepExp hook & cultivation parity', () => {
  it('registers rpg.getManualStepExp as an official core hook', () => {
    expect(isKnownCoreHook('rpg.getManualStepExp')).toBe(true);
  });

  it('uses rpg.getManualStepExp for both display calculation and applyExpAndLevelUp progression', () => {
    const mod = structuredClone(TEST_MOD);
    const skillId = mod.skills[0].id;
    const manual = {
      ...mod.items.find((i) => i.type === 'manual')!,
      id: 'manual_blood_blade',
      name: '血刀心法【内】',
      teachesSkillId: skillId,
      expNeeded: 200,
    };
    mod.items.push(manual);

    const role = {
      ...createRoleInstance(mod.characters[0]),
      iq: 80,
      xiulianItemId: manual.id,
      expForItem: 564,
      skills: [{ skillId, level: 4, exp: 0 }],
    };

    // Without hook: default JYX3 formula produces 200 * (1 + 4 * 0.5) = 600.
    expect(getManualStepExpNeeded(role, manual)).toBe(600);

    // With V1 JYX2 formula hook: 200 * max(1, 7 - floor(80/15)) * 4 = 200 * 2 * 4 = 1600.
    const hooks: CoreHookInvoker = {
      hasHook: (name) => name === 'rpg.getManualStepExp',
      invokeHookSync: ((_name: string, ctx: Record<string, unknown>) => {
        const r = ctx.role as typeof role;
        const m = ctx.manual as typeof manual;
        const mult = Math.max(1, 7 - Math.floor(r.iq / 15));
        const curLv = r.skills.find((s) => s.skillId === m.teachesSkillId)?.level ?? 0;
        return m.expNeeded * mult * (curLv > 0 ? curLv : 1);
      }) as CoreHookInvoker['invokeHookSync'],
      emitHookSync: () => {},
    };

    expect(getManualStepExpNeeded(role, manual, hooks)).toBe(1600);
    // +200 exp -> +160 expForItem -> 724 < 1600, so it must NOT level up prematurely at 600.
    const step1 = applyExpAndLevelUp(role, 200, mod, [], hooks);
    expect(step1.role.expForItem).toBe(724);
    expect(step1.role.skills[0].level).toBe(4);

    // +1200 exp -> +960 expForItem -> 1684 >= 1600 -> levels up to 5 with 84 remaining.
    const step2 = applyExpAndLevelUp(step1.role, 1200, mod, [], hooks);
    expect(step2.role.skills[0].level).toBe(5);
    expect(step2.role.expForItem).toBe(84);
  });

  it('detects maxed manuals cleanly via isManualSkillMaxed', () => {
    const manual = { teachesSkillId: '1059', setsMpType: undefined };
    expect(
      isManualSkillMaxed({ mpType: 'harmony', skills: [{ skillId: '1059', level: 4, exp: 0 }] }, manual)
    ).toBe(false);
    expect(
      isManualSkillMaxed({ mpType: 'harmony', skills: [{ skillId: '1059', level: 10, exp: 0 }] }, manual)
    ).toBe(true);
    // Maxed skill that still needs inner-force harmony is NOT maxed yet.
    expect(
      isManualSkillMaxed(
        { mpType: 'yin', skills: [{ skillId: '1059', level: 10, exp: 0 }] },
        { teachesSkillId: '1059', setsMpType: 'harmony' }
      )
    ).toBe(false);
  });

  it('supports rpg.getManualStepExp inside TsModRuntime scripts', async () => {
    const mod = structuredClone(TEST_MOD);
    const skillId = mod.skills[0].id;
    const manual = {
      ...mod.items.find((i) => i.type === 'manual')!,
      id: 'manual_v1_test',
      name: '血刀心法【内】',
      teachesSkillId: skillId,
      expNeeded: 200,
    };
    mod.items.push(manual);
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('rpg.getManualStepExp', (ctx) => {
            const mult = Math.max(1, 7 - Math.floor(ctx.role.iq / 15));
            const cur = ctx.role.skills.find((s) => s.skillId === ctx.manual.teachesSkillId)?.level ?? 0;
            return ctx.manual.expNeeded * mult * (cur > 0 ? cur : 1);
          });
        });
      `,
    };
    const rt = await TsModRuntime.create(mod);
    try {
      const luobing = {
        ...createRoleInstance(mod.characters[0]),
        iq: 80,
        xiulianItemId: manual.id,
        expForItem: 724,
        skills: [{ skillId, level: 4, exp: 0 }],
      };
      expect(getManualStepExpNeeded(luobing, manual, rt)).toBe(1600);
    } finally {
      rt.dispose();
    }
  });

  const jyRyRolePath = path.resolve(process.cwd(), 'local-mods/jy_ry-v2/scripts/rules/role.ts');
  const itIfJyRy = fs.existsSync(jyRyRolePath) ? it : it.skip;
  itIfJyRy('jy_ry-v2 registers rpg.getManualStepExp and re-checks skill cap inside calExpGot loop', () => {
    const src = fs.readFileSync(jyRyRolePath, 'utf-8');
    expect(src).toContain("sdk.hook('rpg.getManualStepExp'");
    expect(src).toContain("roleCall(v, 'GetFinishedExpForItem', item)");
    expect(src).toContain('while (canUp() && lt(roleCall(v, \'CanFinishedItem\')) && n < 100)');
  });
});

describe('Row 259: mobile full preload default, carousel schema, and resilient preload', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults mobile web browsers to full load mode while preserving explicit user overrides', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Mobile/15E148' });
    expect(isMobileWebEnvironment()).toBe(true);
    expect(getDefaultModLoadMode()).toBe('full');
    expect(readModLoadMode()).toBe('full');

    // User can still manually choose stream on mobile web.
    writeModLoadMode('stream');
    expect(readModLoadMode()).toBe('stream');
  });

  it('defaults touch narrow-viewport web browsers to full load mode', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' });
    vi.stubGlobal('window', {
      innerWidth: 390,
      matchMedia: (q: string) => ({ matches: q === '(pointer: coarse)' }),
    });
    expect(isMobileWebEnvironment()).toBe(true);
    expect(readModLoadMode()).toBe('full');
  });

  it('validates and propagates custom loadingImages and loadingTips through schema, catalog, and asset planner', () => {
    const mod = structuredClone(TEST_MOD);
    mod.meta.loadingImages = ['assets/ui/load1.webp', 'assets/ui/load2.webp'];
    mod.meta.loadingTips = ['少侠请稍候，正在载入江湖资源', '切图不丢模型'];
    const parsed = ModPackageSchema.parse(mod);
    expect(parsed.meta.loadingImages).toEqual(['assets/ui/load1.webp', 'assets/ui/load2.webp']);
    expect(parsed.meta.loadingTips).toEqual(['少侠请稍候，正在载入江湖资源', '切图不丢模型']);

    const entry = ModCatalogEntrySchema.parse(buildEntryFromModPackage(parsed));
    expect(entry.loadingImages).toEqual(['assets/ui/load1.webp', 'assets/ui/load2.webp']);
    expect(entry.loadingTips).toEqual(['少侠请稍候，正在载入江湖资源', '切图不丢模型']);

    const plan = planModAssets(parsed, 'https://mods.example.com/demo/');
    const paths = plan.assets.map((a) => a.localPath);
    expect(paths).toContain('assets/ui/load1.webp');
    expect(paths).toContain('assets/ui/load2.webp');
  });

  it('builds preload carousel slides cleanly for custom multi-image MODs and default fallback MODs', () => {
    // 2+ custom images: cycles exclusively through MOD-authored images (deduplicated).
    expect(
      resolvePreloadCarouselSlides([
        'https://cdn.example.com/a.webp',
        'https://cdn.example.com/b.webp',
        'https://cdn.example.com/a.webp',
      ])
    ).toEqual(['https://cdn.example.com/a.webp', 'https://cdn.example.com/b.webp']);

    // Single cover image: supplements with default ink artworks so carousel rotates smoothly.
    const single = resolvePreloadCarouselSlides(['/assets/jyx2/ui/sample-banner.png']);
    expect(single.length).toBeGreaterThanOrEqual(3);
    expect(single[0]).toContain('sample-banner.png');
    expect(formatElapsedTime(125)).toBe('02:05');
  });

  it('reports totalBytes and currentFile during offline copy preload', async () => {
    const caches = makeFakeCaches();
    const manifest: OfflineCopyManifest = {
      schema: OFFLINE_COPY_SCHEMA,
      key: 'sample',
      buildId: 'b1',
      totalBytes: 30,
      files: [
        ['assets/a.glb', 10, 'h1'],
        ['assets/b.webp', 20, 'h2'],
      ],
    };
    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('sample.assets.json')) {
        return new Response(JSON.stringify(manifest), { status: 200 });
      }
      if (url.includes('a.glb')) return new Response(new Uint8Array(10), { status: 200 });
      if (url.includes('b.webp')) return new Response(new Uint8Array(20), { status: 200 });
      return new Response(null, { status: 404 });
    };
    const events: ModInstallProgress[] = [];
    const res = await installOfflineCopy({
      manifestUrl: 'https://game.example.com/mods/sample.assets.json',
      name: '渡城残魂传',
      deps: { caches, fetch: fakeFetch },
      onProgress: (p) => events.push({ ...p }),
    });
    expect(res.status).toBe('installed');
    const assetUpdates = events.filter((e) => e.phase === 'assets');
    expect(assetUpdates[0].totalBytes).toBe(30);
    expect(assetUpdates.some((e) => e.currentFile === 'assets/a.glb')).toBe(true);
    expect(assetUpdates.some((e) => e.currentFile === 'assets/b.webp')).toBe(true);
  });

  it('reports currentFile in installOrUpdateMod during full remote MOD preload', async () => {
    const mod = structuredClone(TEST_MOD);
    mod.meta.loadingImages = ['assets/ui/slide1.webp', 'assets/ui/slide2.webp'];
    const storage = createMemoryModInstallStorage();
    const events: ModInstallProgress[] = [];
    const res = await installOrUpdateMod({
      sourceId: 'remote-1',
      entry: {
        id: mod.meta.id,
        name: mod.meta.name,
        subtitle: '',
        description: '',
        version: '1.0.0',
        author: 'tester',
        category: 'wuxia',
        tags: [],
        packageUrl: 'https://mods.example.com/demo/mod.json',
        loadingImages: mod.meta.loadingImages,
      },
      storage,
      fetchFn: async (input) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('mod.json')) return new Response(JSON.stringify(mod), { status: 200 });
        return new Response(new Uint8Array(12), { status: 200 });
      },
      onProgress: (p) => events.push({ ...p }),
    });
    expect(res.status).toBe('installed');
    expect(events.some((e) => e.currentFile === 'assets/ui/slide1.webp')).toBe(true);
    expect(events.some((e) => e.currentFile === 'assets/ui/slide2.webp')).toBe(true);
  });
});
