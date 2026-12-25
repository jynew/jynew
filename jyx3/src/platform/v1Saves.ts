import { readV1Files, v1SaveIdsOf, type V1SaveBundle, type V1SaveFile } from '../core/save/v1Save';
import type { ModPackage } from '../core/schema/modSchema';
import { isTauriRuntime } from './storage';

interface V1FileInfo {
  /** Path below `LocalLow/jynew`, with `/`. */
  path: string;
  modified_ms: number;
}

/** One folder of 1.x saves on this computer that belongs to the MOD. */
export interface V1SaveSource extends V1SaveBundle {
  folder: string;
}

const LS_ASKED_KEY = 'jyx3_v1_import_asked_v1';

/** Scans the 1.x save folders (desktop only, read-only). Newest folder first. */
export async function findV1Saves(mod: ModPackage): Promise<V1SaveSource[]> {
  if (!isTauriRuntime()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  const infos = await invoke<V1FileInfo[]>('list_v1_saves');
  const ids = v1SaveIdsOf(mod);
  const folders = new Map<string, V1FileInfo[]>();
  const rootAuxByGame = new Map<string, V1FileInfo[]>();
  for (const info of infos) {
    const parts = info.path.split('/');
    const fileName = parts[parts.length - 1]?.toLowerCase() ?? '';
    if (parts.length === 2 && !/^(?:.*_)?archive_(?:summary_)?\d+\.dat$/.test(fileName)) {
      const gameKey = parts[0];
      rootAuxByGame.set(gameKey, [...(rootAuxByGame.get(gameKey) ?? []), info]);
    }
    // `<game>/<mod id>/file`; the first builds had no MOD folder and only the base game.
    const modId = parts.length === 3 ? parts[1].toLowerCase() : parts.length === 2 ? 'jyx2' : '';
    if (!ids.includes(modId)) continue;
    const folder = parts.slice(0, -1).join('/');
    folders.set(folder, [...(folders.get(folder) ?? []), info]);
  }
  const sources: Array<{ source: V1SaveSource; newestMs: number }> = [];
  for (const [folder, list] of folders) {
    const newestMs = list.reduce((max, info) => (info.modified_ms > max ? info.modified_ms : max), 0);
    const localNames = new Set(list.map((info) => info.path.split('/').pop()!.toLowerCase()));
    const folderParts = folder.split('/');
    const extraRootFiles =
      folderParts.length === 2
        ? (rootAuxByGame.get(folderParts[0]) ?? []).filter(
            (aux) => !localNames.has(aux.path.split('/').pop()!.toLowerCase())
          )
        : [];
    const mergedList = [...list, ...extraRootFiles];
    const files: V1SaveFile[] = await Promise.all(
      mergedList.map(async (info) => ({
        name: info.path.split('/').pop()!,
        text: await invoke<string>('read_v1_save', { path: info.path }),
        modifiedAt: new Date(info.modified_ms).toISOString(),
      }))
    );
    const bundle = readV1Files(files);
    if (bundle.archives.length || Object.keys(bundle.files).length || bundle.unreadable.length) {
      sources.push({ source: { folder, ...bundle }, newestMs });
    }
  }
  return sources.sort((a, b) => b.newestMs - a.newestMs).map((x) => x.source);
}

/** Files picked by the player (any platform). */
export async function readPickedV1Files(list: Iterable<File>): Promise<V1SaveBundle> {
  return readV1Files(
    await Promise.all(
      Array.from(list, async (f) => ({
        name: f.name,
        text: await f.text(),
        modifiedAt: new Date(f.lastModified || Date.now()).toISOString(),
      }))
    )
  );
}

function askedMods(): string[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(LS_ASKED_KEY) ?? '[]') as unknown;
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
}

/** The transfer question is asked once per MOD; afterwards it stays available in the load sheet. */
export const wasV1ImportAsked = (modId: string) => askedMods().includes(modId);

export function markV1ImportAsked(modId: string): void {
  try {
    window.localStorage.setItem(LS_ASKED_KEY, JSON.stringify(Array.from(new Set([...askedMods(), modId]))));
  } catch {
    // storage unavailable: the player is asked again next time
  }
}
