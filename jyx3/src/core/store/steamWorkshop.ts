import { formatCompactCount, t } from '../i18n';
import {
  inferModCategory,
  type ModCatalogEntry,
  type SteamWorkshopCompatibility,
  type SteamWorkshopItemMeta,
} from './modSourceSchema';

export const JYX3_STEAM_APP_ID = 2098790;
export const JYX3_STEAM_STORE_URL = `https://store.steampowered.com/app/${JYX3_STEAM_APP_ID}/`;
export const JYX3_STEAM_WORKSHOP_URL = `https://steamcommunity.com/app/${JYX3_STEAM_APP_ID}/workshop/`;
export const STEAM_WORKSHOP_SOURCE_ID = 'jyx3-steam-workshop';

export type SteamWorkshopSort = 'trend' | 'subscribers' | 'recent' | 'toprated';

export const STEAM_WORKSHOP_SORT_OPTIONS: ReadonlyArray<{
  id: SteamWorkshopSort;
  label: string;
}> = [
  { id: 'trend', label: '近期热门' },
  { id: 'subscribers', label: '订阅最多' },
  { id: 'recent', label: '最新发布' },
  { id: 'toprated', label: '最高评分' },
];

export function getSteamWorkshopItemUrl(publishedFileId: string): string {
  const clean = publishedFileId.replace(/[^0-9]/g, '');
  return `https://steamcommunity.com/sharedfiles/filedetails/?id=${clean}`;
}

export function getSteamProtocolWorkshopItemUrl(publishedFileId: string): string {
  const clean = publishedFileId.replace(/[^0-9]/g, '');
  return `steam://url/CommunityFilePage/${clean}`;
}

export function getSteamProtocolWorkshopUrl(): string {
  return `steam://url/SteamWorkshopPage/${JYX3_STEAM_APP_ID}`;
}

export function getSteamProtocolStoreUrl(): string {
  return `steam://store/${JYX3_STEAM_APP_ID}`;
}

export interface SteamWorkshopStatus {
  appId: number;
  sdkAvailable: boolean;
  sdkConnected: boolean;
  steamRunning: boolean;
  steamId?: string;
  steamPath?: string;
  workshopDirs: string[];
  subscribedCount: number;
  installedCount: number;
  customWorkshopDir?: string;
  message: string;
}

export interface SteamWorkshopItemPayload {
  publishedFileId: string;
  appId: number;
  title: string;
  description: string;
  author: string;
  previewUrl?: string;
  tags: string[];
  fileSizeBytes?: number;
  timeCreated?: number;
  timeUpdated?: number;
  subscriptions?: number;
  favorited?: number;
  views?: number;
  subscribed: boolean;
  installed: boolean;
  downloading: boolean;
  downloadPending: boolean;
  needsUpdate: boolean;
  downloadBytes?: number;
  downloadTotalBytes?: number;
  installDir?: string;
  projectPath?: string;
  projectFormat?: 'directory' | 'single-file';
  jyx3ModId?: string;
  jyx3ModName?: string;
  jyx3ModVersion?: string;
  jyx3ModAuthor?: string;
  jyx3ModDescription?: string;
  compatibility: SteamWorkshopCompatibility;
  sourceOrigin: 'subscribed' | 'disk' | 'browse';
}

export interface SteamWorkshopSyncResponse {
  status: SteamWorkshopStatus;
  items: SteamWorkshopItemPayload[];
  page: number;
  hasMore: boolean;
  onlineAvailable: boolean;
  onlineError?: string;
}

export interface SteamWorkshopActionResult {
  ok: boolean;
  needsSteamClient?: boolean;
  openUrl?: string;
  message?: string;
}

export type SteamPublishVisibility = 'public' | 'friends' | 'private' | 'unlisted';

export interface SteamPublishMeta {
  publishedFileId: string;
  appId: number;
  title?: string;
  visibility?: SteamPublishVisibility;
  tags?: string[];
  previewImagePath?: string;
  lastPublishedAt?: string;
}

export interface SteamPublishRequest {
  projectPath: string;
  title: string;
  description: string;
  visibility?: SteamPublishVisibility;
  tags: string[];
  changeNote?: string;
  previewImagePath?: string;
  existingPublishedFileId?: string;
  modId?: string;
  modVersion?: string;
}

export type SteamPublishPhase =
  | 'staging'
  | 'creating'
  | 'uploading'
  | 'committing'
  | 'done'
  | 'error';

export interface SteamPublishProgress {
  jobId: string;
  phase: SteamPublishPhase;
  statusLabel: string;
  bytesProcessed: number;
  bytesTotal: number;
  publishedFileId?: string;
  workshopUrl?: string;
  needsLegalAgreement: boolean;
  legalAgreementUrl?: string;
  error?: string;
}

export const STEAM_PUBLISH_VISIBILITY_OPTIONS: ReadonlyArray<{
  id: SteamPublishVisibility;
  label: string;
  desc: string;
}> = [
  { id: 'public', label: '公开 (Public)', desc: '所有 Steam 玩家可见并可订阅' },
  { id: 'unlisted', label: '仅限链接 (Unlisted)', desc: '不出现在列表，仅通过链接访问' },
  { id: 'friends', label: '仅好友可见 (Friends)', desc: '仅 Steam 好友可见' },
  { id: 'private', label: '私密测试 (Private)', desc: '仅作者自己可见，适合发布前测试' },
];

export function formatSteamCount(count?: number): string {
  return formatCompactCount(count);
}

export function stripSteamBbCode(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, '$2')
    .replace(/\[img\][\s\S]*?\[\/img\]/gi, '')
    .replace(/\[\*\]/gi, '· ')
    .replace(/\[\/?(?:h1|h2|h3|b|i|u|strike|spoiler|noparse|code|quote|list|olist|table|tr|th|td|hr)[^\]]*\]/gi, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function isPlayableWorkshopEntry(
  entry: Pick<ModCatalogEntry, 'projectPath' | 'packageUrl' | 'inlinePackage' | 'steamWorkshop'>
): boolean {
  if (!entry.steamWorkshop) return true;
  if (entry.inlinePackage || entry.packageUrl) return true;
  return Boolean(
    entry.steamWorkshop.installed &&
      entry.projectPath &&
      (entry.steamWorkshop.compatibility === 'jyx3-directory' ||
        entry.steamWorkshop.compatibility === 'jyx3-single-file')
  );
}

export function getWorkshopDownloadPercent(meta?: SteamWorkshopItemMeta): number | null {
  if (!meta) return null;
  if (!meta.downloading && !meta.downloadPending) return null;
  if (meta.downloadTotalBytes && meta.downloadTotalBytes > 0) {
    const pct = Math.round(((meta.downloadBytes ?? 0) / meta.downloadTotalBytes) * 100);
    return Math.max(0, Math.min(100, pct));
  }
  return 0;
}

export function getWorkshopItemStatusBadge(meta: SteamWorkshopItemMeta): {
  label: string;
  tone: 'ready' | 'downloading' | 'legacy' | 'browse' | 'warning';
} {
  if (meta.downloading) {
    const pct = getWorkshopDownloadPercent(meta);
    return {
      label: pct !== null && pct > 0 ? t('下载中 {pct}%', { pct }) : t('下载中'),
      tone: 'downloading',
    };
  }
  if (meta.downloadPending) {
    return { label: t('等待下载'), tone: 'downloading' };
  }
  if (meta.installed) {
    if (meta.compatibility === 'jyx3-directory' || meta.compatibility === 'jyx3-single-file') {
      return {
        label: meta.needsUpdate ? t('已安装 · 待更新') : t('已安装 · 可游玩'),
        tone: 'ready',
      };
    }
    if (meta.compatibility === 'legacy-jyx2') {
      return { label: t('已安装 · 初代旧版'), tone: 'legacy' };
    }
    return { label: t('已安装 · 暂不兼容'), tone: 'warning' };
  }
  if (meta.subscribed) {
    return { label: t('已订阅 · 待下载'), tone: 'downloading' };
  }
  return { label: t('创意工坊'), tone: 'browse' };
}

export function buildCatalogEntryFromWorkshopItem(
  raw: SteamWorkshopItemPayload
): ModCatalogEntry {
  const cleanId = raw.publishedFileId.replace(/[^0-9]/g, '') || raw.publishedFileId;
  const workshopUrl = getSteamWorkshopItemUrl(cleanId);
  const displayName =
    raw.jyx3ModName?.trim() || raw.title?.trim() || t('Steam 工坊作品 #{cleanId}', { cleanId });
  const cleanDesc = stripSteamBbCode(raw.jyx3ModDescription || raw.description || '');
  const author =
    raw.jyx3ModAuthor?.trim() || raw.author?.trim() || t('Steam 创意工坊作者');

  const statusMeta: SteamWorkshopItemMeta = {
    publishedFileId: cleanId,
    appId: raw.appId || JYX3_STEAM_APP_ID,
    subscribed: raw.subscribed,
    installed: raw.installed,
    downloading: raw.downloading,
    downloadPending: raw.downloadPending,
    needsUpdate: raw.needsUpdate,
    downloadBytes: raw.downloadBytes,
    downloadTotalBytes: raw.downloadTotalBytes,
    installDir: raw.installDir,
    workshopUrl,
    subscriptions: raw.subscriptions,
    favorited: raw.favorited,
    views: raw.views,
    compatibility: raw.compatibility,
    sourceOrigin: raw.sourceOrigin,
  };

  const badge = getWorkshopItemStatusBadge(statusMeta);
  const subtitleParts: string[] = [badge.label];
  if (raw.subscriptions && raw.subscriptions > 0) {
    subtitleParts.push(t('{val} 订阅', { val: formatSteamCount(raw.subscriptions) }));
  }
  if (raw.fileSizeBytes && raw.fileSizeBytes > 0) {
    const mb = raw.fileSizeBytes / (1024 * 1024);
    subtitleParts.push(mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(raw.fileSizeBytes / 1024)} KB`);
  }

  const tags = Array.from(
    new Set([
      t('Steam创意工坊'),
      ...(raw.installed ? [t('已安装')] : raw.subscribed ? [t('已订阅')] : []),
      ...(raw.compatibility === 'legacy-jyx2' ? [t('初代旧版')] : []),
      ...(raw.compatibility === 'jyx3-directory' || raw.compatibility === 'jyx3-single-file'
        ? [t('2.0兼容')]
        : []),
      ...raw.tags.filter((t) => t && t.trim().length > 0),
    ])
  );

  const updatedAt =
    raw.timeUpdated && raw.timeUpdated > 0
      ? new Date(raw.timeUpdated * 1000).toISOString()
      : undefined;

  return {
    id: raw.jyx3ModId?.trim() || `steam-workshop-${cleanId}`,
    slug: `workshop-${cleanId}`,
    name: displayName,
    subtitle: subtitleParts.join(' · '),
    description: cleanDesc || t('来自 Steam 创意工坊（ID: {cleanId}）', { cleanId }),
    version: raw.jyx3ModVersion?.trim() || 'Workshop',
    author,
    category: inferModCategory(`${raw.jyx3ModId ?? ''} ${displayName}`, tags),
    tags,
    coverUrl: raw.previewUrl?.trim() || undefined,
    packageSizeBytes: raw.fileSizeBytes,
    updatedAt,
    featured: raw.installed && isPlayableWorkshopEntry({ projectPath: raw.projectPath, steamWorkshop: statusMeta }),
    projectPath: raw.projectPath,
    projectFormat: raw.projectFormat,
    writable: false,
    steamWorkshop: statusMeta,
  };
}
