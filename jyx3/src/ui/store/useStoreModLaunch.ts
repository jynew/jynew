import { setActiveModI18nContext, t } from '../../core/i18n';
import { canEditStoreMod, type ResolvedStoreModItem } from '../../core/store/modSourceSchema';
import {
  buildStoreItemBinding,
  readModPackageFromLocalEntry,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { getDirectoryHandle } from '../../platform/storage';
import { syncAutoMediaPacksForMod } from '../../platform/mediaPacks';
import {
  downloadSteamWorkshopItem,
  getWorkshopItemStates,
} from '../../platform/steamWorkshop';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useModStore } from '../../store/modStore';

export type StoreLaunchTarget = 'title' | 'editor';

async function waitForWorkshopUpdate(
  publishedFileId: string,
  timeoutMs = 120_000
): Promise<'updated' | 'timeout' | 'failed'> {
  const started = await downloadSteamWorkshopItem(publishedFileId);
  if (!started) return 'failed';
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1200));
    const states = await getWorkshopItemStates([publishedFileId]);
    const st = states[0];
    if (!st) return 'failed';
    if (st.installed && !st.downloading && !st.downloadPending && !st.needsUpdate) {
      return 'updated';
    }
  }
  return 'timeout';
}

/**
 * Launches a store item into its title screen or the editor. Shared by the MOD hub and the
 * standalone Workshop page. Read-only items asked for the editor go to `onNeedsClone` instead.
 */
export function useStoreModLaunch(onNeedsClone: (item: ResolvedStoreModItem) => void) {
  const launchModFromStore = useGameStore((s) => s.launchModFromStore);
  const pushToast = useGameStore((s) => s.pushToast);
  const loadProjectIntoEditor = useEditorStore((s) => s.loadProjectIntoEditor);
  const launchingKey = useModStore((s) => s.launchingKey);
  const setLaunchingKey = useModStore((s) => s.setLaunchingKey);
  const recordPlayed = useModStore((s) => s.recordPlayed);
  const resolveModPackage = useModStore((s) => s.resolveModPackage);

  const launch = async (item: ResolvedStoreModItem, target: StoreLaunchTarget = 'title') => {
    if (launchingKey) return;

    if (target === 'editor' && !canEditStoreMod(item)) {
      if (item.entry.protected) {
        pushToast(t('该 MOD 为加密发行包，仅支持游玩，不支持编辑或克隆'), 'warn');
        return;
      }
      onNeedsClone(item);
      return;
    }

    setLaunchingKey(item.key);
    try {
      if (target === 'editor') {
        const loaded = await readModPackageFromLocalEntry(item.entry);
        recordPlayed(item.entry.id);
        loadProjectIntoEditor(loaded.mod, loaded.binding);
        launchModFromStore(loaded.mod, 'editor', {
          sourceKind: item.sourceKind,
          sourceId: item.sourceId,
          sourceName: item.sourceName,
          writable: true,
          binding: loaded.binding,
        });
      } else {
        let launchItem = item;
        if (item.sourceKind === 'steam-workshop' && item.entry.steamWorkshop?.needsUpdate) {
          const ws = item.entry.steamWorkshop;
          const online = useModStore.getState().steamOnlineAvailable;
          if (online) {
            pushToast(t('检测到工坊更新，正在更新【{name}】…', { name: item.entry.name }), 'info');
            const outcome = await waitForWorkshopUpdate(ws.publishedFileId);
            if (outcome !== 'updated') {
              pushToast(
                outcome === 'timeout'
                  ? t('【{name}】更新超时，请稍后重试', { name: item.entry.name })
                  : t('【{name}】更新失败，请检查网络连接或 Steam 状态', { name: item.entry.name }),
                'warn'
              );
              return;
            }
            await useModStore.getState().syncSteamWorkshopSource();
            const refreshedSource = useModStore
              .getState()
              .sources.find((st) => st.config.id === item.sourceId);
            const refreshedEntry = refreshedSource?.mods.find(
              (m) => m.steamWorkshop?.publishedFileId === ws.publishedFileId
            );
            if (refreshedEntry) {
              launchItem = { ...item, entry: refreshedEntry };
            }
          } else {
            pushToast(t('当前离线，正运行本地旧版本【{name}】', { name: item.entry.name }), 'warn');
          }
        }
        const pkg = await resolveModPackage(launchItem, { forPlay: true });
        recordPlayed(launchItem.entry.id);
        const localBinding = buildStoreItemBinding(launchItem, pkg.meta.id);
        setActiveModAssetContext(localBinding ?? null, pkg.meta.id);
        // Auto-discover sibling `media_pack*.zip` archives for directory-backed sources (Steam/local).
        const isDirSource =
          launchItem.sourceKind === 'steam-workshop' ||
          launchItem.sourceKind === 'local' ||
          launchItem.sourceKind === 'local-dir';
        const searchDirs: string[] = [];
        const dirHandles: FileSystemDirectoryHandle[] = [];
        if (isDirSource) {
          const pushDir = (p?: string) => {
            const clean = p?.trim();
            if (clean && !searchDirs.includes(clean)) searchDirs.push(clean);
          };
          if (localBinding?.backend === 'disk-path' && localBinding.projectPath) {
            if (localBinding.format === 'single-file') {
              const idx = Math.max(
                localBinding.projectPath.lastIndexOf('/'),
                localBinding.projectPath.lastIndexOf('\\')
              );
              if (idx > 0) pushDir(localBinding.projectPath.slice(0, idx));
            } else {
              pushDir(localBinding.projectPath);
            }
          }
          if (launchItem.entry.steamWorkshop?.installDir) {
            pushDir(launchItem.entry.steamWorkshop.installDir);
          }
          const srcCfg = useModStore
            .getState()
            .sources.find((st) => st.config.id === launchItem.sourceId)?.config;
          if (srcCfg?.localPath) pushDir(srcCfg.localPath);
          if (localBinding?.backend === 'fs-handle' && localBinding.handleKey) {
            const rootHandle = await getDirectoryHandle(localBinding.handleKey).catch(() => null);
            if (rootHandle) {
              if (localBinding.relativePath && localBinding.format === 'directory') {
                let sub: FileSystemDirectoryHandle | null = rootHandle;
                for (const seg of localBinding.relativePath.split('/').filter(Boolean)) {
                  sub = await sub.getDirectoryHandle(seg).catch(() => null);
                  if (!sub) break;
                }
                if (sub) dirHandles.push(sub);
              }
              dirHandles.push(rootHandle);
            }
          }
        }
        await syncAutoMediaPacksForMod(pkg.meta.id, {
          searchDirs,
          dirHandles,
          decls: pkg.mediaPacks,
        }).catch(() => undefined);
        await setActiveModI18nContext(pkg.meta.id, pkg.locales, pkg.uiTerms);
        launchModFromStore(pkg, 'title', {
          sourceKind: launchItem.sourceKind,
          sourceId: launchItem.sourceId,
          sourceName: launchItem.sourceName,
          writable: launchItem.entry.writable,
          binding: localBinding,
        });
      }
    } catch (err) {
      pushToast(t('载入失败: {message}', { message: (err as Error).message }), 'warn');
    } finally {
      setLaunchingKey(null);
    }
  };

  return { launch, launchingKey };
}
