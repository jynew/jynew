import { normalizeModAssetPath, rewriteGltfUris } from '../core/store/modAssetPlan';
import type { InstalledModRecord } from '../core/store/modInstaller';
import { getInstalledRouteKey, setInstalledModAssetRoute } from '../assets/remoteModAssets';
import { readInstalledFiles } from './modInstallStore';

/**
 * Makes a downloaded MOD's files available to the game: one blob: URL per stored file, with
 * `.gltf` files rewritten so their external buffers and textures point at those blob URLs too
 * (a blob: URL has no directory to resolve relative paths against).
 */
export async function activateInstalledModAssets(record: InstalledModRecord): Promise<void> {
  const key = `${record.installKey}#${record.generation}`;
  if (getInstalledRouteKey(record.modId) === key) return;
  const blobs = await readInstalledFiles(record);
  const urls = new Map<string, string>();
  for (const [path, blob] of blobs) {
    if (!/\.gltf$/i.test(path)) urls.set(path, URL.createObjectURL(blob));
  }
  for (const [path, blob] of blobs) {
    if (!/\.gltf$/i.test(path)) continue;
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    const remoteDeps = new Map(record.files.map((f) => [f.url, f.path]));
    const gltfUrl = record.files.find((f) => f.path === path)?.url;
    const text = rewriteGltfUris(await blob.text(), (uri) => {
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
  setInstalledModAssetRoute(record.modId, key, urls);
}
