import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  resetRemoteModAssetRoutesForTests,
  resolveRemoteModAsset,
  resolveRemoteModAssetAsync,
  setInstalledModAssetRoute,
} from '../../assets/remoteModAssets';
import { createVfxShaderWarmupGroup } from '../../engine/battle/Jyx2VfxPlayer';
import { shouldSkipOfflineAssetForDevice } from '../../platform/webOfflineCopies';
import {
  planVfxCatalogDependencies,
  planWeaponCatalogDependencies,
} from '../store/modAssetPlan';

describe('Row 351 mobile web preload & runtime hardening', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetRemoteModAssetRoutesForTests();
  });

  it('skips heavy desktop-only editor chunks on mobile UA while keeping gameplay assets', () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Linux; Android 14; HarmonyOS; MicroMessenger) Mobile',
    });
    expect(shouldSkipOfflineAssetForDevice('assets/ts.worker-Abc12345.js')).toBe(true);
    expect(shouldSkipOfflineAssetForDevice('assets/css.worker-Abc12345.js')).toBe(true);
    expect(shouldSkipOfflineAssetForDevice('assets/html.worker-Abc12345.js')).toBe(true);
    expect(shouldSkipOfflineAssetForDevice('assets/json.worker-Abc12345.js')).toBe(true);
    expect(shouldSkipOfflineAssetForDevice('assets/editor.worker-Abc12345.js')).toBe(true);
    expect(shouldSkipOfflineAssetForDevice('assets/monacoTsSetup-CewiaCl1.js')).toBe(true);
    expect(shouldSkipOfflineAssetForDevice('assets/AgGridSpreadsheet-Ch5ABqbD.js')).toBe(true);
    expect(shouldSkipOfflineAssetForDevice('assets/studio-shot-01.webp')).toBe(true);
    expect(shouldSkipOfflineAssetForDevice('assets/mod-developer-handbook.zh-CN-BQp--mgI.js')).toBe(true);

    // Essential gameplay assets must NOT be skipped.
    expect(shouldSkipOfflineAssetForDevice('assets/jyx2-3d/motion/motion.bin')).toBe(false);
    expect(shouldSkipOfflineAssetForDevice('assets/jyx2/head/1.png')).toBe(false);
    expect(shouldSkipOfflineAssetForDevice('assets/jyx2-3d/models/hero.glb')).toBe(false);
    expect(shouldSkipOfflineAssetForDevice('assets/jyx2-3d/vfx/vfx-catalog.json')).toBe(false);
    expect(shouldSkipOfflineAssetForDevice('assets/jyx2-3d/weapons/weapon-catalog.json')).toBe(false);
  });

  it('binds exact INSTANCED_VFX_VERT attribute names and covers all 6 shader kinds in warmup group', () => {
    const group = createVfxShaderWarmupGroup();
    const instancedGeos: Array<Record<string, unknown>> = [];
    const shaderModes = new Set<number>();

    group.traverse((obj: any) => {
      if (obj.isInstancedMesh && obj.geometry?.isInstancedBufferGeometry) {
        instancedGeos.push(obj.geometry.attributes);
      }
      if (obj.material?.uniforms?.uShaderMode !== undefined) {
        shaderModes.add(obj.material.uniforms.uShaderMode.value);
      }
    });

    expect(instancedGeos.length).toBeGreaterThanOrEqual(6);
    for (const attrs of instancedGeos) {
      expect(attrs.aInstanceColor).toBeDefined();
      expect(attrs.aInstanceUvRect).toBeDefined();
      expect(attrs.aInstanceLifeT).toBeDefined();
      expect(attrs.aColor).toBeUndefined();
      expect(attrs.aUvRect).toBeUndefined();
      expect(attrs.aLifeT).toBeUndefined();
    }
    // 0=add, 1=add_alpha8, 2=alpha_blend, 3=sword_slash, 4=dissolve, 5=distortion
    expect(Array.from(shaderModes).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('extracts MOD-local textures and meshes from vfx-catalog.json and weapon-catalog.json', () => {
    const vfxDeps = planVfxCatalogDependencies(
      JSON.stringify({
        prefabs: [
          {
            id: 'custom_slash',
            emitters: [
              {
                meshUrl: 'assets/vfx/slash.fbx',
                material: {
                  mainTexUrl: 'assets/vfx/tex/glow.png',
                  noiseTexUrl: 'assets/vfx/tex/noise.png',
                  maskTexUrl: 'builtin:none',
                },
              },
            ],
          },
        ],
      }),
      'https://example.test/mod/assets/vfx/vfx-catalog.json',
      'assets/vfx/vfx-catalog.json'
    );
    const vfxPaths = vfxDeps.map((d) => d.localPath).sort();
    expect(vfxPaths).toEqual([
      'assets/vfx/slash.fbx',
      'assets/vfx/tex/glow.png',
      'assets/vfx/tex/noise.png',
    ]);

    const weaponDeps = planWeaponCatalogDependencies(
      JSON.stringify({
        weapons: [
          {
            id: '99',
            gltfUrl: 'assets/weapons/dragon_blade.glb',
            iconUrl: 'assets/weapons/dragon_blade.png',
          },
        ],
      }),
      'https://example.test/mod/assets/weapons/weapon-catalog.json',
      'assets/weapons/weapon-catalog.json'
    );
    expect(weaponDeps.map((d) => d.localPath).sort()).toEqual([
      'assets/weapons/dragon_blade.glb',
      'assets/weapons/dragon_blade.png',
    ]);
  });

  it('serves eager installed MOD URLs synchronously and lazy-loads heavy files with LRU eviction', async () => {
    const revoked: string[] = [];
    const origRevoke = URL.revokeObjectURL;
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url);
    };
    try {
      const eager = new Map([['assets/head/1.png', 'blob:eager-head']]);
      const loads: string[] = [];
      setInstalledModAssetRoute('test-mod', 'k#1', eager, async (rel) => {
        loads.push(rel);
        return `blob:lazy-${rel}`;
      });

      expect(resolveRemoteModAsset('test-mod', 'assets/head/1.png')).toBe('blob:eager-head');
      expect(await resolveRemoteModAssetAsync('test-mod', 'assets/scenes/big.glb')).toBe(
        'blob:lazy-assets/scenes/big.glb'
      );
      expect(loads).toEqual(['assets/scenes/big.glb']);
      // Subsequent sync hit works while resident in LRU.
      expect(resolveRemoteModAsset('test-mod', 'assets/scenes/big.glb')).toBe(
        'blob:lazy-assets/scenes/big.glb'
      );

      // Fill beyond LRU cap (48) to trigger eviction.
      for (let i = 0; i < 50; i++) {
        await resolveRemoteModAssetAsync('test-mod', `assets/video/v${i}.mp4`);
      }
      expect(revoked.length).toBeGreaterThanOrEqual(2);
    } finally {
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('keeps SW Accept-Ranges header and runtime /assets/jyx2 cache, plus Portrait/Battle fallback guards', () => {
    const sw = fs.readFileSync(path.resolve(process.cwd(), 'public/jyx3-sw.js'), 'utf8');
    expect(sw).toContain("Accept-Ranges', 'bytes'");
    expect(sw).toContain('RUNTIME_ASSET_CACHE');
    expect(sw).toContain('handleRuntimeGameAsset');

    const ink = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/game/Ink.tsx'), 'utf8');
    expect(ink).toContain('if (pending)');
    expect(ink).toContain('retryCount < 2');

    const battleRenderer = fs.readFileSync(
      path.resolve(process.cwd(), 'src/engine/battle/BattleStageRenderer.ts'),
      'utf8'
    );
    expect(battleRenderer).toContain('entry.hasPendingGltf && !entry.fallbackRevealed');
    expect(battleRenderer).toContain('this.pendingUnitLoads.add(vfxPreloadPromise)');
  });
});
