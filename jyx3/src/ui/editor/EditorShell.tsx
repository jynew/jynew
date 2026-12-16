import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Backpack,
  CheckCircle2,
  Download,
  FileCode2,
  FolderOpen,
  Grid3X3,
  HardDrive,
  Layers,
  LayoutGrid,
  LogOut,
  Map,
  Play,
  Redo2,
  RefreshCw,
  Save,
  Settings,
  Store,
  Swords,
  Undo2,
  Upload,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { validateMod } from '../../core/mod/validateMod';
import type { ModPackage } from '../../core/schema/modSchema';
import {
  createLocalModProject,
  detectLocalWorkspaceCapabilities,
  migrateStagedAssetsToBinding,
  reloadLocalModProject,
  saveLocalModProject,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { downloadJsonFile } from '../../platform/storage';
import { useDockLayoutStore } from '../../store/dockLayoutStore';
import { useEditorStore, type EditorTab } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useModStore } from '../../store/modStore';
import { LocalProjectModal } from '../store/LocalProjectModal';
import { BattlefieldEditorPanel } from './BattlefieldEditorPanel';
import {
  BattlesAndShopsEditor,
  CharactersEditor,
  ItemsEditor,
  SkillsEditor,
} from './DataEditorsPanel';
import { LuaScriptEditor } from './LuaScriptEditor';
import { ModAssetsOverviewPanel } from './ModAssetsOverviewPanel';
import { SceneEditorPanel } from './SceneEditorPanel';

const TABS: Array<{ id: EditorTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'scene', label: '3D 场景', icon: Map },
  { id: 'battlefield', label: '战场编辑', icon: Grid3X3 },
  { id: 'assets', label: '资产中心', icon: Layers },
  { id: 'events', label: '脚本', icon: FileCode2 },
  { id: 'characters', label: '角色库', icon: Users },
  { id: 'skills', label: '武学库', icon: Wand2 },
  { id: 'items', label: '道具秘籍', icon: Backpack },
  { id: 'battles', label: '战斗配置', icon: Swords },
  { id: 'shops', label: '商店货架', icon: Store },
  { id: 'meta', label: '工程设置', icon: Settings },
];

export const EditorShell: React.FC = () => {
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
    undo,
    redo,
    markSaved,
    markReloaded,
    loadProjectIntoEditor,
  } = useEditorStore();

  const { customMods, saveCustomMod, setActiveMod, startNewGame, exitToStore, pushToast } =
    useGameStore();
  const resetWorkspaceLayout = useDockLayoutStore((s) => s.resetWorkspaceLayout);
  const resetAllLayouts = useDockLayoutStore((s) => s.resetAllLayouts);
  const storedDockLayouts = useDockLayoutStore((s) => s.layouts);

  const [projectModalMode, setProjectModalMode] = useState<'closed' | 'open' | 'create'>('closed');
  const [saving, setSaving] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);

  useEffect(() => {
    setActiveModAssetContext(activeProject, mod.meta.id);
  }, [activeProject, mod.meta.id]);

  useEffect(() => {
    if (!exitConfirmOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        setExitConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [exitConfirmOpen, saving]);

  const handleSave = async (): Promise<boolean> => {
    setSaving(true);
    try {
      if (activeProject) {
        const res = await saveLocalModProject(activeProject, mod);
        if (!res.ok) {
          pushToast(res.error || '保存失败', 'warn');
          return false;
        }
        if (activeProject.backend === 'browser-idb') {
          await saveCustomMod(mod);
        } else {
          useModStore.getState().invalidateModCache(mod.meta.id);
          await useModStore.getState().syncLocalWorkspace(customMods);
        }
        setActiveMod(mod);
        markSaved();
        pushToast(`已保存本地工程【${mod.meta.name}】`, 'success');
        return true;
      }

      const caps = await detectLocalWorkspaceCapabilities();
      if (caps.hasDiskBridge) {
        const created = await createLocalModProject(mod, {
          target: 'workspace-disk',
          parentDir: caps.defaultWorkspaceDir,
          folderName: mod.meta.id,
        });
        if (created.ok && created.binding) {
          await migrateStagedAssetsToBinding(mod.meta.id, created.binding);
          setActiveModAssetContext(created.binding, mod.meta.id);
          setActiveProjectBinding(created.binding);
          useModStore.getState().invalidateModCache(mod.meta.id);
          await useModStore.getState().syncLocalWorkspace(customMods);
          setActiveMod(mod);
          markSaved();
          pushToast(`已保存为 AI 友好本地工程【${mod.meta.name}】`, 'success');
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
      pushToast(`已保存 MOD【${mod.meta.name}】`, 'success');
      return true;
    } catch (err) {
      pushToast(`保存失败: ${(err as Error).message || String(err)}`, 'warn');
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
      pushToast(res.error || '重载失败', 'warn');
      return;
    }
    applyModReplacement(res.mod, true);
    markReloaded();
    useModStore.getState().invalidateModCache(res.mod.meta.id);
    pushToast(
      res.error ? res.error : `已从磁盘重载【${res.mod.meta.name}】`,
      res.error ? 'warn' : 'success'
    );
  };

  const handlePlayInEditor = () => {
    setActiveMod(mod);
    startNewGame(undefined, true, selectedSceneId || mod.startSceneId);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as ModPackage;
      const report = validateMod(parsed);
      if (!report.valid) {
        pushToast(`导入失败：${report.errors[0]?.message ?? '格式错误'}`, 'warn');
        return;
      }
      loadProjectIntoEditor(parsed, null);
      pushToast(`已载入 MOD【${parsed.meta.name}】进行编辑`, 'success');
    } catch {
      pushToast('JSON 解析失败', 'warn');
    } finally {
      e.target.value = '';
    }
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
          pushToast('已撤销上一步修改 (Ctrl+Z)', 'info');
        }
      } else {
        if (useEditorStore.getState().redo()) {
          pushToast('已重做修改 (Ctrl+Y)', 'info');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pushToast]);

  const projectBadgeText =
    activeProject?.backend === 'disk-path'
      ? `本地目录: ${activeProject.projectPath}`
      : activeProject?.backend === 'fs-handle'
        ? `授权目录: ${activeProject.dirName}`
        : activeProject?.backend === 'browser-idb'
          ? '本地工程库'
          : '未绑定工程目录';

  return (
    <div className="flex h-full w-full flex-col bg-stone-950 text-stone-100">
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 bg-stone-900 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid="editor-exit-btn"
            onClick={() => setExitConfirmOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-200 hover:border-amber-500 hover:text-amber-200"
          >
            <LogOut className="h-3.5 w-3.5" /> 退出
          </button>
          <button
            onClick={() => setProjectModalMode('open')}
            className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-200 hover:border-amber-500"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" /> 工程管理
          </button>
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-amber-200">
              <span>{mod.meta.name}</span>
              {dirty && <span className="text-[11px] text-amber-400">● 未保存</span>}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-stone-400">
              <HardDrive className="h-2.5 w-2.5" />
              <span className="max-w-[260px] truncate">{projectBadgeText}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            onClick={() => setActiveTab('meta')}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 ${
              validation.valid
                ? 'border-emerald-700/50 bg-emerald-950/50 text-emerald-300'
                : 'border-red-700/60 bg-red-950/60 text-red-300'
            }`}
          >
            {validation.valid ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" />
            )}
            {validation.valid ? 'Schema 通过' : `${validation.errors.length} 处错误`}
          </button>

          <button
            type="button"
            disabled={history.length === 0}
            onClick={() => {
              if (undo()) pushToast('已撤销上一步修改', 'info');
            }}
            data-testid="editor-undo-btn"
            className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-stone-300 hover:border-amber-500 hover:text-amber-200 disabled:opacity-35"
            title={`撤销 (Ctrl+Z)${history.length > 0 ? ` · 可撤销 ${history.length} 步` : ''}`}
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
              if (redo()) pushToast('已重做修改', 'info');
            }}
            data-testid="editor-redo-btn"
            className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-stone-300 hover:border-amber-500 hover:text-amber-200 disabled:opacity-35"
            title={`重做 (Ctrl+Y / Ctrl+Shift+Z)${future.length > 0 ? ` · 可重做 ${future.length} 步` : ''}`}
          >
            <Redo2 className="h-3.5 w-3.5" />
            {future.length > 0 && (
              <span className="font-mono text-[10px] text-sky-300 tabular-nums">
                {future.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              if (e.shiftKey || !(activeTab in storedDockLayouts)) {
                resetAllLayouts();
                pushToast('已恢复全部工作区默认窗口布局', 'info');
              } else {
                resetWorkspaceLayout(activeTab);
                pushToast('已恢复当前页签默认窗口布局（按住 Shift 点击可重置全部）', 'info');
              }
            }}
            className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-stone-300 hover:border-amber-500 hover:text-amber-200"
            title="恢复当前页签默认窗口布局（按住 Shift 点击重置全部工作区布局）"
          >
            <LayoutGrid className="h-3.5 w-3.5" /> 重置布局
          </button>

          {(activeProject?.backend === 'disk-path' ||
            activeProject?.backend === 'fs-handle') && (
            <button
              onClick={() => void handleReloadFromDisk()}
              className="flex items-center gap-1 rounded-lg border border-emerald-700/60 bg-emerald-950/50 px-2.5 py-1.5 text-emerald-200 hover:bg-emerald-900/50"
              title="读取外部 AI Agent 或编辑器在磁盘上的最新修改"
            >
              <RefreshCw className="h-3.5 w-3.5" /> 从磁盘重载
            </button>
          )}

          <label className="flex cursor-pointer items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-stone-200 hover:border-sky-500">
            <Upload className="h-3.5 w-3.5" /> 导入
            <input type="file" accept=".json" onChange={handleImport} className="hidden" />
          </label>
          <button
            onClick={() => downloadJsonFile(`${mod.meta.id}.jyx3mod.json`, mod)}
            className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-stone-200 hover:border-amber-500"
          >
            <Download className="h-3.5 w-3.5" /> 导出 JSON
          </button>
          <button
            disabled={saving}
            onClick={() => void handleSave()}
            className="flex items-center gap-1 rounded-lg border border-amber-500/60 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> 保存工程
          </button>
          <button
            onClick={handlePlayInEditor}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 font-bold text-stone-950 shadow hover:bg-emerald-400"
          >
            <Play className="h-3.5 w-3.5 fill-current" /> 实时试玩
          </button>
        </div>
      </header>

      {/* Main Editor Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Navigation Rail */}
        <nav className="flex w-20 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-stone-800 bg-stone-900/80 py-2.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`flex w-16 flex-col items-center gap-1 rounded-xl py-2 text-[11px] transition ${
                  active
                    ? 'bg-amber-500 text-stone-950 font-bold'
                    : 'text-stone-400 hover:bg-stone-800 hover:text-stone-100'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Panel */}
        <main className="flex-1 overflow-hidden">
          {activeTab === 'scene' && <SceneEditorPanel />}
          {activeTab === 'battlefield' && <BattlefieldEditorPanel />}
          {activeTab === 'assets' && (
            <div className="h-full overflow-y-auto p-5">
              <div className="mx-auto max-w-[1600px]">
                <ModAssetsOverviewPanel />
              </div>
            </div>
          )}
          {activeTab === 'events' && <LuaScriptEditor />}
          {activeTab === 'characters' && <CharactersEditor />}
          {activeTab === 'skills' && <SkillsEditor />}
          {activeTab === 'items' && <ItemsEditor />}
          {(activeTab === 'battles' || activeTab === 'shops' || activeTab === 'meta') && (
            <BattlesAndShopsEditor kind={activeTab} />
          )}
        </main>
      </div>

      {projectModalMode !== 'closed' && (
        <LocalProjectModal
          mode={projectModalMode}
          onClose={() => setProjectModalMode('closed')}
        />
      )}

      {exitConfirmOpen && (
        <div
          data-testid="editor-exit-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!saving) setExitConfirmOpen(false);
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
                    确认退出 MOD 编辑器？
                  </h3>
                  <p className="mt-0.5 text-xs text-stone-400">
                    退出后将返回 MOD 商城主页
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setExitConfirmOpen(false)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-200 disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {dirty ? (
              <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-950/35 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
                当前工程「<span className="font-semibold text-amber-100">{mod.meta.name}</span>
                」存在<span className="font-bold text-amber-300">未保存的修改</span>
                ，直接退出将丢失本次未保存内容。建议先保存工程再退出。
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-stone-800 bg-stone-950/70 px-3.5 py-2.5 text-xs leading-relaxed text-stone-300">
                当前工程「<span className="font-semibold text-stone-100">{mod.meta.name}</span>
                」所有修改均已保存，确认要退出编辑器吗？
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2 text-xs">
              <button
                type="button"
                data-testid="editor-exit-cancel-btn"
                disabled={saving}
                onClick={() => setExitConfirmOpen(false)}
                className="rounded-lg border border-stone-700 bg-stone-950 px-3.5 py-2 text-stone-300 hover:bg-stone-800 hover:text-stone-100 disabled:opacity-40"
              >
                取消
              </button>
              {dirty ? (
                <>
                  <button
                    type="button"
                    data-testid="editor-exit-discard-btn"
                    disabled={saving}
                    onClick={performExit}
                    className="rounded-lg border border-rose-700/60 bg-rose-950/50 px-3.5 py-2 font-medium text-rose-200 hover:bg-rose-900/60 disabled:opacity-40"
                  >
                    不保存直接退出
                  </button>
                  <button
                    type="button"
                    data-testid="editor-exit-save-btn"
                    disabled={saving}
                    onClick={() => void handleSaveAndExit()}
                    className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? '正在保存…' : '保存并退出'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-testid="editor-exit-confirm-btn"
                  onClick={performExit}
                  className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 font-bold text-stone-950 hover:bg-amber-400"
                >
                  <LogOut className="h-3.5 w-3.5" /> 确认退出
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
