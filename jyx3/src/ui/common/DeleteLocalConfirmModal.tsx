import React, { useEffect, useId, useState } from 'react';
import { AlertTriangle, FolderOpen, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';

export interface DeleteLocalConfirmModalProps {
  title: string;
  targetName: string;
  targetKindLabel?: string;
  localPath?: string;
  supportsDeleteLocalFiles: boolean;
  deleteFilesCheckboxLabel?: string;
  keepFilesDescription?: string;
  deleteFilesWarning?: string;
  nonDiskNotice?: string;
  confirmLabelWhenKeeping?: string;
  confirmLabelWhenDeletingFiles?: string;
  confirmLabelWhenNonDisk?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (opts: { deleteDiskFiles: boolean }) => void | Promise<void>;
}

export const DeleteLocalConfirmModal: React.FC<DeleteLocalConfirmModalProps> = ({
  title,
  targetName,
  targetKindLabel,
  localPath,
  supportsDeleteLocalFiles,
  deleteFilesCheckboxLabel = '同时一并删除本地磁盘文件（不可恢复）',
  keepFilesDescription = '仅从当前列表中移除，本地磁盘上的原文件与目录将保持完好，后续可随时重新导入或打开。',
  deleteFilesWarning = '危险操作：将从列表移除，并永久删除本地磁盘上的对应文件/目录，此操作无法撤销！',
  nonDiskNotice = '此项目仅保存在浏览器本地或应用配置中，确认后将立即移除。',
  confirmLabelWhenKeeping = '仅从列表移除（保留本地文件）',
  confirmLabelWhenDeletingFiles = '确认并删除本地文件',
  confirmLabelWhenNonDisk = '确认删除',
  busy = false,
  onCancel,
  onConfirm,
}) => {
  const [deleteDiskFiles, setDeleteDiskFiles] = useState(false);
  const checkboxId = useId();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [busy, onCancel]);

  const willDeleteDisk = supportsDeleteLocalFiles && deleteDiskFiles;

  return (
    <div
      role="dialog" data-game-scope="delete-project" data-layer="130"
      aria-modal="true"
      aria-label={title}
      data-testid="delete-local-confirm-modal"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className={`w-full max-w-md overflow-hidden rounded-2xl border bg-[#12141b] shadow-2xl transition-colors ${
          willDeleteDisk ? 'border-red-500/60' : 'border-amber-500/40'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-stone-800 bg-[#171a23] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-8 w-8 items-center justify-center rounded-xl border ${
                willDeleteDisk
                  ? 'border-red-500/50 bg-red-950/60 text-red-400'
                  : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
              }`}
            >
              {willDeleteDisk ? (
                <AlertTriangle className="h-4 w-4" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
            </div>
            <h3 className="text-sm font-bold text-stone-100">{title}</h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="关闭确认弹窗"
            className="rounded-lg border border-stone-700 bg-stone-900 p-1 text-stone-400 hover:border-stone-500 hover:text-stone-200 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div data-scroll="" className="space-y-3.5 px-5 py-4 text-xs text-stone-300">
          {/* Target Info */}
          <div className="rounded-xl border border-stone-800 bg-stone-950/80 p-3">
            <div className="flex flex-wrap items-center gap-2">
              {targetKindLabel && (
                <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                  {targetKindLabel}
                </span>
              )}
              <span className="break-all text-sm font-semibold text-white">{targetName}</span>
            </div>
            {localPath && (
              <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-stone-800/80 bg-stone-900/70 px-2.5 py-1.5 font-mono text-[11px] text-stone-300">
                <FolderOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="break-all select-text">{localPath}</span>
              </div>
            )}
          </div>

          {supportsDeleteLocalFiles ? (
            <>
              {/* Checkbox Card */}
              <label
                htmlFor={checkboxId}
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                  deleteDiskFiles
                    ? 'border-red-500/60 bg-red-950/35 text-red-100'
                    : 'border-stone-700/80 bg-stone-900/70 text-stone-200 hover:border-stone-600'
                }`}
              >
                <input
                  id={checkboxId}
                  type="checkbox"
                  checked={deleteDiskFiles}
                  disabled={busy}
                  onChange={(e) => setDeleteDiskFiles(e.target.checked)}
                  data-testid="delete-local-files-checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-red-500"
                />
                <span className="leading-relaxed">
                  <span className="block font-semibold">{deleteFilesCheckboxLabel}</span>
                  <span className="mt-0.5 block text-[11px] text-stone-400">
                    {deleteDiskFiles
                      ? '已勾选：确认后将永久删除上述本地路径对应的文件/目录。'
                      : '未勾选（推荐）：不会删除本地磁盘文件，仅从界面列表移除。'}
                  </span>
                </span>
              </label>

              {/* Dynamic Outcome Notice */}
              {deleteDiskFiles ? (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/30 px-3 py-2.5 text-[11px] leading-relaxed text-red-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{deleteFilesWarning}</span>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-3 py-2.5 text-[11px] leading-relaxed text-emerald-200">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>{keepFilesDescription}</span>
                </div>
              )}
            </>
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-stone-800 bg-stone-900/70 px-3 py-2.5 text-[11px] leading-relaxed text-stone-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>{nonDiskNotice}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-stone-800 bg-[#171a23] px-5 py-3">
          <button
            type="button"
            disabled={busy}
            data-command="back" data-default onClick={onCancel}
            data-testid="delete-local-cancel-btn"
            className="rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-2 text-xs font-medium text-stone-300 hover:border-stone-500 hover:text-white disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm({ deleteDiskFiles: willDeleteDisk })}
            data-testid="delete-local-confirm-btn"
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-50 ${
              willDeleteDisk
                ? 'bg-red-600 text-white hover:bg-red-500'
                : supportsDeleteLocalFiles
                  ? 'bg-amber-500 text-stone-950 hover:bg-amber-400'
                  : 'bg-red-600/90 text-white hover:bg-red-500'
            }`}
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            {supportsDeleteLocalFiles
              ? deleteDiskFiles
                ? confirmLabelWhenDeletingFiles
                : confirmLabelWhenKeeping
              : confirmLabelWhenNonDisk}
          </button>
        </div>
      </div>
    </div>
  );
};
