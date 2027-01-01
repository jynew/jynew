import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileEdit,
  FolderOpen,
  FileArchive,
  Loader2,
  Save,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type { ModPackage } from '../../core/schema/modSchema';
import { t } from '../../core/i18n';
import { type ModCatalogEntry } from '../../core/store/modSourceSchema';
import {
  formatSteamCount,
  getWorkshopRatingPercent,
  getWorkshopStatusTags,
  getWorkshopVisibilityBadge,
  JYX3_WORKSHOP_COMPAT_TAG,
  STEAM_PUBLISH_VISIBILITY_OPTIONS,
  type SteamPublishProgress,
  type SteamPublishVisibility,
} from '../../core/store/steamWorkshop';
import {
  openLocalProjectFromPath,
  readModPackageFromLocalEntry,
} from '../../platform/localWorkspace';
import {
  getSteamWorkshopPublishProgress,
  openSteamExternalUrl,
  pickSteamWorkshopProjectDir,
  pickSteamWorkshopUploadFile,
  readProjectSteamPublishMeta,
  startUpdateSteamWorkshopItem,
} from '../../platform/steamWorkshop';
import { useGameStore } from '../../store/gameStore';
import { useModStore } from '../../store/modStore';
import { useWorkshopStore } from '../../store/workshopStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { useLocale } from '../common/useI18n';
import { SteamIcon } from '../game/Ink';
import { formatByteSize } from './ModInstallStatus';

export interface SteamWorkshopManageModalProps {
  entry: ModCatalogEntry;
  onClose: () => void;
  onChanged: () => void;
  onDeleted: (publishedFileId: string) => void;
  onOpenContentPublish: (
    projectPath: string,
    mod: ModPackage,
    publishedFileId: string,
    visibility?: SteamPublishVisibility
  ) => void;
}

type ManageTab = 'info' | 'push' | 'delete';

interface LocalDiskProjectCandidate {
  id: string;
  name: string;
  version: string;
  projectPath: string;
  entry: ModCatalogEntry;
  linkedFileId?: string;
}

export const SteamWorkshopManageModal: React.FC<SteamWorkshopManageModalProps> = ({
  entry,
  onClose,
  onChanged,
  onDeleted,
  onOpenContentPublish,
}) => {
  useLocale();
  const ws = entry.steamWorkshop!;
  const sources = useModStore((s) => s.sources);
  const pushToast = useGameStore((s) => s.pushToast);
  const deletePublished = useWorkshopStore((s) => s.deletePublished);

  const [tab, setTab] = useState<ManageTab>('info');
  const [title, setTitle] = useState(entry.name || '');
  const [description, setDescription] = useState(entry.description || '');
  // '' = visibility unknown (lists loaded without the SDK do not report it): keep it as it is.
  const [visibility, setVisibility] = useState<SteamPublishVisibility | ''>(
    ws.visibility ?? ''
  );
  const [tagsText, setTagsText] = useState(() => {
    const statusTags = getWorkshopStatusTags();
    const userTags = entry.tags.filter((tag) => !statusTags.has(tag));
    return Array.from(new Set([JYX3_WORKSHOP_COMPAT_TAG, ...userTags])).join(', ');
  });
  // The form starts from display values (MOD name, description without BBCode), not from
  // the raw Steam fields. Only fields the author edited are sent, so saving one change
  // never overwrites the rest of the Workshop page.
  const initialFormRef = useRef({ title, description, tagsText });
  const [previewPath, setPreviewPath] = useState('');
  const [changeNote, setChangeNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<SteamPublishProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const backdropMouseDownRef = useRef(false);

  const [candidates, setCandidates] = useState<LocalDiskProjectCandidate[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(true);
  const [selectedProjectPath, setSelectedProjectPath] = useState('');
  const [loadingProjectPkg, setLoadingProjectPkg] = useState(false);
  const [customUploadPath, setCustomUploadPath] = useState('');

  const [confirmDeleteChecked, setConfirmDeleteChecked] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEscapeKey(() => {
    if (!submitting && !deleting && !loadingProjectPkg) onClose();
  });

  useEffect(() => {
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  const rawDiskEntries = useMemo(() => {
    const list: ModCatalogEntry[] = [];
    const seen = new Set<string>();
    for (const src of sources) {
      if (src.config.kind !== 'local' && src.config.kind !== 'local-dir') continue;
      for (const m of src.mods) {
        if (!m.projectPath) continue;
        const norm = m.projectPath.toLowerCase();
        if (seen.has(norm)) continue;
        seen.add(norm);
        list.push(m);
      }
    }
    return list;
  }, [sources]);

  const candidatesKey = rawDiskEntries
    .map((m) => `${m.id}\u0000${m.projectPath}\u0000${m.name}\u0000${m.version}`)
    .join('\u0001');

  useEffect(() => {
    let alive = true;
    void Promise.all(
      rawDiskEntries.map(async (m) => {
        const meta = m.projectPath ? await readProjectSteamPublishMeta(m.projectPath) : null;
        return {
          id: m.id,
          name: m.name,
          version: m.version,
          projectPath: m.projectPath!,
          entry: m,
          linkedFileId: meta?.publishedFileId,
        };
      })
    )
      .then((resolved) => {
        if (!alive) return;
        resolved.sort((a, b) => {
          const aLinked = a.linkedFileId === ws.publishedFileId ? 1 : 0;
          const bLinked = b.linkedFileId === ws.publishedFileId ? 1 : 0;
          return bLinked - aLinked;
        });
        setCandidates(resolved);
        const linked = resolved.find((c) => c.linkedFileId === ws.publishedFileId);
        const sameId = resolved.find((c) => c.id === entry.id);
        // Background syncs re-run this effect: keep the project the author picked.
        setSelectedProjectPath((cur) =>
          cur && resolved.some((c) => c.projectPath === cur)
            ? cur
            : (linked ?? sameId ?? resolved[0])?.projectPath ?? ''
        );
      })
      .finally(() => {
        if (alive) setLoadingCandidates(false);
      });
    return () => {
      alive = false;
    };
    // rawDiskEntries is rebuilt by every source sync; candidatesKey changes only when the
    // set of projects does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidatesKey, ws.publishedFileId, entry.id]);

  const linkedProject = candidates.find((c) => c.linkedFileId === ws.publishedFileId);
  const visBadge = getWorkshopVisibilityBadge(ws.visibility);
  const ratingPct = getWorkshopRatingPercent(ws);

  const handleSaveInfo = async () => {
    setErrorMsg(null);
    if (!title.trim()) {
      setErrorMsg(t('请填写发布到创意工坊的作品标题'));
      return;
    }
    const tags = tagsText
      .split(/[,，;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const previewBaseProjectPath =
      linkedProject?.projectPath ||
      (entry.projectFormat !== 'single-file' ? entry.projectPath : undefined);

    const hasRemoteCompatTag =
      ws.remoteCompat === 'jyx3-tagged' ||
      entry.tags.some((tag) => tag.toLowerCase() === JYX3_WORKSHOP_COMPAT_TAG.toLowerCase());

    const initialForm = initialFormRef.current;
    setSubmitting(true);
    try {
      const initial = await startUpdateSteamWorkshopItem({
        publishedFileId: ws.publishedFileId,
        title: title !== initialForm.title ? title.trim() : undefined,
        description: description !== initialForm.description ? description.trim() : undefined,
        visibility: visibility && visibility !== ws.visibility ? visibility : undefined,
        tags: tagsText !== initialForm.tagsText || !hasRemoteCompatTag ? tags : undefined,
        previewImagePath: previewPath.trim() || undefined,
        projectPath: previewPath.trim() ? previewBaseProjectPath : undefined,
        changeNote: changeNote.trim() || undefined,
        ensureCompatTag: true,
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
            if (cur.phase === 'done') {
              pushToast(t('Steam 创意工坊作品信息已更新'), 'success');
              onChanged();
            }
          }
        });
      }, 350);
    } catch (err) {
      const msg = (err as Error).message || '';
      if (msg !== 'UPDATE_NOT_CONFIRMED') {
        setErrorMsg(msg || t('更新创意工坊作品失败'));
      }
      setSubmitting(false);
    }
  };

  const handlePushContent = async () => {
    setErrorMsg(null);
    setLoadingProjectPkg(true);
    try {
      const picked = candidates.find((c) => c.projectPath === selectedProjectPath);
      if (picked) {
        const loaded = await readModPackageFromLocalEntry(picked.entry);
        onOpenContentPublish(picked.projectPath, loaded.mod, ws.publishedFileId, visibility || undefined);
        return;
      }
      if (customUploadPath.trim()) {
        const res = await openLocalProjectFromPath(customUploadPath.trim(), { forPlay: true });
        if (!res.ok || !res.mod) {
          setErrorMsg(res.error || t('读取本地工程失败'));
          return;
        }
        onOpenContentPublish(customUploadPath.trim(), res.mod, ws.publishedFileId, visibility || undefined);
      }
    } catch (err) {
      setErrorMsg(t('读取本地工程失败: {message}', { message: (err as Error).message }));
    } finally {
      setLoadingProjectPkg(false);
    }
  };

  const handleDeleteItem = async () => {
    if (!confirmDeleteChecked) return;
    setErrorMsg(null);
    setDeleting(true);
    try {
      const res = await deletePublished(ws.publishedFileId, entry.name);
      if (res.ok) {
        pushToast(t('已从 Steam 创意工坊永久删除【{name}】', { name: entry.name }), 'info');
        onDeleted(ws.publishedFileId);
        return;
      }
      if (res.message && res.message !== 'DELETE_NOT_CONFIRMED') {
        setErrorMsg(res.message);
      }
    } finally {
      setDeleting(false);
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
      data-testid="steam-workshop-manage-modal"
      className="ink-safe-modal fixed inset-0 z-[125] flex items-center justify-center bg-black/75"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (
          backdropMouseDownRef.current &&
          e.target === e.currentTarget &&
          !submitting &&
          !deleting &&
          !loadingProjectPkg
        ) {
          onClose();
        }
        backdropMouseDownRef.current = false;
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-[#14161e] text-xs text-stone-100 shadow-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-stone-800 bg-[#191c27] px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <SteamIcon className="h-5 w-5 shrink-0 text-sky-300" />
              <h2 className="truncate text-sm font-bold text-amber-200">
                {t('管理创意工坊作品')} · {entry.name}
              </h2>
              {visBadge && (
                <span className={`workshop-vis-pill vis-${visBadge.tone}`}>
                  {visBadge.label}
                </span>
              )}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-stone-400">
              <span className="font-mono">ID: {ws.publishedFileId}</span>
              {ws.subscriptions ? (
                <span>· {t('{val} 订阅', { val: formatSteamCount(ws.subscriptions) })}</span>
              ) : null}
              {ws.favorited ? (
                <span>· {t('收藏 {val}', { val: formatSteamCount(ws.favorited) })}</span>
              ) : null}
              {ws.views ? (
                <span>· {t('浏览 {val}', { val: formatSteamCount(ws.views) })}</span>
              ) : null}
              {ratingPct !== null ? <span>· {t('好评 {pct}%', { pct: ratingPct })}</span> : null}
              {entry.packageSizeBytes ? (
                <span>· {formatByteSize(entry.packageSizeBytes)}</span>
              ) : null}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void openSteamExternalUrl(ws.workshopUrl, true)}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-[11px] text-stone-200 hover:border-sky-400"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t('Steam 页面')}
            </button>
            <button
              type="button"
              disabled={submitting || deleting || loadingProjectPkg}
              onClick={onClose}
              aria-label={t('关闭管理窗口')}
              className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-stone-300 hover:border-amber-500 disabled:opacity-40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex gap-1 border-b border-stone-800 bg-[#161923] px-5 pt-2">
          <button
            type="button"
            disabled={submitting || deleting}
            onClick={() => {
              setTab('info');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-t-lg border-b-2 px-3 py-2 font-medium transition ${
              tab === 'info'
                ? 'border-amber-400 bg-[#1e2230] text-amber-200'
                : 'border-transparent text-stone-400 hover:text-stone-200'
            }`}
          >
            <FileEdit className="h-3.5 w-3.5" />
            {t('信息与可见性')}
          </button>
          <button
            type="button"
            disabled={submitting || deleting}
            onClick={() => {
              setTab('push');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-t-lg border-b-2 px-3 py-2 font-medium transition ${
              tab === 'push'
                ? 'border-amber-400 bg-[#1e2230] text-amber-200'
                : 'border-transparent text-stone-400 hover:text-stone-200'
            }`}
          >
            <UploadCloud className="h-3.5 w-3.5" />
            {t('推送新版本')}
          </button>
          <button
            type="button"
            disabled={submitting || deleting}
            onClick={() => {
              setTab('delete');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-t-lg border-b-2 px-3 py-2 font-medium transition ${
              tab === 'delete'
                ? 'border-rose-400 bg-rose-950/35 text-rose-200'
                : 'border-transparent text-stone-400 hover:text-rose-300'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('删除作品')}
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {tab === 'info' && (
            <>
              <p className="rounded-xl border border-stone-800 bg-stone-900/60 px-3.5 py-2 text-[11px] text-stone-300">
                {t('直接通过 Steamworks SDK 修改标题、简介、可见性、标签或封面预览图，无需重新上传 MOD 内容文件。')}
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-stone-300">{t('作品标题 *')}</label>
                  <input
                    value={title}
                    disabled={submitting}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-stone-300">{t('可见性')}</label>
                  <select
                    value={visibility}
                    disabled={submitting}
                    onChange={(e) => setVisibility(e.target.value as SteamPublishVisibility | '')}
                    className="w-full rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  >
                    {!ws.visibility && <option value="">{t('保持不变')}</option>}
                    {STEAM_PUBLISH_VISIBILITY_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {t(opt.label)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-stone-300">{t('作品简介')}</label>
                <textarea
                  rows={4}
                  value={description}
                  disabled={submitting}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full resize-y rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-xs leading-relaxed text-stone-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-stone-300">
                    {t('工坊标签（逗号分隔，自动附加「{tag}」）', {
                      tag: JYX3_WORKSHOP_COMPAT_TAG,
                    })}
                  </label>
                  <input
                    value={tagsText}
                    disabled={submitting}
                    onChange={(e) => setTagsText(e.target.value)}
                    className="w-full rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-stone-300">
                    {t('更换封面预览图（可选，留空保持不变，< 1 MB）')}
                  </label>
                  <input
                    value={previewPath}
                    disabled={submitting}
                    onChange={(e) => setPreviewPath(e.target.value)}
                    placeholder={
                      linkedProject || entry.projectPath
                        ? t('相对路径 assets/ui/cover.png 或绝对路径')
                        : t('本地 PNG/JPG 绝对路径（可选）')
                    }
                    className="w-full rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 font-mono text-[11px] text-stone-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-stone-300">
                  {t('本次更新说明（可选）')}
                </label>
                <textarea
                  rows={3}
                  value={changeNote}
                  disabled={submitting}
                  onChange={(e) => setChangeNote(e.target.value)}
                  placeholder={t('例如：调整可见性 / 更新作品介绍')}
                  className="w-full resize-y rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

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
                  {progress.error && <p className="text-[11px] text-rose-300">{progress.error}</p>}
                  {progress.needsLegalAgreement && progress.legalAgreementUrl && (
                    <button
                      type="button"
                      onClick={() => void openSteamExternalUrl(progress.legalAgreementUrl!, true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/60 bg-amber-500/20 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/30"
                    >
                      <ExternalLink className="h-3 w-3" />
                      {t('同意 Steam 创意工坊协议')}
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {tab === 'push' && (
            <div className="space-y-3">
              <p className="rounded-xl border border-stone-800 bg-stone-900/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-stone-300">
                {t('选择一个本地磁盘 MOD 工程目录或单个 JSON / ZIP 文件，推送覆盖到创意工坊条目 #{id}（同盘硬链接整理，不复制到 C 盘）。', {
                  id: ws.publishedFileId,
                })}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    void pickSteamWorkshopProjectDir(t('选择要推送的 MOD 工程目录')).then((p) => {
                      if (p) {
                        setCustomUploadPath(p);
                        setSelectedProjectPath(p);
                      }
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-[11px] text-stone-200 hover:border-amber-400"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                  {t('选择工程目录')}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    void pickSteamWorkshopUploadFile(t('选择要推送的 JSON / ZIP 文件')).then((p) => {
                      if (p) {
                        setCustomUploadPath(p);
                        setSelectedProjectPath(p);
                      }
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-[11px] text-stone-200 hover:border-amber-400"
                >
                  <FileArchive className="h-3.5 w-3.5 text-sky-400" />
                  {t('选择 JSON / ZIP 文件')}
                </button>
              </div>
              {customUploadPath && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-950/20 px-3 py-2 font-mono text-[11px] text-amber-200 break-all">
                  {customUploadPath}
                </div>
              )}

              {loadingCandidates ? (
                <div className="flex items-center gap-2 py-4 text-stone-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t('正在扫描本地磁盘工程…')}
                </div>
              ) : candidates.length === 0 ? (
                <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-4 text-stone-300">
                  {t('未检测到本地磁盘 MOD 工程。你可以先在作品库点击「克隆到本地修改」或新建工程，再推送新版本。')}
                </div>
              ) : (
                <div className="space-y-2">
                  {candidates.map((c) => {
                    const selected = selectedProjectPath === c.projectPath;
                    const isLinked = c.linkedFileId === ws.publishedFileId;
                    return (
                      <label
                        key={c.projectPath}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                          selected
                            ? 'border-amber-400 bg-amber-500/10'
                            : 'border-stone-800 bg-stone-900/50 hover:border-stone-700'
                        }`}
                      >
                        <input
                          type="radio"
                          name="workshop-push-project"
                          checked={selected}
                          onChange={() => setSelectedProjectPath(c.projectPath)}
                          className="mt-1"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-stone-100">{c.name}</span>
                            <span className="font-mono text-[11px] text-stone-400">
                              v{c.version}
                            </span>
                            {isLinked && (
                              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                {t('已关联此工坊 ID')}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 truncate font-mono text-[11px] text-stone-400">
                            {c.projectPath}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'delete' && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-rose-200">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
                <div className="space-y-1.5">
                  <div className="font-bold">
                    {t('永久删除创意工坊作品（不可恢复）')}
                  </div>
                  <p className="text-[11px] leading-relaxed text-rose-200/90">
                    {t('删除后将立即从 Steam 创意工坊下架并销毁作品 #{id} 的全部文件、评论与统计数据。本地工程目录中的文件不会被删除。', {
                      id: ws.publishedFileId,
                    })}
                  </p>
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-stone-800 bg-stone-900/60 px-3.5 py-3 text-stone-200">
                <input
                  type="checkbox"
                  checked={confirmDeleteChecked}
                  disabled={deleting}
                  onChange={(e) => setConfirmDeleteChecked(e.target.checked)}
                />
                <span>
                  {t('我已知晓删除不可撤销，确认删除「{name}」', { name: entry.name })}
                </span>
              </label>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/50 bg-rose-950/40 px-3.5 py-2.5 text-rose-200">
              {errorMsg}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-stone-800 bg-[#191c27] px-5 py-3">
          <button
            type="button"
            disabled={submitting || deleting || loadingProjectPkg}
            onClick={onClose}
            className="rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-200 hover:border-stone-500 disabled:opacity-40"
          >
            {t('关闭')}
          </button>

          {tab === 'info' && (
            <button
              type="button"
              disabled={submitting || !title.trim()}
              onClick={() => void handleSaveInfo()}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {t('保存信息变更')}
            </button>
          )}

          {tab === 'push' && (
            <button
              type="button"
              disabled={loadingProjectPkg || !selectedProjectPath}
              onClick={() => void handlePushContent()}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {loadingProjectPkg ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <UploadCloud className="h-3.5 w-3.5" />
              )}
              {t('打包并推送更新')}
            </button>
          )}

          {tab === 'delete' && (
            <button
              type="button"
              disabled={!confirmDeleteChecked || deleting}
              onClick={() => void handleDeleteItem()}
              data-testid="workshop-confirm-delete-btn"
              className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-rose-500 disabled:opacity-40"
            >
              {deleting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              {t('永久删除此作品')}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
};
