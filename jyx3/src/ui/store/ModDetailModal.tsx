import React, { useMemo, useState } from 'react';
import {
  CopyPlus,
  Download,
  ExternalLink,
  FolderOpen,
  HardDriveDownload,
  Loader2,
  Play,
  RefreshCw,
  Star,
  Trash2,
  UploadCloud,
  Wrench,
  X,
} from 'lucide-react';
import {
  canDeleteStoreMod,
  canEditStoreMod,
  MOD_CATEGORY_LABELS,
  type ResolvedStoreModItem,
} from '../../core/store/modSourceSchema';
import {
  formatSteamCount,
  getSteamProtocolWorkshopItemUrl,
  getWorkshopDownloadPercent,
  getWorkshopItemStatusBadge,
  isPlayableWorkshopEntry,
} from '../../core/store/steamWorkshop';
import { openDiskPathInExplorer } from '../../platform/localWorkspace';
import { downloadJsonFile } from '../../platform/storage';
import {
  isSteamWorkshopRuntimeAvailable,
  openSteamExternalUrl,
} from '../../platform/steamWorkshop';
import { useGameStore } from '../../store/gameStore';
import { useModStore } from '../../store/modStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { SteamWorkshopPublishModal } from '../editor/SteamWorkshopPublishModal';
import type { ModPackage } from '../../core/schema/modSchema';

interface ModDetailModalProps {
  item: ResolvedStoreModItem;
  onClose: () => void;
  onLaunch: (item: ResolvedStoreModItem, target: 'title' | 'editor') => void;
  onCloneToLocal: (item: ResolvedStoreModItem) => void;
  onDeleteLocal?: (item: ResolvedStoreModItem) => void;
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
  onDeleteLocal,
}) => {
  const { saves, loadFromSave, pushToast } = useGameStore();
  const {
    prefs,
    steamStatus,
    steamBusyItemId,
    toggleFavorite,
    resolveModPackage,
    recordPlayed,
    subscribeSteamItem,
    unsubscribeSteamItem,
    downloadSteamItem,
    syncSteamWorkshopSource,
  } = useModStore();
  const [exporting, setExporting] = useState(false);
  const [publishingMod, setPublishingMod] = useState<ModPackage | null>(null);

  useEscapeKey(onClose);

  const isFavorite = prefs.favorites.includes(item.entry.id);
  const { entry } = item;
  const editable = canEditStoreMod(item);
  const deletable = canDeleteStoreMod(item);
  const ws = entry.steamWorkshop;
  const playable = isPlayableWorkshopEntry(entry);
  const wsBadge = ws ? getWorkshopItemStatusBadge(ws) : null;
  const wsPct = getWorkshopDownloadPercent(ws);
  const wsBusy = Boolean(ws && steamBusyItemId === ws.publishedFileId);
  const canPublishLocalToSteam = Boolean(
    isSteamWorkshopRuntimeAvailable() && editable && entry.projectPath
  );

  const handleOpenPublishModal = async () => {
    try {
      const pkg = await resolveModPackage(item);
      setPublishingMod(pkg);
    } catch (err) {
      pushToast(`载入工程失败: ${(err as Error).message}`, 'warn');
    }
  };

  const handleWorkshopSubscribe = async () => {
    if (!ws) return;
    const res = await subscribeSteamItem(ws.publishedFileId);
    if (res.ok) {
      pushToast(res.message || '已向 Steam 发起订阅并开始下载', 'success');
    } else if (res.openUrl) {
      pushToast(res.message || '正在打开 Steam 创意工坊页面进行订阅', 'info');
      void openSteamExternalUrl(res.openUrl, false);
    } else {
      pushToast(res.message || '订阅失败', 'warn');
    }
  };

  const handleWorkshopUnsubscribe = async () => {
    if (!ws) return;
    const res = await unsubscribeSteamItem(ws.publishedFileId);
    if (res.ok) {
      pushToast(res.message || '已取消订阅', 'info');
    } else if (res.openUrl) {
      void openSteamExternalUrl(res.openUrl, false);
    } else {
      pushToast(res.message || '取消订阅失败', 'warn');
    }
  };

  const handleWorkshopDownload = async () => {
    if (!ws) return;
    const res = await downloadSteamItem(ws.publishedFileId);
    pushToast(res.message || (res.ok ? '已触发下载' : '下载请求失败'), res.ok ? 'success' : 'warn');
  };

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
              {ws
                ? wsBadge?.label
                : editable
                  ? '本地可编辑工程'
                  : '只读来源，克隆后可编辑'}
            </small>
          </div>
          <button data-command="back" aria-label="关闭详情" onClick={onClose} className="ink-back">
            <X />
            关闭
          </button>
        </div>
        <div data-scroll="" className="ink-scroll">
          <p>{entry.description || entry.subtitle || '暂无说明'}</p>
          {ws && (
            <div className="detail-workshop-box">
              <div className="ink-row">
                <b>Steam 创意工坊信息</b>
                <small>ID: {ws.publishedFileId}</small>
              </div>
              <p>
                状态：{wsBadge?.label}
                {wsPct !== null ? `（${wsPct}%）` : ''}
                {ws.subscriptions ? ` · 订阅数 ${formatSteamCount(ws.subscriptions)}` : ''}
                {ws.favorited ? ` · 收藏 ${formatSteamCount(ws.favorited)}` : ''}
                {ws.views ? ` · 浏览 ${formatSteamCount(ws.views)}` : ''}
              </p>
              {ws.compatibility === 'legacy-jyx2' && (
                <p className="detail-workshop-warn">
                  此作品为初代 Unity 版格式，暂不支持在《群侠传，启动！ 2.0》中直接启动；你仍可打开目录或前往 Steam 工坊查看详情。
                </p>
              )}
              {!ws.installed && (
                <p>
                  {steamStatus?.sdkConnected
                    ? 'Steam 客户端已连接，点击下方「订阅并下载」即可自动拉取到本地，下载完成后可直接游玩。'
                    : '未检测到已连接的 Steam 客户端：点击「在 Steam 订阅」将在 Steam 中打开此作品页，订阅下载完成后点击刷新即可识别。'}
                </p>
              )}
            </div>
          )}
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
          {playable && (
            <button className="ink-back" disabled={exporting} onClick={() => void handleExportJson()}>
              <Download />
              导出
            </button>
          )}
          {(entry.projectPath || ws?.installDir) && (
            <button
              className="ink-back"
              title={`打开本地目录：${entry.projectPath || ws?.installDir}`}
              onClick={async () => {
                const targetDir = entry.projectPath || ws?.installDir;
                if (!targetDir) return;
                const res = await openDiskPathInExplorer(targetDir);
                if (res.ok) pushToast(`已打开工程目录：${res.path}`, 'info');
                else pushToast(res.error || '无法打开本地目录', 'warn');
              }}
            >
              <FolderOpen />
              打开目录
            </button>
          )}
          {deletable && onDeleteLocal && (
            <button
              type="button"
              className="ink-back detail-danger-action"
              data-testid="detail-delete-local-btn"
              title="删除此本地工程（可选择仅从列表移除或同时删除本地磁盘文件）"
              onClick={() => onDeleteLocal(item)}
            >
              <Trash2 />
              删除
            </button>
          )}
          {ws && (
            <button
              className="ink-back"
              onClick={() =>
                void openSteamExternalUrl(
                  steamStatus?.sdkConnected
                    ? ws.workshopUrl
                    : getSteamProtocolWorkshopItemUrl(ws.publishedFileId),
                  Boolean(steamStatus?.sdkConnected)
                )
              }
            >
              <ExternalLink />
              Steam 工坊页
            </button>
          )}
          {ws && ws.subscribed && steamStatus?.sdkConnected && (
            <button
              className="ink-back"
              disabled={wsBusy}
              onClick={() => void handleWorkshopUnsubscribe()}
            >
              <Trash2 />
              取消订阅
            </button>
          )}
          {ws && ws.subscribed && (!ws.installed || ws.needsUpdate) && steamStatus?.sdkConnected && (
            <button
              className="ink-btn"
              disabled={wsBusy}
              onClick={() => void handleWorkshopDownload()}
            >
              <RefreshCw className={wsBusy ? 'animate-spin' : ''} />
              {ws.needsUpdate ? '更新下载' : '立即下载'}
            </button>
          )}
          {canPublishLocalToSteam && (
            <button className="ink-btn" onClick={() => void handleOpenPublishModal()}>
              <UploadCloud />
              发布到 Steam 工坊
            </button>
          )}
          {editable ? (
            <button className="ink-btn" onClick={() => onLaunch(item, 'editor')}>
              <Wrench />
              打开 侠启Studio
            </button>
          ) : playable ? (
            <button className="ink-btn" onClick={() => onCloneToLocal(item)}>
              <CopyPlus />
              克隆到本地修改
            </button>
          ) : null}
          {playable ? (
            <button className="ink-primary" data-default onClick={() => onLaunch(item, 'title')}>
              <Play />
              进入游戏
            </button>
          ) : ws && (ws.downloading || ws.downloadPending) ? (
            <button
              className="ink-primary"
              data-default
              onClick={() => void syncSteamWorkshopSource({ page: 1, append: false })}
            >
              <Loader2 className="animate-spin" />
              {wsPct !== null && wsPct > 0 ? `下载中 ${wsPct}%` : '刷新下载状态'}
            </button>
          ) : ws && !ws.installed ? (
            <button
              className="ink-primary"
              data-default
              disabled={wsBusy}
              onClick={() => void handleWorkshopSubscribe()}
            >
              {wsBusy ? <Loader2 className="animate-spin" /> : <Download />}
              {steamStatus?.sdkConnected ? '订阅并下载' : '在 Steam 订阅'}
            </button>
          ) : ws ? (
            <button
              className="ink-primary"
              data-default
              onClick={() =>
                void openSteamExternalUrl(
                  steamStatus?.sdkConnected
                    ? ws.workshopUrl
                    : getSteamProtocolWorkshopItemUrl(ws.publishedFileId),
                  Boolean(steamStatus?.sdkConnected)
                )
              }
            >
              <ExternalLink />
              在 Steam 查看
            </button>
          ) : null}
        </footer>
      </section>
      {publishingMod && (
        <SteamWorkshopPublishModal
          mod={publishingMod}
          projectPath={entry.projectPath}
          onClose={() => setPublishingMod(null)}
        />
      )}
    </div>
  );
};
