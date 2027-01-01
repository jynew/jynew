import { normalizeModAssetPath, rewriteGltfUris } from '../core/store/modAssetPlan';
import type { InstalledModRecord } from '../core/store/modInstaller';
import { getInstalledRouteKey, setInstalledModAssetRoute } from '../assets/remoteModAssets';
import { getModInstallStorage } from './modInstallStore';

const EAGER_BLOB_MAX_BYTES = 512 * 1024;
const EAGER_READ_BATCH = 16;

/**
 * Makes a downloaded MOD's files available to the game without pulling hundreds of MB into mobile RAM:
 * - Small files (<= 512 KB: portraits, icons, UI, VFX textures, JSONs) and `.gltf` files are eagerly
 *   turned into `blob:` URLs in bounded batches so sync resolvers stay instant.
 * - Heavy binary files (> 512 KB non-`.gltf`, e.g. scene GLBs / MP4s / BGM) are materialized on demand
 *   via a bounded LRU `lazyLoader`.
 */
export async function activateInstalledModAssets(record: InstalledModRecord): Promise<void> {
  const key = `${record.installKey}#${record.generation}`;
  if (getInstalledRouteKey(record.modId) === key) return;
  const storage = getModInstallStorage();
  const urls = new Map<string, string>();
  const gltfBlobs = new Map<string, Blob>();
  const eagerFiles = record.files.filter(
    (f) => f.sizeBytes <= EAGER_BLOB_MAX_BYTES || /\.gltf$/i.test(f.path)
  );
  const lazyPathSet = new Set(
    record.files.filter((f) => f.sizeBytes > EAGER_BLOB_MAX_BYTES && !/\.gltf$/i.test(f.path)).map((f) => f.path)
  );

  for (let i = 0; i < eagerFiles.length; i += EAGER_READ_BATCH) {
    const batch = eagerFiles.slice(i, i + EAGER_READ_BATCH);
    const loaded = await Promise.all(
      batch.map(async (f) => {
        const blob = await storage.getFile(record.installKey, record.generation, f.path);
        return blob ? ([f.path, blob] as const) : null;
      })
    );
    for (const pair of loaded) {
      if (!pair) continue;
      const [path, blob] = pair;
      if (/\.gltf$/i.test(path)) gltfBlobs.set(path, blob);
      else urls.set(path, URL.createObjectURL(blob));
    }
  }

  const remoteDeps = new Map(record.files.map((f) => [f.url, f.path]));
  for (const [path, blob] of gltfBlobs) {
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    const gltfUrl = record.files.find((f) => f.path === path)?.url;
    const rawText = await blob.text();
    // Ensure any external binary/image dep > 512 KB referenced by this `.gltf` is also available.
    try {
      const parsed = JSON.parse(rawText) as {
        buffers?: Array<{ uri?: string }>;
        images?: Array<{ uri?: string }>;
      };
      for (const ref of [...(parsed.buffers ?? []), ...(parsed.images ?? [])]) {
        const uri = ref?.uri;
        if (!uri || /^(data:|blob:)/i.test(uri)) continue;
        let local: string | null = null;
        if (/^[a-z]+:/i.test(uri)) {
          local = remoteDeps.get(uri) ?? null;
        } else {
          local = normalizeModAssetPath(`${dir}${decodeURIComponent(uri)}`);
          if (!local && gltfUrl) {
            try {
              local = remoteDeps.get(new URL(uri, gltfUrl).href) ?? null;
            } catch {
              local = null;
            }
          }
        }
        if (local && !urls.has(local)) {
          const depBlob = await storage.getFile(record.installKey, record.generation, local);
          if (depBlob) {
            urls.set(local, URL.createObjectURL(depBlob));
            lazyPathSet.delete(local);
          }
        }
      }
    } catch {
      // ignore malformed gltf JSON
    }
    const text = rewriteGltfUris(rawText, (uri) => {
      if (/^[a-z]+:/i.test(uri)) {
        const local = remoteDeps.get(uri);
        return local ? urls.get(local) : undefined;
      }
      let local = normalizeModAssetPath(`${dir}${decodeURIComponent(uri)}`);
      if (!local && gltfUrl) {
        try {
          local = remoteDeps.get(new URL(uri, gltfUrl).href) ?? null;
        } catch {
          local = null;
        }
      }
      return local ? urls.get(local) : undefined;
    });
    urls.set(path, URL.createObjectURL(new Blob([text], { type: 'model/gltf+json' })));
  }

  const lazyLoader =
    lazyPathSet.size > 0
      ? async (path: string): Promise<string | undefined> => {
          if (!lazyPathSet.has(path)) return undefined;
          const blob = await storage.getFile(record.installKey, record.generation, path);
          return blob ? URL.createObjectURL(blob) : undefined;
        }
      : undefined;

  setInstalledModAssetRoute(record.modId, key, urls, lazyLoader);
}
