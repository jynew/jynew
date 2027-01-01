import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileArchive,
  FolderOpen,
  Loader2,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';
import { validateMod } from '../../core/mod/validateMod';
import type { ModPackage } from '../../core/schema/modSchema';
import {
  JYX3_STEAM_APP_ID,
  JYX3_WORKSHOP_COMPAT_TAG,
  STEAM_PUBLISH_VISIBILITY_OPTIONS,
  type SteamPublishProgress,
  type SteamPublishVisibility,
  type SteamWorkshopStatus,
} from '../../core/store/steamWorkshop';
import { isLocalModAssetPath } from '../../assets/assetResolver';
import {
  getSteamWorkshopPublishProgress,
  getSteamWorkshopStatus,
  openSteamExternalUrl,
  pickSteamWorkshopProjectDir,
  pickSteamWorkshopUploadFile,
  readProjectSteamPublishMeta,
  reconnectSteamWorkshop,
  startPublishProjectToSteamWorkshop,
} from '../../platform/steamWorkshop';
import { useModStore } from '../../store/modStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { SteamIcon } from '../game/Ink';
import { t as tr } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

export interface SteamWorkshopPublishModalProps {
  mod: ModPackage;
  projectPath?: string;
  /** Optional hook to save/persist the project to disk and return the saved disk path before publishing. */
  ensureSavedProjectPath?: () => Promise<
    { ok: true; projectPath: string } | { ok: false; error: string }
  >;
  initialPublishedFileId?: string;
  initialVisibility?: SteamPublishVisibility;
  onPublished?: (publishedFileId: string) => void;
  onClose: () => void;
}

export const SteamWorkshopPublishModal: React.FC<SteamWorkshopPublishModalProps> = ({
  mod,
  projectPath,
  ensureSavedProjectPath,
  initialPublishedFileId,
  initialVisibility,
  onPublished,
  onClose,
}) => {
  useLocale();
  const syncSteamWorkshopSource = useModStore((s) => s.syncSteamWorkshopSource);

  const [steamStatus, setSteamStatus] = useState<SteamWorkshopStatus | null>(null);
  const [checkingSteam, setCheckingSteam] = useState(true);
  const [mode, setMode] = useState<'new' | 'update'>(() =>
    initialPublishedFileId ? 'update' : 'new'
  );
  const [existingId, setExistingId] = useState(() => initialPublishedFileId ?? '');
  const [title, setTitle] = useState(mod.meta.name || '');
  const [description, setDescription] = useState(mod.meta.description || '');
  const [visibility, setVisibility] = useState<SteamPublishVisibility>(
    initialVisibility ?? 'public'
  );
  const [tagsText, setTagsText] = useState(() =>
    Array.from(new Set([JYX3_WORKSHOP_COMPAT_TAG, ...(mod.meta.tags ?? [])])).join(', ')
  );
  const [previewPath, setPreviewPath] = useState(() => {
    const cover = mod.jyx2Meta?.titleBgUrl;
    return cover && isLocalModAssetPath(cover) ? cover : '';
  });
  const [changeNote, setChangeNote] = useState(tr('v{val} 更新发布', { val: mod.meta.version || '1.0.0' }));
  const [sourceKind, setSourceKind] = useState<'dir' | 'file'>('dir');
  const [customSourcePath, setCustomSourcePath] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<SteamPublishProgress | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const backdropMouseDownRef = useRef(false);

  const validation = useMemo(() => validateMod(mod), [mod]);

  useEffect(() => {
    let alive = true;
    setCheckingSteam(true);
    void Promise.all([
      getSteamWorkshopStatus(),
      projectPath ? readProjectSteamPublishMeta(projectPath) : Promise.resolve(null),
    ])
      .then(([status, meta]) => {
        if (!alive) return;
        setSteamStatus(status);
        if (meta?.publishedFileId) {
          setMode('update');
          setExistingId(initialPublishedFileId || meta.publishedFileId);
          if (meta.title) setTitle(meta.title);
          if (meta.visibility) setVisibility(initialVisibility ?? meta.visibility);
          if (meta.tags?.length) setTagsText(meta.tags.join(', '));
          if (meta.previewImagePath) setPreviewPath(meta.previewImagePath);
        }
      })
      .finally(() => {
        if (alive) setCheckingSteam(false);
      });
    return () => {
      alive = false;
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [projectPath, initialPublishedFileId, initialVisibility]);

  useEscapeKey(() => {
    if (!submitting) onClose();
  });

  const handleReconnect = async () => {
    setCheckingSteam(true);
    try {
      const next = await reconnectSteamWorkshop();
      setSteamStatus(next);
    } finally {
      setCheckingSteam(false);
    }
  };

  const handlePublish = async () => {
    setLocalError(null);
    if (!title.trim()) {
      setLocalError(tr('请填写发布到创意工坊的作品标题'));
      return;
    }
    if (mode === 'update' && !/^\d+$/.test(existingId.trim())) {
      setLocalError(tr('更新模式需要填写有效的纯数字 Steam 创意工坊作品 ID'));
      return;
    }

    setSubmitting(true);
    try {
      let resolvedPath = '';
      if (sourceKind === 'file') {
        resolvedPath = customSourcePath.trim();
        if (!resolvedPath) {
          setLocalError(tr('请先选择要上传的 .jyx3mod.json / .json / .zip 文件'));
          setSubmitting(false);
          return;
        }
      } else if (customSourcePath.trim()) {
        resolvedPath = customSourcePath.trim();
      } else {
        resolvedPath = projectPath?.trim() || '';
        if (ensureSavedProjectPath) {
          const saved = await ensureSavedProjectPath();
          if (!saved.ok) {
            setLocalError(saved.error || tr('发布前未能将工程保存到本地磁盘目录，请先保存本地工程'));
            setSubmitting(false);
            return;
          }
          resolvedPath = saved.projectPath;
        }
        if (!resolvedPath) {
          setLocalError(tr('当前工程尚未绑定本地磁盘路径，请先保存为本地磁盘工程后再发布'));
          setSubmitting(false);
          return;
        }
      }

      const tags = tagsText
        .split(/[,，;\n]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      const initial = await startPublishProjectToSteamWorkshop({
        projectPath: resolvedPath,
        title: title.trim(),
        description: description.trim(),
        visibility,
        tags,
        changeNote: changeNote.trim() || undefined,
        previewImagePath: previewPath.trim() || undefined,
        existingPublishedFileId: mode === 'update' ? existingId.trim() : undefined,
        modId: mod.meta.id,
        modVersion: mod.meta.version,
      });
      setProgress(initial);

      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
      }
      pollTimerRef.current = window.setInterval(() => {
        void getSteamWorkshopPublishProgress(initial.jobId).then((cur) => {
          if (!cur) return;
          setProgress(cur);
          if (cur.phase === 'done' || cur.phase === 'error') {
            if (pollTimerRef.current !== null) {
              window.clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            }
            setSubmitting(false);
            // Also after a failed upload: the item already exists, so a retry must update it.
            if (cur.publishedFileId) {
              setMode('update');
              setExistingId(cur.publishedFileId);
            }
            if (cur.phase === 'done') {
              void syncSteamWorkshopSource();
              if (cur.publishedFileId) {
                onPublished?.(cur.publishedFileId);
              }
            }
          }
        });
      }, 350);
    } catch (err) {
      setLocalError((err as Error).message || tr('发起发布失败'));
      setSubmitting(false);
    }
  };

  const progressPct =
    progress && progress.bytesTotal > 0
      ? Math.min(100, Math.round((progress.bytesProcessed / progress.bytesTotal) * 100))
      : progress?.phase === 'done'
        ? 100
        : null;

  return (
    <div
      data-testid="steam-workshop-publish-modal"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/80 p-4"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropMouseDownRef.current && e.target === e.currentTarget && !submitting) {
          onClose();
        }
        backdropMouseDownRef.current = false;
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-[#14161e] text-xs text-stone-100 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-800 bg-[#191c27] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <SteamIcon className="h-5 w-5 text-sky-300" />
            <div>
              <h2 className="text-sm font-bold text-amber-200">{tr('发布工程到 Steam 创意工坊')}</h2>
              <p className="text-[11px] text-stone-400">
                {tr('目标 AppID')} {steamStatus?.appId ?? JYX3_STEAM_APP_ID} {tr('· PC 本地客户端专属功能')}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label={tr('关闭发布窗口')}
            className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-stone-300 hover:border-amber-500 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Steam Connection Status */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
              steamStatus?.sdkConnected
                ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
                : 'border-amber-500/40 bg-amber-950/25 text-amber-200'
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    steamStatus?.sdkConnected ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                {checkingSteam
                  ? tr('正在检测本地 Steam 客户端状态…')
                  : steamStatus?.sdkConnected
                    ? tr('Steam 客户端已直连{val}', { val: steamStatus.steamId ? ` (SteamID: ${steamStatus.steamId})` : '' })
                    : tr('尚未连接到运行中的 Steam 客户端')}
              </div>
              {steamStatus?.message && !checkingSteam && (
                <p className="mt-0.5 text-[11px] opacity-85">{steamStatus.message}</p>
              )}
            </div>
            <button
              type="button"
              disabled={checkingSteam || submitting}
              onClick={() => void handleReconnect()}
              className="flex shrink-0 items-center gap-1 rounded-lg border border-stone-700 bg-stone-900/90 px-2.5 py-1 text-[11px] text-stone-200 hover:border-amber-400 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${checkingSteam ? 'animate-spin' : ''}`} />
              {tr('重连 Steam')}
            </button>
          </div>

          {/* Schema Validation Warning */}
          {!validation.valid && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 px-3.5 py-2.5 text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div>
                <div className="font-semibold">
                  {tr('当前 MOD 存在')} {validation.errors.length} {tr('处 Schema 校验错误')}
                </div>
                <div className="mt-0.5 text-[11px] text-rose-300/90">
                  {validation.errors[0]?.path}: {validation.errors[0]?.message}{tr('（建议先修复后再公开）')}
                </div>
              </div>
            </div>
          )}

          {/* Publish Source Selector (#row349) */}
          <div className="space-y-2 rounded-xl border border-stone-800 bg-stone-950/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-stone-200">{tr('上传内容来源')}</span>
              <span className="text-[10px] text-emerald-300/90">
                {tr('同盘硬链接整理上传，不复制全工程到 C 盘')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setSourceKind('dir');
                  setCustomSourcePath('');
                }}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] transition ${
                  sourceKind === 'dir'
                    ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                    : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
                }`}
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>{tr('工程目录上传')}</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setSourceKind('file');
                  setCustomSourcePath('');
                  if (previewPath && !/^([a-zA-Z]:[\\/]|\/)/.test(previewPath)) {
                    setPreviewPath('');
                  }
                }}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] transition ${
                  sourceKind === 'file'
                    ? 'border-sky-400 bg-sky-500/15 text-sky-100'
                    : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
                }`}
              >
                <FileArchive className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span>{tr('单个 JSON / ZIP 文件上传')}</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 truncate rounded-lg border border-stone-800 bg-stone-900/80 px-2.5 py-1.5 font-mono text-[10px] text-stone-300">
                {sourceKind === 'file'
                  ? customSourcePath || tr('尚未选择文件')
                  : customSourcePath || projectPath || tr('当前编辑器工程目录（发布前自动保存）')}
              </div>
              {sourceKind === 'dir' ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    void pickSteamWorkshopProjectDir(tr('选择要上传的 MOD 工程目录')).then((p) => {
                      if (!p) return;
                      setCustomSourcePath(p);
                      void readProjectSteamPublishMeta(p).then((meta) => {
                        if (meta?.publishedFileId) {
                          setMode('update');
                          setExistingId(meta.publishedFileId);
                        }
                      });
                    });
                  }}
                  className="shrink-0 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-[11px] text-stone-200 hover:border-amber-400"
                >
                  {tr('选择其他目录')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    void pickSteamWorkshopUploadFile(tr('选择要上传的 JSON / ZIP 文件')).then((p) => {
                      if (!p) return;
                      setCustomSourcePath(p);
                      void readProjectSteamPublishMeta(p).then((meta) => {
                        if (meta?.publishedFileId) {
                          setMode('update');
                          setExistingId(meta.publishedFileId);
                        }
                      });
                    });
                  }}
                  className="shrink-0 rounded-lg border border-sky-600/60 bg-sky-950/40 px-2.5 py-1.5 text-[11px] text-sky-200 hover:border-sky-400"
                >
                  {tr('选择 JSON / ZIP')}
                </button>
              )}
            </div>
          </div>

          {/* Publish Mode */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setMode('new')}
              className={`rounded-xl border px-3 py-2 text-left transition ${
                mode === 'new'
                  ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                  : 'border-stone-800 bg-stone-900/70 text-stone-400 hover:text-stone-200'
              }`}
            >
              <div className="font-semibold">{tr('发布为新作品')}</div>
              <div className="mt-0.5 text-[10px] opacity-75">
                {tr('在 Steam 创意工坊创建全新 PublishedFileID')}
              </div>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setMode('update')}
              className={`rounded-xl border px-3 py-2 text-left transition ${
                mode === 'update'
                  ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                  : 'border-stone-800 bg-stone-900/70 text-stone-400 hover:text-stone-200'
              }`}
            >
              <div className="font-semibold">{tr('更新已有工坊作品')}</div>
              <div className="mt-0.5 text-[10px] opacity-75">
                {tr('推送新版本到当前账号已发布的工坊条目')}
              </div>
            </button>
          </div>

          {mode === 'update' && (
            <div>
              <label className="mb-1 block font-medium text-stone-300">
                {tr('已有创意工坊作品 ID (PublishedFileID)')}
              </label>
              <input
                value={existingId}
                disabled={submitting}
                onChange={(e) => setExistingId(e.target.value)}
                placeholder={tr('例如 3788256066（首次发布后会自动记住）')}
                className="w-full rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 font-mono text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          )}

          {/* Title & Visibility */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-stone-300">{tr('作品标题 *')}</label>
              <input
                value={title}
                disabled={submitting}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={tr('展示在 Steam 创意工坊的名称')}
                className="w-full rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-stone-300">{tr('可见性')}</label>
              <select
                value={visibility}
                disabled={submitting}
                onChange={(e) => setVisibility(e.target.value as SteamPublishVisibility)}
                className="w-full rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              >
                {STEAM_PUBLISH_VISIBILITY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {tr(opt.label)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="mb-1 block font-medium text-stone-300">{tr('作品简介')}</label>
            <textarea
              rows={4}
              value={description}
              disabled={submitting}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={tr('介绍你的武侠世界观、剧情特色、安装/游玩说明（支持 Steam BBCode）…')}
              className="w-full resize-y rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-xs leading-relaxed text-stone-100 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {/* Tags & Preview */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-stone-300">
                {tr('工坊标签（逗号分隔，自动附加「{tag}」）', { tag: JYX3_WORKSHOP_COMPAT_TAG })}
              </label>
              <input
                value={tagsText}
                disabled={submitting}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder={tr('V2.0, wuxia, rpg, story')}
                className="w-full rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-stone-300">
                {tr('封面预览图路径（可选，PNG/JPG &lt; 1 MB）')}
              </label>
              <input
                value={previewPath}
                disabled={submitting}
                onChange={(e) => setPreviewPath(e.target.value)}
                placeholder={tr('工程相对路径 assets/ui/cover.png 或绝对路径')}
                className="w-full rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 font-mono text-[11px] text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Change Note */}
          <div>
            <label className="mb-1 block font-medium text-stone-300">{tr('本次更新日志 (Change Note)')}</label>
            <textarea
              rows={3}
              value={changeNote}
              disabled={submitting}
              onChange={(e) => setChangeNote(e.target.value)}
              placeholder={tr('例如 v1.0.0 首次发布 / 新增场景与武学')}
              className="w-full resize-y rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {projectPath && (
            <div className="rounded-lg border border-stone-800 bg-stone-950/70 px-3 py-2 font-mono text-[11px] text-stone-400">
              {tr('本地工程目录：')}{projectPath}
            </div>
          )}

          {/* Error Box */}
          {localError && (
            <div className="rounded-xl border border-rose-500/50 bg-rose-950/40 px-3.5 py-2.5 text-rose-200">
              {localError}
            </div>
          )}

          {/* Live Publish Progress */}
          {progress && (
            <div
              className={`space-y-2 rounded-xl border px-4 py-3 ${
                progress.phase === 'done'
                  ? 'border-emerald-500/50 bg-emerald-950/30 text-emerald-100'
                  : progress.phase === 'error'
                    ? 'border-rose-500/50 bg-rose-950/35 text-rose-200'
                    : 'border-sky-500/40 bg-sky-950/25 text-sky-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="flex items-center gap-2">
                  {progress.phase === 'done' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : progress.phase === 'error' ? (
                    <AlertTriangle className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-sky-300" />
                  )}
                  {progress.statusLabel}
                </span>
                {progressPct !== null && <span className="font-mono">{progressPct}%</span>}
              </div>

              {progress.phase !== 'done' && progress.phase !== 'error' && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-800">
                  <div
                    className="h-full bg-sky-400 transition-all duration-300"
                    style={{ width: `${progressPct ?? 35}%` }}
                  />
                </div>
              )}

              {progress.error && <p className="text-[11px] text-rose-300">{progress.error}</p>}

              {progress.publishedFileId && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                  <span className="font-mono text-stone-300">
                    {tr('工坊 ID:')} {progress.publishedFileId}
                  </span>
                  {progress.workshopUrl && (
                    <button
                      type="button"
                      onClick={() => void openSteamExternalUrl(progress.workshopUrl!, true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-500/50 bg-sky-500/15 px-2.5 py-1 text-sky-200 hover:bg-sky-500/25"
                    >
                      <ExternalLink className="h-3 w-3" />
                      {tr('打开 Steam 作品页')}
                    </button>
                  )}
                  {progress.needsLegalAgreement && progress.legalAgreementUrl && (
                    <button
                      type="button"
                      onClick={() => void openSteamExternalUrl(progress.legalAgreementUrl!, true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/60 bg-amber-500/20 px-2.5 py-1 text-amber-200 hover:bg-amber-500/30"
                    >
                      <ExternalLink className="h-3 w-3" />
                      {tr('同意 Steam 创意工坊协议')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-stone-800 bg-[#191c27] px-5 py-3">
          <span className="text-[11px] text-stone-400">
            {tr('上传将打包完整的《群侠传，启动！》工程文件与自定义资产，其他 PC 玩家订阅后可直接在首页启动。')}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-200 hover:border-stone-500 disabled:opacity-40"
            >
              {tr('关闭')}
            </button>
            <button
              type="button"
              disabled={submitting || !title.trim()}
              onClick={() => void handlePublish()}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <UploadCloud className="h-3.5 w-3.5" />
              )}
              {mode === 'update' ? tr('更新到 Steam 创意工坊') : tr('发布到 Steam 创意工坊')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
