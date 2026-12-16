import React from 'react';
import {
  AlertTriangle,
  Backpack,
  CheckCircle2,
  Download,
  GitBranch,
  Home,
  Map,
  Play,
  Redo2,
  Save,
  Settings,
  Store,
  Swords,
  Undo2,
  Upload,
  Users,
  Wand2,
} from 'lucide-react';
import { validateMod } from '../../core/mod/validateMod';
import type { ModPackage } from '../../core/schema/modSchema';
import { downloadJsonFile } from '../../platform/storage';
import { useEditorStore, type EditorTab } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import {
  BattlesAndShopsEditor,
  CharactersEditor,
  ItemsEditor,
  SkillsEditor,
} from './DataEditorsPanel';
import { EventGraphEditor } from './EventGraphEditor';
import { SceneEditorPanel } from './SceneEditorPanel';

const TABS: Array<{ id: EditorTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'scene', label: '3D 场景', icon: Map },
  { id: 'events', label: '剧情节点', icon: GitBranch },
  { id: 'characters', label: '角色库', icon: Users },
  { id: 'skills', label: '武学库', icon: Wand2 },
  { id: 'items', label: '道具秘籍', icon: Backpack },
  { id: 'battles', label: '战棋战斗', icon: Swords },
  { id: 'shops', label: '商店货架', icon: Store },
  { id: 'meta', label: '工程/校验', icon: Settings },
];

export const EditorShell: React.FC = () => {
  const {
    mod,
    dirty,
    history,
    future,
    validation,
    activeTab,
    selectedSceneId,
    setActiveTab,
    undo,
    redo,
    markSaved,
    loadModIntoEditor,
  } = useEditorStore();

  const { saveCustomMod, setActiveMod, startNewGame, exitToTitle, exitToStore, pushToast } =
    useGameStore();

  const handleSave = async () => {
    await saveCustomMod(mod);
    markSaved();
    pushToast(`已保存 MOD【${mod.meta.name}】`, 'success');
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
      loadModIntoEditor(parsed);
      pushToast(`已载入 MOD【${parsed.meta.name}】进行编辑`, 'success');
    } catch {
      pushToast('JSON 解析失败', 'warn');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="flex h-full w-full flex-col bg-stone-950 text-stone-100">
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 bg-stone-900 px-4 py-2.5">
        <div className="flex items-center gap-3">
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
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-amber-200">
              JYX3 MOD 编辑器 · {mod.meta.name}
              {dirty && <span className="text-[11px] text-amber-400">● 未保存</span>}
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
            {validation.valid ? 'Schema 校验通过' : `${validation.errors.length} 处错误`}
          </button>

          <button
            disabled={history.length === 0}
            onClick={undo}
            className="rounded-lg border border-stone-700 bg-stone-950 p-1.5 text-stone-300 disabled:opacity-35"
            title="撤销"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            disabled={future.length === 0}
            onClick={redo}
            className="rounded-lg border border-stone-700 bg-stone-950 p-1.5 text-stone-300 disabled:opacity-35"
            title="重做"
          >
            <Redo2 className="h-4 w-4" />
          </button>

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
            onClick={() => void handleSave()}
            className="flex items-center gap-1 rounded-lg border border-amber-500/60 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-200 hover:bg-amber-500/25"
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
        <nav className="flex w-20 shrink-0 flex-col items-center gap-1.5 border-r border-stone-800 bg-stone-900/80 py-3">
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
          {activeTab === 'events' && <EventGraphEditor />}
          {activeTab === 'characters' && <CharactersEditor />}
          {activeTab === 'skills' && <SkillsEditor />}
          {activeTab === 'items' && <ItemsEditor />}
          {(activeTab === 'battles' || activeTab === 'shops' || activeTab === 'meta') && (
            <BattlesAndShopsEditor kind={activeTab} />
          )}
        </main>
      </div>
    </div>
  );
};
