import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPrunedPath, pruneRulesFor } from '../../../scripts/modBundleUtils';
import { isLocalModAssetPath, setRuntimeAssetResolvers } from '../../assets/assetResolver';
import {
  fetchSceneMeta,
  loadCachedTexture,
  setModAssetUrlResolver,
} from '../../engine/core/AssetCache';
import { withBasePath } from '../../platform/basePath';
import {
  buildTauriModAssetUrl,
  encodeProjectPathToken,
  getTauriModAssetOrigin,
} from '../../platform/localWorkspace';

describe('jyx3mod protocol & keep-all-assets resolvers', () => {
  afterEach(() => {
    setModAssetUrlResolver(null);
    setRuntimeAssetResolvers(null, null);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('pruneRulesFor keepAllAssets removes unselected mod JSONs while keeping scenes and UI', () => {
    const rules = pruneRulesFor(['sample', 'roguelike'], { keepAllAssets: true });
    expect(isPrunedPath('mods/jyx2.json', rules)).toBe(true);
    expect(isPrunedPath('mods/sample.json', rules)).toBe(false);
    expect(isPrunedPath('assets/jyx2-3d/scenes/jyx2/00_hufeiju.glb', rules)).toBe(false);
    expect(isPrunedPath('assets/jyx2/ui/jyx2-banner.png', rules)).toBe(false);
  });

  it('fetchSceneMeta resolves relative MOD asset paths through ModAssetUrlResolver', async () => {
    const resolvedMetaUrl = `${getTauriModAssetOrigin()}/tok123/assets/jyx2-3d/scenes/jyx2/00_hufeiju.meta.json`;
    setModAssetUrlResolver(async (raw) =>
      raw === 'assets/jyx2-3d/scenes/jyx2/00_hufeiju.meta.json' ? resolvedMetaUrl : raw
    );
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ sceneName: '胡斐居' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const meta = await fetchSceneMeta('assets/jyx2-3d/scenes/jyx2/00_hufeiju.meta.json');
    expect(meta.sceneName).toBe('胡斐居');
    expect(fetchMock).toHaveBeenCalledWith(resolvedMetaUrl);
  });

  it('loadCachedTexture resolves relative MOD splat URLs via resolveModAssetUrlSync', () => {
    const resolvedTexUrl = `${getTauriModAssetOrigin()}/tok123/assets/jyx2-3d/scenes/jyx2/00_hufeiju.splat0.png`;
    setRuntimeAssetResolvers(
      (raw) =>
        raw === 'assets/jyx2-3d/scenes/jyx2/00_hufeiju.splat0.png' ? resolvedTexUrl : raw,
      null
    );
    const loadSpy = vi
      .spyOn(THREE.TextureLoader.prototype, 'load')
      .mockImplementation((_url, done) => {
        const tex = new THREE.Texture();
        done?.(tex);
        return tex;
      });

    loadCachedTexture('assets/jyx2-3d/scenes/jyx2/00_hufeiju.splat0.png', {
      isControlMap: true,
    });
    expect(loadSpy).toHaveBeenCalledWith(
      resolvedTexUrl,
      expect.any(Function),
      undefined,
      expect.any(Function)
    );
  });

  it('buildTauriModAssetUrl encodes project path token and relative segments cleanly', () => {
    const projectPath = 'C:\\Program Files (x86)\\Steam\\steamapps\\workshop\\content\\2098790\\123456';
    const url = buildTauriModAssetUrl(
      projectPath,
      'assets/jyx2-3d/scenes/jyx2/00_hufeiju.glb'
    );
    const expectedToken = encodeProjectPathToken(projectPath);
    expect(url).toBe(
      `${getTauriModAssetOrigin()}/${expectedToken}/assets/jyx2-3d/scenes/jyx2/00_hufeiju.glb`
    );
    expect(isLocalModAssetPath(url)).toBe(false);
    expect(withBasePath(url, '/jynew/')).toBe(url);
    expect(withBasePath('jyx3mod://localhost/abc/assets/test.png', '/jynew/')).toBe(
      'jyx3mod://localhost/abc/assets/test.png'
    );
  });
});
