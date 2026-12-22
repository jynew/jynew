import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FolderOpen } from 'lucide-react';
import { formatSaveTime } from '../../core/save/saveIsolation';
import { v1SaveIdsOf, type V1SaveBundle } from '../../core/save/v1Save';
import { t, tMod } from '../../core/i18n';
import { isTauriRuntime } from '../../platform/storage';
import { findV1Saves, markV1ImportAsked, readPickedV1Files, wasV1ImportAsked, type V1SaveSource } from '../../platform/v1Saves';
import { useGameStore } from '../../store/gameStore';
import { useLocale } from '../common/useI18n';
import { Sheet } from './Ink';

/** 1.x saves found for the active MOD that the player has not been asked about yet (desktop only). */
export function useNewV1Saves(): { sources: V1SaveSource[]; dismiss: () => void } {
  const mod = useGameStore((s) => s.activeMod);
  const loading = useGameStore((s) => s.loadingMod);
  const [sources, setSources] = useState<V1SaveSource[]>([]);
  const modId = mod.meta.id;
  useEffect(() => {
    let live = true;
    setSources([]);
    if (loading || wasV1ImportAsked(modId)) return;
    findV1Saves(mod)
      .then((found) => live && setSources(found.filter((s) => s.archives.length || Object.keys(s.files).length)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a scan belongs to the MOD, not to its object identity
  }, [modId, loading]);
  return {
    sources,
    dismiss: () => {
      markV1ImportAsked(modId);
      setSources([]);
    },
  };
}

/** Transfers saves of the 1.x game into the active MOD: found on this computer, or picked by hand. */
export function V1ImportSheet({ found, onClose }: { found?: V1SaveSource[]; onClose: () => void }) {
  useLocale();
  const { activeMod, importV1Saves, pushToast } = useGameStore();
  const [sources, setSources] = useState<V1SaveBundle[] | null>(found ?? null);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const ids = useMemo(() => v1SaveIdsOf(activeMod), [activeMod]);

  useEffect(() => {
    if (found) return;
    let live = true;
    findV1Saves(activeMod)
      .catch(() => [])
      .then((list) => live && setSources(list));
    return () => {
      live = false;
    };
  }, [found, activeMod]);

  const all: V1SaveBundle = useMemo(
    () => ({
      archives: (sources ?? []).flatMap((s) => s.archives),
      // Folders come newest first, so the newest copy of a file wins.
      files: Object.assign({}, ...(sources ?? []).map((s) => s.files).reverse()) as V1SaveBundle['files'],
      unreadable: (sources ?? []).flatMap((s) => s.unreadable),
    }),
    [sources]
  );
  const extraFiles = Object.keys(all.files);
  const empty = !all.archives.length && !extraFiles.length;

  const pick = async (list: FileList | null) => {
    if (!list?.length) return;
    const bundle = await readPickedV1Files(list);
    const foreign = bundle.archives.filter((a) => a.modId && !ids.includes(a.modId.toLowerCase()));
    if (foreign.length) pushToast(t('所选存档属于其他作品【{modId}】，未加入', { modId: foreign[0].modId! }), 'warn');
    setSources([{ ...bundle, archives: bundle.archives.filter((a) => !foreign.includes(a)) }]);
  };
  const run = async () => {
    if (busy || empty) return;
    setBusy(true);
    try {
      const { imported, failed, modData } = await importV1Saves(all);
      pushToast(
        failed.length
          ? t('已转移 {n} 个存档，{failed} 个无法转换', { n: imported, failed: failed.length })
          : imported
            ? t('已转移 {n} 个旧版存档，原文件保持不变', { n: imported })
            : modData
              ? t('已转移旧版作品数据')
              : t('这部作品用不到所选的文件'),
        failed.length || !(imported || modData) ? 'warn' : 'success'
      );
      onClose();
    } catch {
      pushToast(t('转移旧版存档失败'), 'warn');
      setBusy(false);
    }
  };

  return (
    <Sheet title={t('转移旧版存档')} seal={t('前尘')} id="v1-import" onBack={onClose} layer={60} className="ink-saves">
      <div className="ink-scroll save-list" data-scroll="" data-testid="v1-import">
        <h3>{tMod(activeMod.meta.name)}</h3>
        <p>
          {!sources
            ? t('正在查找本机的 1.x 存档……')
            : empty
              ? isTauriRuntime()
                ? t('没有在本机找到这部作品的 1.x 存档，可以手动选择存档文件。')
                : t('请选择 1.x 的存档文件：archive_0.dat、archive_summary_0.dat、zhoumu.dat 等，可以一次多选。')
              : t('找到以下 1.x 存档，是否转移到新版本？只会写入空档位，原来的文件不会改动。')}
        </p>
        {all.archives.map((a, i) => (
          <article className="save-row" key={i}>
            <strong>{t('旧版存档 {num}', { num: a.index + 1 })}</strong>
            <div>
              <b>{a.summary ? tMod(a.summary) : t('江湖存档')}</b>
              <p>{formatSaveTime(a.savedAt)}</p>
            </div>
          </article>
        ))}
        {extraFiles.length > 0 && <p>{t('作品数据：{files}', { files: extraFiles.join(' · ') })}</p>}
        {all.unreadable.map((f, i) => (
          <p className="ink-warning" key={i}>
            {f.reason === 'encrypted'
              ? t('{name} 是早期的加密存档，无法读取', { name: f.name })
              : t('{name} 已损坏或不是存档文件', { name: f.name })}
          </p>
        ))}
        <div className="ink-actions">
          <input
            ref={picker}
            type="file"
            accept=".dat"
            multiple
            hidden
            onChange={(e) => {
              void pick(e.target.files);
              e.target.value = '';
            }}
          />
          <button className="ink-btn" data-default={empty || undefined} disabled={busy} onClick={() => picker.current?.click()}>
            <FolderOpen size={17} />
            {t('选择存档文件')}
          </button>
          {!empty && (
            <button className="ink-primary" data-default disabled={busy} onClick={() => void run()}>
              <Download size={17} />
              {t('全部转移')}
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
