import type { ScenePrefabTemplate } from '../core/editor/sceneAssetCatalog';
import { withBasePath } from '../platform/basePath';
import { fetchWithRetry } from '../platform/resilientFetch';

export interface BuiltinSceneGlbEntry {
  name: string;
  gltfUrl: string;
  metaUrl?: string;
  isBattle: boolean;
}

export interface BuiltinAssetsManifest {
  heads: string[];
  sampleHeads: string[];
  items: string[];
  musics: string[];
  sfx: string[];
  uiImages: string[];
  vfxTextures: string[];
  scenes: BuiltinSceneGlbEntry[];
}

export interface BuiltinCatalogPayload {
  prefabs: ScenePrefabTemplate[];
  builtinAssets: BuiltinAssetsManifest;
}

const EMPTY_MANIFEST: BuiltinAssetsManifest = {
  heads: [],
  sampleHeads: [],
  items: [],
  musics: [],
  sfx: [],
  uiImages: [],
  vfxTextures: [],
  scenes: [],
};

let cachedCatalogPromise: Promise<BuiltinCatalogPayload> | null = null;

export async function loadBuiltinAssetCatalog(): Promise<BuiltinCatalogPayload> {
  if (!cachedCatalogPromise) {
    cachedCatalogPromise = fetchWithRetry(withBasePath('/assets/jyx2-3d/prefab-catalog.json'), undefined, {
      retries: 2,
      timeoutMs: 20_000,
    })
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{
              prefabs?: ScenePrefabTemplate[];
              builtinAssets?: Partial<BuiltinAssetsManifest>;
            }>)
          : { prefabs: [], builtinAssets: {} }
      )
      .then((data) => ({
        prefabs: Array.isArray(data.prefabs) ? data.prefabs : [],
        builtinAssets: {
          heads: Array.isArray(data.builtinAssets?.heads) ? data.builtinAssets!.heads : [],
          sampleHeads: Array.isArray(data.builtinAssets?.sampleHeads)
            ? data.builtinAssets!.sampleHeads
            : [],
          items: Array.isArray(data.builtinAssets?.items) ? data.builtinAssets!.items : [],
          musics: Array.isArray(data.builtinAssets?.musics) ? data.builtinAssets!.musics : [],
          sfx: Array.isArray(data.builtinAssets?.sfx) ? data.builtinAssets!.sfx : [],
          uiImages: Array.isArray(data.builtinAssets?.uiImages)
            ? data.builtinAssets!.uiImages
            : [],
          vfxTextures: Array.isArray(data.builtinAssets?.vfxTextures)
            ? data.builtinAssets!.vfxTextures
            : [],
          scenes: Array.isArray(data.builtinAssets?.scenes) ? data.builtinAssets!.scenes : [],
        },
      }))
      .catch(() => ({
        prefabs: [],
        builtinAssets: { ...EMPTY_MANIFEST },
      }));
  }
  return cachedCatalogPromise;
}
