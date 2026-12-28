import {
  OFFLINE_COPY_CACHE,
  coreOfflineManifestUrl,
  deleteOfflineCopy,
  installOfflineCopy,
  readOfflineCopies,
  offlineManifestUrlForPackage,
  type InstallOfflineCopyOptions,
  type OfflineCopyResult,
  type OfflineCopySummary,
} from '../core/store/offlineCopy';
import { getLocale } from '../core/i18n';
import { getAppBasePath, withBasePath } from './basePath';
import type { ModLoadMode } from './modLoadMode';
import { isTauriRuntime } from './storage';

function isTouchMobileClient(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(
    navigator.userAgent || ''
  );
}

/**
 * Skips non-active language bundles (all clients) and heavy desktop-only editor chunks
 * (Monaco / AG Grid / STUDIO showcase shots) on mobile touch clients so offline downloads stay lean.
 */
export function shouldSkipOfflineAssetForDevice(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, '/');
  const localeMatch = /^assets\/(en|ja|ko|zh-TW)-[A-Za-z0-9_-]+\.js$/i.exec(norm);
  if (localeMatch && localeMatch[1].toLowerCase() !== getLocale().toLowerCase()) {
    return true;
  }
  if (isTouchMobileClient()) {
    if (
      /^assets\/(?:EditorShell|Monaco|ag-grid|DataConfigHubPanel|SceneEditorPanel|EventGraphEditor|StudioShowcaseModal|HandbookModal)[.-]/i.test(
        norm
      ) ||
      /^assets\/studio-shots\//i.test(norm)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Browser side of the web offline copies (see `core/store/offlineCopy.ts`): registers the
 * service worker that serves them and tells it whether to (only in full load mode).
 * Never used inside the Tauri shell, where every file already ships with the app.
 */

const SW_FILE = 'jyx3-sw.js';
const CONFIG_PATH = '__jyx3__/asset-cache-config';

export function canUseWebOfflineCopies(): boolean {
  return (
    !isTauriRuntime() &&
    typeof window !== 'undefined' &&
    typeof caches !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    window.isSecureContext !== false
  );
}

function siteBaseUrl(): string {
  return new URL(getAppBasePath(), window.location.href).href;
}

export function builtinOfflineManifestUrl(packageUrl: string): string | null {
  return offlineManifestUrlForPackage(new URL(withBasePath(packageUrl), window.location.href).href);
}

export function sharedOfflineManifestUrl(): string {
  return coreOfflineManifestUrl(siteBaseUrl());
}

let registering: Promise<void> | null = null;

/** Registers the worker and waits until it controls this page, so new requests go through it. */
function ensureWorker(): Promise<void> {
  registering ??= (async () => {
    const scope = siteBaseUrl();
    await navigator.serviceWorker.register(new URL(SW_FILE, scope).href, { scope });
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      navigator.serviceWorker.addEventListener('controllerchange', done, { once: true });
      setTimeout(done, 3000);
    });
  })().catch((err) => {
    registering = null;
    throw err;
  });
  return registering;
}

async function writeServing(serve: boolean): Promise<void> {
  const cache = await caches.open(OFFLINE_COPY_CACHE);
  await cache.put(
    new URL(CONFIG_PATH, siteBaseUrl()).href,
    new Response(JSON.stringify({ serve }), { headers: { 'content-type': 'application/json' } })
  );
  const message = { type: 'jyx3-asset-cache-config', serve };
  navigator.serviceWorker.controller?.postMessage(message);
  const reg = await navigator.serviceWorker.getRegistration(siteBaseUrl());
  reg?.active?.postMessage(message);
}

/**
 * Keeps the worker in step with the load mode: in full mode it serves the copies; in stream mode
 * it passes every request to the network. Registers it only once full mode is chosen.
 */
export async function syncWebOfflineServing(mode: ModLoadMode): Promise<void> {
  if (!canUseWebOfflineCopies()) return;
  try {
    if (mode === 'full') {
      await ensureWorker();
      await writeServing(true);
    } else if (await caches.has(OFFLINE_COPY_CACHE)) {
      await writeServing(false);
    }
  } catch (err) {
    console.warn('[JYX3] offline copy worker unavailable', err);
  }
}

export async function installWebOfflineCopy(
  opts: Omit<InstallOfflineCopyOptions, 'deps'>
): Promise<OfflineCopyResult> {
  try {
    await ensureWorker();
    await writeServing(true);
    // Ask browser to retain offline caches across low-storage sweeps on iOS/Android.
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage.persist().catch(() => {});
    }
  } catch (err) {
    // Without the worker nothing could serve the copy, so downloading it would be wasted.
    console.warn('[JYX3] offline copy worker unavailable', err);
    return { status: 'unsupported', error: err instanceof Error ? err.message : String(err) };
  }
  return installOfflineCopy({
    ...opts,
    skipFile: opts.skipFile ?? shouldSkipOfflineAssetForDevice,
    deps: { caches, fetch: window.fetch.bind(window) },
  });
}

export async function listWebOfflineCopies(): Promise<{ copies: OfflineCopySummary[]; storedBytes: number }> {
  if (!canUseWebOfflineCopies()) return { copies: [], storedBytes: 0 };
  try {
    return await readOfflineCopies({ caches });
  } catch {
    return { copies: [], storedBytes: 0 };
  }
}

export async function deleteWebOfflineCopy(manifestUrl: string): Promise<void> {
  if (!canUseWebOfflineCopies()) return;
  await deleteOfflineCopy({ caches }, manifestUrl);
}
