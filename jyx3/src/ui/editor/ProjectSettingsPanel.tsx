import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Backpack,
  BookOpen,
  CheckCircle2,
  Compass,
  Download,
  FileCode2,
  FileText,
  FolderArchive,
  FolderSymlink,
  Grid3X3,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Map,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Swords,
  UploadCloud,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import {
  bumpSemver,
  PROJECT_SETTINGS_SECTIONS,
  searchProjectSettings,
  type ProjectSettingsSectionId,
} from '../../core/editor/projectSettingsSearch';
import { canOpenLocalProjectDirectory } from '../../platform/localWorkspace';
import { ENGINE_API_VERSION } from '../../core/runtime/engineOverrides';
import { isSteamWorkshopRuntimeAvailable } from '../../platform/steamWorkshop';
import { dispatchEditorCommand } from '../../store/editorCommandBus';
import { useEditorStore, type EditorTab } from '../../store/editorStore';
import { AssetsMappingSection } from './settings/AssetsMappingSection';
import {
  BannerVisualStudio,
  OverviewBannerHero,
  useModUiImage,
} from './settings/BannerVisualStudio';
import { DiagnosticsSection } from './settings/DiagnosticsSection';
import { GameplayRulesSection } from './settings/GameplayRulesSection';
import { ChipTagInput, FieldLabel, SettingsCard } from './settings/SettingsWidgets';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

type SettingsLayoutMode = 'section' | 'all';

const SETTINGS_UI_KEY = 'jyx3_project_settings_ui_v1';

interface SettingsUiPrefs {
  activeSection: ProjectSettingsSectionId;
  layoutMode: SettingsLayoutMode;
}

function loadUiPrefs(): SettingsUiPrefs {
  try {
    const raw = window.localStorage.getItem(SETTINGS_UI_KEY);
    if (!raw) return { activeSection: 'overview', layoutMode: 'section' };
    const parsed = JSON.parse(raw) as Partial<SettingsUiPrefs>;
    const validSection = PROJECT_SETTINGS_SECTIONS.some((s) => s.id === parsed.activeSection)
      ? (parsed.activeSection as ProjectSettingsSectionId)
      : 'overview';
    const validMode: SettingsLayoutMode = parsed.layoutMode === 'all' ? 'all' : 'section';
    return { activeSection: validSection, layoutMode: validMode };
  } catch {
    return { activeSection: 'overview', layoutMode: 'section' };
  }
}

function saveUiPrefs(prefs: SettingsUiPrefs): void {
  try {
    window.localStorage.setItem(SETTINGS_UI_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

const SECTION_ICONS: Record<
  ProjectSettingsSectionId,
  React.ComponentType<{ className?: string }>
> = {
  overview: Sparkles,
  branding: ImageIcon,
  gameplay: Compass,
  assets: Layers,
  diagnostics: ShieldCheck,
};

export const ProjectSettingsPanel: React.FC = () => {
  useLocale();
  const { mod, activeProject, dirty, validation, mutateMod, setActiveTab } = useEditorStore();

  const [uiPrefs, setUiPrefs] = useState<SettingsUiPrefs>(() => loadUiPrefs());
  const [searchQuery, setSearchQuery] = useState('');
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const bgSrc = useModUiImage(mod.jyx2Meta?.titleBgUrl);

  const updateUiPrefs = (patch: Partial<SettingsUiPrefs>) => {
    setUiPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveUiPrefs(next);
      return next;
    });
  };

  const searchResult = useMemo(() => searchProjectSettings(searchQuery), [searchQuery]);
  const isSearching = searchResult.query.length > 0;

  const selectSection = (sectionId: ProjectSettingsSectionId) => {
    setSearchQuery('');
    updateUiPrefs({ activeSection: sectionId, layoutMode: 'section' });
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const exploreSceneCount = useMemo(
    () => mod.scenes.filter((s) => !s.isBattleScene).length,
    [mod.scenes]
  );
  const battleSceneCount = useMemo(
    () => mod.scenes.filter((s) => Boolean(s.isBattleScene)).length,
    [mod.scenes]
  );
  const scriptCount = useMemo(() => Object.keys(mod.scripts ?? {}).length, [mod.scripts]);
  const assetCount = mod.assets?.length ?? 0;

  const sectionBadges = useMemo<Record<ProjectSettingsSectionId, React.ReactNode>>(
    () => ({
      overview: (
        <span className="font-mono text-[10px] text-stone-400">v{mod.meta.version}</span>
      ),
      branding: mod.jyx2Meta?.titleBgUrl ? (
        <span className="rounded bg-emerald-950/70 px-1.5 py-0.5 text-[9px] text-emerald-300">
          {t('已设封面')}
        </span>
      ) : (
        <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[9px] text-stone-500">
          {t('未配置')}
        </span>
      ),
      gameplay: (
        <span className="font-mono text-[10px] text-stone-400">
          {mod.preset === 'blank' ? 'blank' : 'wuxia'}
        </span>
      ),
      assets: (
        <span className="font-mono text-[10px] text-stone-400">
          {mod.jyx2Meta?.assetHeadPrefix || 'head'}
        </span>
      ),
      diagnostics: validation.valid ? (
        validation.warnings.length > 0 ? (
          <span className="rounded bg-amber-950/70 px-1.5 py-0.5 font-mono text-[9px] text-amber-300">
            {validation.warnings.length} {t('警')}
          </span>
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
        )
      ) : (
        <span className="rounded bg-rose-950/80 px-1.5 py-0.5 font-mono text-[9px] font-bold text-rose-300">
          {validation.errors.length} {t('错')}
        </span>
      ),
    }),
    [mod.meta.version, mod.jyx2Meta?.titleBgUrl, mod.jyx2Meta?.assetHeadPrefix, mod.preset, validation]
  );

  const sectionsToRender: ProjectSettingsSectionId[] = useMemo(() => {
    if (isSearching) return searchResult.matchingSections;
    if (uiPrefs.layoutMode === 'all') {
      return PROJECT_SETTINGS_SECTIONS.map((s) => s.id);
    }
    return [uiPrefs.activeSection];
  }, [isSearching, searchResult.matchingSections, uiPrefs.layoutMode, uiPrefs.activeSection]);

  const activeSectionMeta = useMemo(
    () =>
      PROJECT_SETTINGS_SECTIONS.find((s) => s.id === uiPrefs.activeSection) ??
      PROJECT_SETTINGS_SECTIONS[0],
    [uiPrefs.activeSection]
  );

  const contentStats: Array<{
    label: string;
    value: number;
    tab: EditorTab;
    icon: React.ComponentType<{ className?: string }>;
    accent: string;
  }> = [
    { label: t('探索场景'), value: exploreSceneCount, tab: 'scene', icon: Map, accent: 'text-sky-300' },
    { label: t('战斗场景'), value: battleSceneCount, tab: 'battlefield', icon: Grid3X3, accent: 'text-indigo-300' },
    { label: t('角色库'), value: mod.characters.length, tab: 'characters', icon: Users, accent: 'text-amber-300' },
    { label: t('武学库'), value: mod.skills.length, tab: 'skills', icon: Wand2, accent: 'text-purple-300' },
    { label: t('道具秘籍'), value: mod.items.length, tab: 'items', icon: Backpack, accent: 'text-emerald-300' },
    { label: t('战斗配置'), value: mod.battles.length, tab: 'battles', icon: Swords, accent: 'text-rose-300' },
    { label: t('商店货架'), value: mod.shops.length, tab: 'shops', icon: Store, accent: 'text-orange-300' },
    { label: t('脚本文件'), value: scriptCount, tab: 'events', icon: FileCode2, accent: 'text-cyan-300' },
    { label: t('本地资产'), value: assetCount, tab: 'assets', icon: Layers, accent: 'text-teal-300' },
  ];

  const renderOverviewSection = () => (
    <div className="space-y-4">
      {/* Uncropped Adaptive Hero Banner right on landing */}
      <OverviewBannerHero onOpenBrandingStudio={() => selectSection('branding')} />

      {/* Core Identity Metadata */}
      <SettingsCard
        title={t('MOD 基本信息与发布元数据')}
        subtitle={t('展示在 MOD 商城卡片、游戏标题屏与本地工程列表中的核心身份信息')}
        icon={<FileText className="h-4 w-4" />}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            <div>
              <FieldLabel label={t('MOD 名称')} schemaKey="meta.name" />
              <input
                value={mod.meta.name}
                onChange={(e) =>
                  mutateMod((d) => {
                    d.meta.name = e.target.value;
                  })
                }
                placeholder={t('输入 MOD 作品名称')}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-xs font-medium text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <FieldLabel
                label={t('MOD 唯一标识')}
                schemaKey="meta.id"
                hint={t('建议小写字母、数字与连字符')}
              />
              <input
                value={mod.meta.id}
                onChange={(e) =>
                  mutateMod((d) => {
                    d.meta.id = e.target.value;
                  })
                }
                placeholder="my-wuxia-mod"
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 font-mono text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <FieldLabel
                label={t('版本号')}
                schemaKey="meta.version"
                right={
                  <div className="flex items-center gap-1">
                    {(
                      [
                        ['patch', '+0.0.1'],
                        ['minor', '+0.1.0'],
                      ] as const
                    ).map(([part, label]) => (
                      <button
                        key={part}
                        type="button"
                        onClick={() =>
                          mutateMod((d) => {
                            d.meta.version = bumpSemver(d.meta.version, part);
                          })
                        }
                        className="rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 transition hover:border-amber-500/50 hover:bg-amber-500/15"
                        title={t('递增 {part} 版本号', { part })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                }
              />
              <input
                value={mod.meta.version}
                onChange={(e) =>
                  mutateMod((d) => {
                    d.meta.version = e.target.value;
                  })
                }
                placeholder="1.0.0"
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 font-mono text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <FieldLabel label={t('作者 / 工作室')} schemaKey="meta.author" />
              <input
                value={mod.meta.author}
                onChange={(e) =>
                  mutateMod((d) => {
                    d.meta.author = e.target.value;
                  })
                }
                placeholder={t('群侠传创作者')}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <FieldLabel
              label={t('作品简介')}
              schemaKey="meta.description"
              hint={t('{descriptionCount} 字', { descriptionCount: mod.meta.description.length })}
            />
            <textarea
              rows={3}
              value={mod.meta.description}
              onChange={(e) =>
                mutateMod((d) => {
                  d.meta.description = e.target.value;
                })
              }
              placeholder={t('简述世界观、玩法亮点与特色系统，将展示在商城详情页与卡片摘要中...')}
              className="w-full resize-y rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-xs leading-relaxed text-stone-100 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <FieldLabel
              label={t('分类标签')}
              schemaKey="meta.tags"
              hint={t('回车或逗号添加，点击下方快捷推荐可一键切换')}
            />
            <ChipTagInput
              tags={mod.meta.tags}
              onChange={(nextTags) =>
                mutateMod((d) => {
                  d.meta.tags = nextTags;
                })
              }
            />
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        title={t('MOD 权限')}
        subtitle={t('引擎级权限可改写任何游戏规则，需要玩家单独授权')}
        icon={<ShieldAlert className="h-4 w-4" />}
      >
        <div className="space-y-3 text-xs text-stone-300" data-testid="engine-permission-settings">
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              className="h-4 w-4 accent-red-500"
              checked={Boolean(mod.meta.permissions?.includes('engine'))}
              onChange={(e) =>
                mutateMod((d) => {
                  if (e.target.checked) {
                    d.meta.permissions = ['engine'];
                    if (!d.meta.engineApi) d.meta.engineApi = `^${ENGINE_API_VERSION.split('.')[0]}`;
                  } else {
                    delete d.meta.permissions;
                    delete d.meta.engineApi;
                  }
                })
              }
            />
            <span>
              {t('申请引擎级权限')} <code className="text-stone-500">meta.permissions: ["engine"]</code>
            </span>
          </label>
          {mod.meta.permissions?.includes('engine') && (
            <>
              <div>
                <FieldLabel
                  label={t('引擎接口版本范围')}
                  schemaKey="meta.engineApi"
                  hint={t('当前引擎接口版本 {version}', { version: ENGINE_API_VERSION })}
                />
                <input
                  value={mod.meta.engineApi ?? ''}
                  onChange={(e) =>
                    mutateMod((d) => {
                      d.meta.engineApi = e.target.value;
                    })
                  }
                  placeholder="^1"
                  className="w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                />
              </div>
              <p className="leading-relaxed text-stone-400">
                {t('脚本可通过 jyx3.engine 覆写战斗、成长、事件与存档函数，访问游戏状态、渲染器和网络。本机创作的工程自动获得授权；发布后，玩家需在设置中允许在线引擎级 MOD 并逐个确认。iOS 版不支持运行来自本机之外的引擎级 MOD。')}
              </p>
            </>
          )}
        </div>
      </SettingsCard>

      {/* Clickable MOD Content Overview Dashboard */}
      <SettingsCard
        title={t('工程内容规模总览')}
        subtitle={t('点击任意模块卡片可快速跳转至对应编辑器工作区')}
        icon={<LayoutGrid className="h-4 w-4" />}
      >
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
          {contentStats.map((stat) => {
            const Icon = stat.icon;
            return (
              <button
                key={stat.label}
                type="button"
                onClick={() => setActiveTab(stat.tab)}
                className="group flex flex-col items-center gap-1 rounded-xl border border-stone-800/90 bg-stone-950/65 px-2 py-3 text-center transition hover:border-amber-500/50 hover:bg-stone-900"
              >
                <Icon
                  className={`h-4 w-4 ${stat.accent} transition-transform group-hover:scale-110`}
                />
                <span className="font-mono text-base font-bold text-stone-100">{stat.value}</span>
                <span className="text-[10px] text-stone-400 group-hover:text-stone-200">
                  {stat.label}
                </span>
              </button>
            );
          })}
        </div>
      </SettingsCard>
    </div>
  );

  const renderSectionById = (id: ProjectSettingsSectionId) => {
    switch (id) {
      case 'overview':
        return renderOverviewSection();
      case 'branding':
        return <BannerVisualStudio />;
      case 'gameplay':
        return <GameplayRulesSection />;
      case 'assets':
        return <AssetsMappingSection />;
      case 'diagnostics':
        return <DiagnosticsSection />;
    }
  };

  return (
    <div
      data-testid="project-settings-panel"
      className="flex h-full w-full overflow-hidden bg-stone-950 text-xs text-stone-100"
    >
      {/* Left Category Navigation Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-stone-800/90 bg-stone-900/55">
        {/* Compact Project Identity Card */}
        <div className="border-b border-stone-800/80 p-3.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => selectSection('branding')}
              title={t('点击进入封面与标题屏设置')}
              className="flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-stone-700/90 bg-stone-950 transition hover:border-amber-500/60"
            >
              {bgSrc ? (
                <img
                  src={bgSrc}
                  alt={mod.meta.name}
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="text-sm font-bold text-amber-300">
                  {(mod.meta.name || 'MOD').slice(0, 2)}
                </span>
              )}
            </button>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-bold text-stone-100" title={mod.meta.name}>
                {mod.meta.name || t('未命名 MOD')}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                <span className="font-mono text-stone-400">v{mod.meta.version}</span>
                <span className="text-stone-700">·</span>
                <span className={dirty ? 'text-amber-300' : 'text-emerald-400'}>
                  {dirty ? t('未保存') : t('已同步')}
                </span>
              </div>
            </div>
          </div>

          {/* Health Quick Pill */}
          <button
            type="button"
            onClick={() => selectSection('diagnostics')}
            className={`mt-2.5 flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] transition ${
              validation.valid
                ? 'border-emerald-800/50 bg-emerald-950/30 text-emerald-300 hover:bg-emerald-950/50'
                : 'border-rose-700/60 bg-rose-950/40 text-rose-200 hover:bg-rose-950/60'
            }`}
          >
            <span className="flex items-center gap-1.5 font-medium">
              {validation.valid ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              {validation.valid ? t('Schema 校验通过') : t('{errorsCount} 处校验错误', { errorsCount: validation.errors.length })}
            </span>
            {validation.warnings.length > 0 && (
              <span className="font-mono text-[10px] text-amber-300">
                {validation.warnings.length} {t('警')}
              </span>
            )}
          </button>
        </div>

        {/* Search Input */}
        <div className="border-b border-stone-800/70 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('搜索设置项、banner、字段...')}
              aria-label={t('搜索工程设置项')}
              className="w-full rounded-lg border border-stone-800 bg-stone-950 py-1.5 pr-7 pl-8 text-[11px] text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={t('清空搜索')}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-stone-500 hover:text-stone-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {isSearching && (
            <div className="mt-1.5 text-[10px] text-stone-400">
              {t('匹配到')} <strong className="text-amber-300">{searchResult.matchingSections.length}</strong>{' '}
              {t('个分类 /')} <strong className="text-amber-300">{searchResult.matchingEntries.length}</strong>{' '}
              {t('个设置项')}
            </div>
          )}
        </div>

        {/* Section List */}
        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5" aria-label={t('工程设置分类')}>
          <div className="mb-1 flex items-center justify-between px-2 text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
            <span>{t('配置分类')}</span>
            <span className="font-mono text-[9px] text-stone-600">
              {PROJECT_SETTINGS_SECTIONS.length}
            </span>
          </div>

          {PROJECT_SETTINGS_SECTIONS.map((sec) => {
            const Icon = SECTION_ICONS[sec.id];
            const isMatched = searchResult.matchingSections.includes(sec.id);
            const active =
              !isSearching && uiPrefs.layoutMode === 'section' && uiPrefs.activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                data-testid={`settings-nav-${sec.id}`}
                onClick={() => selectSection(sec.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                  active
                    ? 'border border-amber-500/45 bg-amber-500/15 text-amber-100 shadow-xs'
                    : isSearching && isMatched
                      ? 'border border-amber-500/25 bg-stone-900/90 text-stone-100'
                      : 'border border-transparent text-stone-400 hover:bg-stone-800/70 hover:text-stone-100'
                } ${isSearching && !isMatched ? 'opacity-40' : ''}`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-amber-300' : 'text-stone-500'
                  }`}
                />
                <span className="min-w-0 flex-1 truncate text-xs font-medium">
                  {t(sec.shortLabel)}
                </span>
                <span className="shrink-0">{sectionBadges[sec.id]}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom Quick Actions */}
        <div className="space-y-1.5 border-t border-stone-800/80 p-3">
          {isSteamWorkshopRuntimeAvailable() && (
            <button
              type="button"
              data-testid="settings-steam-publish-btn"
              onClick={() => dispatchEditorCommand({ type: 'project.publishSteamWorkshop' })}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-500/45 bg-sky-500/15 px-3 py-1.5 text-[11px] font-semibold text-sky-200 transition hover:border-sky-400 hover:bg-sky-500/25"
            >
              <UploadCloud className="h-3.5 w-3.5" /> {t('发布到 Steam 创意工坊')}
            </button>
          )}
          {canOpenLocalProjectDirectory(activeProject) && (
            <button
              type="button"
              onClick={() => dispatchEditorCommand({ type: 'project.openLocalDir' })}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-[11px] font-medium text-amber-200 transition hover:border-amber-400/60 hover:bg-amber-500/20"
            >
              <FolderSymlink className="h-3.5 w-3.5" /> {t('打开本地工程目录')}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              dispatchEditorCommand({ type: 'project.openTablesBundle', initialTab: 'export' })
            }
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-[11px] font-medium text-stone-200 transition hover:border-amber-500/50 hover:bg-stone-800 hover:text-amber-200"
          >
            <FolderArchive className="h-3.5 w-3.5" /> {t('导出 / 导入全部配置表')}
          </button>
          <button
            type="button"
            data-testid="settings-share-btn"
            onClick={() => dispatchEditorCommand({ type: 'project.openShareDialog' })}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-100 transition hover:border-amber-400 hover:bg-amber-500/25"
          >
            <Download className="h-3.5 w-3.5" /> {t('导出与分享')}
          </button>
          <button
            type="button"
            onClick={() => dispatchEditorCommand({ type: 'project.openHandbook' })}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-[11px] font-medium text-stone-300 transition hover:border-stone-500 hover:text-stone-100"
          >
            <BookOpen className="h-3.5 w-3.5" /> {t('MOD 开发者手册')}
          </button>
        </div>
      </aside>

      {/* Right Main Settings Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Sticky Top Section Header */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-stone-800/80 bg-stone-950/90 px-5 py-3 backdrop-blur-sm sm:px-7">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-stone-100">
                {isSearching
                  ? t('搜索工程设置：“{val}”', { val: searchQuery.trim() })
                  : uiPrefs.layoutMode === 'all'
                    ? t('全部工程设置（全览模式）')
                    : activeSectionMeta.label}
              </h2>
              {!isSearching && uiPrefs.layoutMode === 'section' && (
                <span className="hidden rounded bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] text-stone-500 sm:inline">
                  Project Settings / {activeSectionMeta.id}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-stone-400">
              {isSearching
                ? t('正在跨分类展示与关键词匹配的设置面板')
                : uiPrefs.layoutMode === 'all'
                  ? t('单页连续浏览全部 5 个工程配置分组，也可随时切换回分类聚焦模式')
                  : activeSectionMeta.description}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-stone-800 bg-stone-900 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => updateUiPrefs({ layoutMode: 'section' })}
                className={`rounded-md px-2.5 py-1 transition ${
                  uiPrefs.layoutMode === 'section'
                    ? 'bg-amber-500 text-stone-950 font-bold'
                    : 'text-stone-400 hover:text-stone-100'
                }`}
              >
                {t('分类聚焦')}
              </button>
              <button
                type="button"
                onClick={() => updateUiPrefs({ layoutMode: 'all' })}
                className={`rounded-md px-2.5 py-1 transition ${
                  uiPrefs.layoutMode === 'all'
                    ? 'bg-amber-500 text-stone-950 font-bold'
                    : 'text-stone-400 hover:text-stone-100'
                }`}
              >
                {t('全部展开')}
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Body */}
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">
          <div className="mx-auto max-w-5xl space-y-6 pb-8">
            {/* Matching Setting Chips when Searching */}
            {isSearching && searchResult.matchingEntries.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-950/15 px-3.5 py-2.5">
                <span className="mr-1 text-[11px] font-medium text-amber-200">{t('命中设置项:')}</span>
                {searchResult.matchingEntries.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => selectSection(entry.section)}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-stone-950/80 px-2 py-0.5 text-[11px] text-amber-100 transition hover:bg-amber-500/20"
                  >
                    <span>{entry.label}</span>
                    {entry.field && (
                      <code className="font-mono text-[10px] text-stone-400">{entry.field}</code>
                    )}
                  </button>
                ))}
              </div>
            )}

            {sectionsToRender.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-stone-800 bg-stone-900/40 px-6 py-14 text-center">
                <Search className="mx-auto mb-2 h-8 w-8 text-stone-600" />
                <div className="text-sm font-semibold text-stone-300">{t('未找到匹配的工程设置项')}</div>
                <p className="mt-1 text-xs text-stone-500">
                  {t('试试搜索 “banner”、“音乐”、“摇点”、“自动战斗”、“storyId” 或 “schema”。')}
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="mt-3 rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-800"
                >
                  {t('清空搜索词')}
                </button>
              </div>
            ) : (
              sectionsToRender.map((secId) => {
                const secMeta = PROJECT_SETTINGS_SECTIONS.find((s) => s.id === secId)!;
                const Icon = SECTION_ICONS[secId];
                const showGroupHeading = uiPrefs.layoutMode === 'all' || isSearching;
                return (
                  <div key={secId} className="space-y-3">
                    {showGroupHeading && (
                      <div className="flex items-center justify-between border-b border-stone-800/90 pb-2">
                        <div className="flex items-center gap-2">
                          <Icon className="h-4 w-4 text-amber-400" />
                          <h3 className="text-sm font-bold text-amber-200">{t(secMeta.label)}</h3>
                          <span className="text-[11px] text-stone-500">{t(secMeta.description)}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => selectSection(secId)}
                          className="text-[11px] text-amber-300/80 hover:text-amber-200 hover:underline"
                        >
                          {t('仅看此分类')}
                        </button>
                      </div>
                    )}
                    {renderSectionById(secId)}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
