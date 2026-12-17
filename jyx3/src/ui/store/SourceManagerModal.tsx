import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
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
  Plus,
  RefreshCw,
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
  openSteamExternalUrl,
} from '../../platform/steamWorkshop';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { type SourcePreviewResult, useModStore } from '../../store/modStore';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';

interface SourceManagerModalProps {
  initialTab?: 'list' | 'add';
  onClose: () => void;
}

type AddMode = 'remote' | 'local-dir' | 'json' | 'file';

const KIND_LABELS: Record<ModSourceKind, string> = {
  builtin: '内置',
  remote: '远程',
  'inline-json': 'JSON',
  local: '本地工程',
  'local-dir': '本地目录',
  'steam-workshop': 'Steam 创意工坊',
};

export const SourceManagerModal: React.FC<SourceManagerModalProps> = ({
  initialTab = 'list',
  onClose,
}) => {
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
    syncLocalWorkspace,
    exportSourcesJson,
    importSourcesJson,
  } = useModStore();
  const { activeProject, setActiveProjectBinding } = useEditorStore();

  const [section, setSection] = useState<'list' | 'add'>(initialTab);
  const [pendingRemoveSource, setPendingRemoveSource] = useState<ModSourceState | null>(null);
  const [removingSource, setRemovingSource] = useState(false);
  const [addMode, setAddMode] = useState<AddMode>('remote');
  const [caps, setCaps] = useState<LocalWorkspaceCapabilities>({
    hasDiskBridge: false,
    hasDirectoryPicker: false,
    runtimeKind: 'browser',
  });

  const [remoteName, setRemoteName] = useState('');
  const [remoteUrl, setRemoteUrl] = useState('');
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
      const res = await addRemoteSource({ name: remoteName, url: remoteUrl });
      if (!res.ok) {
        setRemotePreview({ ok: false, error: res.error });
        pushToast(res.error || '添加失败', 'warn');
        return;
      }
      pushToast('已添加远程数据源（只读，可克隆到本地编辑）', 'success');
      setRemoteName('');
      setRemoteUrl('');
      setRemotePreview(null);
      setSection('list');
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
        pushToast(res.error || '添加本地目录源失败', 'warn');
        return;
      }
      pushToast('已添加本地目录数据源', 'success');
      setLocalName('');
      setLocalPath('');
      setLocalHandleKey(undefined);
      setLocalPreview(null);
      setSection('list');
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
      pushToast(res.error || '添加失败', 'warn');
      return;
    }
    pushToast('已添加 JSON 数据源', 'success');
    setJsonName('');
    setJsonText('');
    setJsonPreview(null);
    setSection('list');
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
        pushToast(`已导入【${modPkg.meta.name}】到本地工程工作区`, 'success');
        setSection('list');
        return;
      }

      const catCheck = parseModSourcePayload(raw, undefined, file.name.replace(/\.json$/i, ''));
      if (catCheck.ok) {
        const added = addInlineJsonSource({
          name: catCheck.catalog.sourceName,
          rawJson: text,
        });
        if (added.ok) {
          pushToast(`已导入【${catCheck.catalog.sourceName}】`, 'success');
          setSection('list');
          return;
        }
      }

      pushToast('不支持的 JSON 格式', 'warn');
    } catch {
      pushToast('JSON 解析失败', 'warn');
    } finally {
      e.target.value = '';
    }
  };

  const handleImportSubscriptions = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await importSourcesJson(await file.text());
      if (!res.ok) pushToast(res.error || '导入失败', 'warn');
      else pushToast(`已导入 ${res.added} 个数据源`, 'success');
    } finally {
      e.target.value = '';
    }
  };

  const copyText = (txt: string, tip: string) => {
    void navigator.clipboard?.writeText(txt).then(() => pushToast(tip, 'info'));
  };

  return (
    <div role="dialog" data-game-scope="sources" data-layer="50" className="library-admin fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4 backdrop-blur-sm">
      <div className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-[#12141b] shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-800 bg-[#171a23] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-amber-400" />
            <h2 className="jyx2-font text-lg font-bold text-amber-300">数据源管理</h2>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-stone-700 bg-stone-900 p-0.5 text-xs">
              <button
                data-command="prev" onClick={() => setSection('list')}
                className={`rounded-md px-2.5 py-1 transition ${
                  section === 'list'
                    ? 'bg-amber-500/25 font-medium text-amber-200'
                    : 'text-stone-400 hover:text-white'
                }`}
              >
                已添加 ({sources.length})
              </button>
              <button
                data-command="next" onClick={() => setSection('add')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                  section === 'add'
                    ? 'bg-amber-500/25 font-medium text-amber-200'
                    : 'text-stone-400 hover:text-white'
                }`}
              >
                <Plus className="h-3 w-3" /> 添加
              </button>
            </div>
            <button
              data-command="back" data-default onClick={onClose}
              aria-label="关闭数据源管理"
              className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-stone-300 hover:border-amber-500"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div data-scroll="" className="flex-1 overflow-y-auto p-4">
          {section === 'list' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[11px] text-stone-400">
                  远程 / 内置源为只读模式（需克隆到本地编辑）；本地工程与本地目录源可直接编辑。
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      downloadJsonFile('jyx3-mod-sources.json', JSON.parse(exportSourcesJson()))
                    }
                    className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-stone-200 hover:border-stone-500"
                  >
                    <Download className="h-3.5 w-3.5" /> 导出
                  </button>
                  <label tabIndex={0} role="button" className="flex cursor-pointer items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-stone-200 hover:border-stone-500">
                    <Upload className="h-3.5 w-3.5" /> 导入
                    <input
                      type="file"
                      accept=".json"
                      onChange={handleImportSubscriptions}
                      className="hidden"
                    />
                  </label>
                  <button
                    disabled={syncingAll}
                    onClick={() => void refreshAllSources(customMods)}
                    className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
                    同步
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {sources.map((st) => {
                  const { config } = st;
                  const canDelete =
                    config.kind === 'remote' ||
                    config.kind === 'inline-json' ||
                    config.kind === 'local-dir';
                  return (
                    <div
                      key={config.id}
                      className={`rounded-xl border p-3 transition ${
                        config.enabled
                          ? 'border-stone-700/80 bg-[#171923]'
                          : 'border-stone-800/60 bg-stone-950/60 opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="jyx2-font text-sm font-bold text-white">
                              {config.name}
                            </span>
                            <span className="rounded bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-300">
                              {KIND_LABELS[config.kind]}
                            </span>
                            <span className="text-[11px] text-amber-300">{st.mods.length} 个</span>
                            {st.status === 'loading' && (
                              <Loader2 className="h-3 w-3 animate-spin text-sky-300" />
                            )}
                            {st.status === 'ready' && (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                            )}
                            {(st.status === 'error' || st.status === 'needs-permission') && (
                              <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
                            )}
                          </div>
                          {(config.url || config.localPath) && (
                            <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-stone-500">
                              <span className="truncate">{config.url || config.localPath}</span>
                              <button
                                onClick={() =>
                                  copyText((config.url || config.localPath)!, '已复制路径/URL')
                                }
                                className="shrink-0 hover:text-amber-300"
                              >
                                <ClipboardCopy className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                          {st.error && (
                            <div className="mt-1.5 text-xs text-amber-300">{st.error}</div>
                          )}
                          {config.kind === 'steam-workshop' && (
                            <div className="mt-2 space-y-2 rounded-lg border border-stone-800 bg-stone-950/70 p-2.5 text-[11px]">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span
                                  className={
                                    steamStatus?.sdkConnected
                                      ? 'text-emerald-300'
                                      : 'text-amber-200/90'
                                  }
                                >
                                  {steamStatus?.message ||
                                    'PC 本地版专属数据源：自动读取 Steam 创意工坊与本地订阅目录'}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    disabled={reconnectingSteam}
                                    onClick={async () => {
                                      setReconnectingSteam(true);
                                      try {
                                        const res = await reconnectSteamWorkshop();
                                        pushToast(
                                          res?.sdkConnected
                                            ? '已直连本地 Steam 客户端并刷新创意工坊'
                                            : '未检测到 Steam 会话，已刷新在线与本地工坊目录',
                                          res?.sdkConnected ? 'success' : 'info'
                                        );
                                      } finally {
                                        setReconnectingSteam(false);
                                      }
                                    }}
                                    className="rounded-md border border-stone-700 bg-stone-900 px-2 py-0.5 text-[11px] text-stone-200 hover:border-amber-400 disabled:opacity-50"
                                  >
                                    {reconnectingSteam ? '连接中…' : '重连 Steam'}
                                  </button>
                                  <button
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
                                    <ExternalLink className="h-3 w-3" /> 打开工坊
                                  </button>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <input
                                  value={customSteamDir}
                                  onChange={(e) => setCustomSteamDir(e.target.value)}
                                  placeholder="自定义本地 Steam 工坊目录（留空则自动探测 Steam 库）"
                                  className="min-w-0 flex-1 rounded-md border border-stone-700 bg-stone-900 px-2 py-1 font-mono text-[11px] text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                                />
                                <button
                                  onClick={async () => {
                                    await setSteamCustomWorkshopDir(customSteamDir);
                                    pushToast(
                                      customSteamDir.trim()
                                        ? '已更新 Steam 创意工坊自定义目录并重新扫描'
                                        : '已恢复自动探测 Steam 库目录',
                                      'success'
                                    );
                                  }}
                                  className="shrink-0 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/25"
                                >
                                  应用目录
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {st.status === 'needs-permission' && config.kind === 'local-dir' && (
                            <button
                              onClick={async () => {
                                const res = await authorizeAndRefreshLocalDirSource(config.id);
                                if (res.ok) {
                                  pushToast(`已重新授权并刷新【${config.name}】`, 'success');
                                } else if (res.error && !res.error.includes('取消')) {
                                  pushToast(res.error, 'warn');
                                }
                              }}
                              className="flex items-center gap-1 rounded-lg border border-amber-500/60 bg-amber-500/20 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-500/30"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" /> 授权并刷新
                            </button>
                          )}
                          <button
                            onClick={() => toggleSourceEnabled(config.id)}
                            className={`rounded-lg border px-2 py-1 text-xs ${
                              config.enabled
                                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                                : 'border-stone-700 bg-stone-900 text-stone-400'
                            }`}
                          >
                            {config.enabled ? '启用' : '停用'}
                          </button>
                          {config.kind !== 'local' && (
                            <button
                              onClick={() => void refreshSource(config.id)}
                              aria-label={`刷新 ${config.name}`}
                              className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-stone-300 hover:border-amber-500"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 ${
                                  st.status === 'loading' ? 'animate-spin' : ''
                                }`}
                              />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              onClick={() => setPendingRemoveSource(st)}
                              aria-label={`移除 ${config.name}`}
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
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { id: 'remote', label: '远程 URL', icon: Globe },
                    { id: 'local-dir', label: '本地目录源', icon: FolderOpen },
                    { id: 'json', label: 'JSON 清单', icon: FileJson },
                    { id: 'file', label: '本地文件', icon: Upload },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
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
                    placeholder="名称（可选）"
                    className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-sm text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                  />
                  <input
                    value={remoteUrl}
                    onChange={(e) => setRemoteUrl(e.target.value)}
                    placeholder="URL（catalog.json 或 .jyx3mod.json）"
                    className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 font-mono text-xs text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      disabled={remoteLoading || !remoteUrl.trim()}
                      onClick={() => void handlePreviewRemote()}
                      className="flex items-center gap-1.5 rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-200 hover:border-amber-500 disabled:opacity-50"
                    >
                      {remoteLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                      预览
                    </button>
                    <button
                      disabled={remoteLoading || !remoteUrl.trim()}
                      onClick={() => void handleAddRemote()}
                      className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      添加
                    </button>
                    <button
                      onClick={() => setShowTemplate((v) => !v)}
                      className="ml-auto text-xs text-amber-300/90 hover:underline"
                    >
                      {showTemplate ? '收起模板' : '格式模板'}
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
                        ? `✓ ${remotePreview.sourceName}（${remotePreview.modsCount} 个 MOD）`
                        : `✗ ${remotePreview.error}`}
                    </div>
                  )}

                  {showTemplate && (
                    <div className="space-y-2 rounded-xl border border-stone-800 bg-black/60 p-3">
                      <div className="flex items-center justify-between text-xs text-stone-400">
                        <span>catalog.json 示例</span>
                        <button
                          onClick={() => copyText(MOD_SOURCE_TEMPLATE_JSON, '已复制模板')}
                          className="text-amber-300 hover:underline"
                        >
                          复制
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
                  <p className="text-[11px] text-stone-400">
                    挂载包含多个本地 MOD 工程子目录（含 <code className="text-amber-300">mod.manifest.json</code>）、
                    <code className="text-amber-300">.jyx3mod.json</code> 或本地{' '}
                    <code className="text-amber-300">catalog.json</code> 的磁盘目录，支持直接读取、编辑与热重载。
                  </p>
                  <input
                    value={localName}
                    onChange={(e) => setLocalName(e.target.value)}
                    placeholder="数据源显示名称（可选）"
                    className="w-full rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-sm text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                  />

                  {caps.hasDirectoryPicker && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        disabled={localLoading}
                        onClick={() => void handlePickLocalDir()}
                        className="flex items-center gap-1.5 rounded-xl border border-amber-500/50 bg-amber-500/15 px-3.5 py-2 font-medium text-amber-200 hover:bg-amber-500/25"
                      >
                        <FolderOpen className="h-4 w-4" /> 选择本地文件夹...
                      </button>
                      {localHandleKey && (
                        <span className="text-emerald-300">✓ 已授权浏览器文件夹句柄</span>
                      )}
                    </div>
                  )}

                  {caps.hasDiskBridge && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <HardDrive className="h-3.5 w-3.5 text-stone-400" />
                        <span className="text-stone-300">或填写本地磁盘目录路径：</span>
                        {caps.defaultWorkspaceDir && (
                          <button
                            onClick={() => {
                              setLocalPath(caps.defaultWorkspaceDir!);
                              setLocalHandleKey(undefined);
                            }}
                            className="ml-auto text-amber-300 hover:underline"
                          >
                            填入默认工作区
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
                      disabled={localLoading || (!localPath.trim() && !localHandleKey)}
                      onClick={() => void handlePreviewLocalDir()}
                      className="flex items-center gap-1.5 rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-200 hover:border-amber-500 disabled:opacity-50"
                    >
                      {localLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                      扫描预览
                    </button>
                    <button
                      disabled={localLoading || (!localPath.trim() && !localHandleKey)}
                      onClick={() => void handleAddLocalDir()}
                      className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      添加本地目录源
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
                        ? `✓ ${localPreview.sourceName}（扫描到 ${localPreview.modsCount} 个 MOD）`
                        : `✗ ${localPreview.error}`}
                    </div>
                  )}
                </div>
              )}

              {addMode === 'json' && (
                <div className="space-y-3 rounded-xl border border-stone-800 bg-stone-950/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      value={jsonName}
                      onChange={(e) => setJsonName(e.target.value)}
                      placeholder="名称（可选）"
                      className="flex-1 rounded-xl border border-stone-700 bg-stone-900 px-3 py-1.5 text-sm text-white placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      onClick={() => setJsonText(MOD_SOURCE_TEMPLATE_JSON)}
                      className="text-xs text-amber-300 hover:underline"
                    >
                      填入示例
                    </button>
                  </div>
                  <textarea
                    value={jsonText}
                    onChange={(e) => setJsonText(e.target.value)}
                    rows={7}
                    placeholder="粘贴 catalog.json 或 .jyx3mod.json..."
                    className="w-full rounded-xl border border-stone-700 bg-stone-900 p-3 font-mono text-xs text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      disabled={!jsonText.trim()}
                      onClick={handlePreviewJson}
                      className="rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-200 hover:border-amber-500 disabled:opacity-50"
                    >
                      预览
                    </button>
                    <button
                      disabled={!jsonText.trim()}
                      onClick={handleAddJson}
                      className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      添加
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
                        ? `✓ ${jsonPreview.sourceName}（${jsonPreview.modsCount} 个 MOD）`
                        : `✗ ${jsonPreview.error}`}
                    </div>
                  )}
                </div>
              )}

              {addMode === 'file' && (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-700 bg-stone-950/60 px-6 py-10 text-center">
                  <Upload className="h-7 w-7 text-amber-400" />
                  <p className="mt-2.5 text-xs text-stone-300">
                    选择 <code>.jyx3mod.json</code> 或 <code>catalog.json</code>
                  </p>
                  <label tabIndex={0} role="button" className="mt-3 cursor-pointer rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400">
                    选择文件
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
            title={cfg.kind === 'local-dir' ? '移除本地目录数据源' : '移除数据源'}
            targetName={cfg.name}
            targetKindLabel={KIND_LABELS[cfg.kind]}
            localPath={
              cfg.localPath ||
              (cfg.fsHandleKey ? `${cfg.name}（本地授权目录）` : cfg.url)
            }
            supportsDeleteLocalFiles={supportsDeleteDisk}
            keepFilesDescription="仅从数据源列表取消挂载，本地磁盘上的目录与 MOD 文件保持完好。"
            deleteFilesWarning="危险操作：将移除该数据源，并永久删除本地磁盘上该 MOD 工程目录中的文件，此操作无法撤销！"
            nonDiskNotice={
              cfg.kind === 'local-dir'
                ? '移除本地目录数据源仅取消挂载，不会删除本地磁盘上的任何文件。如需删除单个 MOD 工程文件，请在 MOD 卡片上操作。'
                : '仅从数据源列表中移除该订阅配置，不影响已克隆到本地的 MOD 工程。'
            }
            confirmLabelWhenKeeping="仅移除数据源（保留本地文件）"
            confirmLabelWhenDeletingFiles="确认并删除本地文件"
            confirmLabelWhenNonDisk="确认移除数据源"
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
                    pushToast(res.error || '删除本地文件失败', 'warn');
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
                    ? `已移除数据源【${cfg.name}】并删除本地文件`
                    : `已移除数据源【${cfg.name}】（本地文件已保留）`,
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
