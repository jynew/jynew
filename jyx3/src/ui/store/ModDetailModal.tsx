import React, { useMemo, useState } from 'react';
import {
  CopyPlus,
  Download,
  FolderOpen,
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
import { openDiskPathInExplorer } from '../../platform/localWorkspace';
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

  const matchingSaves = useMemo(() => saves.filter((sv) => sv.modId === entry.id), [saves, entry.id]);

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
    <div
      className="ink-shade"
      data-game-scope="detail"
      data-layer="50"
      role="dialog"
      aria-label="作品详情"
    >
      <section className="ink-dialog ink-paper library-detail">
        <div className="ink-row">
          <div>
            <small>
              {MOD_CATEGORY_LABELS[entry.category]} · {item.sourceName} · v{entry.version}
            </small>
            <h2>{entry.name}</h2>
            <small>
              {entry.author} · {formatBytes(entry.packageSizeBytes)} ·{' '}
              {editable ? '本地可编辑工程' : '只读来源，克隆后可编辑'}
            </small>
          </div>
          <button data-command="back" aria-label="关闭详情" onClick={onClose} className="ink-back">
            <X />
            关闭
          </button>
        </div>
        <div data-scroll="" className="ink-scroll">
          <p>{entry.description || entry.subtitle || '暂无说明'}</p>
          {entry.clonedFrom && (
            <p>
              克隆自 {entry.clonedFrom.originalName}（{entry.clonedFrom.sourceName}）
            </p>
          )}
          {entry.stats && (
            <div className="detail-stats">
              {[
                [entry.stats.scenes, '场景'],
                [entry.stats.characters, '人物'],
                [entry.stats.skills, '武学'],
                [entry.stats.items, '道具'],
                [entry.stats.battles, '战斗'],
                [entry.stats.luaScripts, '脚本'],
              ].map(([val, name]) => (
                <span key={name}>
                  <b>{val}</b>
                  {name}
                </span>
              ))}
            </div>
          )}
          <div className="detail-tags">
            {entry.tags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
          {matchingSaves.length > 0 && (
            <>
              <h3 className="ink-row">
                <HardDriveDownload />
                存档（{matchingSaves.length}）
              </h3>
              {matchingSaves.map((sv) => (
                <div className="ink-row" key={sv.slotId}>
                  <div>
                    {sv.label}　<small>{sv.sceneName}</small>
                  </div>
                  <button className="ink-btn" onClick={() => void handleContinueSave(sv)}>
                    继续
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
        <footer className="ink-actions">
          <button
            className="ink-back"
            data-command="alt"
            aria-pressed={isFavorite}
            onClick={() => toggleFavorite(entry.id)}
          >
            <Star />
            {isFavorite ? '已收藏' : '收藏'}
          </button>
          <button className="ink-back" disabled={exporting} onClick={() => void handleExportJson()}>
            <Download />
            导出
          </button>
          {entry.projectPath && (
            <button
              className="ink-back"
              title={`打开本地目录：${entry.projectPath}`}
              onClick={async () => {
                const res = await openDiskPathInExplorer(entry.projectPath!);
                if (res.ok) pushToast(`已打开工程目录：${res.path}`, 'info');
                else pushToast(res.error || '无法打开本地目录', 'warn');
              }}
            >
              <FolderOpen />
              打开目录
            </button>
          )}
          {editable ? (
            <button className="ink-btn" onClick={() => onLaunch(item, 'editor')}>
              <Wrench />
              进入编辑器
            </button>
          ) : (
            <button className="ink-btn" onClick={() => onCloneToLocal(item)}>
              <CopyPlus />
              克隆到本地修改
            </button>
          )}
          <button className="ink-primary" data-default onClick={() => onLaunch(item, 'title')}>
            <Play />
            进入游戏
          </button>
        </footer>
      </section>
    </div>
  );
};
