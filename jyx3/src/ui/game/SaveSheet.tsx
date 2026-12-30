import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Download, FolderOpen, History, Save, Trash2, Upload } from 'lucide-react';
import {
  DEBUG_SAVE_SLOT_ID,
  filterSavesForMod,
  findModSaveSlot,
  formatSaveSlotTitle,
  formatSaveTime,
  listSaveSheetSlots,
} from '../../core/save/saveIsolation';
import {
  planSaveImport,
  SAVE_BUNDLE_EXTENSION,
  type SaveImportPlan,
} from '../../core/save/saveBundle';
import {
  commitSaveImportPlan,
  exportSavesAsBundle,
  parseSaveImportFiles,
  refreshGameSaves,
} from '../../platform/saveTransfer';
import { deleteSaveSlot, isTauriRuntime, openSavesDirectory } from '../../platform/storage';
import { useGameStore } from '../../store/gameStore';
import { Confirm, Sheet } from './Ink';
import { V1ImportSheet } from './V1ImportSheet';
import { t, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

export function SaveSheet({
  mode,
  onBack,
  onLoaded,
  allowDelete = false,
}: {
  mode: 'load' | 'save';
  onBack: () => void;
  onLoaded?: () => void;
  allowDelete?: boolean;
}) {
  useLocale();
  const {
    saves,
    tempDebugSave,
    activeMod,
    saveToSlot,
    applyCreateTeamDebugText,
    clearTempDebugSave,
    pushToast,
    checkCanSave,
    checkCanLoad,
  } = useGameStore();
  const [pending, setPending] = useState<{ slot: string; remove: boolean } | null>(null);
  const [pendingImport, setPendingImport] = useState<SaveImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const debugFileInputRef = useRef<HTMLInputElement>(null);
  const isDesktop = isTauriRuntime();
  const modId = activeMod.meta.id;

  const reloadSaves = useCallback(async () => {
    try {
      await refreshGameSaves();
    } catch {
      // ignore transient reload failure
    }
  }, []);

  useEffect(() => {
    void reloadSaves();
    const onFocus = () => void reloadSaves();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reloadSaves]);

  if (importing) return <V1ImportSheet onClose={() => setImporting(false)} />;
  const persistedList = filterSavesForMod(saves, modId);
  const activeTempDebug =
    mode === 'load' && tempDebugSave && tempDebugSave.modId === modId ? tempDebugSave : null;
  const list = activeTempDebug ? [activeTempDebug, ...persistedList] : persistedList;
  // Slot count and autosave placement follow the MOD's `saveSlots` manifest option.
  const slots = listSaveSheetSlots(activeMod.saveSlots, mode, persistedList);
  if (activeTempDebug && !slots.includes(DEBUG_SAVE_SLOT_ID)) {
    slots.unshift(DEBUG_SAVE_SLOT_ID);
  }
  const first = mode === 'save' ? slots[0] : slots.find((slot) => list.some((s) => s.slotId === slot));
  const act = async (slot: string, remove = false) => {
    if (busy) return;
    setBusy(true);
    try {
      if (remove) {
        if (slot === DEBUG_SAVE_SLOT_ID) {
          clearTempDebugSave();
        } else {
          await deleteSaveSlot(slot, modId);
          await refreshGameSaves();
        }
      } else await saveToSlot(slot);
      setPending(null);
    } catch {
      pushToast(remove ? t('删除存档失败') : t('保存失败'), 'warn');
    } finally {
      setBusy(false);
    }
  };
  const handleOpenSavesDir = async () => {
    const res = await openSavesDirectory();
    if (res.ok) pushToast(t('已打开存档目录：{path}', { path: res.path }), 'info');
    else pushToast(res.error || t('打开存档目录失败'), 'warn');
  };
  const handleExport = async (target: typeof list, scope: 'single' | 'mod') => {
    if (busy || target.length === 0) return;
    setBusy(true);
    try {
      const res = await exportSavesAsBundle({
        saves: target,
        scope,
        modId,
        modName: activeMod.meta.name,
      });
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
      const extraNote =
        plan.skippedOtherMods > 0
          ? t('（已跳过其他作品的 {skipped} 个存档）', { skipped: plan.skippedOtherMods })
          : '';
      pushToast(
        (plan.overwriteCount > 0
          ? t('已导入 {count} 个存档（覆盖 {overwrite} 个）', {
              count: plan.saves.length,
              overwrite: plan.overwriteCount,
            })
          : t('已导入 {count} 个存档', { count: plan.saves.length })) + extraNote,
        'success'
      );
    } catch (err) {
      pushToast(t('导入存档失败：{message}', { message: (err as Error).message }), 'warn');
    } finally {
      setBusy(false);
    }
  };
  const handlePickImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || busy) return;
    setBusy(true);
    try {
      const parsed = await parseSaveImportFiles(files);
      for (const err of parsed.errors) pushToast(err, 'warn');
      if (parsed.saves.length === 0) {
        if (parsed.errors.length === 0) pushToast(t('未找到可导入的有效存档'), 'warn');
        return;
      }
      const plan = planSaveImport({
        incomingSaves: parsed.saves,
        incomingModStorage: parsed.modStorage,
        existingSaves: useGameStore.getState().saves,
        targetModId: modId,
      });
      if (plan.saves.length === 0) {
        pushToast(
          t('所选存档属于其他作品（{names}），请在启动器「存档管理」中导入', {
            names: plan.otherModNames.join('、'),
          }),
          'warn'
        );
        return;
      }
      if (plan.overwriteCount > 0) setPendingImport(plan);
      else await finalizeImport(plan);
    } finally {
      setBusy(false);
    }
  };
  const handlePickDebugConfig = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busy) return;
    setBusy(true);
    try {
      const text = await file.text();
      applyCreateTeamDebugText(text, file.name);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={mode === 'save' ? t('保存游戏') : t('载入游戏')}
      seal={t('前尘')}
      id={mode}
      onBack={onBack}
      layer={58}
      className="ink-saves"
    >
      <div className="ink-scroll save-list" data-scroll="">
        <h3>{tMod(activeMod.meta.name)}</h3>
        {mode === 'load' && !list.length && <p>{t('当前作品暂无存档')}</p>}
        {slots.map((slot, i) => {
          const existing = findModSaveSlot(list, modId, slot);
          const title = formatSaveSlotTitle(slot, i);
          // `game.canSave` / `game.canLoad` (and `jyx2Meta.saveWorldMapOnly`) may forbid this slot.
          const gate = mode === 'save' ? checkCanSave(slot) : existing ? checkCanLoad(slot) : { allow: true };
          return (
            <article className="save-row" key={slot}>
              <strong>{title}</strong>
              <div>
                <b>{existing?.label ? tMod(existing.label) : t('空档案')}</b>
                <p>
                  {existing
                    ? tMod(existing.sceneName) + '　' + formatSaveTime(existing.savedAt)
                    : t('尚无存档')}
                </p>
                {!gate.allow && (
                  <p className="ink-warning">
                    {gate.reason ? tMod(gate.reason) : mode === 'save' ? t('当前无法存档') : t('当前无法读档')}
                  </p>
                )}
              </div>
              <div className="ink-actions">
                {mode === 'save' ? (
                  <button
                    data-default={first === slot || undefined}
                    className="ink-btn"
                    disabled={busy || !gate.allow}
                    onClick={() => (existing ? setPending({ slot, remove: false }) : void act(slot))}
                  >
                    <Save size={17} />
                    {t('保存')}
                  </button>
                ) : (
                  existing && (
                    <button
                      className="ink-btn"
                      data-default={first === slot || undefined}
                      disabled={busy || !gate.allow}
                      onClick={() => {
                        if (busy || useGameStore.getState().pendingSaveLoadLabel) return;
                        setBusy(true);
                        useGameStore.getState().setPendingSaveLoad(t('正在载入存档…'));
                        onLoaded?.();
                        const run = () => {
                          try {
                            useGameStore.getState().loadFromSave(existing);
                          } catch {
                            useGameStore.getState().setPendingSaveLoad(null);
                          }
                        };
                        if (typeof requestAnimationFrame === 'function') {
                          requestAnimationFrame(() => requestAnimationFrame(run));
                        } else {
                          run();
                        }
                      }}
                    >
                      <BookOpen size={17} />
                      {t('载入')}
                    </button>
                  )
                )}
                {existing && (
                  <button
                    aria-label={t('导出') + title}
                    title={t('打包分享此存档')}
                    className="ink-back"
                    disabled={busy}
                    onClick={() => void handleExport([existing], 'single')}
                  >
                    <Download size={17} />
                  </button>
                )}
                {allowDelete && existing && (
                  <button
                    aria-label={t('删除') + title}
                    className="ink-danger"
                    disabled={busy}
                    onClick={() => setPending({ slot, remove: true })}
                  >
                    <Trash2 size={17} />
                  </button>
                )}
              </div>
            </article>
          );
        })}
        <div className="ink-actions save-transfer-actions" style={{ flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
          {isDesktop && (
            <button
              className="ink-btn"
              disabled={busy}
              data-testid="save-sheet-open-dir"
              onClick={() => void handleOpenSavesDir()}
            >
              <FolderOpen size={17} />
              {t('打开存档目录')}
            </button>
          )}
          <button
            className="ink-btn"
            disabled={busy || list.length === 0}
            data-testid="save-sheet-export-mod"
            onClick={() => void handleExport(list, 'mod')}
          >
            <Download size={17} />
            {t('打包分享当前作品存档')}
          </button>
          <button
            className="ink-btn"
            disabled={busy}
            data-testid="save-sheet-import-mod"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={17} />
            {t('导入存档')}
          </button>
          {mode === 'load' && (
            <button
              className="ink-btn"
              disabled={busy}
              data-testid="save-sheet-import-debug"
              onClick={() => debugFileInputRef.current?.click()}
            >
              <Upload size={17} />
              {t('导入调试配置')}
            </button>
          )}
          {mode === 'load' && allowDelete && (
            <button className="ink-btn" disabled={busy} data-testid="open-v1-import" onClick={() => setImporting(true)}>
              <History size={17} />
              {t('转移旧版存档')}
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept={`.json,${SAVE_BUNDLE_EXTENSION},.save.json`}
            multiple
            hidden
            onChange={(e) => void handlePickImport(e)}
          />
          <input
            ref={debugFileInputRef}
            type="file"
            accept=".txt"
            hidden
            onChange={(e) => void handlePickDebugConfig(e)}
          />
        </div>
      </div>
      {pending && (
        <Confirm
          title={(pending.remove ? t('删除') : t('覆盖')) + formatSaveSlotTitle(pending.slot) + '？'}
          cancel={() => !busy && setPending(null)}
          risk
          yes={pending.remove ? t('确认删除') : t('确认覆盖')}
          confirm={() => void act(pending.slot, pending.remove)}
        >
          {t('原来的进度将无法恢复。')}
        </Confirm>
      )}
      {pendingImport && (
        <Confirm
          title={t('确认导入并覆盖已有存档？')}
          cancel={() => !busy && setPendingImport(null)}
          risk
          yes={t('确认导入')}
          confirm={() => void finalizeImport(pendingImport)}
        >
          {t('将导入 {count} 个存档，其中 {overwrite} 个会覆盖当前作品已有槽位。', {
            count: pendingImport.saves.length,
            overwrite: pendingImport.overwriteCount,
          })}
        </Confirm>
      )}
    </Sheet>
  );
}
