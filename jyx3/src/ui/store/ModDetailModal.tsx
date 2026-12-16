import React, { useMemo, useState } from 'react';
import {
  CopyPlus,
  Download,
  HardDriveDownload,
  Play,
  Star,
  Wrench,
  X,
} from 'lucide-react';
import {
  canEditStoreMod,
  MOD_CATEGORY_LABELS,
  type ResolvedStoreModItem,
} from '../../core/store/modSourceSchema';
import { downloadJsonFile } from '../../platform/storage';
import { useGameStore } from '../../store/gameStore';
import { useModStore } from '../../store/modStore';

interface ModDetailModalProps {
  item: ResolvedStoreModItem;
  onClose: () => void;
  onLaunch: (item: ResolvedStoreModItem, target: 'title' | 'editor') => void;
  onCloneToLocal: (item: ResolvedStoreModItem) => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '内置';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ModDetailModal: React.FC<ModDetailModalProps> = ({
  item,
  onClose,
  onLaunch,
  onCloneToLocal,
}) => {
  const { saves, loadFromSave, pushToast } = useGameStore();
  const { prefs, toggleFavorite, resolveModPackage, recordPlayed } = useModStore();
  const [exporting, setExporting] = useState(false);

  const isFavorite = prefs.favorites.includes(item.entry.id);
  const { entry } = item;
  const editable = canEditStoreMod(item);

  const matchingSaves = useMemo(
    () => saves.filter((sv) => sv.modId === entry.id),
    [saves, entry.id]
  );

  const handleExportJson = async () => {
    setExporting(true);
    try {
      const pkg = await resolveModPackage(item);
      downloadJsonFile(`${pkg.meta.id}.jyx3mod.json`, pkg);
      pushToast(`已导出 ${pkg.meta.name}`, 'success');
    } catch (err) {
      pushToast(`导出失败: ${(err as Error).message}`, 'warn');
    } finally {
      setExporting(false);
    }
  };

  const handleContinueSave = async (sv: (typeof saves)[number]) => {
    try {
      const pkg = await resolveModPackage(item);
      recordPlayed(entry.id);
      useGameStore.getState().setActiveMod(pkg);
      useGameStore.getState().setActiveModOrigin({
        sourceKind: item.sourceKind,
        sourceId: item.sourceId,
        sourceName: item.sourceName,
        writable: item.entry.writable,
      });
      onClose();
      loadFromSave(sv);
    } catch (err) {
      pushToast(`读取存档失败: ${(err as Error).message}`, 'warn');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-[#12141b] shadow-2xl">
        <div className="flex items-start justify-between border-b border-stone-800 bg-[#171a23] px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-400">
              <span className="rounded bg-amber-500/15 px-2 py-0.5 text-amber-300">
                {item.sourceName}
              </span>
              <span
                className={`rounded px-2 py-0.5 ${
                  editable
                    ? 'bg-emerald-950/70 text-emerald-300'
                    : 'bg-stone-800 text-stone-300'
                }`}
              >
                {editable ? '本地可编辑工程' : '只读数据源 · 需克隆到本地编辑'}
              </span>
              <span>{MOD_CATEGORY_LABELS[entry.category]}</span>
              <span>v{entry.version}</span>
            </div>
            <h2 className="jyx2-font mt-1 text-xl font-bold text-white">{entry.name}</h2>
            <p className="text-xs text-stone-400">
              {entry.author} · {formatBytes(entry.packageSizeBytes)}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭详情"
            className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-stone-300 hover:border-amber-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <p className="whitespace-pre-line text-sm leading-relaxed text-stone-200">
            {entry.description || entry.subtitle || '暂无说明'}
          </p>

          {entry.clonedFrom && (
            <div className="rounded-xl border border-stone-800 bg-stone-900/70 px-3.5 py-2 text-xs text-stone-400">
              克隆自 <span className="text-amber-300">{entry.clonedFrom.originalName}</span> ({entry.clonedFrom.sourceName})
            </div>
          )}

          {entry.stats && (
            <div className="rounded-xl border border-stone-800 bg-stone-900/70 px-3.5 py-2.5 text-xs text-stone-300">
              {entry.stats.scenes} 场景 · {entry.stats.characters} 人物 · {entry.stats.skills} 武学 ·{' '}
              {entry.stats.items} 道具 · {entry.stats.battles} 战斗 · {entry.stats.luaScripts} 脚本
            </div>
          )}

          {entry.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {entry.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-stone-800 bg-stone-900 px-2.5 py-0.5 text-xs text-stone-300"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}

          {matchingSaves.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                <HardDriveDownload className="h-3.5 w-3.5" /> 存档 ({matchingSaves.length})
              </div>
              {matchingSaves.map((sv) => (
                <div
                  key={sv.slotId}
                  className="flex items-center justify-between rounded-xl border border-stone-800 bg-stone-900/70 px-3.5 py-2"
                >
                  <div>
                    <div className="text-sm text-white">{sv.label}</div>
                    <div className="text-xs text-stone-400">{sv.sceneName}</div>
                  </div>
                  <button
                    onClick={() => void handleContinueSave(sv)}
                    className="rounded-lg bg-emerald-500/20 px-3 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-500/30"
                  >
                    继续
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-800 bg-[#171a23] px-5 py-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => toggleFavorite(entry.id)}
              className={`flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs ${
                isFavorite
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-stone-700 bg-stone-900 text-stone-300'
              }`}
            >
              <Star
                className={`h-3.5 w-3.5 ${isFavorite ? 'fill-amber-400 text-amber-400' : ''}`}
              />
              {isFavorite ? '已收藏' : '收藏'}
            </button>
            <button
              disabled={exporting}
              onClick={() => void handleExportJson()}
              className="flex items-center gap-1 rounded-xl border border-stone-700 bg-stone-900 px-3 py-1.5 text-xs text-stone-200"
            >
              <Download className="h-3.5 w-3.5" /> 导出
            </button>
          </div>

          <div className="flex items-center gap-2">
            {editable ? (
              <button
                onClick={() => onLaunch(item, 'editor')}
                className="flex items-center gap-1 rounded-xl border border-sky-500/50 bg-sky-950/50 px-3.5 py-1.5 text-xs text-sky-200 hover:bg-sky-900/60"
              >
                <Wrench className="h-3.5 w-3.5" /> 进入编辑器
              </button>
            ) : (
              <button
                onClick={() => onCloneToLocal(item)}
                className="flex items-center gap-1 rounded-xl border border-amber-500/50 bg-amber-500/15 px-3.5 py-1.5 text-xs text-amber-200 hover:bg-amber-500/25"
              >
                <CopyPlus className="h-3.5 w-3.5" /> 克隆到本地修改
              </button>
            )}
            <button
              onClick={() => onLaunch(item, 'title')}
              className="flex items-center gap-1 rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400"
            >
              <Play className="h-3.5 w-3.5 fill-current" /> 进入游戏
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
