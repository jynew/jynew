import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { canPreloadScene, getDefaultModLoadMode, readModLoadMode, writeModLoadMode } from '../../platform/modLoadMode';
import {
  planModAssets,
  planSceneMetaDependencies,
  planVfxCatalogDependencies,
  planWeaponCatalogDependencies,
} from '../store/modAssetPlan';
import {
  disposeObjectSubtree,
  invalidateModelAssetCache,
  retainSceneTextures,
  trackPendingAsset,
  waitForPendingTextures,
} from '../../engine/core/AssetCache';

describe('Full preload default, cache completeness, and no white-flash regressions (Issue #3)', () => {
  beforeEach(() => {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (k: string) => map.get(k) ?? null,
      key: (i: number) => [...map.keys()][i] ?? null,
      removeItem: (k: string) => void map.delete(k),
      setItem: (k: string, v: string) => void map.set(k, String(v)),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('preloads a possible destination only in full mode on a suitable connection', () => {
    vi.stubGlobal('navigator', { onLine: true });
    expect(canPreloadScene()).toBe(true);
    writeModLoadMode('stream');
    expect(canPreloadScene()).toBe(false);
    writeModLoadMode('full');
    for (const connection of [
      { saveData: true }, { type: 'cellular' },
      { effectiveType: 'slow-2g' }, { effectiveType: '2g' }, { effectiveType: '3g' },
    ]) {
      vi.stubGlobal('navigator', { onLine: true, connection });
      expect(canPreloadScene()).toBe(false);
    }
    vi.stubGlobal('navigator', { onLine: true, connection: { type: 'wifi', effectiveType: '4g' } });
    expect(canPreloadScene()).toBe(true);
    vi.stubGlobal('navigator', { onLine: false });
    expect(canPreloadScene()).toBe(false);
  });

  it('defaults Web (both desktop and mobile) to full download mode', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0' });
    expect(getDefaultModLoadMode()).toBe('full');
    expect(readModLoadMode()).toBe('full');
    writeModLoadMode('stream');
    expect(readModLoadMode()).toBe('stream');

    vi.stubGlobal('localStorage', {
      get length() { return 0; },
      clear: () => {},
      getItem: () => null,
      key: () => null,
      removeItem: () => {},
      setItem: () => {},
    });
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' });
    expect(getDefaultModLoadMode()).toBe('full');
    expect(readModLoadMode()).toBe('full');
  });

  it('resolves MOD-root-relative assets/... paths in meta.json and catalogs without double-prefixing', () => {
    const modBase = 'https://cdn.example.com/my-mod/';
    const metaUrl = `${modBase}assets/scenes/00_hufeiju.meta.json`;
    const metaDeps = planSceneMetaDependencies(
      JSON.stringify({
        terrainSplat: {
          splatUrls: ['assets/scenes/00_hufeiju.splat0.png'],
          layers: [{ url: 'assets/scenes/terrain-tiles/Tex_Ground.jpg' }],
        },
        skybox: { baseUrl: 'assets/scenes/skyboxes/BlueSky' },
      }),
      metaUrl,
      'assets/scenes/00_hufeiju.meta.json',
      modBase
    );
    expect(metaDeps.map((d) => d.url)).not.toContainEqual(
      expect.stringContaining('assets/scenes/assets/scenes/')
    );
    expect(metaDeps.find((d) => d.localPath === 'assets/scenes/00_hufeiju.splat0.png')?.url).toBe(
      `${modBase}assets/scenes/00_hufeiju.splat0.png`
    );
    expect(metaDeps.find((d) => d.localPath === 'assets/scenes/terrain-tiles/Tex_Ground.jpg')?.url).toBe(
      `${modBase}assets/scenes/terrain-tiles/Tex_Ground.jpg`
    );
    expect(metaDeps.find((d) => d.localPath === 'assets/scenes/skyboxes/BlueSky/px.jpg')?.url).toBe(
      `${modBase}assets/scenes/skyboxes/BlueSky/px.jpg`
    );

    const vfxDeps = planVfxCatalogDependencies(
      JSON.stringify([{ mainTexUrl: 'assets/vfx/tex/fire.png', noiseTexUrl: 'noise.png' }]),
      `${modBase}assets/vfx/vfx-catalog.json`,
      'assets/vfx/vfx-catalog.json',
      modBase
    );
    expect(vfxDeps.find((d) => d.localPath === 'assets/vfx/tex/fire.png')?.url).toBe(
      `${modBase}assets/vfx/tex/fire.png`
    );
    expect(vfxDeps.find((d) => d.localPath === 'assets/vfx/noise.png')?.url).toBe(
      `${modBase}assets/vfx/noise.png`
    );

    const weaponDeps = planWeaponCatalogDependencies(
      JSON.stringify([{ gltfUrl: 'assets/weapons/sword.glb' }]),
      `${modBase}assets/weapons/weapon-catalog.json`,
      'assets/weapons/weapon-catalog.json',
      modBase
    );
    expect(weaponDeps[0]?.url).toBe(`${modBase}assets/weapons/sword.glb`);

    // Script string-literal discovery (optional probes)
    const plan = planModAssets(
      {
        meta: { id: 'm', name: 'n' },
        scripts: {
          'events/foo.ts': `const bg = 'assets/ui/custom_bg.png'; const mus = "assets/musics/200.mp3";`,
        },
      },
      modBase
    );
    expect(plan.assets.find((a) => a.localPath === 'assets/ui/custom_bg.png')).toMatchObject({
      url: `${modBase}assets/ui/custom_bg.png`,
      optional: true,
    });
    expect(plan.assets.find((a) => a.localPath === 'assets/musics/200.mp3')).toMatchObject({
      url: `${modBase}assets/musics/200.mp3`,
      optional: true,
    });
  });

  it('tracks arbitrary async scene promises inside waitForPendingTextures', async () => {
    let settled = false;
    let resolveFn!: () => void;
    const deferred = new Promise<void>((resolve) => {
      resolveFn = () => {
        settled = true;
        resolve();
      };
    });
    trackPendingAsset(deferred);
    const waitPromise = waitForPendingTextures(500);
    await Promise.resolve();
    expect(settled).toBe(false);
    resolveFn();
    await waitPromise;
    expect(settled).toBe(true);
  });

  it('uses cached AssetCache handle and zero-copy .glb/.bin serving in jyx3-sw.js', () => {
    const sw = fs.readFileSync(path.resolve(process.cwd(), 'public/jyx3-sw.js'), 'utf8');
    expect(sw).toContain('function openAssetCache()');
    expect(sw).toContain('assetCachePromise');
    expect(sw).not.toMatch(/RANGE_MEDIA_RE\s*=\s*.*(?:glb|bin)/i);
    expect(sw).toContain('jyx2(?:-3d|-vfx)?|mods');
  });

  it('disposes scene-owned non-reusable textures on subtree teardown and cleans up cleanly on invalidation', () => {
    const owner = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    const tex = new THREE.Texture();
    const disposeSpy = vi.spyOn(tex, 'dispose');
    retainSceneTextures(owner, [tex]);
    disposeObjectSubtree(owner);
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    invalidateModelAssetCache();
  });

  it('eagerly materializes UI/image files up to 4 MB in installedModAssets', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'src/platform/installedModAssets.ts'), 'utf8');
    expect(src).toContain('EAGER_IMAGE_MAX_BYTES = 4 * 1024 * 1024');
    expect(src).toContain('shouldMaterializeEagerly');
  });
});
