import {
  buildCatalogEntryFromWorkshopItem,
  getSteamProtocolWorkshopItemUrl,
  getSteamWorkshopItemUrl,
  type SteamPublishMeta,
  type SteamPublishProgress,
  type SteamPublishRequest,
  type SteamWorkshopActionResult,
  type SteamWorkshopSort,
  type SteamWorkshopStatus,
  type SteamWorkshopSyncResponse,
} from '../core/store/steamWorkshop';
import type { ModCatalogEntry } from '../core/store/modSourceSchema';
import { isTauriRuntime } from './storage';
import { t } from '../core/i18n';

const LS_CUSTOM_STEAM_WORKSHOP_DIR_KEY = 'jyx3_custom_steam_workshop_dir_v1';

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export function isSteamWorkshopRuntimeAvailable(): boolean {
  return isTauriRuntime();
}

export function getSavedCustomSteamWorkshopDir(): string | undefined {
  if (typeof window === 'undefined' || !window.localStorage) return undefined;
  try {
    const raw = window.localStorage.getItem(LS_CUSTOM_STEAM_WORKSHOP_DIR_KEY)?.trim();
    return raw || undefined;
  } catch {
    return undefined;
  }
}

export function saveCustomSteamWorkshopDir(dir?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const trimmed = dir?.trim() ?? '';
    if (!trimmed) {
      window.localStorage.removeItem(LS_CUSTOM_STEAM_WORKSHOP_DIR_KEY);
    } else {
      window.localStorage.setItem(LS_CUSTOM_STEAM_WORKSHOP_DIR_KEY, trimmed);
    }
  } catch {
    // ignore storage quota errors
  }
}

export async function getSteamWorkshopStatus(
  customWorkshopDir?: string
): Promise<SteamWorkshopStatus | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await tauriInvoke<SteamWorkshopStatus>('steam_workshop_status', {
      customWorkshopDir: customWorkshopDir ?? getSavedCustomSteamWorkshopDir() ?? null,
    });
  } catch {
    return null;
  }
}

export async function reconnectSteamWorkshop(
  customWorkshopDir?: string
): Promise<SteamWorkshopStatus | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await tauriInvoke<SteamWorkshopStatus>('steam_workshop_reconnect', {
      customWorkshopDir: customWorkshopDir ?? getSavedCustomSteamWorkshopDir() ?? null,
    });
  } catch {
    return null;
  }
}

export interface SyncSteamWorkshopParams {
  sort?: SteamWorkshopSort;
  page?: number;
  search?: string;
  includeBrowse?: boolean;
  customWorkshopDir?: string;
}

export async function syncSteamWorkshop(
  params: SyncSteamWorkshopParams = {}
): Promise<{ response: SteamWorkshopSyncResponse; entries: ModCatalogEntry[] } | null> {
  if (!isTauriRuntime()) return null;
  const response = await tauriInvoke<SteamWorkshopSyncResponse>('steam_workshop_sync', {
    options: {
      sort: params.sort ?? 'trend',
      page: params.page ?? 1,
      search: params.search?.trim() || null,
      includeBrowse: params.includeBrowse ?? true,
      customWorkshopDir: params.customWorkshopDir ?? getSavedCustomSteamWorkshopDir() ?? null,
    },
  });
  const entries = (response.items ?? []).map((item) => buildCatalogEntryFromWorkshopItem(item));
  return { response, entries };
}

export async function subscribeSteamWorkshopItem(
  publishedFileId: string
): Promise<SteamWorkshopActionResult> {
  if (!isTauriRuntime()) {
    return {
      ok: false,
      needsSteamClient: true,
      openUrl: getSteamWorkshopItemUrl(publishedFileId),
      message: t('请使用本地客户端连接 Steam 创意工坊，或在浏览器中订阅'),
    };
  }
  try {
    return await tauriInvoke<SteamWorkshopActionResult>('steam_workshop_subscribe', {
      publishedFileId,
    });
  } catch (err) {
    return {
      ok: false,
      needsSteamClient: true,
      openUrl: getSteamProtocolWorkshopItemUrl(publishedFileId),
      message: (err as Error).message || t('订阅请求失败'),
    };
  }
}

export async function unsubscribeSteamWorkshopItem(
  publishedFileId: string
): Promise<SteamWorkshopActionResult> {
  if (!isTauriRuntime()) {
    return {
      ok: false,
      needsSteamClient: true,
      openUrl: getSteamWorkshopItemUrl(publishedFileId),
      message: t('Web 模式不支持直接取消 Steam 订阅'),
    };
  }
  try {
    return await tauriInvoke<SteamWorkshopActionResult>('steam_workshop_unsubscribe', {
      publishedFileId,
    });
  } catch (err) {
    return {
      ok: false,
      needsSteamClient: true,
      openUrl: getSteamProtocolWorkshopItemUrl(publishedFileId),
      message: (err as Error).message || t('取消订阅失败'),
    };
  }
}

export async function downloadSteamWorkshopItem(
  publishedFileId: string
): Promise<SteamWorkshopActionResult> {
  if (!isTauriRuntime()) {
    return {
      ok: false,
      needsSteamClient: true,
      openUrl: getSteamWorkshopItemUrl(publishedFileId),
      message: t('Web 模式不支持直接触发 Steam 下载'),
    };
  }
  try {
    return await tauriInvoke<SteamWorkshopActionResult>('steam_workshop_download', {
      publishedFileId,
    });
  } catch (err) {
    return {
      ok: false,
      needsSteamClient: true,
      openUrl: getSteamProtocolWorkshopItemUrl(publishedFileId),
      message: (err as Error).message || t('触发下载失败'),
    };
  }
}

export async function readProjectSteamPublishMeta(
  projectPath: string
): Promise<SteamPublishMeta | null> {
  if (!isTauriRuntime() || !projectPath.trim()) return null;
  try {
    return await tauriInvoke<SteamPublishMeta | null>('steam_workshop_read_project_meta', {
      projectPath,
    });
  } catch {
    return null;
  }
}

export async function startPublishProjectToSteamWorkshop(
  request: SteamPublishRequest
): Promise<SteamPublishProgress> {
  if (!isTauriRuntime()) {
    throw new Error(t('网页版不支持直接发布到 Steam 创意工坊，请在 PC 本地客户端中操作'));
  }
  return tauriInvoke<SteamPublishProgress>('steam_workshop_start_publish', { request });
}

export async function getSteamWorkshopPublishProgress(
  jobId: string
): Promise<SteamPublishProgress | null> {
  if (!isTauriRuntime() || !jobId) return null;
  try {
    return await tauriInvoke<SteamPublishProgress | null>('steam_workshop_publish_progress', {
      jobId,
    });
  } catch {
    return null;
  }
}

export async function openSteamExternalUrl(
  url: string,
  preferOverlay = false
): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      return await tauriInvoke<boolean>('steam_open_url', {
        url,
        preferOverlay,
      });
    } catch {
      // Fallback to browser open if steam:// protocol fails
      if (url.startsWith('steam://')) {
        const match = /(\d+)$/.exec(url);
        if (match) {
          const fallback = url.includes('CommunityFilePage')
            ? getSteamWorkshopItemUrl(match[1])
            : `https://steamcommunity.com/app/${match[1]}/workshop/`;
          try {
            return await tauriInvoke<boolean>('steam_open_url', {
              url: fallback,
              preferOverlay: false,
            });
          } catch {
            // fall through
          }
        }
      }
    }
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}
