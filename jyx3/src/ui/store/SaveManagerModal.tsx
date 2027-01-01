import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FolderOpen,
  HardDriveDownload,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { t, tMod } from '../../core/i18n';
import {
  groupSavesByMod,
  planSaveImport,
  SAVE_BUNDLE_EXTENSION,
  type SaveImportPlan,
} from '../../core/save/saveBundle';
import { formatSaveSlotTitle, formatSaveTime } from '../../core/save/saveIsolation';
import type { GameSaveData } from '../../core/schema/saveSchema';
import {
  commitSaveImportPlan,
  exportSavesAsBundle,
  parseSaveImportFiles,
  refreshGameSaves,
} from '../../platform/saveTransfer';
import { deleteSaveSlot, isTauriRuntime, openSavesDirectory } from '../../platform/storage';
import { useGameStore } from '../../store/gameStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { useLocale } from '../common/useI18n';
import { Confirm } from '../game/Ink';

interface SaveManagerModalProps {
  modNameById: Record<string, string>;
  onClose: () => void;
}

export const SaveManagerModal: React.FC<SaveManagerModalProps> = ({ modNameById, onClose }) => {
  useLocale();
  const { saves, pushToast } = useGameStore();
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<GameSaveData | null>(null);
  const [pendingImport, setPendingImport] = useState<SaveImportPlan | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isDesktop = isTauriRuntime();

  useEscapeKey(() => {
    if (pendingDelete) setPendingDelete(null);
    else if (pendingImport) setPendingImport(null);
    else onClose();
  });

  const reload = useCallback(async () => {
    try {
      await refreshGameSaves();
    } catch {
      // ignore transient reload failure
    }
  }, []);

  useEffect(() => {
    void reload();
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reload]);

  const groups = useMemo(() => groupSavesByMod(saves), [saves]);

  const displayModName = (modId: string, fallback: string) =>
    modNameById[modId] || tMod(fallback) || modId;

  const handleOpenDir = async () => {
    const res = await openSavesDirectory();
    if (res.ok) {
      pushToast(t('已打开存档目录：{path}', { path: res.path }), 'info');
    } else {
      pushToast(res.error || t('打开存档目录失败'), 'warn');
    }
  };

  const handleExport = async (
    targetSaves: readonly GameSaveData[],
    scope: 'single' | 'mod' | 'all',
    modId?: string,
    modName?: string
  ) => {
    if (busy || targetSaves.length === 0) return;
    setBusy(true);
    try {
      const res = await exportSavesAsBundle({ saves: targetSaves, scope, modId, modName });
      if (res.cancelled) return;
      pushToast(
        res.savedPath
          ? t('已导出 {count} 个存档到 {path}', { count: res.count, path: res.savedPath })
          : t('已导出 {count} 个存档：{file}', { count: res.count, file: res.fileName }),
        'success'
      );
    } catch (err) {
      pushToast(t('导出存档失败：{message}', { message: (err as Error).message }), 'warn');
    } finally {
      setBusy(false);
    }
  };

  const finalizeImport = async (plan: SaveImportPlan) => {
    setBusy(true);
    try {
      await commitSaveImportPlan(plan);
      setPendingImport(null);
      pushToast(
        plan.overwriteCount > 0
          ? t('已导入 {count} 个存档（覆盖 {overwrite} 个）', {
              count: plan.saves.length,
              overwrite: plan.overwriteCount,
            })
          : t('已导入 {count} 个存档', { count: plan.saves.length }),
        'success'
      );
    } catch (err) {
      pushToast(t('导入存档失败：{message}', { message: (err as Error).message }), 'warn');
    } finally {
      setBusy(false);
    }
  };

  const handlePickImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || busy) return;
    setBusy(true);
    try {
      const parsed = await parseSaveImportFiles(files);
      for (const err of parsed.errors) {
        pushToast(err, 'warn');
      }
      if (parsed.saves.length === 0) {
        if (parsed.errors.length === 0) {
          pushToast(t('未找到可导入的有效存档'), 'warn');
        }
        return;
      }
      const plan = planSaveImport({
        incomingSaves: parsed.saves,
        incomingModStorage: parsed.modStorage,
        existingSaves: useGameStore.getState().saves,
      });
      if (plan.overwriteCount > 0) {
        setPendingImport(plan);
      } else {
        await finalizeImport(plan);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (sv: GameSaveData) => {
    if (busy) return;
    setBusy(true);
    try {
      await deleteSaveSlot(sv.slotId, sv.modId);
      await refreshGameSaves();
      setPendingDelete(null);
      pushToast(t('已删除存档'), 'info');
    } catch {
      pushToast(t('删除存档失败'), 'warn');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="ink-shade"
      data-game-scope="save-manager"
      data-layer="62"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <section className="ink-paper ink-dialog library-detail">
        <header className="ink-head">
          <HardDriveDownload />
          <div className="min-w-0 flex-1">
            <h2>{t('存档管理')}</h2>
            <p className="text-xs opacity-75">{t('按作品查看、打开目录、打包分享与导入存档（支持 .jyx3save.json 与 .save.json）')}</p>
          </div>
          <button type="button" className="ink-back shrink-0" aria-label={t('关闭')} onClick={onClose}>
            <X />
          </button>
        </header>

        <div className="ink-actions" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
          {isDesktop && (
            <button
              type="button"
              className="ink-btn"
              data-testid="save-manager-open-dir"
              onClick={() => void handleOpenDir()}
            >
              <FolderOpen size={16} />
              {t('打开存档目录')}
            </button>
          )}
          <button
            type="button"
            className="ink-btn"
            data-testid="save-manager-export-all"
            disabled={busy || saves.length === 0}
            onClick={() => void handleExport(saves, 'all')}
          >
            <Download size={16} />
            {t('全部打包分享')}
          </button>
          <button
            type="button"
            className="ink-btn"
            data-testid="save-manager-import"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={16} />
            {t('导入存档')}
          </button>
          <button
            type="button"
            className="ink-back"
            data-testid="save-manager-refresh"
            disabled={busy}
            onClick={() => void reload()}
          >
            <RefreshCw size={16} />
            {t('刷新')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept={`.json,${SAVE_BUNDLE_EXTENSION},.save.json`}
            multiple
            hidden
            onChange={(e) => void handlePickImportFiles(e)}
          />
        </div>

        <div className="min-h-0 flex-1 ink-scroll" data-scroll="">
          {groups.length === 0 ? (
            <p className="py-8 text-center opacity-70">
              {t('当前暂无任何存档。你可以将存档文件复制到存档目录，或点击「导入存档」。')}
            </p>
          ) : (
            groups.map((group) => {
              const name = displayModName(group.modId, group.modName);
              return (
                <section
                  key={group.modId}
                  className="mb-4 rounded-lg border border-black/15 bg-black/5 p-3"
                  data-testid={`save-manager-group-${group.modId}`}
                >
                  <div className="ink-row mb-2" style={{ gap: '8px', flexWrap: 'wrap' }}>
                    <div>
                      <strong>{name}</strong>{' '}
                      <small className="opacity-70">
                        {t('（{count} 个存档）', { count: group.saves.length })}
                        {formatSaveTime(group.latestSavedAt)
                          ? ` · ${formatSaveTime(group.latestSavedAt)}`
                          : ''}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="ink-btn"
                      disabled={busy}
                      onClick={() => void handleExport(group.saves, 'mod', group.modId, name)}
                    >
                      <Download size={15} />
                      {t('打包分享')}
                    </button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {group.saves.map((sv) => {
                      const slotTitle = formatSaveSlotTitle(sv.slotId);
                      return (
                        <div
                          key={`${sv.modId}__${sv.slotId}`}
                          className="ink-row rounded border border-black/10 bg-white/40 px-2.5 py-1.5"
                          style={{ gap: '8px', flexWrap: 'wrap' }}
                        >
                          <div>
                            <b>{slotTitle}</b> · {tMod(sv.label)}{' '}
                            <small className="opacity-75">
                              {tMod(sv.sceneName)}
                              {formatSaveTime(sv.savedAt) ? ` · ${formatSaveTime(sv.savedAt)}` : ''}
                            </small>
                          </div>
                          <div className="ink-actions" style={{ gap: '6px' }}>
                            <button
                              type="button"
                              className="ink-back"
                              disabled={busy}
                              aria-label={t('导出') + slotTitle}
                              onClick={() => void handleExport([sv], 'single', sv.modId, name)}
                            >
                              <Download size={15} />
                              {t('导出')}
                            </button>
                            <button
                              type="button"
                              className="ink-danger"
                              disabled={busy}
                              aria-label={t('删除') + slotTitle}
                              onClick={() => setPendingDelete(sv)}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>
      </section>

      {pendingDelete && (
        <Confirm
          title={t('删除') + formatSaveSlotTitle(pendingDelete.slotId) + '？'}
          risk
          yes={t('确认删除')}
          cancel={() => !busy && setPendingDelete(null)}
          confirm={() => void handleDelete(pendingDelete)}
        >
          {t('原来的进度将无法恢复。')}
        </Confirm>
      )}

      {pendingImport && (
        <Confirm
          title={t('确认导入并覆盖已有存档？')}
          risk
          yes={t('确认导入')}
          cancel={() => !busy && setPendingImport(null)}
          confirm={() => void finalizeImport(pendingImport)}
        >
          {t('将导入 {count} 个存档（涉及 {mods} 部作品），其中 {overwrite} 个会覆盖本地已有槽位。', {
            count: pendingImport.saves.length,
            mods: pendingImport.byMod.length,
            overwrite: pendingImport.overwriteCount,
          })}
        </Confirm>
      )}
    </div>
  );
};
