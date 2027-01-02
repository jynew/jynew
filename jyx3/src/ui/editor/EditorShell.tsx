import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Database,
  FileCode2,
  FolderOpen,
  FolderPlus,
  FolderSymlink,
  Grid3X3,
  Layers,
  LayoutGrid,
  LogOut,
  Map,
  Play,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  Sparkles,
  Undo2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  applyProjectConfigImportPlan,
  type ProjectConfigImportPlan,
} from '../../core/editor/configTableBundle';
import type { ConfigImportMode } from '../../core/editor/configTableCsv';
import { SCENE_LAYOUT_PRESETS } from '../../core/editor/sceneLayouts';
import { validateMod } from '../../core/mod/validateMod';
import {
  isProtectedModEnvelope,
  unpackProtectedModEnvelope,
  type ProtectedModEnvelope,
} from '../../core/mod/modProtection';
import { unpackBundledModAssets } from '../../platform/modPortableExport';
import {
  pickAndPreparePortableModOnTauri,
  preparePortableModFromFile,
  type PreparedPortableImport,
} from '../../platform/modPortableImport';
import { isTauriRuntime } from '../../platform/storage';
import { ProtectedModPasswordDialog } from '../common/ProtectedModPasswordDialog';
import type { ModPackage } from '../../core/schema/modSchema';
import { createBlankDraftMod } from '../../data/blankMod';
import {
  canOpenLocalProjectDirectory,
  createLocalModProject,
  deleteLocalProject,
  detectLocalWorkspaceCapabilities,
  migrateStagedAssetsToBinding,
  notifyModAssetsReplaced,
  openLocalProjectDirectory,
  reloadLocalModProject,
  saveLocalModProject,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { clearRemoteModAssetRoute } from '../../assets/remoteModAssets';
import { isSteamWorkshopRuntimeAvailable } from '../../platform/steamWorkshop';
import { useAiAssistantStore } from '../../store/aiAssistantStore';
import { useDockLayoutStore } from '../../store/dockLayoutStore';
import { subscribeEditorCommands } from '../../store/editorCommandBus';
import { editorLog } from '../../store/editorConsoleStore';
import { isDataConfigTab, useEditorStore, type EditorTab } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useModStore } from '../../store/modStore';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';
import { useEscapeKey } from '../common/useEscapeKey';
import { LocalProjectModal } from '../store/LocalProjectModal';
import { BattlefieldEditorPanel } from './BattlefieldEditorPanel';
import { DataConfigHubPanel } from './data/DataConfigHubPanel';
import { ProjectTablesBundleModal } from './data/TableImportExportModals';
import { ShareModDialog } from './ShareModDialog';
import { HandbookModal } from '../common/HandbookModal';
import { AiAssistantPanel } from './ai/AiAssistantPanel';
import { ScriptEditor } from './ScriptEditor';
import { ModAssetsOverviewPanel } from './ModAssetsOverviewPanel';
import { EditorMenuBar } from './EditorMenuBar';
import { ProjectSettingsPanel } from './ProjectSettingsPanel';
import { SceneEditorPanel } from './SceneEditorPanel';
import { SteamWorkshopPublishModal } from './SteamWorkshopPublishModal';
import type { StudioBootStage } from './StudioLoadingScreen';
import { t as tr, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import {
  setEditorMaterialLibrarySource,
  setEditorModelProfileSource,
} from '../../assets/modelProfiles';

const TABS: Array<{ id: EditorTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'scene', label: '3D 场景', icon: Map },
  { id: 'battlefield', label: '战场编辑', icon: Grid3X3 },
  { id: 'assets', label: '资产中心', icon: Layers },
  { id: 'events', label: '脚本', icon: FileCode2 },
  { id: 'data', label: '数据配置', icon: Database },
  { id: 'meta', label: '工程设置', icon: Settings },
];

export interface EditorShellProps {
  onBootStage?: (stage: StudioBootStage, detail?: string) => void;
  onBootReady?: () => void;
}

export const EditorShell: React.FC<EditorShellProps> = ({ onBootStage, onBootReady }) => {
  useLocale();
  const {
    mod,
    activeProject,
    dirty,
    history,
    future,
    validation,
    activeTab,
    selectedSceneId,
    setActiveTab,
    setActiveProjectBinding,
    applyModReplacement,
    mutateMod,
    undo,
    redo,
    markSaved,
    markReloaded,
    loadProjectIntoEditor,
  } = useEditorStore();

  const { customMods, saveCustomMod, removeCustomMod, setActiveMod, setActiveModOrigin, startNewGame, exitToStore, pushToast } =
    useGameStore();
  const activeModOrigin = useGameStore((s) => s.activeModOrigin);
  // Read-only preview: a built-in / remote MOD opened from an editor link. It has no project to
  // write to, so Save asks to clone it into a local project first.
  const isReadOnlyPreview = !activeProject && activeModOrigin?.writable === false;
  const resetWorkspaceLayout = useDockLayoutStore((s) => s.resetWorkspaceLayout);
  const resetAllLayouts = useDockLayoutStore((s) => s.resetAllLayouts);
  const sceneLayoutPreset = useDockLayoutStore((s) => s.sceneLayoutPreset);
  const setSceneLayoutPreset = useDockLayoutStore((s) => s.setSceneLayoutPreset);

  const [projectModalMode, setProjectModalMode] = useState<'closed' | 'open' | 'create'>('closed');
  const [previewCloneOpen, setPreviewCloneOpen] = useState(false);
  const [tablesModal, setTablesModal] = useState<
    { open: false } | { open: true; initialTab: 'export' | 'import' }
  >({ open: false });
  const [saving, setSaving] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [deleteProjectOpen, setDeleteProjectOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [steamPublishOpen, setSteamPublishOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [handbook, setHandbook] = useState<{ open: boolean; anchor?: string }>({ open: false });
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const aiAssistantOpen = useAiAssistantStore((s) => s.open);
  const toggleAiAssistant = useAiAssistantStore((s) => s.toggleOpen);
  const importJsonInputRef = useRef<HTMLInputElement | null>(null);
  const canPublishSteamWorkshop = isSteamWorkshopRuntimeAvailable();
  const bootReportedRef = useRef(false);
  const bootCallbacksRef = useRef({ onBootStage, onBootReady });
  bootCallbacksRef.current = { onBootStage, onBootReady };
  const [pendingUnlock, setPendingUnlock] = useState<{
    envelope: ProtectedModEnvelope;
    prepared?: PreparedPortableImport;
    error?: string | null;
  } | null>(null);

  useEffect(() => {
    bootCallbacksRef.current.onBootStage?.('engine', tr('正在初始化 3D 视口与编辑引擎…'));
    if (activeTab !== 'scene' || mod.scenes.length === 0) {
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          if (!bootReportedRef.current) {
            bootReportedRef.current = true;
            bootCallbacksRef.current.onBootReady?.();
          }
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!layoutMenuOpen) return;
    const close = () => setLayoutMenuOpen(false);
    window.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
    };
  }, [layoutMenuOpen]);

  useEscapeKey(() => setLayoutMenuOpen(false), layoutMenuOpen);

  useEffect(() => {
    setActiveModAssetContext(activeProject, mod.meta.id);
  }, [activeProject, mod.meta.id]);

  useEffect(() => {
    setEditorModelProfileSource(() => useEditorStore.getState().mod?.modelProfiles);
    setEditorMaterialLibrarySource(() => useEditorStore.getState().mod?.materials);
    return () => {
      setEditorModelProfileSource(() => undefined);
      setEditorMaterialLibrarySource(() => undefined);
    };
  }, []);

  useEscapeKey(() => {
    setExitConfirmOpen(false);
  }, exitConfirmOpen);

  const handleSave = async (): Promise<boolean> => {
    if (saving) return false;
    if (isReadOnlyPreview) {
      setExitConfirmOpen(false);
      setPreviewCloneOpen(true);
      return false;
    }
    setSaving(true);
    try {
      if (activeProject) {
        const res = await saveLocalModProject(activeProject, mod);
        if (!res.ok) {
          pushToast(res.error || tr('保存失败'), 'warn');
          return false;
        }
        if (activeProject.backend === 'browser-idb') {
          await saveCustomMod(mod);
        } else {
          useModStore.getState().invalidateModCache(mod.meta.id);
          void useModStore
            .getState()
            .syncLocalWorkspace(customMods)
            .catch((err) => {
              editorLog(String(err), { level: 'warn', source: 'Editor' });
            });
        }
        setActiveMod(mod);
        markSaved();
        pushToast(tr('已保存本地工程【{name}】', { name: mod.meta.name }), 'success');
        editorLog(tr('已保存本地工程【{name}】', { name: mod.meta.name }), { level: 'info', source: 'Editor' });
        return true;
      }

      const caps = await detectLocalWorkspaceCapabilities();
      if (caps.hasDiskBridge) {
        const created = await createLocalModProject(mod, {
          target: 'workspace-disk',
          parentDir: caps.defaultWorkspaceDir,
          folderName: mod.meta.id,
          onConflict: 'rename',
        });
        if (created.ok && created.binding) {
          await migrateStagedAssetsToBinding(mod.meta.id, created.binding);
          setActiveModAssetContext(created.binding, mod.meta.id);
          setActiveProjectBinding(created.binding);
          useModStore.getState().invalidateModCache(mod.meta.id);
          void useModStore
            .getState()
            .syncLocalWorkspace(customMods)
            .catch((err) => {
              editorLog(String(err), { level: 'warn', source: 'Editor' });
            });
          setActiveMod(mod);
          markSaved();
          pushToast(tr('已保存为 AI 友好本地工程【{name}】', { name: mod.meta.name }), 'success');
          return true;
        }
      }

      await saveCustomMod(mod);
      setActiveProjectBinding({
        backend: 'browser-idb',
        modId: mod.meta.id,
        format: 'storage',
      });
      markSaved();
      pushToast(tr('已保存 MOD【{name}】', { name: mod.meta.name }), 'success');
      return true;
    } catch (err) {
      pushToast(tr('保存失败: {message}', { message: (err as Error).message || String(err) }), 'warn');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const performExit = () => {
    setExitConfirmOpen(false);
    exitToStore();
  };

  const handleSaveAndExit = async () => {
    const ok = await handleSave();
    if (ok) {
      performExit();
    }
  };

  const handleReloadFromDisk = async () => {
    if (!activeProject || activeProject.backend === 'browser-idb') return;
    const res = await reloadLocalModProject(activeProject);
    if (!res.ok || !res.mod) {
      pushToast(res.error || tr('重载失败'), 'warn');
      return;
    }
    applyModReplacement(res.mod, true);
    markReloaded();
    useModStore.getState().invalidateModCache(res.mod.meta.id);
    pushToast(
      res.error ? res.error : tr('已从磁盘重载【{name}】', { name: res.mod.meta.name }),
      res.error ? 'warn' : 'success'
    );
  };

  const handleOpenLocalProjectDir = async () => {
    const res = await openLocalProjectDirectory(activeProject);
    if (!res.ok) {
      pushToast(res.error || tr('无法打开本地工程目录'), 'warn');
      return;
    }
    pushToast(tr('已打开工程目录：{path}', { path: res.path }), 'info');
    editorLog(tr('打开本地工程目录：{path}', { path: res.path }), { level: 'info', source: 'Editor' });
  };

  const handleNewBlankProject = () => {
    const blank = createBlankDraftMod();
    setActiveModAssetContext(null, blank.meta.id);
    loadProjectIntoEditor(blank, null);
    setActiveModOrigin({ sourceKind: 'local', writable: true });
    pushToast(tr('已切换到空白工程草稿（保存时将自动创建本地工程）'), 'info');
    editorLog(tr('已新建空白工程草稿'), { level: 'info', source: 'Editor' });
  };

  const handleConfirmDeleteCurrentProject = async (deleteDiskFiles: boolean) => {
    if (!activeProject) return;
    setDeletingProject(true);
    const targetName = mod.meta.name;
    try {
      if (activeProject.backend === 'browser-idb') {
        await removeCustomMod(activeProject.modId);
        pushToast(tr('已删除浏览器本地工程【{targetName}】', { targetName }), 'info');
      } else {
        const res = await deleteLocalProject(activeProject, { deleteDiskFiles });
        if (!res.ok) {
          pushToast(res.error || tr('删除失败'), 'warn');
          return;
        }
        useModStore.getState().invalidateModCache(activeProject.modId);
        await useModStore.getState().syncLocalWorkspace(customMods);
        pushToast(
          deleteDiskFiles
            ? tr('已删除【{targetName}】及本地磁盘文件', { targetName })
            : tr('已从列表移除【{targetName}】（本地磁盘文件已保留）', { targetName }),
          'info'
        );
      }
      const blank = createBlankDraftMod();
      setActiveModAssetContext(null, blank.meta.id);
      loadProjectIntoEditor(blank, null);
      setActiveModOrigin({ sourceKind: 'local', writable: true });
      setDeleteProjectOpen(false);
      editorLog(tr('已删除本地工程【{targetName}】，已切回空工程', { targetName }), { level: 'info', source: 'Editor' });
    } finally {
      setDeletingProject(false);
    }
  };

  const handleOpenLocalProjectDirRef = useRef(handleOpenLocalProjectDir);
  handleOpenLocalProjectDirRef.current = handleOpenLocalProjectDir;

  useEffect(() => {
    return subscribeEditorCommands((cmd) => {
      if (cmd.type === 'project.openTablesBundle') {
        setTablesModal({ open: true, initialTab: cmd.initialTab });
      } else if (cmd.type === 'project.openLocalDir') {
        void handleOpenLocalProjectDirRef.current();
      } else if (cmd.type === 'project.publishSteamWorkshop' && isSteamWorkshopRuntimeAvailable()) {
        setSteamPublishOpen(true);
      } else if (cmd.type === 'project.openShareDialog') {
        setShareOpen(true);
      } else if (cmd.type === 'project.openHandbook') {
        setHandbook({ open: true, anchor: cmd.anchor });
      } else if (cmd.type === 'ai.toggleAssistant') {
        useAiAssistantStore.getState().toggleOpen();
      }
    });
  }, []);

  const ensureDiskProjectPathForPublish = async (): Promise<
    { ok: true; projectPath: string } | { ok: false; error: string }
  > => {
    if (isReadOnlyPreview) {
      return { ok: false, error: tr('当前处于只读预览模式，请先克隆为本地磁盘工程后再发布') };
    }
    if (activeProject?.backend === 'disk-path') {
      if (!dirty) {
        return { ok: true, projectPath: activeProject.projectPath };
      }
      setSaving(true);
      try {
        const res = await saveLocalModProject(activeProject, mod);
        if (!res.ok) {
          return { ok: false, error: res.error || tr('保存本地磁盘工程失败') };
        }
        useModStore.getState().invalidateModCache(mod.meta.id);
        void useModStore
          .getState()
          .syncLocalWorkspace(customMods)
          .catch((err) => {
            editorLog(String(err), { level: 'warn', source: 'Editor' });
          });
        setActiveMod(mod);
        markSaved();
        return { ok: true, projectPath: activeProject.projectPath };
      } catch (err) {
        return { ok: false, error: (err as Error).message || tr('保存本地磁盘工程失败') };
      } finally {
        setSaving(false);
      }
    }
    setSaving(true);
    try {
      const caps = await detectLocalWorkspaceCapabilities();
      if (!caps.hasDiskBridge) {
        return { ok: false, error: tr('当前运行环境不支持本地磁盘工程，请在桌面端发布') };
      }
      const created = await createLocalModProject(mod, {
        target: 'workspace-disk',
        parentDir: caps.defaultWorkspaceDir,
        folderName: mod.meta.id,
        onConflict: 'rename',
      });
      if (!created.ok || !created.binding || created.binding.backend !== 'disk-path') {
        return { ok: false, error: created.error || tr('未能将工程保存到本地磁盘目录') };
      }
      await migrateStagedAssetsToBinding(mod.meta.id, created.binding);
      setActiveModAssetContext(created.binding, mod.meta.id);
      setActiveProjectBinding(created.binding);
      useModStore.getState().invalidateModCache(mod.meta.id);
      void useModStore
        .getState()
        .syncLocalWorkspace(customMods)
        .catch((err) => {
          editorLog(String(err), { level: 'warn', source: 'Editor' });
        });
      setActiveMod(mod);
      markSaved();
      return { ok: true, projectPath: created.binding.projectPath };
    } catch (err) {
      return { ok: false, error: (err as Error).message || tr('未能将工程保存到本地磁盘目录') };
    } finally {
      setSaving(false);
    }
  };

  const handleApplyProjectTablesPlan = (
    plan: ProjectConfigImportPlan,
    mode: ConfigImportMode,
    selectedItemIds: Set<string>
  ) => {
    let outcome: ReturnType<typeof applyProjectConfigImportPlan> | null = null;
    mutateMod((draft) => {
      outcome = applyProjectConfigImportPlan(draft, plan, mode, selectedItemIds);
    });
    if (!outcome) return;
    const res = outcome as ReturnType<typeof applyProjectConfigImportPlan>;
    if (!res.ok && res.appliedTables === 0) {
      pushToast(res.errors[0] || tr('批量导入配置表失败'), 'warn');
      return;
    }
    const createdHint =
      res.createdCustomTables.length > 0
        ? tr('，新建自定义表 {createdCustomTablesCount} 张', { createdCustomTablesCount: res.createdCustomTables.length })
        : '';
    const summary = tr('已导入 {appliedTables} 张配置表（新增 {totalAdded} 行 / 更新 {totalUpdated} 行{createdHint}）', { appliedTables: res.appliedTables, totalAdded: res.totalAdded, totalUpdated: res.totalUpdated, createdHint });
    pushToast(summary, res.errors.length > 0 ? 'warn' : 'success');
    editorLog(summary, { level: res.errors.length > 0 ? 'warn' : 'info', source: 'Editor' });
    setTablesModal({ open: false });
  };

  const handlePlayInEditor = () => {
    setActiveMod(mod);
    startNewGame(undefined, true, selectedSceneId || mod.startSceneId);
  };

  const loadImportedModIntoEditor = async (raw: ModPackage, prepared?: PreparedPortableImport) => {
    const report = validateMod(raw);
    if (!report.valid) {
      await prepared?.discard().catch(() => undefined);
      pushToast(tr('导入失败：{message}', { message: report.errors[0]?.message ?? tr('格式错误') }), 'warn');
      return;
    }
    const parsed = prepared
      ? (await prepared.commit(raw.meta.id), raw)
      : (await unpackBundledModAssets(raw)).mod;
    clearRemoteModAssetRoute(parsed.meta.id);
    notifyModAssetsReplaced(parsed.meta.id);
    loadProjectIntoEditor(parsed, null);
    // Not authored here: its scripts must go through the trust prompt before playing.
    setActiveModOrigin({ sourceKind: 'inline-json', writable: true });
    pushToast(tr('已载入 MOD【{name}】进行编辑', { name: parsed.meta.name }), 'success');
  };

  const handlePreparedEditorImport = async (prepared: PreparedPortableImport) => {
    const raw = prepared.raw;
    if (isProtectedModEnvelope(raw)) {
      if (!raw.hasEditPassword) {
        await prepared.discard().catch(() => undefined);
        pushToast(tr('该 MOD 为加密发行包，仅支持在「数据源设置」导入游玩，不可导入为本地工程'), 'warn');
        return;
      }
      setPendingUnlock({ envelope: raw, prepared, error: null });
      return;
    }
    if ((raw as { protected?: unknown })?.protected === true) {
      await prepared.discard().catch(() => undefined);
      pushToast(tr('该 MOD 为加密发行包，仅支持在「数据源设置」导入游玩，不可导入为本地工程'), 'warn');
      return;
    }
    await loadImportedModIntoEditor(raw as ModPackage, prepared);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const prepared = await preparePortableModFromFile(file, file.name);
      await handlePreparedEditorImport(prepared);
    } catch (err) {
      pushToast(
        tr('JSON 解析失败：{message}', { message: (err as Error).message || String(err) }),
        'warn'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleTriggerImportJson = () => {
    if (isTauriRuntime()) {
      void (async () => {
        try {
          const res = await pickAndPreparePortableModOnTauri();
          if (res.cancelled) return;
          await handlePreparedEditorImport(res);
        } catch (err) {
          pushToast(
            tr('JSON 解析失败：{message}', { message: (err as Error).message || String(err) }),
            'warn'
          );
        }
      })();
      return;
    }
    importJsonInputRef.current?.click();
  };

  const handleUnlockImportSubmit = async (password: string) => {
    if (!pendingUnlock) return;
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
    await loadImportedModIntoEditor(res.mod, prepared);
  };

  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        void saveRef.current();
        return;
      }
      if (key !== 'z' && key !== 'y') return;
      if (e.defaultPrevented) return;

      // Let embedded CodeMirror / Monaco editors or scratch search/prompt inputs handle their own undo
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl?.closest(
          '.cm-editor, .monaco-editor, [data-native-undo="true"], [contenteditable="true"]'
        )
      ) {
        return;
      }

      e.preventDefault();
      if (key === 'z' && !e.shiftKey) {
        if (useEditorStore.getState().undo()) {
          pushToast(tr('已撤销上一步修改 (Ctrl+Z)'), 'info');
          editorLog(tr('撤销上一步修改 (Ctrl+Z)'), { level: 'info', source: 'Editor' });
        }
      } else {
        if (useEditorStore.getState().redo()) {
          pushToast(tr('已重做修改 (Ctrl+Y)'), 'info');
          editorLog(tr('重做修改 (Ctrl+Y)'), { level: 'info', source: 'Editor' });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pushToast]);

  const projectBadgeText =
    activeProject?.backend === 'disk-path'
      ? activeProject.projectPath
      : activeProject?.backend === 'fs-handle'
        ? activeProject.dirName
        : activeProject?.backend === 'browser-idb'
          ? tr('本地工程库')
          : tr('空工程（未绑定目录）');

  const activeSceneName =
    mod.scenes.find((s) => s.id === selectedSceneId)?.name ?? mod.scenes[0]?.name ?? '';
  const activePresetLabel = tr(
    SCENE_LAYOUT_PRESETS.find((p) => p.id === sceneLayoutPreset)?.label ?? '开发默认'
  );

  return (
    <div className="flex h-full w-full flex-col bg-stone-950 text-stone-100">
      <input
        ref={importJsonInputRef}
        type="file"
        accept=".json,.zip,.7z"
        onChange={handleImport}
        className="hidden"
      />

      {isReadOnlyPreview && (
        <div
          role="status"
          data-testid="editor-preview-banner"
          className="flex shrink-0 items-center justify-center gap-3 border-b border-amber-500/60 bg-gradient-to-r from-amber-700/90 via-amber-600/90 to-amber-700/90 px-3 py-1.5 text-[12px] text-amber-50 select-none"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-100" />
          <span className="min-w-0 truncate">
            <b className="mr-1.5 rounded bg-amber-950/40 px-1.5 py-0.5 tracking-wider">{tr('预览模式')}</b>
            {tr('《{name}》是只读 MOD，修改不能直接保存。要保存，请先克隆到本地工程。', { name: tMod(mod.meta.name) })}
          </span>
          <button
            type="button"
            onClick={() => setPreviewCloneOpen(true)}
            data-testid="editor-preview-clone-btn"
            className="flex shrink-0 items-center gap-1 rounded-md border border-amber-100/70 bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-900 transition hover:bg-white"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            {tr('克隆到本地')}
          </button>
        </div>
      )}

      {/* Row 1: Classic Unity Desktop Menu Bar */}
      <EditorMenuBar
        projectBadgeText={projectBadgeText}
        onOpenProjectModal={setProjectModalMode}
        onNewBlankProject={handleNewBlankProject}
        onSave={() => void handleSave()}
        onReloadFromDisk={() => void handleReloadFromDisk()}
        canReloadFromDisk={
          activeProject?.backend === 'disk-path' || activeProject?.backend === 'fs-handle'
        }
        onOpenLocalProjectDir={() => void handleOpenLocalProjectDir()}
        canOpenLocalProjectDir={canOpenLocalProjectDirectory(activeProject)}
        onRequestDeleteCurrentProject={() => setDeleteProjectOpen(true)}
        canDeleteCurrentProject={Boolean(activeProject)}
        onOpenProjectTablesModal={(initialTab) => setTablesModal({ open: true, initialTab })}
        onTriggerImportJson={handleTriggerImportJson}
        onExportJson={() => setShareOpen(true)}
        onPublishSteamWorkshop={
          canPublishSteamWorkshop ? () => setSteamPublishOpen(true) : undefined
        }
        onPlayInEditor={handlePlayInEditor}
        onRequestExit={() => setExitConfirmOpen(true)}
        onResetCurrentLayout={() => {
          resetWorkspaceLayout(activeTab);
          pushToast(tr('已恢复当前工作区默认布局'), 'info');
        }}
        onResetAllLayouts={() => {
          resetAllLayouts();
          pushToast(tr('已恢复全部工作区默认布局'), 'info');
        }}
      />

      {/* Row 2: Unity 3-Zone Symmetric Main Toolbar (Left: File/History | Center: Play | Right: Status/Layout) */}
      <header
        data-testid="editor-main-toolbar"
        className="grid h-9 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-stone-800 bg-[#1a1714] px-2.5 text-[11px] select-none"
      >
        {/* Left Zone: High-frequency Save, Undo/Redo, Disk Reload, Project Switch */}
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            title={tr('保存当前工程 (Ctrl+S)')}
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2.5 py-1 font-medium transition disabled:opacity-50 ${
              dirty
                ? 'border-amber-500/70 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                : 'border-stone-700/90 bg-stone-900/90 text-stone-300 hover:border-stone-500 hover:text-stone-100'
            }`}
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? tr('保存中') : tr('保存')}</span>
            {dirty && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />}
          </button>

          {/* Segmented Undo / Redo */}
          <div className="flex items-center overflow-hidden rounded-md border border-stone-700/90 bg-stone-900/90">
            <button
              type="button"
              disabled={history.length === 0}
              onClick={() => {
                if (undo()) {
                  pushToast(tr('已撤销上一步修改'), 'info');
                  editorLog(tr('撤销上一步修改'), { level: 'info', source: 'Editor' });
                }
              }}
              data-testid="editor-undo-btn"
              className="flex items-center gap-1 border-r border-stone-800 px-2 py-1 text-stone-300 transition hover:bg-stone-800 hover:text-amber-200 disabled:opacity-35"
              title={tr('撤销 (Ctrl+Z){val}', { val: history.length > 0 ? tr(' · 可撤销 {historyCount} 步', { historyCount: history.length }) : '' })}
            >
              <Undo2 className="h-3.5 w-3.5" />
              {history.length > 0 && (
                <span className="font-mono text-[10px] text-amber-300 tabular-nums">
                  {history.length}
                </span>
              )}
            </button>
            <button
              type="button"
              disabled={future.length === 0}
              onClick={() => {
                if (redo()) {
                  pushToast(tr('已重做修改'), 'info');
                  editorLog(tr('重做修改'), { level: 'info', source: 'Editor' });
                }
              }}
              data-testid="editor-redo-btn"
              className="flex items-center gap-1 px-2 py-1 text-stone-300 transition hover:bg-stone-800 hover:text-amber-200 disabled:opacity-35"
              title={tr('重做 (Ctrl+Y / Ctrl+Shift+Z){val}', { val: future.length > 0 ? tr(' · 可重做 {futureCount} 步', { futureCount: future.length }) : '' })}
            >
              <Redo2 className="h-3.5 w-3.5" />
              {future.length > 0 && (
                <span className="font-mono text-[10px] text-sky-300 tabular-nums">
                  {future.length}
                </span>
              )}
            </button>
          </div>

          <span className="mx-0.5 hidden h-4 w-px bg-stone-800 sm:inline-block" />

          {(activeProject?.backend === 'disk-path' ||
            activeProject?.backend === 'fs-handle') && (
            <button
              type="button"
              onClick={() => void handleReloadFromDisk()}
              className="hidden items-center gap-1 rounded-md border border-stone-700/90 bg-stone-900/90 px-2 py-1 text-stone-300 transition hover:border-emerald-500/60 hover:text-emerald-200 sm:flex"
              title={tr('从本地磁盘重载外部 AI / 编辑器修改')}
            >
              <RefreshCw className="h-3.5 w-3.5 text-emerald-400/90" />
              <span className="hidden lg:inline">{tr('重载')}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="editor-new-project-btn"
            onClick={() => setProjectModalMode('create')}
            className="hidden items-center gap-1 rounded-md border border-stone-700/90 bg-stone-900/90 px-2 py-1 text-stone-300 transition hover:border-amber-500/60 hover:text-amber-200 md:flex"
            title={tr('新建本地 MOD 工程')}
          >
            <FolderPlus className="h-3.5 w-3.5 text-amber-400/90" />
            <span className="hidden xl:inline">{tr('新建')}</span>
          </button>

          <button
            type="button"
            onClick={() => setProjectModalMode('open')}
            className="hidden items-center gap-1 rounded-md border border-stone-700/90 bg-stone-900/90 px-2 py-1 text-stone-300 transition hover:border-amber-500/60 hover:text-amber-200 md:flex"
            title={tr('打开、切换或管理本地 MOD 工程')}
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400/90" />
            <span className="hidden xl:inline">{tr('工程')}</span>
          </button>

          {canOpenLocalProjectDirectory(activeProject) && (
            <button
              type="button"
              data-testid="editor-open-local-dir-btn"
              onClick={() => void handleOpenLocalProjectDir()}
              className="hidden items-center gap-1 rounded-md border border-stone-700/90 bg-stone-900/90 px-2 py-1 text-stone-300 transition hover:border-amber-500/60 hover:text-amber-200 lg:flex"
              title={tr('在系统文件管理器中打开本地工程目录：{projectBadgeText}', { projectBadgeText })}
            >
              <FolderSymlink className="h-3.5 w-3.5 text-amber-400/90" />
              <span className="hidden 2xl:inline">{tr('打开目录')}</span>
            </button>
          )}

          {canPublishSteamWorkshop && (
            <button
              type="button"
              data-testid="editor-steam-publish-btn"
              onClick={() => setSteamPublishOpen(true)}
              className="hidden items-center gap-1 rounded-md border border-sky-700/70 bg-sky-950/50 px-2 py-1 text-sky-200 transition hover:border-sky-400 hover:bg-sky-900/60 lg:flex"
              title={tr('将当前本地工程直接发布或更新到 Steam 创意工坊')}
            >
              <UploadCloud className="h-3.5 w-3.5 text-sky-300" />
              <span className="hidden xl:inline">{tr('发布工坊')}</span>
            </button>
          )}
        </div>

        {/* Center Zone: Iconic Unity Centered Play Transport Control */}
        <div className="flex items-center justify-center">
          <div className="flex items-center overflow-hidden rounded-lg border border-stone-700/90 bg-stone-950/90 p-0.5 shadow-inner">
            <button
              type="button"
              data-testid="editor-play-btn"
              onClick={handlePlayInEditor}
              title={tr('从当前场景「{activeSceneName}」进入实时试玩', { activeSceneName })}
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-emerald-500/90 px-3.5 py-1 text-xs font-bold text-stone-950 shadow-sm transition hover:bg-emerald-400"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>{tr('试玩')}</span>
            </button>
            {activeSceneName && (
              <span
                className="hidden max-w-[140px] truncate px-2 text-[10px] text-stone-400 md:inline"
                title={tr('当前调试场景：{activeSceneName}', { activeSceneName })}
              >
                {activeSceneName}
              </span>
            )}
          </div>
        </div>

        {/* Right Zone: Validation Status + Unity Layout Preset Dropdown */}
        <div className="flex min-w-0 items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('meta')}
            title={
              validation.valid
                ? tr('MOD Schema 校验通过（点击查看工程设置与诊断详情）')
                : tr('存在 {errorsCount} 处 Schema 错误（点击查看详情）', { errorsCount: validation.errors.length })
            }
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 transition ${
              validation.valid
                ? 'border-emerald-700/50 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-900/40'
                : 'border-rose-700/70 bg-rose-950/60 text-rose-200 hover:bg-rose-900/60'
            }`}
          >
            {validation.valid ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" />
            )}
            <span className="hidden lg:inline">
              {validation.valid ? tr('Schema 通过') : tr('{errorsCount} 处错误', { errorsCount: validation.errors.length })}
            </span>
          </button>

          <button
            type="button"
            data-testid="toolbar-ai-assistant-btn"
            onClick={toggleAiAssistant}
            title={tr('打开 / 关闭 AI 助手（填入自己的 API Key，在编辑器里对话完成任务）')}
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 transition ${
              aiAssistantOpen
                ? 'border-amber-500/80 bg-amber-500/25 text-amber-100'
                : 'border-stone-700/90 bg-stone-900/90 text-stone-200 hover:border-amber-500/70 hover:text-amber-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            <span className="hidden lg:inline">{tr('AI 助手')}</span>
          </button>

          {/* Unity Top-Right Layout Switcher Dropdown */}
          <div className="relative shrink-0">
            <button
              type="button"
              data-testid="toolbar-layout-btn"
              onPointerDown={(e) => {
                e.stopPropagation();
                setLayoutMenuOpen((v) => !v);
              }}
              title={tr('切换或重置工作区窗口布局')}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-stone-700/90 bg-stone-900/90 px-2 py-1 text-stone-200 transition hover:border-amber-500/70 hover:text-amber-200"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-amber-400/90" />
              <span className="hidden lg:inline">{activePresetLabel}</span>
              <ChevronDown className="h-3 w-3 text-stone-400" />
            </button>

            {layoutMenuOpen && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full right-0 z-50 mt-1 w-60 rounded-lg border border-stone-700 bg-stone-900/98 py-1 text-[11px] text-stone-200 shadow-2xl backdrop-blur"
              >
                <div className="px-3 py-1 text-[10px] font-semibold text-stone-500">
                  {tr('场景工作区布局 (Layouts)')}
                </div>
                {SCENE_LAYOUT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setSceneLayoutPreset(preset.id, preset.build());
                      setLayoutMenuOpen(false);
                      editorLog(tr('工作区布局已切换为「{label}」', { label: preset.label }), {
                        level: 'info',
                        source: 'Editor',
                      });
                    }}
                    className={`flex w-full items-start gap-2 px-3 py-1.5 text-left transition ${
                      sceneLayoutPreset === preset.id
                        ? 'bg-amber-500/15 text-amber-200'
                        : 'hover:bg-stone-800'
                    }`}
                  >
                    <span className="mt-0.5 flex h-3 w-3 shrink-0 items-center justify-center">
                      {sceneLayoutPreset === preset.id && (
                        <Check className="h-3 w-3 text-amber-400" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{tr(preset.label)}</span>
                      <span className="block text-[10px] text-stone-400">
                        {tr(preset.description)}
                      </span>
                    </span>
                  </button>
                ))}
                <div className="my-1 border-t border-stone-800" />
                <button
                  type="button"
                  onClick={() => {
                    resetWorkspaceLayout(activeTab);
                    setLayoutMenuOpen(false);
                    pushToast(tr('已恢复当前页签默认窗口布局'), 'info');
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1 text-left text-stone-300 hover:bg-stone-800 hover:text-amber-200"
                >
                  <RotateCcw className="h-3 w-3 text-stone-400" /> {tr('重置当前工作区布局')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetAllLayouts();
                    setLayoutMenuOpen(false);
                    pushToast(tr('已恢复全部工作区默认窗口布局'), 'info');
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1 text-left text-stone-400 hover:bg-stone-800 hover:text-stone-100"
                >
                  <RotateCcw className="h-3 w-3 text-stone-500" /> {tr('重置全部工作区布局')}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Editor Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Navigation Rail */}
        <nav className="flex w-20 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-stone-800 bg-stone-900/80 py-2.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = t.id === 'data' ? isDataConfigTab(activeTab) : activeTab === t.id;
            return (
              <button
                key={t.id}
                data-testid={`editor-rail-${t.id}`}
                onClick={() => setActiveTab(t.id)}
                className={`flex w-16 flex-col items-center gap-1 rounded-xl py-2 text-[11px] transition ${
                  active
                    ? 'bg-amber-500 text-stone-950 font-bold'
                    : 'text-stone-400 hover:bg-stone-800 hover:text-stone-100'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tr(t.label)}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Panel */}
        <main className="flex-1 overflow-hidden">
          {activeTab === 'scene' && (
            <SceneEditorPanel
              onInitialSceneLoading={(sceneName) =>
                bootCallbacksRef.current.onBootStage?.(
                  'scene',
                  sceneName ? tr('正在载入场景「{sceneName}」与资产…', { sceneName }) : tr('正在载入场景与工程资产…')
                )
              }
              onInitialSceneReady={() => {
                if (!bootReportedRef.current) {
                  bootReportedRef.current = true;
                  bootCallbacksRef.current.onBootReady?.();
                }
              }}
            />
          )}
          {activeTab === 'battlefield' && <BattlefieldEditorPanel />}
          {activeTab === 'assets' && (
            <div className="h-full overflow-y-auto p-5">
              <div className="mx-auto max-w-[1600px]">
                <ModAssetsOverviewPanel />
              </div>
            </div>
          )}
          {activeTab === 'events' && <ScriptEditor />}
          {isDataConfigTab(activeTab) && <DataConfigHubPanel />}
          {activeTab === 'meta' && <ProjectSettingsPanel />}
        </main>

        {aiAssistantOpen && <AiAssistantPanel />}
      </div>

      {projectModalMode !== 'closed' && (
        <LocalProjectModal
          mode={projectModalMode}
          onClose={() => setProjectModalMode('closed')}
        />
      )}

      {previewCloneOpen && (
        <LocalProjectModal
          mode="clone"
          cloneSource={{
            mod,
            sourceId: activeModOrigin?.sourceId,
            sourceKind: activeModOrigin?.sourceKind,
            sourceName: activeModOrigin?.sourceName || tr('只读数据源'),
          }}
          onClose={() => setPreviewCloneOpen(false)}
        />
      )}

      {deleteProjectOpen && activeProject && (
        <DeleteLocalConfirmModal
          title={tr('删除当前本地 MOD 工程')}
          targetName={mod.meta.name}
          targetKindLabel={
            activeProject.backend === 'disk-path'
              ? tr('本地磁盘工程')
              : activeProject.backend === 'fs-handle'
                ? tr('本地授权目录工程')
                : tr('浏览器本地工程')
          }
          localPath={
            activeProject.backend === 'disk-path'
              ? activeProject.projectPath
              : activeProject.backend === 'fs-handle'
                ? activeProject.relativePath
                  ? `${activeProject.dirName}/${activeProject.relativePath}`
                  : tr('{dirName}（本地授权目录）', { dirName: activeProject.dirName })
                : undefined
          }
          supportsDeleteLocalFiles={activeProject.backend !== 'browser-idb'}
          nonDiskNotice={tr('该工程仅保存在浏览器本地数据库（IndexedDB）中，删除后无法恢复。')}
          busy={deletingProject}
          onCancel={() => setDeleteProjectOpen(false)}
          onConfirm={({ deleteDiskFiles }) =>
            void handleConfirmDeleteCurrentProject(deleteDiskFiles)
          }
        />
      )}

      {shareOpen && (
        <ShareModDialog
          onClose={() => setShareOpen(false)}
          onOpenHandbook={(anchor) => setHandbook({ open: true, anchor })}
          onOpenDiagnostics={() => {
            setShareOpen(false);
            setActiveTab('meta');
          }}
        />
      )}

      {handbook.open && (
        <HandbookModal anchor={handbook.anchor} onClose={() => setHandbook({ open: false })} />
      )}

      {tablesModal.open && (
        <ProjectTablesBundleModal
          initialTab={tablesModal.initialTab}
          mod={mod}
          onClose={() => setTablesModal({ open: false })}
          onExportedToast={(msg) => {
            pushToast(msg, 'success');
            editorLog(msg, { level: 'info', source: 'Editor' });
          }}
          onApplyPlan={handleApplyProjectTablesPlan}
        />
      )}

      {steamPublishOpen && canPublishSteamWorkshop && (
        <SteamWorkshopPublishModal
          mod={mod}
          projectPath={activeProject?.backend === 'disk-path' ? activeProject.projectPath : undefined}
          ensureSavedProjectPath={ensureDiskProjectPathForPublish}
          onClose={() => setSteamPublishOpen(false)}
        />
      )}

      {exitConfirmOpen && (
        <div
          data-testid="editor-exit-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => {
            setExitConfirmOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="editor-exit-dialog-title"
            className="w-full max-w-md rounded-2xl border border-stone-700 bg-stone-900 p-5 text-stone-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                    dirty
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                      : 'border-stone-700 bg-stone-800 text-stone-200'
                  }`}
                >
                  {dirty ? (
                    <AlertTriangle className="h-4.5 w-4.5" />
                  ) : (
                    <LogOut className="h-4.5 w-4.5" />
                  )}
                </div>
                <div>
                  <h3 id="editor-exit-dialog-title" className="text-sm font-bold text-stone-100">
                    {tr('确认退出 侠启Studio？')}
                  </h3>
                  <p className="mt-0.5 text-xs text-stone-400">
                    {tr('退出后将返回《群侠传，启动！》首页')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExitConfirmOpen(false)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {dirty ? (
              <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-950/35 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
                {tr('当前工程「')}<span className="font-semibold text-amber-100">{mod.meta.name}</span>
                {tr('」存在')}<span className="font-bold text-amber-300">{tr('未保存的修改')}</span>
                {tr('，直接退出将丢失本次未保存内容。建议先保存工程再退出。')}
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-stone-800 bg-stone-950/70 px-3.5 py-2.5 text-xs leading-relaxed text-stone-300">
                {tr('当前工程「')}<span className="font-semibold text-stone-100">{mod.meta.name}</span>
                {tr('」所有修改均已保存，确认要退出 侠启Studio 吗？')}
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2 text-xs">
              <button
                type="button"
                data-testid="editor-exit-cancel-btn"
                onClick={() => setExitConfirmOpen(false)}
                className="rounded-lg border border-stone-700 bg-stone-950 px-3.5 py-2 text-stone-300 hover:bg-stone-800 hover:text-stone-100"
              >
                {tr('取消')}
              </button>
              {dirty ? (
                <>
                  <button
                    type="button"
                    data-testid="editor-exit-discard-btn"
                    onClick={performExit}
                    className="rounded-lg border border-rose-700/60 bg-rose-950/50 px-3.5 py-2 font-medium text-rose-200 hover:bg-rose-900/60"
                  >
                    {tr('不保存直接退出')}
                  </button>
                  <button
                    type="button"
                    data-testid="editor-exit-save-btn"
                    disabled={saving}
                    onClick={() => void handleSaveAndExit()}
                    className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? tr('正在保存…') : tr('保存并退出')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-testid="editor-exit-confirm-btn"
                  onClick={performExit}
                  className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 font-bold text-stone-950 hover:bg-amber-400"
                >
                  <LogOut className="h-3.5 w-3.5" /> {tr('确认退出')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {pendingUnlock && (
        <ProtectedModPasswordDialog
          modName={pendingUnlock.envelope.meta.name}
          error={pendingUnlock.error}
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

export default EditorShell;
