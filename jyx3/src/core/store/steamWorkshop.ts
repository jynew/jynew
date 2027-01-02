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

/**
 * Tag every 2.0 Workshop publish carries (added by the publisher, see `steam_workshop.rs`).
 * Steam's `SetItemTags` strips non-ASCII tags, so the wire tag must be pure ASCII (`V2.0`).
 * Items published before the tag was renamed carry `jyx3` or `群侠传2.0`: they are still
 * recognised as 2.0 items, but those tags are never written or shown.
 */
export const JYX3_WORKSHOP_COMPAT_TAG = 'V2.0';
/** Lower-case forms of every tag that marks a 2.0 item (compared case-insensitively). */
const LEGACY_JYX3_WORKSHOP_COMPAT_TAGS = new Set([
  JYX3_WORKSHOP_COMPAT_TAG.toLowerCase(),
  'jyx3',
  '群侠传2.0',
]);

/** Sorts of the public browse list. Friends / followed feeds need a signed-in Steam client. */
export type SteamWorkshopSort =
  | 'trend'
  | 'toprated'
  | 'recent'
  | 'subscribers'
  | 'relevance'
  | 'friends-favorited'
  | 'friends-created'
  | 'followed';

export const STEAM_WORKSHOP_SORT_OPTIONS: ReadonlyArray<{
  id: SteamWorkshopSort;
  label: string;
  needsClient?: boolean;
}> = [
  { id: 'trend', label: '近期热门' },
  { id: 'toprated', label: '最高评分' },
  { id: 'recent', label: '最新发布' },
  { id: 'subscribers', label: '订阅最多' },
  { id: 'relevance', label: '最相关' },
  { id: 'friends-favorited', label: '好友收藏', needsClient: true },
  { id: 'friends-created', label: '好友作品', needsClient: true },
  { id: 'followed', label: '关注的作者', needsClient: true },
];

/** Steam's trend windows (`SetRankedByTrendDays`). */
export const STEAM_WORKSHOP_TREND_DAYS: ReadonlyArray<{ days: number; label: string }> = [
  { days: 1, label: '今天' },
  { days: 7, label: '本周' },
  { days: 30, label: '本月' },
  { days: 90, label: '近三个月' },
  { days: 365, label: '今年' },
];

/** The signed-in player's own lists (`CreateQueryUserUGCRequest`). */
export type SteamWorkshopUserList = 'subscribed' | 'favorited' | 'published' | 'voted';

export interface SteamWorkshopQueryOptions {
  kind?: 'browse' | 'user';
  sort?: SteamWorkshopSort;
  trendDays?: number;
  page?: number;
  search?: string;
  requiredTags?: string[];
  excludedTags?: string[];
  matchAnyTag?: boolean;
  compatOnly?: boolean;
  forceRefresh?: boolean;
  userList?: SteamWorkshopUserList;
  locale?: string;
  customWorkshopDir?: string;
}

export type SteamWorkshopQueryErrorCode =
  | 'needs-steam-client'
  | 'sdk-unsupported'
  | 'query-failed'
  | 'steam-offline'
  | 'network';

export interface SteamWorkshopQueryResponse {
  items: SteamWorkshopItemPayload[];
  page: number;
  perPage: number;
  totalResults?: number | null;
  totalPages?: number | null;
  hasMore: boolean;
  backend: 'sdk' | 'web' | 'none';
  sdkConnected: boolean;
  errorCode?: SteamWorkshopQueryErrorCode | null;
  errorDetail?: string | null;
}

export interface SteamWorkshopItemState {
  publishedFileId: string;
  subscribed: boolean;
  installed: boolean;
  downloading: boolean;
  downloadPending: boolean;
  needsUpdate: boolean;
  downloadBytes?: number | null;
  downloadTotalBytes?: number | null;
}

/** Translated message for a query error code (the Rust side never sends display text). */
export function describeWorkshopQueryError(code?: SteamWorkshopQueryErrorCode | null): string {
  switch (code) {
    case 'needs-steam-client':
      return t('需要启动并登录 Steam 客户端才能查看此列表');
    case 'sdk-unsupported':
      return t('当前 Steam 运行库不支持此查询');
    case 'network':
      return t('无法连接 Steam 创意工坊，请检查网络');
    case 'query-failed':
      return t('Steam 创意工坊查询失败，请稍后重试');
    case 'steam-offline':
      return t('Steam 客户端已离线，请在 Steam 中重新登录后重试');
    default:
      return '';
  }
}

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
  votesUp?: number | null;
  votesDown?: number | null;
  voteScore?: number | null;
  ownerSteamId?: string | null;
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
  jyx3ModTags?: string[];
  jyx3ModCoverPath?: string;
  jyx3ModLogoPath?: string;
  jyx3ModProtected?: boolean;
  jyx3Metadata?: boolean;
  visibility?: SteamPublishVisibility;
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
  /** Why the action failed (set by the native side). */
  code?: 'needs-steam-client' | 'steam-offline' | 'timeout' | 'failed';
}

/**
 * Text for a failed subscribe / unsubscribe that Steam itself answered, or `null` when the
 * caller should fall back to its own handling (for example opening the Steam page).
 */
export function describeWorkshopActionFailure(res: SteamWorkshopActionResult): string | null {
  switch (res.code) {
    case 'steam-offline':
      return t('Steam 客户端已离线，请在 Steam 中重新登录后重试');
    case 'timeout':
      return t('Steam 没有响应，请稍后重试');
    default:
      return null;
  }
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

export interface SteamUpdateItemRequest {
  publishedFileId: string;
  title?: string;
  description?: string;
  visibility?: SteamPublishVisibility;
  tags?: string[];
  previewImagePath?: string;
  projectPath?: string;
  changeNote?: string;
  ensureCompatTag?: boolean;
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

function isJyx3Compatibility(compat?: SteamWorkshopCompatibility): boolean {
  return compat === 'jyx3-directory' || compat === 'jyx3-single-file';
}

export function isPlayableWorkshopEntry(
  entry: Pick<ModCatalogEntry, 'projectPath' | 'packageUrl' | 'inlinePackage' | 'steamWorkshop'>
): boolean {
  if (!entry.steamWorkshop) return true;
  if (entry.inlinePackage || entry.packageUrl) return true;
  return Boolean(
    entry.steamWorkshop.installed && entry.projectPath && isJyx3Compatibility(entry.steamWorkshop.compatibility)
  );
}

/**
 * Whether a Workshop item belongs in the "全部" shelf: subscribed, fully downloaded and in a
 * playable JYX3 format. Everything else (browse results, downloads in flight, legacy JYX2
 * items) stays on the standalone Workshop page.
 */
export function isWorkshopEntryInLibrary(
  entry: Pick<ModCatalogEntry, 'projectPath' | 'packageUrl' | 'inlinePackage' | 'steamWorkshop'>
): boolean {
  const ws = entry.steamWorkshop;
  if (!ws) return true;
  return (
    ws.subscribed &&
    ws.installed &&
    !ws.downloading &&
    !ws.downloadPending &&
    isPlayableWorkshopEntry(entry)
  );
}

/** Pre-download compatibility guess from Workshop tags and developer metadata. */
export function inferWorkshopRemoteCompat(
  tags: readonly string[],
  hasJyx3Metadata = false
): 'jyx3-tagged' | 'untagged' {
  if (hasJyx3Metadata) return 'jyx3-tagged';
  return tags.some((tag) => LEGACY_JYX3_WORKSHOP_COMPAT_TAGS.has(tag.trim().toLowerCase()))
    ? 'jyx3-tagged'
    : 'untagged';
}

/** Probably a legacy JYX2 item: known legacy once installed, untagged before that. */
export function isLikelyLegacyWorkshopItem(meta: SteamWorkshopItemMeta): boolean {
  if (meta.compatibility === 'legacy-jyx2') return true;
  if (meta.installed) return false;
  return meta.remoteCompat === 'untagged';
}

/** Positive share of votes as a whole percentage, or null without enough votes. */
export function getWorkshopRatingPercent(meta?: SteamWorkshopItemMeta): number | null {
  if (!meta) return null;
  const up = meta.votesUp ?? 0;
  const down = meta.votesDown ?? 0;
  if (up + down >= 3) return Math.round((up / (up + down)) * 100);
  if (meta.voteScore !== undefined && up + down > 0) return Math.round(meta.voteScore * 100);
  return null;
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

export function getWorkshopVisibilityBadge(visibility?: SteamPublishVisibility): {
  label: string;
  tone: SteamPublishVisibility;
} | null {
  switch (visibility) {
    case 'public':
      return { label: t('公开'), tone: 'public' };
    case 'unlisted':
      return { label: t('仅限链接'), tone: 'unlisted' };
    case 'friends':
      return { label: t('仅好友'), tone: 'friends' };
    case 'private':
      return { label: t('私密'), tone: 'private' };
    default:
      return null;
  }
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
    if (isJyx3Compatibility(meta.compatibility)) {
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
  if (meta.remoteCompat === 'untagged') {
    return { label: t('疑似初代旧版'), tone: 'legacy' };
  }
  if (meta.remoteCompat === 'jyx3-tagged') {
    return { label: t('2.0兼容'), tone: 'browse' };
  }
  return { label: t('创意工坊'), tone: 'browse' };
}

/** Status tags `buildCatalogEntryFromWorkshopItem` adds for display; they are not Workshop tags. */
export function getWorkshopStatusTags(): Set<string> {
  return new Set([t('Steam创意工坊'), t('已安装'), t('已订阅'), t('初代旧版'), t('2.0兼容')]);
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
    remoteCompat: inferWorkshopRemoteCompat(raw.tags, Boolean(raw.jyx3Metadata)),
    votesUp: raw.votesUp ?? undefined,
    votesDown: raw.votesDown ?? undefined,
    voteScore:
      typeof raw.voteScore === 'number' && Number.isFinite(raw.voteScore)
        ? Math.max(0, Math.min(1, raw.voteScore))
        : undefined,
    visibility: raw.visibility,
    ownerSteamId: raw.ownerSteamId ?? undefined,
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

  const compatTags = raw.installed
    ? isJyx3Compatibility(raw.compatibility)
      ? [t('2.0兼容')]
      : raw.compatibility === 'legacy-jyx2'
        ? [t('初代旧版')]
        : []
    : statusMeta.remoteCompat === 'jyx3-tagged'
      ? [t('2.0兼容')]
      : [];
  const modTags = (raw.jyx3ModTags ?? []).filter(
    (tag) =>
      tag &&
      tag.trim().length > 0 &&
      !LEGACY_JYX3_WORKSHOP_COMPAT_TAGS.has(tag.trim().toLowerCase())
  );
  const remoteTags = raw.tags.filter(
    (tag) =>
      tag &&
      tag.trim().length > 0 &&
      !LEGACY_JYX3_WORKSHOP_COMPAT_TAGS.has(tag.trim().toLowerCase())
  );
  const tags = Array.from(
    new Set([
      t('Steam创意工坊'),
      ...(raw.installed ? [t('已安装')] : raw.subscribed ? [t('已订阅')] : []),
      ...compatTags,
      ...modTags.map((tag) => tag.trim()),
      ...remoteTags.map((tag) => tag.trim()),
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
    coverUrl: raw.previewUrl?.trim() || raw.jyx3ModCoverPath?.trim() || undefined,
    logoUrl: raw.jyx3ModLogoPath?.trim() || undefined,
    packageSizeBytes: raw.fileSizeBytes,
    updatedAt,
    featured: isWorkshopEntryInLibrary({ projectPath: raw.projectPath, steamWorkshop: statusMeta }),
    projectPath: raw.projectPath,
    projectFormat: raw.projectFormat,
    protected: raw.jyx3ModProtected ? true : undefined,
    writable: false,
    steamWorkshop: statusMeta,
  };
}
