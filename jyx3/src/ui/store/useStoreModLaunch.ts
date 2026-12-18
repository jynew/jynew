import { setActiveModI18nContext, t } from '../../core/i18n';
import { canEditStoreMod, type ResolvedStoreModItem } from '../../core/store/modSourceSchema';
import { readModPackageFromLocalEntry, setActiveModAssetContext } from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useModStore } from '../../store/modStore';

export type StoreLaunchTarget = 'title' | 'editor';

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
        const pkg = await resolveModPackage(item, { forPlay: true });
        recordPlayed(item.entry.id);
        const localBinding = item.entry.projectPath
          ? {
              backend: 'disk-path' as const,
              projectPath: item.entry.projectPath,
              modId: pkg.meta.id,
              format:
                item.entry.projectFormat === 'single-file'
                  ? ('single-file' as const)
                  : ('directory' as const),
              clonedFrom: item.entry.clonedFrom,
            }
          : item.entry.fsHandleKey
            ? {
                backend: 'fs-handle' as const,
                handleKey: item.entry.fsHandleKey,
                dirName: item.sourceName,
                relativePath: item.entry.fsRelativePath || undefined,
                modId: pkg.meta.id,
                format: 'directory' as const,
                clonedFrom: item.entry.clonedFrom,
              }
            : item.sourceKind === 'local'
              ? {
                  backend: 'browser-idb' as const,
                  modId: pkg.meta.id,
                  format: 'storage' as const,
                  clonedFrom: item.entry.clonedFrom,
                }
              : undefined;
        setActiveModAssetContext(localBinding ?? null, pkg.meta.id);
        await setActiveModI18nContext(pkg.meta.id, pkg.locales);
        launchModFromStore(pkg, 'title', {
          sourceKind: item.sourceKind,
          sourceId: item.sourceId,
          sourceName: item.sourceName,
          writable: item.entry.writable,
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
