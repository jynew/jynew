import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CopyPlus,
  Download,
  ExternalLink,
  FolderOpen,
  HardDriveDownload,
  Loader2,
  Lock,
  MoreHorizontal,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Upload,
  UploadCloud,
  Wrench,
  X,
} from 'lucide-react';
import { localizeModDisplayFields } from '../../core/store/builtinModsMeta';
import {
  canDeleteStoreMod,
  canEditStoreMod,
  MOD_CATEGORY_LABELS,
  entryRequestsEnginePermission,
  type ResolvedStoreModItem,
} from '../../core/store/modSourceSchema';
import {
  describeWorkshopActionFailure,
  formatSteamCount,
  getSteamProtocolWorkshopItemUrl,
  getWorkshopDownloadPercent,
  getWorkshopItemStatusBadge,
  getWorkshopRatingPercent,
  getWorkshopVisibilityBadge,
  isLikelyLegacyWorkshopItem,
  isPlayableWorkshopEntry,
  JYX3_WORKSHOP_COMPAT_TAG,
} from '../../core/store/steamWorkshop';
import { useWorkshopStore } from '../../store/workshopStore';
import {
  buildStoreItemBinding,
  openDiskPathInExplorer,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { getEngineTrust, revokeEngineTrust } from '../../platform/engineModTrust';
import { formatByteSize } from './ModInstallStatus';
import { builtinOfflineManifestUrl, canUseWebOfflineCopies } from '../../platform/webOfflineCopies';
import { downloadPortableMod } from '../../platform/modPortableExport';
import {
  commitSaveImportPlan,
  exportSavesAsBundle,
  parseSaveImportFiles,
} from '../../platform/saveTransfer';
import { isTauriRuntime, openSavesDirectory } from '../../platform/storage';
import {
  planSaveImport,
  SAVE_BUNDLE_EXTENSION,
  type SaveImportPlan,
} from '../../core/save/saveBundle';
import {
  isSteamWorkshopRuntimeAvailable,
  openSteamExternalUrl,
} from '../../platform/steamWorkshop';
import { useGameStore } from '../../store/gameStore';
import { useModStore } from '../../store/modStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { SteamWorkshopPublishModal } from '../editor/SteamWorkshopPublishModal';
import { Confirm, SteamIcon } from '../game/Ink';
import type { ModPackage } from '../../core/schema/modSchema';
import { setActiveModI18nContext, t, tMod } from '../../core/i18n';
import { formatSaveSlotTitle, formatSaveTime } from '../../core/save/saveIsolation';
import { useLocale } from '../common/useI18n';

interface ModDetailModalProps {
  item: ResolvedStoreModItem;
  onClose: () => void;
  onLaunch: (item: ResolvedStoreModItem, target: 'title' | 'editor') => void;
  onCloneToLocal: (item: ResolvedStoreModItem) => void;
  onDeleteLocal?: (item: ResolvedStoreModItem) => void;
  onManageWorkshop?: (item: ResolvedStoreModItem) => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return t('内置');
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ModDetailModal: React.FC<ModDetailModalProps> = ({
  item,
  onClose,
  onLaunch,
  onCloneToLocal,
  onDeleteLocal,
  onManageWorkshop,
}) => {
  useLocale();
  const { saves, loadFromSave, pushToast } = useGameStore();
  const [engineTrust, setEngineTrust] = useState(() => getEngineTrust(item.entry.id));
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
    installedMods,
    removeInstalledMod,
    refreshInstalledMods,
    webCopies,
    removeWebCopy,
  } = useModStore();
  const installKey = `${item.sourceId}::${item.entry.id}`;
  const installedCopy = installedMods.find((m) => m.installKey === installKey);
  const webCopyUrl =
    item.sourceKind === 'builtin' && item.entry.packageUrl && canUseWebOfflineCopies()
      ? builtinOfflineManifestUrl(item.entry.packageUrl)
      : null;
  const webCopy = webCopyUrl ? webCopies.find((c) => c.manifestUrl === webCopyUrl) : undefined;
  useEffect(() => {
    void refreshInstalledMods();
  }, [refreshInstalledMods]);
  const [exporting, setExporting] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [pendingSaveImport, setPendingSaveImport] = useState<SaveImportPlan | null>(null);
  const saveFileInputRef = useRef<HTMLInputElement>(null);
  const isDesktopRuntime = isTauriRuntime();
  const [publishingMod, setPublishingMod] = useState<ModPackage | null>(null);

  useEscapeKey(onClose);

  const isFavorite = prefs.favorites.includes(item.entry.id);
  const entry = item.sourceKind === 'builtin' ? localizeModDisplayFields(item.entry) : item.entry;
  const editable = canEditStoreMod(item);
  const deletable = canDeleteStoreMod(item);
  const ws = entry.steamWorkshop;
  const playable = isPlayableWorkshopEntry(entry);
  const wsBadge = ws ? getWorkshopItemStatusBadge(ws) : null;
  const wsVisBadge = ws ? getWorkshopVisibilityBadge(ws.visibility) : null;
  const isWorkshopOwner = Boolean(
    ws &&
      steamStatus?.sdkConnected &&
      steamStatus.steamId &&
      ws.ownerSteamId &&
      steamStatus.steamId === ws.ownerSteamId
  );
  const wsPct = getWorkshopDownloadPercent(ws);
  const wsBusy = Boolean(ws && steamBusyItemId === ws.publishedFileId);
  const canPublishLocalToSteam = Boolean(
    isSteamWorkshopRuntimeAvailable() && editable && entry.projectPath
  );
  const [moreOpen, setMoreOpen] = useState(false);
  const hasMoreActions = Boolean(
    playable || entry.projectPath || ws?.installDir || (deletable && onDeleteLocal) || ws || canPublishLocalToSteam
  );

  const handleOpenPublishModal = async () => {
    try {
      const pkg = await resolveModPackage(item);
      setPublishingMod(pkg);
    } catch (err) {
      pushToast(t('载入工程失败: {message}', { message: (err as Error).message }), 'warn');
    }
  };

  // Subscribing to a probable legacy JYX2 item needs a second, explicit click.
  const [confirmLegacySubscribe, setConfirmLegacySubscribe] = useState(false);
  const likelyLegacy = Boolean(ws && isLikelyLegacyWorkshopItem(ws));
  const ratingPct = getWorkshopRatingPercent(ws);
  const voteWorkshop = useWorkshopStore((s) => s.vote);
  const favoriteWorkshop = useWorkshopStore((s) => s.favorite);

  const handleWorkshopSubscribe = async () => {
    if (!ws) return;
    if (likelyLegacy && !ws.subscribed && !confirmLegacySubscribe) {
      setConfirmLegacySubscribe(true);
      return;
    }
    setConfirmLegacySubscribe(false);
    const res = await subscribeSteamItem(ws.publishedFileId);
    const failure = res.ok ? null : describeWorkshopActionFailure(res);
    if (res.ok) {
      pushToast(t('已向 Steam 发起订阅并开始下载，完成后会出现在「全部」作品中'), 'success');
    } else if (failure) {
      pushToast(failure, 'warn');
    } else if (res.openUrl) {
      pushToast(t('正在打开 Steam 创意工坊页面进行订阅'), 'info');
      void openSteamExternalUrl(res.openUrl, false);
    } else {
      pushToast(t('订阅失败'), 'warn');
    }
  };

  const handleWorkshopUnsubscribe = async () => {
    if (!ws) return;
    const res = await unsubscribeSteamItem(ws.publishedFileId);
    const failure = res.ok ? null : describeWorkshopActionFailure(res);
    if (res.ok) {
      pushToast(t('已取消订阅'), 'info');
    } else if (failure) {
      pushToast(failure, 'warn');
    } else if (res.openUrl) {
      void openSteamExternalUrl(res.openUrl, false);
    } else {
      pushToast(t('取消订阅失败'), 'warn');
    }
  };

  const handleWorkshopDownload = async () => {
    if (!ws) return;
    const res = await downloadSteamItem(ws.publishedFileId);
    pushToast(res.ok ? t('已触发下载') : t('下载请求失败'), res.ok ? 'success' : 'warn');
  };

  const handleWorkshopVote = async (up: boolean) => {
    if (!ws) return;
    const ok = await voteWorkshop(ws.publishedFileId, up);
    pushToast(
      ok ? (up ? t('已给出好评') : t('已给出差评')) : t('需要启动并登录 Steam 客户端'),
      ok ? 'success' : 'warn'
    );
  };

  const handleWorkshopFavorite = async () => {
    if (!ws) return;
    const ok = await favoriteWorkshop(ws.publishedFileId, true);
    pushToast(ok ? t('已加入 Steam 收藏') : t('需要启动并登录 Steam 客户端'), ok ? 'success' : 'warn');
  };

  // Newest first, so the latest progress is the first "继续".
  const matchingSaves = useMemo(
    () =>
      saves
        .filter((sv) => sv.modId === entry.id)
        .sort((a, b) => String(b.savedAt ?? '').localeCompare(String(a.savedAt ?? ''))),
    [saves, entry.id]
  );

  const handleExportJson = async () => {
    if (entry.protected) {
      pushToast(t('该 MOD 为加密发行包，仅支持游玩，不支持编辑或克隆'), 'warn');
      return;
    }
    setExporting(true);
    try {
      const pkg = await resolveModPackage(item);
      if (pkg.protected) {
        pushToast(t('该 MOD 为加密发行包，仅支持游玩，不支持编辑或克隆'), 'warn');
        return;
      }
      const res = await downloadPortableMod(pkg, buildStoreItemBinding(item, pkg.meta.id) ?? null);
      if (res.cancelled) return;
      pushToast(
        res.savedPath
          ? t('已保存到 {path}', { path: res.savedPath })
          : t('已导出 {name}', { name: pkg.meta.name }),
        'success'
      );
    } catch (err) {
      pushToast(t('导出失败: {message}', { message: (err as Error).message }), 'warn');
    } finally {
      setExporting(false);
    }
  };

  const handleOpenSavesDir = async () => {
    const res = await openSavesDirectory();
    if (res.ok) pushToast(t('已打开存档目录：{path}', { path: res.path }), 'info');
    else pushToast(res.error || t('打开存档目录失败'), 'warn');
  };

  const handleExportModSaves = async () => {
    if (saveBusy || matchingSaves.length === 0) return;
    setSaveBusy(true);
    try {
      const res = await exportSavesAsBundle({
        saves: matchingSaves,
        scope: 'mod',
        modId: entry.id,
        modName: entry.name,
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
      setSaveBusy(false);
    }
  };

  const finalizeModSaveImport = async (plan: SaveImportPlan) => {
    setSaveBusy(true);
    try {
      await commitSaveImportPlan(plan);
      setPendingSaveImport(null);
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
      setSaveBusy(false);
    }
  };

  const handlePickModSaveImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || saveBusy) return;
    setSaveBusy(true);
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
        targetModId: entry.id,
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
      if (plan.overwriteCount > 0) setPendingSaveImport(plan);
      else await finalizeModSaveImport(plan);
    } finally {
      setSaveBusy(false);
    }
  };

  const handleContinueSave = async (sv: (typeof saves)[number]) => {
    if (saveBusy || useGameStore.getState().pendingSaveLoadLabel) return;
    setSaveBusy(true);
    useGameStore.getState().setPendingSaveLoad(t('正在载入存档…'));
    onClose();
    try {
      const pkg = await resolveModPackage(item, { forPlay: true });
      recordPlayed(entry.id);
      // Same context as a normal launch, or the MOD's own assets/ files (scene GLB, terrain,
      // models, item icons) resolve to nothing after loading the save.
      const binding = buildStoreItemBinding(item, pkg.meta.id);
      setActiveModAssetContext(binding ?? null, pkg.meta.id);
      await setActiveModI18nContext(pkg.meta.id, pkg.locales, pkg.uiTerms);
      useGameStore.getState().setActiveMod(pkg, {
        sourceKind: item.sourceKind,
        sourceId: item.sourceId,
        sourceName: item.sourceName,
        writable: item.entry.writable,
        binding,
      });
      loadFromSave(sv);
    } catch (err) {
      useGameStore.getState().setPendingSaveLoad(null);
      pushToast(t('读取存档失败: {message}', { message: (err as Error).message }), 'warn');
    } finally {
      setSaveBusy(false);
    }
  };

  return (
    <div
      className="ink-shade"
      data-game-scope="detail"
      data-layer="50"
      role="dialog"
      aria-label={t('作品详情')}
    >
      <section className="ink-dialog ink-paper library-detail">
        <div className="ink-row">
          <div>
            <h2>{entry.name}</h2>
            <small title={`${t(item.sourceName)} · ${formatBytes(entry.packageSizeBytes)}`}>
              {entry.author} · {t(MOD_CATEGORY_LABELS[entry.category])}
              {/^[vV]?\d/.test(entry.version) ? ` · v${entry.version.replace(/^[vV]/, '')}` : ''}
              {ws && wsBadge ? ` · ${wsBadge.label}` : ''}
            </small>
          </div>
          <button data-command="back" aria-label={t('关闭详情')} onClick={onClose} className="ink-back">
            <X />
            {t('关闭')}
          </button>
        </div>
        <div data-scroll="" className="ink-scroll">
          <p>{entry.description || entry.subtitle || t('暂无说明')}</p>
          {ws && (
            <div className="detail-workshop-box">
              <p title={`ID: ${ws.publishedFileId}`}>
                <SteamIcon aria-hidden="true" /> {wsPct !== null ? `${wsPct}%` : ''}
                {wsVisBadge ? ` · ${wsVisBadge.label}` : ''}
                {ws.subscriptions ? t(' · 订阅数 {val}', { val: formatSteamCount(ws.subscriptions) }) : ''}
                {ws.favorited ? t(' · 收藏 {val}', { val: formatSteamCount(ws.favorited) }) : ''}
                {ws.views ? t(' · 浏览 {val}', { val: formatSteamCount(ws.views) }) : ''}
                {ratingPct !== null ? t(' · 好评 {pct}%', { pct: ratingPct }) : ''}
              </p>
              {ws.compatibility === 'legacy-jyx2' && (
                <p className="detail-workshop-warn">
                  {t('此作品为初代 Unity 版格式，暂不支持在《群侠传，启动！》中直接启动；你仍可打开目录或前往 Steam 工坊查看详情。')}
                </p>
              )}
              {ws.compatibility !== 'legacy-jyx2' && likelyLegacy && (
                <p className="detail-workshop-warn" data-testid="workshop-legacy-suspect">
                  {t('此作品没有「{tag}」标签，很可能是初代 Unity 版 MOD，下载后无法在本作中游玩。', { tag: JYX3_WORKSHOP_COMPAT_TAG })}
                </p>
              )}
              {confirmLegacySubscribe && (
                <p className="detail-workshop-warn" role="alert">
                  {t('确定仍要订阅吗？再次点击「仍要订阅」继续。')}
                </p>
              )}
              {steamStatus?.sdkConnected && (
                <div className="ink-row detail-workshop-social">
                  <button type="button" className="ink-back" onClick={() => void handleWorkshopVote(true)}>
                    <ThumbsUp />
                    {t('好评')}
                  </button>
                  <button type="button" className="ink-back" onClick={() => void handleWorkshopVote(false)}>
                    <ThumbsDown />
                    {t('差评')}
                  </button>
                  <button type="button" className="ink-back" onClick={() => void handleWorkshopFavorite()}>
                    <Star />
                    {t('加入 Steam 收藏')}
                  </button>
                  {isWorkshopOwner && onManageWorkshop && (
                    <button
                      type="button"
                      className="ink-btn"
                      onClick={() => onManageWorkshop(item)}
                    >
                      <SlidersHorizontal />
                      {t('管理作品')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {entry.clonedFrom && (
            <p>
              {t('克隆自')} {entry.clonedFrom.originalName}（{entry.clonedFrom.sourceName}）
            </p>
          )}
          {(entryRequestsEnginePermission(entry) || engineTrust) && (
            <div className="detail-workshop-warn" data-testid="mod-engine-permission">
              <p>{t('此 MOD 申请引擎级权限，可改写任何游戏规则并访问网络。')}</p>
              {engineTrust ? (
                <p>
                  {t('你已于 {date} 授予引擎权限。', { date: new Date(engineTrust.grantedAt).toLocaleString() })}{' '}
                  <button
                    type="button"
                    className="ink-btn"
                    onClick={() => {
                      revokeEngineTrust(entry.id);
                      setEngineTrust(null);
                      pushToast(t('已撤销引擎权限，下次启动该 MOD 时会重新询问'), 'info');
                    }}
                  >
                    {t('撤销授权')}
                  </button>
                </p>
              ) : null}
            </div>
          )}
          {installedCopy && (
            <p data-testid="mod-installed-copy">
              {t('已下载到本地：v{version} · {size}，检查于 {date}', {
                version: installedCopy.version,
                size: formatByteSize(installedCopy.totalBytes),
                date: new Date(installedCopy.checkedAt).toLocaleString(),
              })}{' '}
              <button
                type="button"
                className="ink-btn"
                onClick={() => {
                  void removeInstalledMod(installKey).then(() =>
                    pushToast(t('已删除【{name}】的本地副本', { name: installedCopy.name }), 'info')
                  );
                }}
              >
                {t('删除本地副本')}
              </button>
            </p>
          )}
          {webCopy && (
            <p data-testid="mod-web-copy">
              {t('已完整下载到本地：{size}，下载于 {date}', {
                size: formatByteSize(webCopy.totalBytes),
                date: new Date(webCopy.installedAt).toLocaleString(),
              })}{' '}
              <button
                type="button"
                className="ink-btn"
                onClick={() => {
                  void removeWebCopy(webCopy.manifestUrl).then(() =>
                    pushToast(t('已删除【{name}】的本地副本', { name: entry.name }), 'info')
                  );
                }}
              >
                {t('删除本地副本')}
              </button>
            </p>
          )}
          {entry.protected && (
            <p className="flex items-center gap-1.5 text-amber-300/90" data-testid="mod-protected-badge">
              <Lock className="h-3.5 w-3.5" />
              {t('加密保护 · 仅限游玩')}
            </p>
          )}
          {entry.stats && (
            <div className="detail-stats">
              {[
                [entry.stats.scenes, t('场景')],
                [entry.stats.characters, t('人物')],
                [entry.stats.skills, t('武学')],
                [entry.stats.items, t('道具')],
                [entry.stats.battles, t('战斗')],
                [entry.stats.luaScripts, t('脚本')],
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
          <div className="ink-row" style={{ flexWrap: 'wrap', gap: '8px' }}>
            <h3 className="ink-row">
              <HardDriveDownload />
              {t('存档（')}{matchingSaves.length}）
            </h3>
            <div className="ink-actions" style={{ gap: '6px', flexWrap: 'wrap' }}>
              {isDesktopRuntime && (
                <button
                  type="button"
                  className="ink-back"
                  disabled={saveBusy}
                  onClick={() => void handleOpenSavesDir()}
                >
                  <FolderOpen size={14} />
                  {t('打开目录')}
                </button>
              )}
              {matchingSaves.length > 0 && (
                <button
                  type="button"
                  className="ink-back"
                  disabled={saveBusy}
                  onClick={() => void handleExportModSaves()}
                >
                  <Download size={14} />
                  {t('打包分享')}
                </button>
              )}
              <button
                type="button"
                className="ink-back"
                disabled={saveBusy}
                onClick={() => saveFileInputRef.current?.click()}
              >
                <Upload size={14} />
                {t('导入存档')}
              </button>
              <input
                ref={saveFileInputRef}
                type="file"
                accept={`.json,${SAVE_BUNDLE_EXTENSION},.save.json`}
                multiple
                hidden
                onChange={(e) => void handlePickModSaveImport(e)}
              />
            </div>
          </div>
          {matchingSaves.map((sv) => (
            <div className="ink-row" key={sv.slotId}>
              <div>
                {formatSaveSlotTitle(sv.slotId)} · {tMod(sv.label)}　<small>{tMod(sv.sceneName)}</small>
                {formatSaveTime(sv.savedAt) && (
                  <small className="save-time"> · {formatSaveTime(sv.savedAt)}</small>
                )}
              </div>
              <button
                className="ink-btn"
                disabled={saveBusy}
                onClick={() => void handleContinueSave(sv)}
              >
                {t('继续')}
              </button>
            </div>
          ))}
        </div>
        <footer className="ink-actions">
          <button
            className="ink-back"
            data-command="alt"
            aria-pressed={isFavorite}
            onClick={() => toggleFavorite(entry.id)}
          >
            <Star />
            {isFavorite ? t('已收藏') : t('收藏')}
          </button>
          {hasMoreActions && (
            <div className="detail-more">
              <button
                type="button"
                className="ink-back"
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
              >
                <MoreHorizontal />
                {t('更多')}
              </button>
              {moreOpen && (
                <div className="detail-more-menu" role="menu" onClick={() => setMoreOpen(false)}>
              {playable && !entry.protected && (
                <button className="ink-back" role="menuitem" disabled={exporting} onClick={() => void handleExportJson()}>
                  <Download />
                  {t('导出')}
                </button>
              )}
              {(entry.projectPath || ws?.installDir) && (
                <button
                  className="ink-back" role="menuitem"
                  title={t('打开本地目录：{installDir}', { installDir: entry.projectPath || ws?.installDir })}
                  onClick={async () => {
                    const targetDir = entry.projectPath || ws?.installDir;
                    if (!targetDir) return;
                    const res = await openDiskPathInExplorer(targetDir);
                    if (res.ok) pushToast(t('已打开工程目录：{path}', { path: res.path }), 'info');
                    else pushToast(res.error || t('无法打开本地目录'), 'warn');
                  }}
                >
                  <FolderOpen />
                  {t('打开目录')}
                </button>
              )}
              {deletable && onDeleteLocal && (
                <button
                  type="button"
                  className="ink-back detail-danger-action"
                  data-testid="detail-delete-local-btn"
                  title={t('删除此本地工程（可选择仅从列表移除或同时删除本地磁盘文件）')}
                  onClick={() => onDeleteLocal(item)}
                >
                  <Trash2 />
                  {t('删除')}
                </button>
              )}
              {ws && (
                <button
                  className="ink-back" role="menuitem"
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
                  {t('Steam 工坊页')}
                </button>
              )}
              {ws && ws.subscribed && steamStatus?.sdkConnected && (
                <button
                  className="ink-back" role="menuitem"
                  disabled={wsBusy}
                  onClick={() => void handleWorkshopUnsubscribe()}
                >
                  <Trash2 />
                  {t('取消订阅')}
                </button>
              )}
              {canPublishLocalToSteam && (
                <button className="ink-back" role="menuitem" onClick={() => void handleOpenPublishModal()}>
                  <UploadCloud />
                  {t('发布到 Steam 工坊')}
                </button>
              )}
                </div>
              )}
            </div>
          )}
          {ws && ws.subscribed && (!ws.installed || ws.needsUpdate) && steamStatus?.sdkConnected && (
            <button
              className="ink-btn"
              disabled={wsBusy}
              onClick={() => void handleWorkshopDownload()}
            >
              <RefreshCw className={wsBusy ? 'animate-spin' : ''} />
              {ws.needsUpdate ? t('更新下载') : t('立即下载')}
            </button>
          )}
          {editable ? (
            <button className="ink-btn" onClick={() => onLaunch(item, 'editor')}>
              <Wrench />
              {t('打开 侠启Studio')}
            </button>
          ) : playable && !entry.protected ? (
            <button className="ink-btn" onClick={() => onCloneToLocal(item)}>
              <CopyPlus />
              {t('克隆到本地修改')}
            </button>
          ) : null}
          {playable ? (
            <button className="ink-primary" data-default onClick={() => onLaunch(item, 'title')}>
              <Play />
              {t('进入游戏')}
            </button>
          ) : ws && (ws.downloading || ws.downloadPending) ? (
            <button
              className="ink-primary"
              data-default
              onClick={() => void syncSteamWorkshopSource()}
            >
              <Loader2 className="animate-spin" />
              {wsPct !== null && wsPct > 0 ? t('下载中 {wsPct}%', { wsPct }) : t('刷新下载状态')}
            </button>
          ) : ws && !ws.installed ? (
            <button
              className="ink-primary"
              data-default
              disabled={wsBusy}
              onClick={() => void handleWorkshopSubscribe()}
            >
              {wsBusy ? <Loader2 className="animate-spin" /> : <Download />}
              {confirmLegacySubscribe
                ? t('仍要订阅')
                : steamStatus?.sdkConnected
                  ? t('订阅并下载')
                  : t('在 Steam 订阅')}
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
              {t('在 Steam 查看')}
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
      {pendingSaveImport && (
        <Confirm
          title={t('确认导入并覆盖已有存档？')}
          risk
          yes={t('确认导入')}
          cancel={() => !saveBusy && setPendingSaveImport(null)}
          confirm={() => void finalizeModSaveImport(pendingSaveImport)}
        >
          {t('将导入 {count} 个存档，其中 {overwrite} 个会覆盖当前作品已有槽位。', {
            count: pendingSaveImport.saves.length,
            overwrite: pendingSaveImport.overwriteCount,
          })}
        </Confirm>
      )}
    </div>
  );
};
