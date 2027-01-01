import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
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
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { validateMod } from '../../core/mod/validateMod';
import { isProtectedModEnvelope, unpackProtectedModEnvelope } from '../../core/mod/modProtection';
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
import { isTauriRuntime, saveExportedJson } from '../../platform/storage';
import {
  pickAndPreparePortableModOnTauri,
  preparePortableModFromFile,
  type PortableImportProgress,
  type PreparedPortableImport,
} from '../../platform/modPortableImport';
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

  const [searchQuery, setSearchQuery] = useState('');
  // One pane at a time: the source list, or the add / edit form.
  const [view, setView] = useState<'list' | 'add' | 'edit'>(initialTab === 'add' ? 'add' : 'list');
  const [moreOpen, setMoreOpen] = useState(false);
  const [steamOpen, setSteamOpen] = useState(false);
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
  const [fileImporting, setFileImporting] = useState(false);
  const [fileImportProgress, setFileImportProgress] = useState<PortableImportProgress | null>(null);
  const [customSteamDir, setCustomSteamDir] = useState(() => getSavedCustomSteamWorkshopDir() ?? '');
  const [reconnectingSteam, setReconnectingSteam] = useState(false);

  useEffect(() => {
    void detectLocalWorkspaceCapabilities().then(setCaps);
  }, []);

  useEffect(() => {
    if (view === 'add' && addMode === 'remote') {
      requestAnimationFrame(() => remoteUrlInputRef.current?.focus());
    }
  }, [view, addMode]);

  // Esc steps back to the list first, then closes.
  useEscapeKey(() => (view === 'list' ? onClose() : setView('list')));

  const editingSource = useMemo(
    () => (editingSourceId ? sources.find((s) => s.config.id === editingSourceId) ?? null : null),
    [editingSourceId, sources]
  );

  // If the source being edited gets removed, return to add mode cleanly.
  useEffect(() => {
    if (view === 'edit' && !editingSource) {
      setView('list');
      setEditingSourceId(null);
    }
  }, [view, editingSource]);

  const startEditSource = (st: ModSourceState) => {
    setEditingSourceId(st.config.id);
    setEditName(st.config.name);
    setEditUrl(st.config.url ?? '');
    setEditLocalPath(st.config.localPath ?? '');
    setEditDesc(st.config.description ?? '');
    setEditRawJson(st.config.rawJson ?? '');
    setEditPreview(null);
    setView('edit');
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
      setView('list');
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
      setView('list');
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
      setView('list');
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
    setView('list');
  };

  const consumePreparedFileImport = async (prepared: PreparedPortableImport) => {
    let committed = false;
    try {
      const raw = prepared.raw;
      if (isProtectedModEnvelope(raw)) {
        const unpacked = unpackProtectedModEnvelope(raw, { forEdit: false });
        if (!unpacked.ok) {
          pushToast(t('导入失败：{message}', { message: unpacked.error }), 'warn');
          return;
        }
        const innerCheck = validateMod(unpacked.mod);
        if (!innerCheck.valid) {
          pushToast(
            t('导入失败：{message}', { message: innerCheck.errors[0]?.message ?? t('格式错误') }),
            'warn'
          );
          return;
        }
        await prepared.commit(unpacked.mod.meta.id);
        committed = true;
        await saveCustomMod(raw);
        pushToast(t('已导入加密 MOD【{name}】（仅限游玩）', { name: unpacked.mod.meta.name }), 'success');
        setView('list');
        return;
      }

      const modCheck = validateMod(raw);
      if (modCheck.valid) {
        const modPkg = raw as ModPackage;
        await prepared.commit(modPkg.meta.id);
        committed = true;
        await saveCustomMod(modPkg);
        if (prepared.rejected && prepared.rejected.length > 0) {
          pushToast(
            t('已导入【{name}】，但有 {count} 个资源写入失败（可能空间不足）', {
              name: modPkg.meta.name,
              count: prepared.rejected.length,
            }),
            'warn'
          );
        } else {
          pushToast(t('已导入【{name}】到本地工程工作区', { name: modPkg.meta.name }), 'success');
        }
        setView('list');
        return;
      }

      if (prepared.assetCount === 0) {
        const catCheck = parseModSourcePayload(
          raw,
          undefined,
          prepared.fileName.replace(/\.json$/i, '')
        );
        if (catCheck.ok) {
          const added = addInlineJsonSource({
            name: catCheck.catalog.sourceName,
            rawJson: prepared.baseJson,
          });
          if (added.ok) {
            pushToast(
              t('已导入数据源【{sourceName}】', { sourceName: catCheck.catalog.sourceName }),
              'success'
            );
            setView('list');
            return;
          }
        }
      }

      pushToast(t('不支持的 JSON 格式'), 'warn');
    } finally {
      if (!committed) {
        await prepared.discard().catch(() => undefined);
      }
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileImporting(true);
    setFileImportProgress({ bytesRead: 0, totalBytes: file.size, assetCount: 0 });
    try {
      const prepared = await preparePortableModFromFile(file, file.name, (p) =>
        setFileImportProgress(p)
      );
      await consumePreparedFileImport(prepared);
    } catch (err) {
      pushToast(
        t('JSON 解析失败：{message}', { message: (err as Error).message || String(err) }),
        'warn'
      );
    } finally {
      setFileImporting(false);
      setFileImportProgress(null);
      e.target.value = '';
    }
  };

  const handleTauriFileImport = async () => {
    if (fileImporting) return;
    setFileImporting(true);
    setFileImportProgress(null);
    try {
      const res = await pickAndPreparePortableModOnTauri((p) => setFileImportProgress(p));
      if (res.cancelled) return;
      await consumePreparedFileImport(res);
    } catch (err) {
      pushToast(
        t('JSON 解析失败：{message}', { message: (err as Error).message || String(err) }),
        'warn'
      );
    } finally {
      setFileImporting(false);
      setFileImportProgress(null);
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

  const cleanQuery = searchQuery.trim().toLowerCase();
  const filteredSources = useMemo(() => {
    if (!cleanQuery) return sources;
    return sources.filter(({ config }) =>
      [config.name, config.url ?? '', config.localPath ?? '', config.description ?? '', t(KIND_LABELS[config.kind])]
        .join(' ')
        .toLowerCase()
        .includes(cleanQuery)
    );
  }, [sources, cleanQuery]);

  const showWebSteamCard = !isSteamRuntime && !hasRealSteamSource && !cleanQuery;
  // Search only earns its space once the list is long.
  const showSearch = sources.length > 6;
  const totalModsCount = sources.reduce((sum, s) => sum + s.mods.length, 0);

  const inputCls =
    'w-full rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-xs text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none';
  const monoInputCls = `${inputCls} font-mono`;
  const primaryBtn =
    'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50';
  const secondaryBtn =
    'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-xs text-stone-200 hover:border-stone-500 disabled:opacity-50';
  const iconBtn =
    'rounded-lg p-1.5 text-stone-400 transition hover:bg-stone-800 hover:text-stone-100 disabled:opacity-40';

  const renderPreview = (
    p: SourcePreviewResult | null,
    okText: (r: { sourceName: string; modsCount: number }) => string
  ) =>
    p && (
      <p className={`text-xs ${p.ok ? 'text-emerald-300' : 'text-red-300'}`} role="status">
        {p.ok ? okText({ sourceName: p.sourceName ?? '', modsCount: p.modsCount ?? 0 }) : `✗ ${p.error}`}
      </p>
    );

  const kindIcon = (kind: ModSourceKind) => {
    const cls = 'h-4 w-4 shrink-0';
    switch (kind) {
      case 'steam-workshop':
        return <SteamIcon className={`${cls} text-sky-300`} />;
      case 'remote':
        return <Globe className={`${cls} text-stone-400`} />;
      case 'inline-json':
        return <FileJson className={`${cls} text-stone-400`} />;
      case 'local-dir':
        return <FolderOpen className={`${cls} text-stone-400`} />;
      case 'local':
        return <HardDrive className={`${cls} text-stone-400`} />;
      default:
        return <Database className={`${cls} text-amber-300/80`} />;
    }
  };

  const backToList = () => {
    setView('list');
    setEditingSourceId(null);
    setEditPreview(null);
  };

  const formTitle =
    view === 'edit' && editingSource
      ? `${t('编辑数据源')} · ${t(KIND_LABELS[editingSource.config.kind])}`
      : t('添加数据源');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('数据源设置')}
      data-game-scope="sources"
      data-layer="50"
      onClick={onClose}
      className="library-admin source-manager-modal fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-3 sm:p-5"
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
          setMoreOpen(false);
        }}
        className="smm-shell flex max-h-[min(100%,720px)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-[#121318] shadow-2xl"
      >
        <header className="smm-header flex items-center gap-2 border-b border-stone-800 px-5 py-3">
          {view === 'list' ? (
            <div className="min-w-0 flex-1">
              <h2 className="smm-title jyx2-font text-base font-bold text-amber-200 sm:text-lg">
                {t('数据源设置')}
              </h2>
              <p className="text-[11px] text-stone-500">
                {t('{count} 个数据源 · {mods} 部作品', { count: sources.length, mods: totalModsCount })}
              </p>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <button type="button" onClick={backToList} aria-label={t('返回')} title={t('返回')} className={iconBtn}>
                <ArrowLeft className="h-4 w-4" />
              </button>
              <h2 className="smm-title jyx2-font truncate text-base font-bold text-amber-200 sm:text-lg">
                {formTitle}
              </h2>
            </div>
          )}

          {view === 'list' && (
            <>
              <button
                type="button"
                disabled={syncingAll}
                onClick={() => void refreshAllSources(customMods)}
                className={secondaryBtn}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
                {t('全部同步')}
              </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMoreOpen((v) => !v);
                  }}
                  aria-label={t('更多操作')}
                  title={t('更多操作')}
                  aria-expanded={moreOpen}
                  aria-haspopup="menu"
                  className={iconBtn}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
                {moreOpen && (
                  <div
                    role="menu"
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 z-10 mt-1 w-40 overflow-hidden rounded-lg border border-stone-700 bg-[#1b1c24] py-1 text-xs shadow-xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreOpen(false);
                        void (async () => {
                          try {
                            const res = await saveExportedJson(
                              'jyx3-mod-sources.json',
                              JSON.parse(exportSourcesJson())
                            );
                            if (res.saved && res.savedPath) {
                              pushToast(t('已保存到 {path}', { path: res.savedPath }), 'success');
                            }
                          } catch (err) {
                            pushToast(
                              t('导出失败：{message}', {
                                message: (err as Error).message || String(err),
                              }),
                              'warn'
                            );
                          }
                        })();
                      }}
                      className="smm-inline-btn flex w-full items-center gap-2 px-3 py-2 text-left text-stone-200 hover:bg-stone-800"
                    >
                      <Download className="h-3.5 w-3.5" /> {t('导出配置')}
                    </button>
                    <label
                      tabIndex={0}
                      role="menuitem"
                      className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-stone-200 hover:bg-stone-800"
                    >
                      <Upload className="h-3.5 w-3.5" /> {t('导入配置')}
                      <input
                        type="file"
                        accept=".json"
                        onChange={(e) => {
                          setMoreOpen(false);
                          void handleImportSubscriptions(e);
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                )}
              </div>
            </>
          )}
          <button
            type="button"
            data-command="back"
            data-default
            onClick={onClose}
            aria-label={t('关闭数据源设置')}
            className={iconBtn}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {view === 'list' ? (
          <>
            <ModLoadModeSettings />
            <div data-scroll="" className="min-h-0 flex-auto overflow-y-auto px-3 py-2">
              {showSearch && (
                <div className="relative mx-2 mt-1 mb-2">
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
              )}

              <ul className="divide-y divide-stone-800/70">
                {filteredSources.map((st) => {
                  const { config } = st;
                  const editable = isUserEditableSource(config.kind);
                  const isSteam = config.kind === 'steam-workshop';
                  const location = config.url || config.localPath;
                  return (
                    <li key={config.id} className="px-2 py-2.5" data-source-id={config.id}>
                      <div className="flex items-center gap-3">
                        <div className={`flex min-w-0 flex-1 items-center gap-3 ${config.enabled ? '' : 'opacity-50'}`}>
                          {kindIcon(config.kind)}
                          <div className="min-w-0 flex-1" title={location || undefined}>
                            <div className="truncate text-sm font-semibold text-stone-100">{config.name}</div>
                            <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
                              <span>{t(KIND_LABELS[config.kind])}</span>
                              <span>·</span>
                              <span>
                                {st.mods.length} {t('部作品')}
                              </span>
                              {st.status === 'loading' && <Loader2 className="h-3 w-3 animate-spin text-sky-300" />}
                            </div>
                          </div>
                        </div>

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
                            className="flex items-center gap-1 rounded-lg border border-amber-500/60 bg-amber-500/15 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-500/25"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" /> {t('授权')}
                          </button>
                        )}
                        <div className="flex shrink-0 items-center gap-0.5">
                          {isSteam && (
                            <button
                              type="button"
                              onClick={() => setSteamOpen((v) => !v)}
                              aria-label={t('Steam 设置')}
                              title={t('Steam 设置')}
                              aria-expanded={steamOpen}
                              className={`${iconBtn} ${steamOpen ? 'bg-stone-800 text-stone-100' : ''}`}
                            >
                              <Settings2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {config.kind !== 'local' && (
                            <button
                              type="button"
                              onClick={() => void refreshSource(config.id)}
                              aria-label={t('刷新 {name}', { name: config.name })}
                              title={t('刷新此数据源')}
                              className={iconBtn}
                            >
                              <RefreshCw className={`h-3.5 w-3.5 ${st.status === 'loading' ? 'animate-spin' : ''}`} />
                            </button>
                          )}
                          {editable && (
                            <button
                              type="button"
                              onClick={() => startEditSource(st)}
                              aria-label={t('编辑 {name}', { name: config.name })}
                              title={t('编辑此数据源')}
                              className={iconBtn}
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
                              className={`${iconBtn} hover:text-red-300`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={config.enabled}
                          aria-label={t('启用 {name}', { name: config.name })}
                          title={config.enabled ? t('启用') : t('停用')}
                          onClick={() => toggleSourceEnabled(config.id)}
                          className={`smm-switch relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                            config.enabled ? 'bg-emerald-500/80' : 'bg-stone-700'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                              config.enabled ? 'translate-x-4' : ''
                            }`}
                          />
                        </button>
                      </div>

                      {(st.status === 'error' || st.status === 'needs-permission') && st.error && (
                        <p className="mt-1 flex items-center gap-1 pl-7 text-[11px] text-amber-300">
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          <span className="truncate">{st.error}</span>
                        </p>
                      )}

                      {isSteam && steamOpen && (
                        <div className="mt-2 ml-7 space-y-2 text-[11px]">
                          <p className={steamStatus?.sdkConnected ? 'text-emerald-300' : 'text-stone-400'}>
                            {steamStatus?.message ||
                              t('PC 本地版专属数据源：自动读取 Steam 创意工坊与本地订阅目录')}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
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
                              className={secondaryBtn}
                            >
                              {reconnectingSteam ? t('连接中…') : t('重连 Steam')}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void openSteamExternalUrl(
                                  steamStatus?.sdkConnected ? JYX3_STEAM_WORKSHOP_URL : getSteamProtocolWorkshopUrl(),
                                  Boolean(steamStatus?.sdkConnected)
                                )
                              }
                              className={secondaryBtn}
                            >
                              <ExternalLink className="h-3 w-3" /> {t('打开工坊')}
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              value={customSteamDir}
                              onChange={(e) => setCustomSteamDir(e.target.value)}
                              placeholder={t('自定义本地 Steam 工坊目录（留空则自动探测 Steam 库）')}
                              className={monoInputCls}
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
                              className={`${secondaryBtn} shrink-0`}
                            >
                              {t('应用目录')}
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}

                {showWebSteamCard && (
                  <li data-testid="web-steam-workshop-source-card" className="px-2 py-2.5">
                    <div className="flex items-center gap-3">
                      <SteamIcon className="h-4 w-4 shrink-0 text-sky-300/70" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-stone-300">{t('Steam 创意工坊')}</div>
                        <div className="flex items-center gap-1 text-[11px] text-stone-500">
                          <Lock className="h-3 w-3" />
                          {t('不可用 · 需要 Steam 版本')}
                        </div>
                      </div>
                      <a
                        href={JYX3_STEAM_WORKSHOP_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-sky-300 hover:underline"
                      >
                        {t('打开工坊')} <ExternalLink className="h-3 w-3" />
                      </a>
                      <a
                        href={JYX3_STEAM_STORE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-amber-300 hover:underline"
                      >
                        {t('获取 Steam 版本')} <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </li>
                )}
              </ul>

              {filteredSources.length === 0 && cleanQuery && (
                <p className="py-10 text-center text-xs text-stone-500">
                  {t('没有匹配「{val}」的数据源', { val: searchQuery.trim() })}
                </p>
              )}

              <button
                type="button"
                onClick={() => {
                  setAddMode('remote');
                  setView('add');
                }}
                className="mx-2 mt-2 mb-1 flex w-[calc(100%-1rem)] items-center justify-center gap-1.5 rounded-lg border border-dashed border-stone-700 py-2.5 text-xs text-stone-400 transition hover:border-amber-500/60 hover:text-amber-200"
              >
                <Plus className="h-3.5 w-3.5" /> {t('添加数据源')}
              </button>
            </div>
          </>
        ) : (
          <div data-scroll="" className="min-h-0 flex-auto space-y-3 overflow-y-auto px-5 py-4 text-xs">
            {view === 'edit' && editingSource ? (
              <>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder={t('数据源名称')}
                  aria-label={t('数据源名称')}
                  className={inputCls}
                />
                {editingSource.config.kind === 'remote' && (
                  <input
                    value={editUrl}
                    onChange={(e) => setEditUrl(e.target.value)}
                    placeholder={t('URL（catalog.json 或 .jyx3mod.json）')}
                    aria-label={t('远程 URL（catalog.json 或 .jyx3mod.json）')}
                    className={monoInputCls}
                  />
                )}
                {editingSource.config.kind === 'local-dir' && caps.hasDiskBridge && (
                  <input
                    value={editLocalPath}
                    onChange={(e) => setEditLocalPath(e.target.value)}
                    placeholder="D:\\my-jyx3-mods"
                    aria-label={t('本地磁盘目录路径')}
                    className={monoInputCls}
                  />
                )}
                {editingSource.config.kind === 'inline-json' && (
                  <textarea
                    value={editRawJson}
                    onChange={(e) => setEditRawJson(e.target.value)}
                    rows={8}
                    aria-label={t('JSON 清单内容')}
                    className={monoInputCls}
                  />
                )}
                <input
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  placeholder={t('备注说明（可选）')}
                  aria-label={t('备注说明（可选）')}
                  className={inputCls}
                />
                {renderPreview(editPreview, (r) => t('✓ {sourceName}（{modsCount} 部作品）', r))}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={editBusy}
                    onClick={() => void handlePreviewEdit()}
                    className={secondaryBtn}
                  >
                    {editBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                    {t('校验预览')}
                  </button>
                  <button
                    type="button"
                    disabled={editBusy || !editName.trim()}
                    onClick={() => void handleSaveEdit()}
                    className={primaryBtn}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {t('保存修改')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex rounded-lg border border-stone-700 bg-stone-900 p-0.5" role="tablist">
                  {(
                    [
                      { id: 'remote', label: t('远程 URL'), icon: Globe },
                      { id: 'local-dir', label: t('本地目录'), icon: FolderOpen },
                      { id: 'json', label: t('JSON 清单'), icon: FileJson },
                      { id: 'file', label: t('导入文件'), icon: Upload },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={addMode === id}
                      onClick={() => setAddMode(id)}
                      className={`smm-inline-btn flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 transition ${
                        addMode === id
                          ? 'bg-amber-500/20 font-semibold text-amber-200'
                          : 'text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>

                {addMode === 'remote' && (
                  <>
                    <input
                      ref={remoteUrlInputRef}
                      value={remoteUrl}
                      onChange={(e) => setRemoteUrl(e.target.value)}
                      placeholder={t('URL（catalog.json 或 .jyx3mod.json）')}
                      className={monoInputCls}
                    />
                    <input
                      value={remoteName}
                      onChange={(e) => setRemoteName(e.target.value)}
                      placeholder={t('数据源名称（可选）')}
                      className={inputCls}
                    />
                    <input
                      value={remoteDesc}
                      onChange={(e) => setRemoteDesc(e.target.value)}
                      placeholder={t('备注说明（可选）')}
                      className={inputCls}
                    />
                    {renderPreview(remotePreview, (r) => t('✓ {sourceName}（{modsCount} 个 MOD）', r))}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowTemplate((v) => !v)}
                        className="smm-inline-btn text-stone-400 hover:text-amber-300"
                      >
                        {showTemplate ? t('收起模板') : t('格式模板')}
                      </button>
                      <button
                        type="button"
                        disabled={remoteLoading || !remoteUrl.trim()}
                        onClick={() => void handlePreviewRemote()}
                        className={`${secondaryBtn} ml-auto`}
                      >
                        {remoteLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                        {t('预览')}
                      </button>
                      <button
                        type="button"
                        disabled={remoteLoading || !remoteUrl.trim()}
                        onClick={() => void handleAddRemote()}
                        className={primaryBtn}
                      >
                        {t('添加数据源')}
                      </button>
                    </div>
                    {showTemplate && (
                      <div className="relative rounded-lg bg-black/50 p-3">
                        <button
                          type="button"
                          onClick={() => copyText(MOD_SOURCE_TEMPLATE_JSON, t('已复制模板'))}
                          className="smm-inline-btn absolute top-2 right-2 flex items-center gap-1 text-stone-400 hover:text-amber-300"
                        >
                          <ClipboardCopy className="h-3 w-3" /> {t('复制')}
                        </button>
                        <pre className="max-h-44 overflow-auto font-mono text-[11px] text-stone-300">
                          {MOD_SOURCE_TEMPLATE_JSON}
                        </pre>
                      </div>
                    )}
                  </>
                )}

                {addMode === 'local-dir' && (
                  <>
                    <p className="text-[11px] text-stone-500">
                      {t('挂载一个包含 MOD 工程或 catalog.json 的文件夹，支持直接编辑与热重载')}
                    </p>
                    {caps.hasDirectoryPicker && (
                      <button
                        type="button"
                        disabled={localLoading}
                        onClick={() => void handlePickLocalDir()}
                        className={secondaryBtn}
                      >
                        <FolderOpen className="h-4 w-4" />
                        {localHandleKey ? t('✓ 已授权浏览器文件夹句柄') : t('选择本地文件夹...')}
                      </button>
                    )}
                    {caps.hasDiskBridge && (
                      <div className="flex items-center gap-2">
                        <input
                          value={localPath}
                          onChange={(e) => {
                            setLocalPath(e.target.value);
                            setLocalHandleKey(undefined);
                          }}
                          placeholder={caps.defaultWorkspaceDir || 'D:\\my-jyx3-mods'}
                          aria-label={t('本地磁盘目录路径')}
                          className={monoInputCls}
                        />
                        {caps.defaultWorkspaceDir && (
                          <button
                            type="button"
                            onClick={() => {
                              setLocalPath(caps.defaultWorkspaceDir!);
                              setLocalHandleKey(undefined);
                            }}
                            className="smm-inline-btn shrink-0 text-stone-400 hover:text-amber-300"
                          >
                            {t('填入默认工作区')}
                          </button>
                        )}
                      </div>
                    )}
                    <input
                      value={localName}
                      onChange={(e) => setLocalName(e.target.value)}
                      placeholder={t('数据源名称（可选）')}
                      className={inputCls}
                    />
                    {renderPreview(localPreview, (r) => t('✓ {sourceName}（扫描到 {modsCount} 个 MOD）', r))}
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={localLoading || (!localPath.trim() && !localHandleKey)}
                        onClick={() => void handlePreviewLocalDir()}
                        className={secondaryBtn}
                      >
                        {localLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                        {t('扫描预览')}
                      </button>
                      <button
                        type="button"
                        disabled={localLoading || (!localPath.trim() && !localHandleKey)}
                        onClick={() => void handleAddLocalDir()}
                        className={primaryBtn}
                      >
                        {t('添加数据源')}
                      </button>
                    </div>
                  </>
                )}

                {addMode === 'json' && (
                  <>
                    <textarea
                      value={jsonText}
                      onChange={(e) => setJsonText(e.target.value)}
                      rows={8}
                      placeholder={t('粘贴 catalog.json 或 .jyx3mod.json...')}
                      className={monoInputCls}
                    />
                    <input
                      value={jsonName}
                      onChange={(e) => setJsonName(e.target.value)}
                      placeholder={t('数据源名称（可选）')}
                      className={inputCls}
                    />
                    {renderPreview(jsonPreview, (r) => t('✓ {sourceName}（{modsCount} 个 MOD）', r))}
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button type="button" disabled={!jsonText.trim()} onClick={handlePreviewJson} className={secondaryBtn}>
                        {t('预览')}
                      </button>
                      <button type="button" disabled={!jsonText.trim()} onClick={handleAddJson} className={primaryBtn}>
                        {t('添加数据源')}
                      </button>
                    </div>
                  </>
                )}

                {addMode === 'file' && (
                  isTauriRuntime() ? (
                    <button
                      type="button"
                      disabled={fileImporting}
                      onClick={() => void handleTauriFileImport()}
                      className="flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-stone-700 px-6 py-10 text-center transition hover:border-amber-500/60 disabled:cursor-wait disabled:opacity-70"
                    >
                      {fileImporting ? (
                        <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
                      ) : (
                        <Upload className="h-6 w-6 text-amber-400" />
                      )}
                      <span className="text-xs font-medium text-stone-200">
                        {fileImporting ? t('正在流式导入…') : t('选择本地 MOD 文件或压缩包')}
                      </span>
                      <span className="text-[11px] text-stone-500">
                        {fileImporting && fileImportProgress && fileImportProgress.totalBytes > 0
                          ? t('已读取 {pct}% · 已解包 {count} 个资源', {
                              pct: Math.min(
                                100,
                                Math.round(
                                  (fileImportProgress.bytesRead / fileImportProgress.totalBytes) * 100
                                )
                              ),
                              count: fileImportProgress.assetCount,
                            })
                          : t('支持 .jyx3mod.json、catalog.json、.zip 与 .7z 模组压缩包')}
                      </span>
                    </button>
                  ) : (
                    <label
                      tabIndex={0}
                      role="button"
                      className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-stone-700 px-6 py-10 text-center transition hover:border-amber-500/60 ${fileImporting ? 'pointer-events-none opacity-70' : ''}`}
                    >
                      {fileImporting ? (
                        <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
                      ) : (
                        <Upload className="h-6 w-6 text-amber-400" />
                      )}
                      <span className="text-xs font-medium text-stone-200">
                        {fileImporting ? t('正在流式导入…') : t('选择本地 MOD 文件或 .zip 压缩包')}
                      </span>
                      <span className="text-[11px] text-stone-500">
                        {fileImporting && fileImportProgress && fileImportProgress.totalBytes > 0
                          ? t('已读取 {pct}% · 已解包 {count} 个资源', {
                              pct: Math.min(
                                100,
                                Math.round(
                                  (fileImportProgress.bytesRead / fileImportProgress.totalBytes) * 100
                                )
                              ),
                              count: fileImportProgress.assetCount,
                            })
                          : t('支持 .jyx3mod.json 单包、catalog.json 清单与 .zip 模组压缩包')}
                      </span>
                      <input type="file" accept=".json,.zip,.7z" disabled={fileImporting} onChange={handleFileUpload} className="hidden" />
                    </label>
                  )
                )}
              </>
            )}
          </div>
        )}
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
