import { useState } from 'react';
import { BookOpen, History, Save, Trash2 } from 'lucide-react';
import {
  filterSavesForMod,
  findModSaveSlot,
  formatSaveSlotTitle,
  formatSaveTime,
  listSaveSheetSlots,
} from '../../core/save/saveIsolation';
import { deleteSaveSlot, listSaveSlots } from '../../platform/storage';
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
  const { saves, activeMod, loadFromSave, saveToSlot, pushToast, checkCanSave, checkCanLoad } =
    useGameStore();
  const [pending, setPending] = useState<{ slot: string; remove: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const modId = activeMod.meta.id;
  if (importing) return <V1ImportSheet onClose={() => setImporting(false)} />;
  const list = filterSavesForMod(saves, modId);
  // Slot count and autosave placement follow the MOD's `saveSlots` manifest option.
  const slots = listSaveSheetSlots(activeMod.saveSlots, mode, list);
  const first = mode === 'save' ? slots[0] : slots.find((slot) => list.some((s) => s.slotId === slot));
  const act = async (slot: string, remove = false) => {
    if (busy) return;
    setBusy(true);
    try {
      if (remove) {
        await deleteSaveSlot(slot, modId);
        useGameStore.setState({ saves: await listSaveSlots() });
      } else await saveToSlot(slot);
      setPending(null);
    } catch {
      pushToast(remove ? t('删除存档失败') : t('保存失败'), 'warn');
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
                        loadFromSave(existing);
                        onLoaded?.();
                      }}
                    >
                      <BookOpen size={17} />
                      {t('载入')}
                    </button>
                  )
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
        {mode === 'load' && allowDelete && (
          <div className="ink-actions">
            <button className="ink-btn" disabled={busy} data-testid="open-v1-import" onClick={() => setImporting(true)}>
              <History size={17} />
              {t('转移旧版存档')}
            </button>
          </div>
        )}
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
    </Sheet>
  );
}
