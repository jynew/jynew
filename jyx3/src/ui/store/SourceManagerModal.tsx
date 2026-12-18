import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Database,
  Download,
  ExternalLink,
  FileJson,
  FolderOpen,
  Globe,
  HardDrive,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { validateMod } from '../../core/mod/validateMod';
import type { ModPackage } from '../../core/schema/modSchema';
import {
  MOD_SOURCE_TEMPLATE_JSON,
  parseModSourcePayload,
  type ModSourceKind,
  type ModSourceState,
} from '../../core/store/modSourceSchema';
import {
  getSteamProtocolWorkshopUrl,
  JYX3_STEAM_STORE_URL,
  JYX3_STEAM_WORKSHOP_URL,
} from '../../core/store/steamWorkshop';
import {
  deleteLocalProject,
  detectLocalWorkspaceCapabilities,
  pickLocalSourceDirectory,
  type LocalWorkspaceCapabilities,
} from '../../platform/localWorkspace';
import { downloadJsonFile } from '../../platform/storage';
import {
  getSavedCustomSteamWorkshopDir,
  isSteamWorkshopRuntimeAvailable,
  openSteamExternalUrl,
} from '../../platform/steamWorkshop';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { type SourcePreviewResult, useModStore } from '../../store/modStore';
import { ModLoadModeSettings } from './ModLoadModeSettings';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';
import { useEscapeKey } from '../common/useEscapeKey';
import { SteamIcon } from '../game/Ink';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

interface SourceManagerModalProps {
  initialTab?: 'list' | 'add';
  onClose: () => void;
}

type AddMode = 'remote' | 'local-dir' | 'json' | 'file';
type KindFilter = 'all' | 'local' | 'remote' | 'steam';

const KIND_LABELS: Record<ModSourceKind, string> = {
  builtin: '内置',
  remote: '远程 URL',
  'inline-json': 'JSON 清单',
  local: '本地工程',
  'local-dir': '本地目录',
  'steam-workshop': 'Steam 创意工坊',
};

function isUserEditableSource(kind: ModSourceKind): boolean {
  return kind === 'remote' || kind === 'inline-json' || kind === 'local-dir';
}

export const SourceManagerModal: React.FC<SourceManagerModalProps> = ({
  initialTab = 'list',
  onClose,
}) => {
  useLocale();
  const { customMods, saveCustomMod, pushToast } = useGameStore();
  const {
    sources,
    syncingAll,
    steamStatus,
    refreshSource,
    refreshAllSources,
    reconnectSteamWorkshop,
    setSteamCustomWorkshopDir,
    previewRemoteSource,
    previewJsonSource,
    previewLocalDirSource,
    addRemoteSource,
    addInlineJsonSource,
    addLocalDirSource,
    authorizeAndRefreshLocalDirSource,
    toggleSourceEnabled,
    removeSource,
    updateSourceMeta,
    syncLocalWorkspace,
    exportSourcesJson,
    importSourcesJson,
  } = useModStore();
  const { activeProject, setActiveProjectBinding } = useEditorStore();

  const isSteamRuntime = isSteamWorkshopRuntimeAvailable();
  const hasRealSteamSource = sources.some((s) => s.config.kind === 'steam-workshop');

  // Search / filter state (查)
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');

  // Right pane mode: Add new (增) vs Edit existing (改)
  const [rightMode, setRightMode] = useState<'add' | 'edit'>('add');
  const remoteUrlInputRef = useRef<HTMLInputElement>(null);
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editLocalPath, setEditLocalPath] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editRawJson, setEditRawJson] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editPreview, setEditPreview] = useState<SourcePreviewResult | null>(null);

  // Delete confirmation state (删)
  const [pendingRemoveSource, setPendingRemoveSource] = useState<ModSourceState | null>(null);
  const [removingSource, setRemovingSource] = useState(false);

  // Add form state (增)
  const [addMode, setAddMode] = useState<AddMode>('remote');
  const [caps, setCaps] = useState<LocalWorkspaceCapabilities>({
    hasDiskBridge: false,
    hasDirectoryPicker: false,
    runtimeKind: 'browser',
  });

  const [remoteName, setRemoteName] = useState('');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [remoteDesc, setRemoteDesc] = useState('');
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remotePreview, setRemotePreview] = useState<SourcePreviewResult | null>(null);
  const [showTemplate, setShowTemplate] = useState(false);

  const [localName, setLocalName] = useState('');
  const [localPath, setLocalPath] = useState('');
  const [localHandleKey, setLocalHandleKey] = useState<string | undefined>(undefined);
  const [localLoading, setLocalLoading] = useState(false);
  const [localPreview, setLocalPreview] = useState<SourcePreviewResult | null>(null);

  const [jsonName, setJsonName] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [jsonPreview, setJsonPreview] = useState<SourcePreviewResult | null>(null);
  const [customSteamDir, setCustomSteamDir] = useState(() => getSavedCustomSteamWorkshopDir() ?? '');
  const [reconnectingSteam, setReconnectingSteam] = useState(false);

  useEffect(() => {
    void detectLocalWorkspaceCapabilities().then(setCaps);
  }, []);

  useEffect(() => {
    if (initialTab === 'add') {
      requestAnimationFrame(() => remoteUrlInputRef.current?.focus());
    }
  }, [initialTab]);

  useEscapeKey(onClose);

  const editingSource = useMemo(
    () => (editingSourceId ? sources.find((s) => s.config.id === editingSourceId) ?? null : null),
    [editingSourceId, sources]
  );

  // If the source being edited gets removed, return to add mode cleanly.
  useEffect(() => {
    if (rightMode === 'edit' && !editingSource) {
      setRightMode('add');
      setEditingSourceId(null);
    }
  }, [rightMode, editingSource]);

  const startEditSource = (st: ModSourceState) => {
    setEditingSourceId(st.config.id);
    setEditName(st.config.name);
    setEditUrl(st.config.url ?? '');
    setEditLocalPath(st.config.localPath ?? '');
    setEditDesc(st.config.description ?? '');
    setEditRawJson(st.config.rawJson ?? '');
    setEditPreview(null);
    setRightMode('edit');
  };

  const handleSaveEdit = async () => {
    if (!editingSource) return;
    setEditBusy(true);
    try {
      const kind = editingSource.config.kind;
      const patch: {
        name?: string;
        url?: string;
        description?: string;
        localPath?: string;
        rawJson?: string;
      } = {
        name: editName,
        description: editDesc,
      };
      if (kind === 'remote') patch.url = editUrl;
      if (kind === 'local-dir' && caps.hasDiskBridge) patch.localPath = editLocalPath;
      if (kind === 'inline-json') patch.rawJson = editRawJson;

      const res = await updateSourceMeta(editingSource.config.id, patch);
      if (!res.ok) {
        setEditPreview({ ok: false, error: res.error });
        pushToast(res.error || t('更新失败'), 'warn');
        return;
      }
      pushToast(t('已更新数据源【{name}】', { name: editName.trim() || editingSource.config.name }), 'success');
      setEditPreview(null);
      setRightMode('add');
      setEditingSourceId(null);
    } finally {
      setEditBusy(false);
    }
  };

  const handlePreviewEdit = async () => {
    if (!editingSource) return;
    setEditBusy(true);
    try {
      if (editingSource.config.kind === 'remote') {
        setEditPreview(await previewRemoteSource(editUrl));
      } else if (editingSource.config.kind === 'inline-json') {
        setEditPreview(previewJsonSource(editRawJson));
      } else if (editingSource.config.kind === 'local-dir') {
        setEditPreview(
          await previewLocalDirSource({
            localPath: editLocalPath || undefined,
            fsHandleKey: editingSource.config.fsHandleKey,
            requestPermission: true,
          })
        );
      }
    } finally {
      setEditBusy(false);
    }
  };

  const handlePreviewRemote = async () => {
    setRemoteLoading(true);
    try {
      setRemotePreview(await previewRemoteSource(remoteUrl));
    } finally {
      setRemoteLoading(false);
    }
  };

  const handleAddRemote = async () => {
    setRemoteLoading(true);
    try {
      const res = await addRemoteSource({
        name: remoteName,
        url: remoteUrl,
        description: remoteDesc || undefined,
      });
      if (!res.ok) {
        setRemotePreview({ ok: false, error: res.error });
        pushToast(res.error || t('添加失败'), 'warn');
        return;
      }
      pushToast(t('已添加远程数据源（只读，可克隆到本地编辑）'), 'success');
      setRemoteName('');
      setRemoteUrl('');
      setRemoteDesc('');
      setRemotePreview(null);
    } finally {
      setRemoteLoading(false);
    }
  };

  const handlePickLocalDir = async () => {
    setLocalLoading(true);
    try {
      const picked = await pickLocalSourceDirectory();
      if (!picked.ok || (!picked.handleKey && !picked.localPath)) {
        if (picked.error && !picked.error.includes('取消')) {
          pushToast(picked.error, 'warn');
        }
        return;
      }
      if (picked.localPath) {
        setLocalPath(picked.localPath);
        setLocalHandleKey(undefined);
      } else {
        setLocalHandleKey(picked.handleKey);
        setLocalPath('');
      }
      if (!localName.trim() && picked.name) {
        setLocalName(picked.name);
      }
      setLocalPreview(
        await previewLocalDirSource({
          localPath: picked.localPath,
          fsHandleKey: picked.handleKey,
          requestPermission: true,
        })
      );
    } finally {
      setLocalLoading(false);
    }
  };

  const handlePreviewLocalDir = async () => {
    setLocalLoading(true);
    try {
      setLocalPreview(
        await previewLocalDirSource({
          localPath: localPath || undefined,
          fsHandleKey: localHandleKey,
          requestPermission: true,
        })
      );
    } finally {
      setLocalLoading(false);
    }
  };

  const handleAddLocalDir = async () => {
    setLocalLoading(true);
    try {
      const res = await addLocalDirSource({
        name: localName,
        localPath: localPath || undefined,
        fsHandleKey: localHandleKey,
      });
      if (!res.ok) {
        setLocalPreview({ ok: false, error: res.error });
        pushToast(res.error || t('添加本地目录源失败'), 'warn');
        return;
      }
      pushToast(t('已添加本地目录数据源'), 'success');
      setLocalName('');
      setLocalPath('');
      setLocalHandleKey(undefined);
      setLocalPreview(null);
    } finally {
      setLocalLoading(false);
    }
  };

  const handlePreviewJson = () => {
    setJsonPreview(previewJsonSource(jsonText));
  };

  const handleAddJson = () => {
    const res = addInlineJsonSource({ name: jsonName, rawJson: jsonText });
    if (!res.ok) {
      setJsonPreview({ ok: false, error: res.error });
      pushToast(res.error || t('添加失败'), 'warn');
      return;
    }
    pushToast(t('已添加 JSON 数据源'), 'success');
    setJsonName('');
    setJsonText('');
    setJsonPreview(null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as unknown;

      const modCheck = validateMod(raw);
      if (modCheck.valid) {
        const modPkg = raw as ModPackage;
        await saveCustomMod(modPkg);
        pushToast(t('已导入【{name}】到本地工程工作区', { name: modPkg.meta.name }), 'success');
        return;
      }

      const catCheck = parseModSourcePayload(raw, undefined, file.name.replace(/\.json$/i, ''));
      if (catCheck.ok) {
        const added = addInlineJsonSource({
          name: catCheck.catalog.sourceName,
          rawJson: text,
        });
        if (added.ok) {
          pushToast(t('已导入数据源【{sourceName}】', { sourceName: catCheck.catalog.sourceName }), 'success');
          return;
        }
      }

      pushToast(t('不支持的 JSON 格式'), 'warn');
    } catch {
      pushToast(t('JSON 解析失败'), 'warn');
    } finally {
      e.target.value = '';
    }
  };

  const handleImportSubscriptions = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await importSourcesJson(await file.text());
      if (!res.ok) pushToast(res.error || t('导入失败'), 'warn');
      else pushToast(t('已导入 {added} 个数据源', { added: res.added }), 'success');
    } finally {
      e.target.value = '';
    }
  };

  const copyText = (txt: string, tip: string) => {
    void navigator.clipboard?.writeText(txt).then(() => pushToast(tip, 'info'));
  };

  // Filtered list (查)
  const cleanQuery = searchQuery.trim().toLowerCase();
  const filteredSources = useMemo(() => {
    return sources.filter((st) => {
      const { config } = st;
      if (kindFilter === 'local') {
        if (config.kind !== 'builtin' && config.kind !== 'local' && config.kind !== 'local-dir') {
          return false;
        }
      } else if (kindFilter === 'remote') {
        if (config.kind !== 'remote' && config.kind !== 'inline-json') return false;
      } else if (kindFilter === 'steam') {
        if (config.kind !== 'steam-workshop') return false;
      }
      if (!cleanQuery) return true;
      const haystack = [
        config.name,
        config.url ?? '',
        config.localPath ?? '',
        config.description ?? '',
        KIND_LABELS[config.kind],
        t(KIND_LABELS[config.kind]),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(cleanQuery);
    });
  }, [sources, kindFilter, cleanQuery]);

  const showWebSteamCard = useMemo(() => {
    if (isSteamRuntime || hasRealSteamSource) return false;
    if (kindFilter !== 'all' && kindFilter !== 'steam') return false;
    if (!cleanQuery) return true;
    const haystack = `steam 创意工坊 workshop ${JYX3_STEAM_WORKSHOP_URL} ${JYX3_STEAM_STORE_URL} 不可用 steam版本`.toLowerCase();
    return haystack.includes(cleanQuery);
  }, [isSteamRuntime, hasRealSteamSource, kindFilter, cleanQuery]);

  const totalEnabledCount = sources.filter((s) => s.config.enabled).length;
  const totalModsCount = sources.reduce((sum, s) => sum + s.mods.length, 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('数据源设置')}
      data-game-scope="sources"
      data-layer="50"
      onClick={onClose}
      className="library-admin source-manager-modal fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-3 backdrop-blur-sm sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="smm-shell flex h-[min(88vh,760px)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-[#121318] shadow-2xl"
      >
        {/* Top Header */}
        <header className="smm-header flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 bg-[#171820] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/35 bg-amber-500/15 text-amber-300">
              <Database className="h-4 w-4" />
            </span>
            <div>
              <h2 className="smm-title jyx2-font text-base font-bold text-amber-200 sm:text-lg">
                {t('数据源设置')}
              </h2>
              <p className="text-[11px] text-stone-400">
                {t('统一管理内置、本地目录、远程 URL、JSON 清单与 Steam 创意工坊数据源')}
              </p>
            </div>
            <div className="ml-1 hidden items-center gap-1.5 text-[11px] md:flex">
              <span className="rounded-full border border-stone-700 bg-stone-900 px-2.5 py-0.5 text-stone-300">
                {t('数据源')} {sources.length + (isSteamRuntime || hasRealSteamSource ? 0 : 1)}
              </span>
              <span className="rounded-full border border-emerald-700/50 bg-emerald-950/40 px-2.5 py-0.5 text-emerald-300">
                {t('已启用')} {totalEnabledCount}
              </span>
              <span className="rounded-full border border-amber-700/40 bg-amber-950/35 px-2.5 py-0.5 text-amber-200">
                {t('作品')} {totalModsCount}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() =>
                downloadJsonFile('jyx3-mod-sources.json', JSON.parse(exportSourcesJson()))
              }
              className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-stone-200 hover:border-stone-500"
            >
              <Download className="h-3.5 w-3.5" /> {t('导出配置')}
            </button>
            <label
              tabIndex={0}
              role="button"
              className="flex cursor-pointer items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-stone-200 hover:border-stone-500"
            >
              <Upload className="h-3.5 w-3.5" /> {t('导入配置')}
              <input
                type="file"
                accept=".json"
                onChange={handleImportSubscriptions}
                className="hidden"
              />
            </label>
            <button
              type="button"
              disabled={syncingAll}
              onClick={() => void refreshAllSources(customMods)}
              className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
              {t('全部同步')}
            </button>
            <button
              type="button"
              data-command="back"
              data-default
              onClick={onClose}
              aria-label={t('关闭数据源设置')}
              className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-stone-300 hover:border-amber-500 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <ModLoadModeSettings />

        {/* Main 2-Column Wide CRUD Workspace */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1.28fr)_minmax(360px,0.92fr)]">
          {/* LEFT: Searchable & Filterable Source List (查 / 启停 / 刷新 / 删) */}
          <section className="flex min-h-0 flex-col border-b border-stone-800 lg:border-r lg:border-b-0">
            <div className="flex flex-wrap items-center gap-2 border-b border-stone-800/80 bg-[#15161d] px-4 py-3">
              <div className="relative min-w-[180px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('搜索数据源名称、URL、路径…')}
                  className="smm-search-input w-full rounded-lg border border-stone-700 bg-stone-900 py-1.5 pr-7 pl-8 text-xs text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label={t('清空搜索')}
                    onClick={() => setSearchQuery('')}
                    className="smm-inline-btn absolute top-1/2 right-2 -translate-y-1/2 text-stone-500 hover:text-stone-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1 text-[11px]">
                {(
                  [
                    ['all', t('全部')],
                    ['local', t('内置/本地')],
                    ['remote', t('远程/JSON')],
                    ['steam', 'Steam'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setKindFilter(id)}
                    className={`rounded-md border px-2 py-1 transition ${
                      kindFilter === id
                        ? 'border-amber-500/60 bg-amber-500/20 font-semibold text-amber-200'
                        : 'border-stone-800 bg-stone-900/80 text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div data-scroll="" className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {/* Web-mode Steam Workshop Card (Unavailable — Requires Steam Desktop Version, Direct Clickable Steam URLs) */}
              {showWebSteamCard && (
                <div
                  data-testid="web-steam-workshop-source-card"
                  className="rounded-xl border border-sky-800/45 bg-gradient-to-br from-[#141923] to-[#11131a] p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap jyx2-font text-sm font-bold text-stone-100">
                          <SteamIcon className="h-4 w-4 shrink-0 text-sky-300" />
                          {t('Steam 创意工坊')}
                        </span>
                        <span className="rounded bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-300">
                          {t('Steam 平台')}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                          <Lock className="h-2.5 w-2.5" />
                          {t('不可用 · 需要 Steam 版本')}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-stone-400">
                        {t('当前为网页版，无法直连本地 Steam 客户端与工坊订阅目录。请使用 Steam PC 桌面版直连订阅，或直接点击下方链接在浏览器中查看 Steam 创意工坊。')}
                      </p>
                      <div className="mt-2 flex items-center gap-1.5 font-mono text-[11px] text-sky-300/90">
                        <a
                          href={JYX3_STEAM_WORKSHOP_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate underline-offset-2 hover:text-sky-200 hover:underline"
                        >
                          {JYX3_STEAM_WORKSHOP_URL}
                        </a>
                        <button
                          type="button"
                          onClick={() => copyText(JYX3_STEAM_WORKSHOP_URL, t('已复制 Steam 创意工坊链接'))}
                          className="smm-inline-btn shrink-0 text-stone-400 hover:text-amber-300"
                          title={t('复制链接')}
                        >
                          <ClipboardCopy className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <a
                          href={JYX3_STEAM_WORKSHOP_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-200 transition hover:border-sky-400 hover:bg-sky-500/25"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          {t('前往 Steam 创意工坊')}
                        </a>
                        <a
                          href={JYX3_STEAM_STORE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-200 transition hover:border-amber-400 hover:bg-amber-500/20"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          {t('获取 Steam 版本')}
                        </a>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center">
                      <span
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-700/80 bg-stone-900/90 px-2.5 py-1 text-[11px] font-medium text-stone-400"
                        title={t('网页版不可用，需要 Steam PC 桌面版')}
                      >
                        <Lock className="h-3 w-3 text-amber-400/80" />
                        {t('不可用')}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {filteredSources.map((st) => {
                const { config } = st;
                const editable = isUserEditableSource(config.kind);
                const isBeingEdited = rightMode === 'edit' && editingSourceId === config.id;
                return (
                  <div
                    key={config.id}
                    className={`rounded-xl border p-3.5 transition ${
                      isBeingEdited
                        ? 'border-amber-400/80 bg-[#1c1a15] shadow-md shadow-amber-950/30'
                        : config.enabled
                          ? 'border-stone-700/80 bg-[#171923]'
                          : 'border-stone-800/60 bg-stone-950/60 opacity-65'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="jyx2-font text-sm font-bold text-white">
                            {config.name}
                          </span>
                          <span className="rounded bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-300">
                            {t(KIND_LABELS[config.kind])}
                          </span>
                          <span className="text-[11px] font-medium text-amber-300">
                            {st.mods.length} {t('部作品')}
                          </span>
                          {st.status === 'loading' && (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-300" />
                          )}
                          {st.status === 'ready' && (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          )}
                          {(st.status === 'error' || st.status === 'needs-permission') && (
                            <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
                          )}
                          {isBeingEdited && (
                            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                              {t('正在编辑')}
                            </span>
                          )}
                        </div>

                        {config.description && (
                          <p className="mt-1 line-clamp-2 text-[11px] text-stone-400">
                            {config.description}
                          </p>
                        )}

                        {(config.url || config.localPath) && (
                          <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[11px] text-stone-500">
                            <span className="truncate">{config.url || config.localPath}</span>
                            <button
                              type="button"
                              onClick={() =>
                                copyText((config.url || config.localPath)!, t('已复制路径/URL'))
                              }
                              className="smm-inline-btn shrink-0 hover:text-amber-300"
                              title={t('复制路径/URL')}
                            >
                              <ClipboardCopy className="h-3 w-3" />
                            </button>
                          </div>
                        )}

                        {st.error && (
                          <div className="mt-1.5 text-xs text-amber-300">{st.error}</div>
                        )}

                        {config.kind === 'steam-workshop' && (
                          <div className="mt-2.5 space-y-2 rounded-lg border border-stone-800 bg-stone-950/70 p-2.5 text-[11px]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={
                                  steamStatus?.sdkConnected
                                    ? 'text-emerald-300'
                                    : 'text-amber-200/90'
                                }
                              >
                                {steamStatus?.message ||
                                  t('PC 本地版专属数据源：自动读取 Steam 创意工坊与本地订阅目录')}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={reconnectingSteam}
                                  onClick={async () => {
                                    setReconnectingSteam(true);
                                    try {
                                      const res = await reconnectSteamWorkshop();
                                      pushToast(
                                        res?.sdkConnected
                                          ? t('已直连本地 Steam 客户端并刷新创意工坊')
                                          : t('未检测到 Steam 会话，已刷新在线与本地工坊目录'),
                                        res?.sdkConnected ? 'success' : 'info'
                                      );
                                    } finally {
                                      setReconnectingSteam(false);
                                    }
                                  }}
                                  className="rounded-md border border-stone-700 bg-stone-900 px-2 py-0.5 text-[11px] text-stone-200 hover:border-amber-400 disabled:opacity-50"
                                >
                                  {reconnectingSteam ? t('连接中…') : t('重连 Steam')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void openSteamExternalUrl(
                                      steamStatus?.sdkConnected
                                        ? JYX3_STEAM_WORKSHOP_URL
                                        : getSteamProtocolWorkshopUrl(),
                                      Boolean(steamStatus?.sdkConnected)
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-sky-700/60 bg-sky-950/50 px-2 py-0.5 text-[11px] text-sky-200 hover:border-sky-400"
                                >
                                  <ExternalLink className="h-3 w-3" /> {t('打开工坊')}
                                </button>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <input
                                value={customSteamDir}
                                onChange={(e) => setCustomSteamDir(e.target.value)}
                                placeholder={t('自定义本地 Steam 工坊目录（留空则自动探测 Steam 库）')}
                                className="min-w-0 flex-1 rounded-md border border-stone-700 bg-stone-900 px-2 py-1 font-mono text-[11px] text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  await setSteamCustomWorkshopDir(customSteamDir);
                                  pushToast(
                                    customSteamDir.trim()
                                      ? t('已更新 Steam 创意工坊自定义目录并重新扫描')
                                      : t('已恢复自动探测 Steam 库目录'),
                                    'success'
                                  );
                                }}
                                className="shrink-0 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/25"
                              >
                                {t('应用目录')}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Row CRUD Actions */}
                      <div className="flex shrink-0 items-center gap-1.5">
                        {st.status === 'needs-permission' && config.kind === 'local-dir' && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await authorizeAndRefreshLocalDirSource(config.id);
                              if (res.ok) {
                                pushToast(t('已重新授权并刷新【{name}】', { name: config.name }), 'success');
                              } else if (res.error && !res.error.includes('取消')) {
                                pushToast(res.error, 'warn');
                              }
                            }}
                            className="flex items-center gap-1 rounded-lg border border-amber-500/60 bg-amber-500/20 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-500/30"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" /> {t('授权')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleSourceEnabled(config.id)}
                          className={`rounded-lg border px-2 py-1 text-xs font-medium ${
                            config.enabled
                              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                              : 'border-stone-700 bg-stone-900 text-stone-400'
                          }`}
                        >
                          {config.enabled ? t('启用') : t('停用')}
                        </button>
                        {config.kind !== 'local' && (
                          <button
                            type="button"
                            onClick={() => void refreshSource(config.id)}
                            aria-label={t('刷新 {name}', { name: config.name })}
                            title={t('刷新此数据源')}
                            className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-stone-300 hover:border-amber-500 hover:text-amber-200"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                st.status === 'loading' ? 'animate-spin' : ''
                              }`}
                            />
                          </button>
                        )}
                        {editable && (
                          <button
                            type="button"
                            onClick={() => startEditSource(st)}
                            aria-label={t('编辑 {name}', { name: config.name })}
                            title={t('编辑此数据源')}
                            className={`rounded-lg border p-1.5 transition ${
                              isBeingEdited
                                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-amber-500 hover:text-amber-200'
                            }`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {editable && (
                          <button
                            type="button"
                            onClick={() => setPendingRemoveSource(st)}
                            aria-label={t('移除 {name}', { name: config.name })}
                            title={t('移除此数据源')}
                            className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-stone-400 hover:border-red-500/60 hover:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {filteredSources.length === 0 && !showWebSteamCard && (
                <div className="rounded-xl border border-dashed border-stone-800 py-12 text-center text-xs text-stone-500">
                  {cleanQuery
                    ? t('没有匹配「{val}」的数据源', { val: searchQuery.trim() })
                    : t('当前分类暂无数据源，可在右侧新增数据源')}
                </div>
              )}
            </div>
          </section>

          {/* RIGHT: Add New Source (增) / Edit Selected Source (改) */}
          <aside className="flex min-h-0 flex-col bg-[#14151c]">
            <div className="flex items-center justify-between border-b border-stone-800/80 bg-[#171922] px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
                {rightMode === 'edit' && editingSource ? (
                  <>
                    <Pencil className="h-3.5 w-3.5 text-amber-400" />
                    <span>{t('编辑数据源 ·')} {t(KIND_LABELS[editingSource.config.kind])}</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5 text-amber-400" />
                    <span>{t('新增数据源 / 添加 MOD')}</span>
                  </>
                )}
              </div>
              {rightMode === 'edit' && (
                <button
                  type="button"
                  onClick={() => {
                    setRightMode('add');
                    setEditingSourceId(null);
                    setEditPreview(null);
                  }}
                  className="rounded-md border border-stone-700 bg-stone-900 px-2 py-0.5 text-[11px] text-stone-300 hover:border-amber-500 hover:text-amber-200"
                >
                  {t('返回新增')}
                </button>
              )}
            </div>

            <div data-scroll="" className="flex-1 overflow-y-auto p-4">
              {rightMode === 'edit' && editingSource ? (
                <div className="space-y-3.5 text-xs">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-stone-400">
                      {t('数据源名称')}
                    </label>
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder={t('输入显示名称')}
                      className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-sm text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  {editingSource.config.kind === 'remote' && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-stone-400">
                        {t('远程 URL（catalog.json 或 .jyx3mod.json）')}
                      </label>
                      <input
                        value={editUrl}
                        onChange={(e) => setEditUrl(e.target.value)}
                        placeholder="https://example.com/catalog.json"
                        className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 font-mono text-xs text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  )}

                  {editingSource.config.kind === 'local-dir' && caps.hasDiskBridge && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-stone-400">
                        {t('本地磁盘目录路径')}
                      </label>
                      <input
                        value={editLocalPath}
                        onChange={(e) => setEditLocalPath(e.target.value)}
                        placeholder="D:\\my-jyx3-mods"
                        className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 font-mono text-xs text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  )}

                  {editingSource.config.kind === 'inline-json' && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-stone-400">
                        {t('JSON 清单内容')}
                      </label>
                      <textarea
                        value={editRawJson}
                        onChange={(e) => setEditRawJson(e.target.value)}
                        rows={8}
                        className="w-full rounded-xl border border-stone-700 bg-stone-900 p-3 font-mono text-xs text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-stone-400">
                      {t('备注说明（可选）')}
                    </label>
                    <input
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder={t('例如：群友分享的武侠 MOD 合集源')}
                      className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-xs text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={editBusy}
                      onClick={() => void handlePreviewEdit()}
                      className="flex items-center gap-1.5 rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-200 hover:border-amber-500 disabled:opacity-50"
                    >
                      {editBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                      {t('校验预览')}
                    </button>
                    <button
                      type="button"
                      disabled={editBusy || !editName.trim()}
                      onClick={() => void handleSaveEdit()}
                      className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {t('保存修改')}
                    </button>
                  </div>

                  {editPreview && (
                    <div
                      className={`rounded-xl border p-2.5 text-xs ${
                        editPreview.ok
                          ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                          : 'border-red-500/40 bg-red-950/30 text-red-200'
                      }`}
                    >
                      {editPreview.ok
                        ? t('✓ {sourceName}（{modsCount} 部作品）', { sourceName: editPreview.sourceName, modsCount: editPreview.modsCount })
                        : `✗ ${editPreview.error}`}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-2">
                    {(
                      [
                        { id: 'remote', label: t('远程 URL'), icon: Globe },
                        { id: 'local-dir', label: t('本地目录源'), icon: FolderOpen },
                        { id: 'json', label: t('JSON 清单'), icon: FileJson },
                        { id: 'file', label: t('导入 MOD / 文件'), icon: Upload },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setAddMode(id)}
                        className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold transition ${
                          addMode === id
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {label}
                      </button>
                    ))}
                  </div>

                  {addMode === 'remote' && (
                    <div className="space-y-3 rounded-xl border border-stone-800 bg-stone-950/70 p-4">
                      <input
                        value={remoteName}
                        onChange={(e) => setRemoteName(e.target.value)}
                        placeholder={t('数据源名称（可选）')}
                        className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-sm text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                      />
                      <input
                        ref={remoteUrlInputRef}
                        value={remoteUrl}
                        onChange={(e) => setRemoteUrl(e.target.value)}
                        placeholder={t('URL（catalog.json 或 .jyx3mod.json）')}
                        className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 font-mono text-xs text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                      />
                      <input
                        value={remoteDesc}
                        onChange={(e) => setRemoteDesc(e.target.value)}
                        placeholder={t('备注说明（可选）')}
                        className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-xs text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={remoteLoading || !remoteUrl.trim()}
                          onClick={() => void handlePreviewRemote()}
                          className="flex items-center gap-1.5 rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-200 hover:border-amber-500 disabled:opacity-50"
                        >
                          {remoteLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                          {t('预览')}
                        </button>
                        <button
                          type="button"
                          disabled={remoteLoading || !remoteUrl.trim()}
                          onClick={() => void handleAddRemote()}
                          className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                        >
                          {t('添加数据源')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowTemplate((v) => !v)}
                          className="smm-inline-btn ml-auto text-xs text-amber-300/90 hover:underline"
                        >
                          {showTemplate ? t('收起模板') : t('格式模板')}
                        </button>
                      </div>

                      {remotePreview && (
                        <div
                          className={`rounded-xl border p-2.5 text-xs ${
                            remotePreview.ok
                              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                              : 'border-red-500/40 bg-red-950/30 text-red-200'
                          }`}
                        >
                          {remotePreview.ok
                            ? t('✓ {sourceName}（{modsCount} 个 MOD）', { sourceName: remotePreview.sourceName, modsCount: remotePreview.modsCount })
                            : `✗ ${remotePreview.error}`}
                        </div>
                      )}

                      {showTemplate && (
                        <div className="space-y-2 rounded-xl border border-stone-800 bg-black/60 p-3">
                          <div className="flex items-center justify-between text-xs text-stone-400">
                            <span>{t('catalog.json 示例')}</span>
                            <button
                              type="button"
                              onClick={() => copyText(MOD_SOURCE_TEMPLATE_JSON, t('已复制模板'))}
                              className="smm-inline-btn text-amber-300 hover:underline"
                            >
                              {t('复制')}
                            </button>
                          </div>
                          <pre className="max-h-44 overflow-auto font-mono text-[11px] text-stone-300">
                            {MOD_SOURCE_TEMPLATE_JSON}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}

                  {addMode === 'local-dir' && (
                    <div className="space-y-3 rounded-xl border border-stone-800 bg-stone-950/70 p-4 text-xs">
                      <p className="text-[11px] leading-relaxed text-stone-400">
                        {t('挂载包含多个本地 MOD 工程子目录（含')} <code className="text-amber-300">mod.manifest.json</code>）、
                        <code className="text-amber-300">.jyx3mod.json</code> {t('或本地')}{' '}
                        <code className="text-amber-300">catalog.json</code> {t('的磁盘目录，支持直接读取、编辑与热重载。')}
                      </p>
                      <input
                        value={localName}
                        onChange={(e) => setLocalName(e.target.value)}
                        placeholder={t('数据源显示名称（可选）')}
                        className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-sm text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                      />

                      {caps.hasDirectoryPicker && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={localLoading}
                            onClick={() => void handlePickLocalDir()}
                            className="flex items-center gap-1.5 rounded-xl border border-amber-500/50 bg-amber-500/15 px-3.5 py-2 font-medium text-amber-200 hover:bg-amber-500/25"
                          >
                            <FolderOpen className="h-4 w-4" /> {t('选择本地文件夹...')}
                          </button>
                          {localHandleKey && (
                            <span className="text-emerald-300">{t('✓ 已授权浏览器文件夹句柄')}</span>
                          )}
                        </div>
                      )}

                      {caps.hasDiskBridge && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2">
                            <HardDrive className="h-3.5 w-3.5 text-stone-400" />
                            <span className="text-stone-300">{t('或填写本地磁盘目录路径：')}</span>
                            {caps.defaultWorkspaceDir && (
                              <button
                                type="button"
                                onClick={() => {
                                  setLocalPath(caps.defaultWorkspaceDir!);
                                  setLocalHandleKey(undefined);
                                }}
                                className="smm-inline-btn ml-auto text-amber-300 hover:underline"
                              >
                                {t('填入默认工作区')}
                              </button>
                            )}
                          </div>
                          <input
                            value={localPath}
                            onChange={(e) => {
                              setLocalPath(e.target.value);
                              setLocalHandleKey(undefined);
                            }}
                            placeholder={caps.defaultWorkspaceDir || 'D:\\my-jyx3-mods'}
                            className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 font-mono text-xs text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                          />
                        </div>
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={localLoading || (!localPath.trim() && !localHandleKey)}
                          onClick={() => void handlePreviewLocalDir()}
                          className="flex items-center gap-1.5 rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-200 hover:border-amber-500 disabled:opacity-50"
                        >
                          {localLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                          {t('扫描预览')}
                        </button>
                        <button
                          type="button"
                          disabled={localLoading || (!localPath.trim() && !localHandleKey)}
                          onClick={() => void handleAddLocalDir()}
                          className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                        >
                          {t('添加本地目录源')}
                        </button>
                      </div>

                      {localPreview && (
                        <div
                          className={`rounded-xl border p-2.5 text-xs ${
                            localPreview.ok
                              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                              : 'border-red-500/40 bg-red-950/30 text-red-200'
                          }`}
                        >
                          {localPreview.ok
                            ? t('✓ {sourceName}（扫描到 {modsCount} 个 MOD）', { sourceName: localPreview.sourceName, modsCount: localPreview.modsCount })
                            : `✗ ${localPreview.error}`}
                        </div>
                      )}
                    </div>
                  )}

                  {addMode === 'json' && (
                    <div className="space-y-3 rounded-xl border border-stone-800 bg-stone-950/70 p-4">
                      <input
                        value={jsonName}
                        onChange={(e) => setJsonName(e.target.value)}
                        placeholder={t('数据源名称（可选）')}
                        className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-1.5 text-sm text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                      />
                      <textarea
                        value={jsonText}
                        onChange={(e) => setJsonText(e.target.value)}
                        rows={7}
                        placeholder={t('粘贴 catalog.json 或 .jyx3mod.json...')}
                        className="w-full rounded-xl border border-stone-700 bg-stone-900 p-3 font-mono text-xs text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!jsonText.trim()}
                          onClick={handlePreviewJson}
                          className="rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-200 hover:border-amber-500 disabled:opacity-50"
                        >
                          {t('预览')}
                        </button>
                        <button
                          type="button"
                          disabled={!jsonText.trim()}
                          onClick={handleAddJson}
                          className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                        >
                          {t('添加 JSON 源')}
                        </button>
                      </div>

                      {jsonPreview && (
                        <div
                          className={`rounded-xl border p-2.5 text-xs ${
                            jsonPreview.ok
                              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                              : 'border-red-500/40 bg-red-950/30 text-red-200'
                          }`}
                        >
                          {jsonPreview.ok
                            ? t('✓ {sourceName}（{modsCount} 个 MOD）', { sourceName: jsonPreview.sourceName, modsCount: jsonPreview.modsCount })
                            : `✗ ${jsonPreview.error}`}
                        </div>
                      )}
                    </div>
                  )}

                  {addMode === 'file' && (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-700 bg-stone-950/60 px-6 py-10 text-center">
                      <Upload className="h-7 w-7 text-amber-400" />
                      <p className="mt-2.5 text-xs font-medium text-stone-200">
                        {t('导入本地 MOD 单包或数据源清单')}
                      </p>
                      <p className="mt-1 text-[11px] text-stone-400">
                        {t('支持')} <code>.jyx3mod.json</code>{t('（自动加入本地工程）或')}{' '}
                        <code>catalog.json</code>
                      </p>
                      <label
                        tabIndex={0}
                        role="button"
                        className="mt-4 cursor-pointer rounded-xl bg-amber-500 px-5 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400"
                      >
                        {t('选择本地 JSON 文件')}
                        <input
                          type="file"
                          accept=".json"
                          onChange={handleFileUpload}
                          className="hidden"
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>

      {pendingRemoveSource && (() => {
        const cfg = pendingRemoveSource.config;
        const singleRootMod =
          cfg.kind === 'local-dir' && pendingRemoveSource.mods.length === 1
            ? pendingRemoveSource.mods[0]
            : undefined;
        const isSingleRootDisk = Boolean(
          singleRootMod?.projectPath &&
            cfg.localPath &&
            singleRootMod.projectPath.toLowerCase() === cfg.localPath.toLowerCase()
        );
        const isSingleRootFs = Boolean(
          singleRootMod && cfg.fsHandleKey && !singleRootMod.fsRelativePath
        );
        const supportsDeleteDisk = isSingleRootDisk || isSingleRootFs;

        return (
          <DeleteLocalConfirmModal
            title={cfg.kind === 'local-dir' ? t('移除本地目录数据源') : t('移除数据源')}
            targetName={cfg.name}
            targetKindLabel={t(KIND_LABELS[cfg.kind])}
            localPath={
              cfg.localPath ||
              (cfg.fsHandleKey ? t('{name}（本地授权目录）', { name: cfg.name }) : cfg.url)
            }
            supportsDeleteLocalFiles={supportsDeleteDisk}
            keepFilesDescription={t('仅从数据源列表取消挂载，本地磁盘上的目录与 MOD 文件保持完好。')}
            deleteFilesWarning={t('危险操作：将移除该数据源，并永久删除本地磁盘上该 MOD 工程目录中的文件，此操作无法撤销！')}
            nonDiskNotice={
              cfg.kind === 'local-dir'
                ? t('移除本地目录数据源仅取消挂载，不会删除本地磁盘上的任何文件。如需删除单个 MOD 工程文件，请在 MOD 卡片上操作。')
                : t('仅从数据源列表中移除该订阅配置，不影响已克隆到本地的 MOD 工程。')
            }
            confirmLabelWhenKeeping={t('仅移除数据源（保留本地文件）')}
            confirmLabelWhenDeletingFiles={t('确认并删除本地文件')}
            confirmLabelWhenNonDisk={t('确认移除数据源')}
            busy={removingSource}
            onCancel={() => setPendingRemoveSource(null)}
            onConfirm={async ({ deleteDiskFiles }) => {
              setRemovingSource(true);
              try {
                if (deleteDiskFiles && supportsDeleteDisk && singleRootMod) {
                  const res = isSingleRootDisk
                    ? await deleteLocalProject(
                        {
                          backend: 'disk-path',
                          projectPath: singleRootMod.projectPath!,
                          modId: singleRootMod.id,
                          format:
                            singleRootMod.projectFormat === 'single-file'
                              ? 'single-file'
                              : 'directory',
                        },
                        { deleteDiskFiles: true }
                      )
                    : await deleteLocalProject(
                        {
                          backend: 'fs-handle',
                          handleKey: cfg.fsHandleKey!,
                          dirName: cfg.name,
                          modId: singleRootMod.id,
                          format: 'directory',
                        },
                        { deleteDiskFiles: true }
                      );
                  if (!res.ok) {
                    pushToast(res.error || t('删除本地文件失败'), 'warn');
                    return;
                  }
                  if (
                    activeProject &&
                    ((activeProject.backend === 'disk-path' &&
                      singleRootMod.projectPath &&
                      activeProject.projectPath.toLowerCase() ===
                        singleRootMod.projectPath.toLowerCase()) ||
                      (activeProject.backend === 'fs-handle' &&
                        cfg.fsHandleKey &&
                        activeProject.handleKey === cfg.fsHandleKey))
                  ) {
                    setActiveProjectBinding(null);
                  }
                }
                removeSource(cfg.id);
                await syncLocalWorkspace(customMods);
                pushToast(
                  deleteDiskFiles && supportsDeleteDisk
                    ? t('已移除数据源【{name}】并删除本地文件', { name: cfg.name })
                    : t('已移除数据源【{name}】（本地文件已保留）', { name: cfg.name }),
                  'info'
                );
                setPendingRemoveSource(null);
              } finally {
                setRemovingSource(false);
              }
            }}
          />
        );
      })()}
    </div>
  );
};
