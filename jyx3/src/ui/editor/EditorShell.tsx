import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Backpack,
  CheckCircle2,
  Download,
  FolderOpen,
  GitBranch,
  HardDrive,
  Home,
  Layers,
  Map,
  Play,
  Redo2,
  RefreshCw,
  Save,
  Settings,
  Sparkles,
  Store,
  Swords,
  Undo2,
  Upload,
  Users,
  Wand2,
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
import { useEditorStore, type EditorTab } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useModStore } from '../../store/modStore';
import { LocalProjectModal } from '../store/LocalProjectModal';
import { AiAssistantPanel } from './AiAssistantPanel';
import {
  BattlesAndShopsEditor,
  CharactersEditor,
  ItemsEditor,
  SkillsEditor,
} from './DataEditorsPanel';
import { EventGraphEditor } from './EventGraphEditor';
import { ModAssetsOverviewPanel } from './ModAssetsOverviewPanel';
import { SceneEditorPanel } from './SceneEditorPanel';

const TABS: Array<{ id: EditorTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'scene', label: '3D 场景', icon: Map },
  { id: 'assets', label: '资产中心', icon: Layers },
  { id: 'events', label: '剧情节点', icon: GitBranch },
  { id: 'characters', label: '角色库', icon: Users },
  { id: 'skills', label: '武学库', icon: Wand2 },
  { id: 'items', label: '道具秘籍', icon: Backpack },
  { id: 'battles', label: '战棋战斗', icon: Swords },
  { id: 'shops', label: '商店货架', icon: Store },
  { id: 'ai', label: 'AI 协作', icon: Sparkles },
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

  const { customMods, saveCustomMod, setActiveMod, startNewGame, exitToTitle, exitToStore, pushToast } =
    useGameStore();

  const [projectModalMode, setProjectModalMode] = useState<'closed' | 'open' | 'create'>('closed');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setActiveModAssetContext(activeProject, mod.meta.id);
  }, [activeProject, mod.meta.id]);

  const handleSave = async () => {
    setSaving(true);
    try {
      if (activeProject) {
        const res = await saveLocalModProject(activeProject, mod);
        if (!res.ok) {
          pushToast(res.error || '保存失败', 'warn');
          return;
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
        return;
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
          return;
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
    } finally {
      setSaving(false);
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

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
            onClick={exitToStore}
            className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200 hover:bg-amber-500/20"
          >
            MOD 商城
          </button>
          <button
            onClick={exitToTitle}
            className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-300 hover:border-amber-500"
          >
            <Home className="h-3.5 w-3.5" /> 主菜单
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
            disabled={history.length === 0}
            onClick={undo}
            className="rounded-lg border border-stone-700 bg-stone-950 p-1.5 text-stone-300 disabled:opacity-35"
            title="撤销 (Ctrl+Z)"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            disabled={future.length === 0}
            onClick={redo}
            className="rounded-lg border border-stone-700 bg-stone-950 p-1.5 text-stone-300 disabled:opacity-35"
            title="重做 (Ctrl+Y)"
          >
            <Redo2 className="h-4 w-4" />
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
          {activeTab === 'assets' && (
            <div className="h-full overflow-y-auto p-5">
              <div className="mx-auto max-w-[1600px]">
                <ModAssetsOverviewPanel />
              </div>
            </div>
          )}
          {activeTab === 'events' && <EventGraphEditor />}
          {activeTab === 'characters' && <CharactersEditor />}
          {activeTab === 'skills' && <SkillsEditor />}
          {activeTab === 'items' && <ItemsEditor />}
          {activeTab === 'ai' && <AiAssistantPanel />}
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
    </div>
  );
};
