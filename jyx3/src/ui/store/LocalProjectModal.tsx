import React, { useEffect, useMemo, useState } from 'react';
import {
  CopyPlus,
  FileUp,
  FolderOpen,
  FolderPlus,
  FolderSymlink,
  Loader2,
  Plus,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { validateMod } from '../../core/mod/validateMod';
import {
  isProtectedModEnvelope,
  unpackProtectedModEnvelope,
  type ProtectedModEnvelope,
} from '../../core/mod/modProtection';
import type { ModPackage } from '../../core/schema/modSchema';
import {
  canEditStoreMod,
  createClonedModPackage,
  sanitizeModId,
  type ModCloneOrigin,
  type ModSourceKind,
  type ResolvedStoreModItem,
} from '../../core/store/modSourceSchema';
import { createBlankMod } from '../../data/blankMod';
import {
  createLocalModProject,
  createStarterWuxiaMod,
  detectLocalWorkspaceCapabilities,
  migrateStagedAssetsToBinding,
  openDiskPathInExplorer,
  openLocalProjectFromPath,
  openLocalProjectFromPicker,
  pickNativeDirectoryPath,
  pickWritableDirectoryHandle,
  readModPackageFromLocalEntry,
  recordRecentLocalProject,
  type LocalWorkspaceCapabilities,
} from '../../platform/localWorkspace';
import { unpackBundledModAssets } from '../../platform/modPortableExport';
import {
  pickAndPreparePortableModOnTauri,
  preparePortableModFromFile,
  type PreparedPortableImport,
} from '../../platform/modPortableImport';
import { isTauriRuntime } from '../../platform/storage';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { collectEnabledStoreMods, useModStore } from '../../store/modStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { ProtectedModPasswordDialog } from '../common/ProtectedModPasswordDialog';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

export interface CloneSourcePayload {
  item?: ResolvedStoreModItem;
  /** Package to clone as-is (e.g. the editor's current, possibly edited, preview). */
  mod?: ModPackage;
  sourceId?: string;
  sourceKind?: ModSourceKind;
  sourceName?: string;
}

interface LocalProjectModalProps {
  mode: 'create' | 'open' | 'clone';
  cloneSource?: CloneSourcePayload;
  onClose: () => void;
  onOpenedInEditor?: () => void;
}

export const LocalProjectModal: React.FC<LocalProjectModalProps> = ({
  mode: initialMode,
  cloneSource,
  onClose,
  onOpenedInEditor,
}) => {
  useLocale();
  const { customMods, saves, saveCustomMod, launchModFromStore, pushToast } = useGameStore();
  const { sources, prefs, resolveModPackage, syncLocalWorkspace } = useModStore();
  const { loadProjectIntoEditor } = useEditorStore();

  const [tab, setTab] = useState<'create' | 'open' | 'clone'>(initialMode);
  const [caps, setCaps] = useState<LocalWorkspaceCapabilities>({
    hasDiskBridge: false,
    hasDirectoryPicker: false,
    runtimeKind: 'browser',
  });
  const [busy, setBusy] = useState(false);

  useEscapeKey(() => {
    if (!busy) onClose();
  });

  const sourceMeta = useMemo(() => {
    if (cloneSource?.item) {
      return {
        id: cloneSource.item.entry.id,
        name: cloneSource.item.entry.name,
        version: cloneSource.item.entry.version,
        author: cloneSource.item.entry.author,
        sourceId: cloneSource.item.sourceId,
        sourceName: cloneSource.item.sourceName,
        sourceKind: cloneSource.item.sourceKind,
      };
    }
    if (cloneSource?.mod) {
      return {
        id: cloneSource.mod.meta.id,
        name: cloneSource.mod.meta.name,
        version: cloneSource.mod.meta.version,
        author: cloneSource.mod.meta.author,
        sourceId: cloneSource.sourceId || 'active-mod',
        sourceName: cloneSource.sourceName || t('只读数据源'),
        sourceKind: cloneSource.sourceKind ?? ('builtin' as const),
      };
    }
    return null;
  }, [cloneSource]);

  const [templateKind, setTemplateKind] = useState<'starter' | 'blank'>('starter');
  const [projName, setProjName] = useState(() =>
    initialMode === 'clone' && sourceMeta
      ? t('{name}（本地魔改）', { name: sourceMeta.name })
      : t('江湖新传')
  );
  const [projId, setProjId] = useState(() =>
    initialMode === 'clone' && sourceMeta
      ? `${sanitizeModId(sourceMeta.id)}-local`
      : `wuxia-${Date.now().toString(36)}`
  );
  const [projAuthor, setProjAuthor] = useState(t('群侠传创作者'));
  const [projDesc, setProjDesc] = useState('');
  const [dirPathInput, setDirPathInput] = useState('');
  const [dirPathTouched, setDirPathTouched] = useState(false);
  const [pickedDirHandle, setPickedDirHandle] = useState<{
    handle: FileSystemDirectoryHandle;
    name: string;
  } | null>(null);
  const [openPathInput, setOpenPathInput] = useState('');
  const [pendingUnlock, setPendingUnlock] = useState<{
    envelope: ProtectedModEnvelope;
    prepared?: PreparedPortableImport;
    error?: string | null;
  } | null>(null);

  useEffect(() => {
    void detectLocalWorkspaceCapabilities().then((c) => {
      setCaps(c);
      if (c.hasDiskBridge && c.defaultWorkspaceDir && !dirPathTouched) {
        const sep = c.defaultWorkspaceDir.includes('\\') ? '\\' : '/';
        const cleanId = sanitizeModId(projId || projName);
        setDirPathInput(`${c.defaultWorkspaceDir.replace(/[\\/]+$/, '')}${sep}${cleanId}`);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!caps.hasDiskBridge || !caps.defaultWorkspaceDir || dirPathTouched) return;
    const sep = caps.defaultWorkspaceDir.includes('\\') ? '\\' : '/';
    const cleanId = sanitizeModId(projId || projName);
    setDirPathInput(`${caps.defaultWorkspaceDir.replace(/[\\/]+$/, '')}${sep}${cleanId}`);
  }, [projId, projName, caps.hasDiskBridge, caps.defaultWorkspaceDir, dirPathTouched]);

  const editableLocalItems = useMemo(() => {
    const saveCounts: Record<string, number> = {};
    for (const sv of saves) {
      saveCounts[sv.modId] = (saveCounts[sv.modId] ?? 0) + 1;
    }
    return collectEnabledStoreMods(sources, prefs, saveCounts).filter((it) =>
      canEditStoreMod(it)
    );
  }, [sources, prefs, saves]);

  const enterEditorWithBinding = async (
    mod: ModPackage,
    binding: NonNullable<Awaited<ReturnType<typeof createLocalModProject>>['binding']>,
    sourceName = t('本地工程工作区')
  ) => {
    if (binding.backend === 'browser-idb') {
      await saveCustomMod(mod);
    } else if (binding.backend === 'fs-handle') {
      await useModStore.getState().ensureLocalDirSource({
        name: binding.dirName,
        fsHandleKey: binding.handleKey,
      });
    } else {
      recordRecentLocalProject(binding.projectPath);
      await syncLocalWorkspace(customMods);
    }
    loadProjectIntoEditor(mod, binding);
    launchModFromStore(mod, 'editor', {
      sourceKind: 'local',
      sourceName,
      writable: true,
      binding,
    });
    onOpenedInEditor?.();
    onClose();
  };

  const handlePickTargetDir = async () => {
    if (caps.runtimeKind === 'tauri') {
      const res = await pickNativeDirectoryPath();
      if (!res.ok || !res.path) {
        if (res.error && !res.cancelled && !res.error.includes('取消')) {
          pushToast(res.error, 'warn');
        }
        return;
      }
      setPickedDirHandle(null);
      setDirPathTouched(true);
      setDirPathInput(res.path);
      return;
    }
    const res = await pickWritableDirectoryHandle();
    if (!res.ok || !res.handle) {
      if (res.error && !res.error.includes('取消')) {
        pushToast(res.error, 'warn');
      }
      return;
    }
    setPickedDirHandle({ handle: res.handle, name: res.name || res.handle.name });
  };

  const handleCreateOrClone = async () => {
    setBusy(true);
    try {
      const cleanId = sanitizeModId(projId || projName);
      const cleanName = projName.trim() || t('未命名本地 MOD');

      const buildCreateOpts = (clonedFrom?: ModCloneOrigin) => {
        if (pickedDirHandle) {
          return {
            target: 'pick-folder' as const,
            dirHandle: pickedDirHandle.handle,
            folderName: cleanId,
            clonedFrom,
          };
        }
        if (caps.hasDiskBridge) {
          return {
            target: 'custom-path' as const,
            projectPath: dirPathInput.trim() || undefined,
            parentDir: caps.defaultWorkspaceDir,
            folderName: cleanId,
            clonedFrom,
          };
        }
        if (caps.hasDirectoryPicker) {
          return {
            target: 'pick-folder' as const,
            folderName: cleanId,
            clonedFrom,
          };
        }
        return {
          target: 'browser-idb' as const,
          folderName: cleanId,
          clonedFrom,
        };
      };

      if (tab === 'clone' && cloneSource) {
        if (cloneSource.item?.entry.protected || cloneSource.mod?.protected) {
          pushToast(t('该 MOD 为加密发行包，仅支持游玩，不支持编辑或克隆'), 'warn');
          return;
        }
        const basePkg = cloneSource.item
          ? await resolveModPackage(cloneSource.item)
          : cloneSource.mod;
        if (!basePkg) {
          pushToast(t('无法获取要克隆的源 MOD 数据包'), 'warn');
          return;
        }
        if (basePkg.protected) {
          pushToast(t('该 MOD 为加密发行包，仅支持游玩，不支持编辑或克隆'), 'warn');
          return;
        }
        const clonedPkg = createClonedModPackage(basePkg, {
          newId: cleanId,
          newName: cleanName,
          newAuthor: projAuthor,
          assetBaseUrl: cloneSource.item?.entry.assetBaseUrl,
        });
        const clonedFrom: ModCloneOrigin | undefined = sourceMeta
          ? {
              sourceId: sourceMeta.sourceId,
              sourceName: sourceMeta.sourceName,
              sourceKind: sourceMeta.sourceKind,
              originalModId: sourceMeta.id,
              originalName: sourceMeta.name,
              originalVersion: sourceMeta.version,
              clonedAt: new Date().toISOString(),
            }
          : undefined;

        const res = await createLocalModProject(clonedPkg, buildCreateOpts(clonedFrom));
        if (!res.ok || !res.binding || !res.mod) {
          pushToast(res.error || t('克隆创建失败'), 'warn');
          return;
        }
        pushToast(t('已克隆【{val}】到本地工程', { val: sourceMeta?.name ?? cleanName }), 'success');
        await enterEditorWithBinding(res.mod, res.binding);
        return;
      }

      // Create new local project
      const pkg =
        templateKind === 'starter'
          ? createStarterWuxiaMod({
              id: cleanId,
              name: cleanName,
              author: projAuthor,
              description: projDesc,
            })
          : (() => {
              const b = createBlankMod();
              b.meta.id = cleanId;
              b.meta.name = cleanName;
              b.meta.author = projAuthor.trim() || t('群侠传创作者');
              if (projDesc.trim()) b.meta.description = projDesc.trim();
              b.meta.tags = [t('本地工程'), t('空白模板')];
              return b;
            })();

      const res = await createLocalModProject(pkg, buildCreateOpts());
      if (!res.ok || !res.binding || !res.mod) {
        pushToast(res.error || t('创建工程失败'), 'warn');
        return;
      }
      pushToast(t('已创建 AI 友好本地工程【{cleanName}】', { cleanName }), 'success');
      await enterEditorWithBinding(res.mod, res.binding);
    } catch (err) {
      pushToast(t('操作失败: {message}', { message: (err as Error).message }), 'warn');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenItem = async (item: ResolvedStoreModItem) => {
    setBusy(true);
    try {
      const loaded = await readModPackageFromLocalEntry(item.entry);
      loadProjectIntoEditor(loaded.mod, loaded.binding);
      launchModFromStore(loaded.mod, 'editor', {
        sourceKind: item.sourceKind,
        sourceId: item.sourceId,
        sourceName: item.sourceName,
        writable: true,
        binding: loaded.binding,
      });
      onOpenedInEditor?.();
      onClose();
    } catch (err) {
      pushToast(t('打开工程失败: {message}', { message: (err as Error).message }), 'warn');
    } finally {
      setBusy(false);
    }
  };

  const handlePickFolder = async () => {
    setBusy(true);
    try {
      const res = await openLocalProjectFromPicker();
      if (!res.ok || !res.mod || !res.binding) {
        if (res.error && !res.error.includes('取消')) {
          pushToast(res.error, 'warn');
        }
        return;
      }
      pushToast(t('已加载本地目录工程【{name}】', { name: res.mod.meta.name }), 'success');
      await enterEditorWithBinding(res.mod, res.binding);
    } finally {
      setBusy(false);
    }
  };

  const handleOpenByPath = async () => {
    setBusy(true);
    try {
      const res = await openLocalProjectFromPath(openPathInput);
      if (!res.ok || !res.mod || !res.binding) {
        pushToast(res.error || t('打开失败'), 'warn');
        return;
      }
      pushToast(t('已加载工程【{name}】', { name: res.mod.meta.name }), 'success');
      await enterEditorWithBinding(res.mod, res.binding);
    } finally {
      setBusy(false);
    }
  };

  const importDecodedModToLocal = async (raw: ModPackage, prepared?: PreparedPortableImport) => {
    const rep = validateMod(raw);
    if (!rep.valid) {
      pushToast(t('MOD 校验失败：{message}', { message: rep.errors[0]?.message ?? t('格式错误') }), 'warn');
      await prepared?.discard().catch(() => undefined);
      return;
    }
    // Embedded custom assets from legacy callers go to staging first; streaming imports already staged.
    const { mod: parsed, assetCount } = prepared
      ? { mod: raw, assetCount: prepared.assetCount }
      : await unpackBundledModAssets(raw);
    const res = await createLocalModProject(parsed, {
      target: caps.hasDiskBridge ? 'workspace-disk' : 'browser-idb',
      parentDir: caps.defaultWorkspaceDir,
      folderName: sanitizeModId(parsed.meta.id),
      onConflict: 'rename',
    });
    if (!res.ok || !res.binding || !res.mod) {
      pushToast(res.error || t('导入失败'), 'warn');
      await prepared?.discard().catch(() => undefined);
      return;
    }
    if (prepared) {
      if (res.binding.backend === 'disk-path' && res.binding.format === 'directory') {
        await prepared.commit(parsed.meta.id, res.binding.projectPath);
      } else {
        await prepared.commit(parsed.meta.id);
        if (assetCount > 0) await migrateStagedAssetsToBinding(parsed.meta.id, res.binding);
      }
    } else if (assetCount > 0) {
      await migrateStagedAssetsToBinding(parsed.meta.id, res.binding);
    }
    pushToast(t('已导入并拆分为本地工程【{name}】', { name: parsed.meta.name }), 'success');
    await enterEditorWithBinding(res.mod, res.binding);
  };

  const handlePreparedImportToLocal = async (prepared: PreparedPortableImport) => {
    const raw = prepared.raw;
    if (isProtectedModEnvelope(raw)) {
      if (!raw.hasEditPassword) {
        await prepared.discard().catch(() => undefined);
        pushToast(t('该 MOD 为加密发行包，仅支持在「数据源设置」导入游玩，不可导入为本地工程'), 'warn');
        return;
      }
      setPendingUnlock({ envelope: raw, prepared, error: null });
      return;
    }
    if ((raw as { protected?: unknown })?.protected === true) {
      await prepared.discard().catch(() => undefined);
      pushToast(t('该 MOD 为加密发行包，仅支持在「数据源设置」导入游玩，不可导入为本地工程'), 'warn');
      return;
    }
    await importDecodedModToLocal(raw as ModPackage, prepared);
  };

  const handleImportJsonToLocal = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const prepared = await preparePortableModFromFile(file, file.name);
      await handlePreparedImportToLocal(prepared);
    } catch (err) {
      pushToast(
        t('JSON 解析失败：{message}', { message: (err as Error).message || String(err) }),
        'warn'
      );
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleTauriImportJsonToLocal = async () => {
    setBusy(true);
    try {
      const res = await pickAndPreparePortableModOnTauri();
      if (res.cancelled) return;
      await handlePreparedImportToLocal(res);
    } catch (err) {
      pushToast(
        t('JSON 解析失败：{message}', { message: (err as Error).message || String(err) }),
        'warn'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockImportSubmit = async (password: string) => {
    if (!pendingUnlock) return;
    setBusy(true);
    try {
      const res = unpackProtectedModEnvelope(pendingUnlock.envelope, {
        forEdit: true,
        editPassword: password,
      });
      if (!res.ok) {
        setPendingUnlock({ ...pendingUnlock, error: res.error });
        return;
      }
      const prepared = pendingUnlock.prepared;
      setPendingUnlock(null);
      await importDecodedModToLocal(res.mod, prepared);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-game-scope="project"
      data-layer="50"
      onClick={() => {
        if (!busy) onClose();
      }}
      className="library-admin fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-[#12141b] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-stone-800 bg-[#171a23] px-5 py-3.5">
          <div className="flex items-center gap-2">
            {tab === 'clone' ? (
              <CopyPlus className="h-4 w-4 text-amber-400" />
            ) : tab === 'create' ? (
              <FolderPlus className="h-4 w-4 text-amber-400" />
            ) : (
              <FolderOpen className="h-4 w-4 text-amber-400" />
            )}
            <h2 className="jyx2-font text-lg font-bold text-amber-300">
              {tab === 'clone'
                ? t('克隆只读 MOD 到本地工程')
                : tab === 'create'
                  ? t('新建本地 MOD 工程')
                  : t('加载本地 MOD 工程')}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {tab !== 'clone' && (
              <div className="flex rounded-lg border border-stone-700 bg-stone-900 p-0.5 text-xs">
                <button
                  data-command="prev" onClick={() => setTab('open')}
                  className={`rounded-md px-2.5 py-1 ${
                    tab === 'open'
                      ? 'bg-amber-500/25 font-medium text-amber-200'
                      : 'text-stone-400 hover:text-white'
                  }`}
                >
                  {t('打开本地工程 (')}{editableLocalItems.length})
                </button>
                <button
                  data-command="next" onClick={() => setTab('create')}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 ${
                    tab === 'create'
                      ? 'bg-amber-500/25 font-medium text-amber-200'
                      : 'text-stone-400 hover:text-white'
                  }`}
                >
                  <Plus className="h-3 w-3" /> {t('新建工程')}
                </button>
              </div>
            )}
            <button
              data-command="back" data-default onClick={onClose}
              aria-label={t('关闭工程管理')}
              className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-stone-300 hover:border-amber-500"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div data-scroll="" className="flex-1 overflow-y-auto p-5 text-xs">
          {tab === 'open' ? (
            <div className="space-y-4">
              {/* Direct Local Folder / Path / JSON Import */}
              <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-stone-800 bg-stone-950/70 p-3.5 sm:grid-cols-2">
                {(caps.hasDirectoryPicker || caps.runtimeKind === 'tauri') && (
                  <button
                    disabled={busy}
                    onClick={() => void handlePickFolder()}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 py-2.5 font-medium text-amber-200 hover:bg-amber-500/25"
                  >
                    <FolderOpen className="h-4 w-4" /> {t('打开本地工程文件夹...')}
                  </button>
                )}
                {isTauriRuntime() ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleTauriImportJsonToLocal()}
                    className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-stone-700 bg-stone-900 py-2.5 font-medium text-stone-200 hover:border-amber-500 disabled:opacity-50"
                  >
                    <FileUp className="h-4 w-4" /> {t('导入 .jyx3mod.json / .zip / .7z 为本地工程')}
                  </button>
                ) : (
                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-stone-700 bg-stone-900 py-2.5 font-medium text-stone-200 hover:border-amber-500">
                    <FileUp className="h-4 w-4" /> {t('导入 .jyx3mod.json / .zip 为本地工程')}
                    <input
                      type="file"
                      accept=".json,.zip,.7z"
                      disabled={busy}
                      onChange={handleImportJsonToLocal}
                      className="hidden"
                    />
                  </label>
                )}

                {caps.hasDiskBridge && (
                  <div className="col-span-full flex items-center gap-2 pt-1">
                    <input
                      value={openPathInput}
                      onChange={(e) => setOpenPathInput(e.target.value)}
                      placeholder={t('输入本地工程目录或 .jyx3mod.json 路径（默认工作区: {val}）', { val: caps.defaultWorkspaceDir ?? 'local-mods' })}
                      className="flex-1 rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 font-mono text-[11px] text-stone-100 placeholder:text-stone-500"
                    />
                    <button
                      disabled={busy || !openPathInput.trim()}
                      onClick={() => void handleOpenByPath()}
                      className="rounded-xl bg-amber-500 px-3.5 py-2 font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      {t('打开路径')}
                    </button>
                  </div>
                )}
              </div>

              {/* Editable Local Projects List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-stone-400">
                  <span>{t('可编辑本地 MOD 工程 (')}{editableLocalItems.length})</span>
                  <button
                    onClick={() => setTab('create')}
                    className="text-amber-300 hover:underline"
                  >
                    {t('+ 新建一个工程')}
                  </button>
                </div>

                {editableLocalItems.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-stone-800 bg-stone-950/60 py-10 text-center text-stone-400">
                    {t('暂无本地可编辑 MOD 工程。你可以点击上方「新建工程」，或从在线/内置数据源克隆一个 MOD 到本地。')}
                  </div>
                ) : (
                  editableLocalItems.map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 rounded-xl border border-stone-800 bg-stone-900/80 px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="jyx2-font text-sm font-bold text-white">
                            {item.entry.name}
                          </span>
                          <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-[10px] text-emerald-300">
                            {item.entry.projectFormat === 'directory'
                              ? t('AI 拆分目录')
                              : item.entry.projectFormat === 'single-file'
                                ? t('本地单文件')
                                : t('本地工程库')}
                          </span>
                          <span className="text-[11px] text-stone-400">{item.sourceName}</span>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[10px] text-stone-500">
                          {item.entry.projectPath || item.entry.id}
                          {item.entry.clonedFrom
                            ? t(' · 克隆自 {originalName}', { originalName: item.entry.clonedFrom.originalName })
                            : ''}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {caps.hasDiskBridge && item.entry.projectPath && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              const res = await openDiskPathInExplorer(item.entry.projectPath!);
                              if (res.ok) {
                                pushToast(t('已打开目录：{path}', { path: res.path }), 'info');
                              } else {
                                pushToast(res.error || t('打开目录失败'), 'warn');
                              }
                            }}
                            title={t('打开本地目录：{projectPath}', { projectPath: item.entry.projectPath })}
                            className="flex items-center gap-1 rounded-xl border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-stone-200 transition hover:border-amber-500/60 hover:text-amber-200 disabled:opacity-50"
                          >
                            <FolderSymlink className="h-3.5 w-3.5" /> {t('打开目录')}
                          </button>
                        )}
                        <button
                          disabled={busy}
                          onClick={() => void handleOpenItem(item)}
                          className="flex items-center gap-1 rounded-xl bg-amber-500 px-3.5 py-1.5 font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                        >
                          <Wrench className="h-3.5 w-3.5" /> {t('进入编辑')}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {tab === 'clone' && sourceMeta && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-3 text-amber-200">
                  <div className="font-bold">
                    {t('来源 MOD：')}{sourceMeta.name} ({sourceMeta.id}) · {sourceMeta.sourceName}
                  </div>
                  <p className="mt-1 text-[11px] text-amber-100/80">
                    {t('在线/内置数据源为只读状态，不能直接修改。将在本地创建一个独立的 AI 友好工程副本（自动拆分 scene/event/data 文件并保留原资源引用）。')}
                  </p>
                </div>
              )}

              {tab === 'create' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={() => setTemplateKind('starter')}
                    className={`rounded-xl border p-3 text-left transition ${
                      templateKind === 'starter'
                        ? 'border-amber-400 bg-amber-500/15'
                        : 'border-stone-800 bg-stone-900'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-amber-200">
                      <Sparkles className="h-3.5 w-3.5" /> {t('武侠起手模板 (推荐)')}
                    </div>
                    <div className="mt-1 text-[11px] text-stone-400">
                      {t('预置青云村落场景、凉亭、引路老丈 NPC、分支剧情与宝箱，开箱可试玩。')}
                    </div>
                  </button>
                  <button
                    onClick={() => setTemplateKind('blank')}
                    className={`rounded-xl border p-3 text-left transition ${
                      templateKind === 'blank'
                        ? 'border-amber-400 bg-amber-500/15'
                        : 'border-stone-800 bg-stone-900'
                    }`}
                  >
                    <div className="font-bold text-stone-200">{t('极简空白模板')}</div>
                    <div className="mt-1 text-[11px] text-stone-400">
                      {t('仅保留主角、山贼与空山谷，适合从零搭建或交由 AI 全量生成。')}
                    </div>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-stone-400">{t('MOD 名称')}</label>
                  <input
                    value={projName}
                    onChange={(e) => setProjName(e.target.value)}
                    className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-stone-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-stone-400">{t('工程 ID / 目录名 (英文数字连字符)')}</label>
                  <input
                    value={projId}
                    onChange={(e) => setProjId(e.target.value)}
                    className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 font-mono text-stone-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-stone-400">{t('作者')}</label>
                  <input
                    value={projAuthor}
                    onChange={(e) => setProjAuthor(e.target.value)}
                    className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-stone-100"
                  />
                </div>
                {tab === 'create' && (
                  <div>
                    <label className="mb-1 block text-stone-400">{t('简介（可选）')}</label>
                    <input
                      value={projDesc}
                      onChange={(e) => setProjDesc(e.target.value)}
                      placeholder={t('一句话介绍你的江湖模组...')}
                      className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-stone-100"
                    />
                  </div>
                )}
              </div>

              {/* Single Local Directory Selection */}
              <div className="space-y-2 rounded-xl border border-stone-800 bg-stone-950/70 p-3.5">
                <div className="font-semibold text-stone-300">{t('本地工程目录')}</div>

                {caps.hasDiskBridge ? (
                  <>
                    {pickedDirHandle ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2">
                        <span className="truncate font-mono text-amber-200">
                          📁 {pickedDirHandle.name}
                        </span>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            onClick={() => void handlePickTargetDir()}
                            className="text-amber-300 hover:underline"
                          >
                            {t('重新选择')}
                          </button>
                          <button
                            onClick={() => setPickedDirHandle(null)}
                            className="text-stone-400 hover:text-white"
                          >
                            {t('改用路径')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <input
                          value={dirPathInput}
                          onChange={(e) => {
                            setDirPathTouched(true);
                            setDirPathInput(e.target.value);
                          }}
                          placeholder={t('输入本地目录路径（不存在将自动创建）')}
                          className="min-w-0 flex-1 rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 font-mono text-[11px] text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                        />
                        {caps.hasDirectoryPicker && (
                          <button
                            type="button"
                            onClick={() => void handlePickTargetDir()}
                            className="flex shrink-0 items-center gap-1 rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-stone-200 hover:border-amber-500"
                          >
                            <FolderOpen className="h-3.5 w-3.5 text-amber-400" /> {t('选择目录')}
                          </button>
                        )}
                      </div>
                    )}
                    <p className="text-[11px] text-stone-400">
                      {t('目录不存在时将自动创建，并生成 AI 友好拆分文件（AGENTS.md / scenes / events / data）。')}
                    </p>
                  </>
                ) : caps.hasDirectoryPicker ? (
                  <>
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-stone-700 bg-stone-900 px-3 py-2">
                      <span className="truncate font-mono text-[11px] text-stone-200">
                        {pickedDirHandle
                          ? `📁 ${pickedDirHandle.name}`
                          : t('尚未选择目录（点击右侧选择，或提交时弹出选择框）')}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handlePickTargetDir()}
                        className="flex shrink-0 items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1 text-amber-200 hover:bg-amber-500/30"
                      >
                        <FolderOpen className="h-3.5 w-3.5" /> {t('选择本地目录')}
                      </button>
                    </div>
                    <p className="text-[11px] text-stone-400">
                      {t('将直接写入所选本地文件夹，并生成 AI 友好拆分文件（AGENTS.md / scenes / events / data）。')}
                    </p>
                  </>
                ) : (
                  <p className="text-[11px] text-stone-400">
                    {t('当前浏览器不支持直接访问本地磁盘，将自动保存至浏览器本地存储。')}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  onClick={onClose}
                  className="rounded-xl border border-stone-700 bg-stone-900 px-4 py-2 text-stone-300"
                >
                  {t('取消')}
                </button>
                <button
                  disabled={busy || !projName.trim()}
                  onClick={() => void handleCreateOrClone()}
                  className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-5 py-2 font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {tab === 'clone' ? t('克隆到本地并打开 侠启Studio') : t('创建并进入 侠启Studio')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {pendingUnlock && (
        <ProtectedModPasswordDialog
          modName={pendingUnlock.envelope.meta.name}
          error={pendingUnlock.error}
          busy={busy}
          onCancel={() => {
            if (pendingUnlock.prepared) {
              void pendingUnlock.prepared.discard().catch(() => undefined);
            }
            setPendingUnlock(null);
          }}
          onSubmit={(pwd) => void handleUnlockImportSubmit(pwd)}
        />
      )}
    </div>
  );
};
