import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  FolderOpen,
  HardDrive,
  Layers,
  Loader2,
  Save,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { canEditStoreMod } from '../../core/store/modSourceSchema';
import {
  readModPackageFromLocalEntry,
  saveLocalModProject,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { collectEnabledStoreMods, useModStore } from '../../store/modStore';
import { LocalProjectModal } from '../store/LocalProjectModal';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import {
  setEditorMaterialLibrarySource,
  setEditorModelProfileSource,
} from '../../assets/modelProfiles';
import { ModAssetsOverviewPanel } from './ModAssetsOverviewPanel';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

export const GlobalAssetCenterView: React.FC = () => {
  useLocale();
  const {
    mod,
    activeProject,
    dirty,
    loadProjectIntoEditor,
    markSaved,
    setActiveTab,
  } = useEditorStore();
  const {
    customMods,
    saves,
    audioMuted,
    toggleAudio,
    saveCustomMod,
    setActiveMod,
    setAppMode,
    pushToast,
  } = useGameStore();
  const { sources, prefs, syncLocalWorkspace } = useModStore();

  const [loadingProject, setLoadingProject] = useState(false);
  const [saving, setSaving] = useState(false);
  const [projectModalMode, setProjectModalMode] = useState<'closed' | 'open' | 'create'>('closed');
  const autoLoadedRef = useRef(false);

  useEffect(() => {
    void syncLocalWorkspace(customMods);
  }, [syncLocalWorkspace, customMods]);

  useEffect(() => {
    setActiveModAssetContext(activeProject, mod.meta.id);
  }, [activeProject, mod.meta.id]);

  // Register live model-profile and shared material-library sources so Asset Center
  // 3D previews immediately reflect material edits (#1578).
  useEffect(() => {
    setEditorModelProfileSource(() => useEditorStore.getState().mod?.modelProfiles);
    setEditorMaterialLibrarySource(() => useEditorStore.getState().mod?.materials);
    return () => {
      setEditorModelProfileSource(() => undefined);
      setEditorMaterialLibrarySource(() => undefined);
    };
  }, []);

  const saveCountsByModId = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const sv of saves) {
      counts[sv.modId] = (counts[sv.modId] ?? 0) + 1;
    }
    return counts;
  }, [saves]);

  const localProjects = useMemo(() => {
    const all = collectEnabledStoreMods(sources, prefs, saveCountsByModId);
    return all.filter((item) => canEditStoreMod(item));
  }, [sources, prefs, saveCountsByModId]);

  const handleSelectProjectKey = async (itemKey: string) => {
    const item = localProjects.find((p) => p.key === itemKey);
    if (!item) return;
    setLoadingProject(true);
    try {
      const loaded = await readModPackageFromLocalEntry(item.entry);
      setActiveModAssetContext(loaded.binding, loaded.mod.meta.id);
      loadProjectIntoEditor(loaded.mod, loaded.binding);
      setActiveMod(loaded.mod, {
        sourceKind: item.sourceKind,
        sourceId: item.sourceId,
        sourceName: item.sourceName,
        writable: true,
        binding: loaded.binding,
      });
    } catch (err) {
      pushToast(t('加载本地工程失败: {message}', { message: (err as Error).message }), 'warn');
    } finally {
      setLoadingProject(false);
    }
  };

  // Auto-load the first local MOD project when opening Asset Center from Home without an active project
  useEffect(() => {
    if (autoLoadedRef.current || activeProject || localProjects.length === 0) return;
    autoLoadedRef.current = true;
    void handleSelectProjectKey(localProjects[0].key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject, localProjects]);

  const selectedLocalKey = useMemo(() => {
    if (!activeProject) return '';
    const activeDiskPath =
      activeProject.backend === 'disk-path' ? activeProject.projectPath : undefined;
    const match = localProjects.find(
      (p) =>
        (activeDiskPath && p.entry.projectPath === activeDiskPath) ||
        p.entry.id === activeProject.modId
    );
    return match?.key ?? '';
  }, [activeProject, localProjects]);

  const handleSave = async () => {
    if (!activeProject) {
      setProjectModalMode('create');
      return;
    }
    setSaving(true);
    try {
      const res = await saveLocalModProject(activeProject, mod);
      if (!res.ok) {
        pushToast(res.error || t('保存工程失败'), 'warn');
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
      pushToast(t('已保存本地工程【{name}】的资产变更', { name: mod.meta.name }), 'success');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#0c0d12] text-stone-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 bg-[#0c0d12]/95 px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAppMode('store')}
            className="flex shrink-0 items-center gap-1.5 rounded-xl border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-stone-200 hover:border-amber-500"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> {t('返回 MOD 商城')}
          </button>

          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-sky-500/40 bg-sky-500/15 text-sky-300">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-sm font-bold whitespace-nowrap text-amber-200">
                <span>{t('全量资产中心')}</span>
                {dirty && <span className="text-[11px] text-amber-400">{t('● 未保存')}</span>}
              </div>
              <div className="hidden text-[10px] text-stone-400 lg:block">
                {t('一站式预览与管理全部内置资产及本地导入资产（3D 角色 / 3D 场景模型 / 战斗特效 / 立绘 / 图标 / 音频）')}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {/* Active Local MOD Project Selector */}
          <div className="flex items-center gap-1.5 rounded-xl border border-stone-700 bg-stone-900 px-2 py-1">
            <HardDrive className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span className="text-[11px] whitespace-nowrap text-stone-400">{t('本地资产工程:')}</span>
            {loadingProject ? (
              <span className="flex items-center gap-1 text-[11px] whitespace-nowrap text-amber-300">
                <Loader2 className="h-3 w-3 animate-spin" /> {t('载入中...')}
              </span>
            ) : localProjects.length > 0 ? (
              <select
                aria-label={t('切换本地资产工程')}
                value={selectedLocalKey}
                onChange={(e) => void handleSelectProjectKey(e.target.value)}
                className="max-w-[160px] bg-transparent text-xs font-medium text-stone-100 focus:outline-none xl:max-w-[220px]"
              >
                {!selectedLocalKey && (
                  <option value="" className="bg-stone-900">
                    {activeProject ? mod.meta.name : t('（仅预览内置资产）')}
                  </option>
                )}
                {localProjects.map((p) => (
                  <option key={p.key} value={p.key} className="bg-stone-900">
                    {p.entry.name} ({p.entry.projectPath ? t('本地目录') : t('浏览器')})
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-[11px] text-stone-300">
                {activeProject ? mod.meta.name : t('暂未创建本地工程（仍可浏览内置资产）')}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setProjectModalMode('open')}
            className="flex shrink-0 items-center gap-1 rounded-xl border border-stone-700 bg-stone-900 px-2.5 py-1.5 whitespace-nowrap text-stone-200 hover:border-amber-500"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" /> {t('工程管理')}
          </button>

          {activeProject && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="flex shrink-0 items-center gap-1 rounded-xl border border-amber-500/60 bg-amber-500/15 px-2.5 py-1.5 font-semibold whitespace-nowrap text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> {t('保存工程')}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (activeProject) {
                setActiveTab('assets');
                setAppMode('editor');
              } else {
                setProjectModalMode('open');
              }
            }}
            className="flex shrink-0 items-center gap-1 rounded-xl bg-amber-500 px-2.5 py-1.5 font-bold whitespace-nowrap text-stone-950 hover:bg-amber-400"
          >
            <Wrench className="h-3.5 w-3.5" /> {t('打开 侠启Studio')}
          </button>

          <LanguageSwitcher variant="studio" compact />

          <button
            type="button"
            onClick={toggleAudio}
            aria-label={audioMuted ? t('取消静音') : t('静音')}
            className="rounded-xl border border-stone-800 bg-stone-900 p-1.5 text-stone-300 hover:border-stone-600"
          >
            {audioMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Full-Screen Asset Center Body */}
      <main className="flex-1 overflow-y-auto px-4 py-5 md:px-6">
        <div className="mx-auto max-w-[1600px]">
          <ModAssetsOverviewPanel />
        </div>
      </main>

      {projectModalMode !== 'closed' && (
        <LocalProjectModal
          mode={projectModalMode}
          onClose={() => setProjectModalMode('closed')}
        />
      )}
    </div>
  );
};
