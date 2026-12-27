/**
 * Resilient network fetch utility for flaky / high-latency static hosts (e.g. GitHub Pages CDN).
 *
 * Adds:
 * - Per-attempt abortable timeout (prevents hung TCP sockets from stalling forever)
 * - Exponential backoff retry on network failures, timeouts, and transient HTTP statuses (408/425/429/5xx)
 * - Optional cache-busting query param (`_jyx3_r`) on retry attempts so stale/corrupted 304 or edge
 *   responses never lock the browser into repeating a broken cached transfer
 * - Automatic wait for browser `online` event when offline during a retry window
 */

export interface ResilientFetchOptions {
  /** Number of retry attempts after the initial request (default 3). */
  retries?: number;
  /** Per-attempt timeout in milliseconds; 0 disables timeout (default 25000). */
  timeoutMs?: number;
  /** Base backoff delay in ms before the first retry (default 500). */
  baseDelayMs?: number;
  /** Maximum backoff delay in ms (default 5000). */
  maxDelayMs?: number;
  /** Append a cache-busting query param on retries for http(s)/relative URLs (default true). */
  bustCacheOnRetry?: boolean;
  /** Custom HTTP status codes considered transient (default 408, 425, 429, 500, 502, 503, 504). */
  retryOnStatuses?: readonly number[];
  /** Custom fetch implementation (useful for tests or platform shims). */
  fetchImpl?: typeof fetch;
  /** Called before sleeping for a retry attempt. */
  onRetry?: (info: { attempt: number; maxRetries: number; delayMs: number; reason: string }) => void;
}

const DEFAULT_RETRY_STATUSES: readonly number[] = [408, 425, 429, 500, 502, 503, 504];

export function isRetryableHttpStatus(
  status: number,
  retryOnStatuses: readonly number[] = DEFAULT_RETRY_STATUSES
): boolean {
  return retryOnStatuses.includes(status);
}

/**
 * Adds or updates a retry cache-busting parameter for HTTP/HTTPS/relative URLs.
 * Leaves `blob:`, `data:`, `jyx3mod:`, `pack:`, and other non-HTTP schemes untouched.
 */
export function withRetryQueryParam(url: string, attempt: number, stamp?: number): string {
  if (!url || attempt <= 0) return url;
  if (/^(blob:|data:|jyx3mod:|pack:|asset:|tauri:|file:)/i.test(url)) return url;
  try {
    const base =
      typeof window !== 'undefined' && window.location?.href
        ? window.location.href
        : 'https://jyx3.local/';
    const isAbsolute = /^https?:\/\//i.test(url);
    const parsed = new URL(url, base);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return url;
    parsed.searchParams.set('_jyx3_r', String(attempt));
    if (stamp !== undefined) parsed.searchParams.set('_jyx3_t', String(stamp));
    return isAbsolute ? parsed.href : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return url;
  }
}

function isAbortFromCaller(signal: AbortSignal | null | undefined, err: unknown): boolean {
  if (signal?.aborted) return true;
  if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') {
    return Boolean(signal?.aborted);
  }
  return false;
}

function errorSummary(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  return String(err);
}

function waitForBackoff(delayMs: number, signal?: AbortSignal | null): Promise<void> {
  if (delayMs <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    let settled = false;
    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onOnline);
      }
      signal?.removeEventListener('abort', onAbort);
      cb();
    };
    const onOnline = () => finish(resolve);
    const onAbort = () =>
      finish(() => reject(signal?.reason ?? new DOMException('Aborted', 'AbortError')));
    const timer = setTimeout(() => finish(resolve), delayMs);
    if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false) {
      window.addEventListener('online', onOnline, { once: true });
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const LOCAL_PROTOCOL_RE = /^(blob:|data:|jyx3mod:|pack:|asset:|tauri:|file:)/i;

function rawUrlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * Fetches a URL or Request with per-attempt timeout, exponential backoff, and retry cache-busting.
 * Non-transient HTTP error responses (e.g. 404) are returned immediately without retrying.
 * Local in-memory/disk schemes (`jyx3mod:`, `blob:`, `data:`, `asset:`, `tauri:`, `file:`) pass
 * straight through without network timeouts or cache-busting query params.
 */
export async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  opts: ResilientFetchOptions = {}
): Promise<Response> {
  const doFetch = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  if (LOCAL_PROTOCOL_RE.test(rawUrlOf(input))) {
    return init !== undefined ? doFetch(input, init) : doFetch(input);
  }
  const retries = Math.max(0, Math.trunc(opts.retries ?? 3));
  const timeoutMs = Math.max(0, opts.timeoutMs ?? 25_000);
  const baseDelayMs = Math.max(0, opts.baseDelayMs ?? 500);
  const maxDelayMs = Math.max(baseDelayMs, opts.maxDelayMs ?? 5_000);
  const bustCacheOnRetry = opts.bustCacheOnRetry !== false;
  const retryOnStatuses = opts.retryOnStatuses ?? DEFAULT_RETRY_STATUSES;
  const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);

  let lastError: unknown;
  let lastResponse: Response | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (callerSignal?.aborted) {
      throw callerSignal.reason ?? new DOMException('Aborted', 'AbortError');
    }

    let attemptInput: RequestInfo | URL = input;
    const attemptInit: RequestInit = init ? { ...init } : {};
    if (attempt > 0 && bustCacheOnRetry) {
      if (typeof input === 'string') {
        attemptInput = withRetryQueryParam(input, attempt);
      } else if (input instanceof URL) {
        attemptInput = withRetryQueryParam(input.href, attempt);
      }
      if (!attemptInit.cache) {
        attemptInit.cache = 'reload';
      }
    }

    const controller = timeoutMs > 0 && typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    const onCallerAbort = () => controller?.abort(callerSignal?.reason);

    if (controller) {
      if (callerSignal) {
        if (callerSignal.aborted) controller.abort(callerSignal.reason);
        else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
      }
      timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      attemptInit.signal = controller.signal;
    }

    try {
      const res = await doFetch(attemptInput, attemptInit);
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      callerSignal?.removeEventListener('abort', onCallerAbort);

      if (res.ok || !isRetryableHttpStatus(res.status, retryOnStatuses) || attempt >= retries) {
        return res;
      }
      lastResponse = res;
      const delayMs = Math.min(maxDelayMs, Math.round(baseDelayMs * Math.pow(2, attempt)));
      opts.onRetry?.({
        attempt: attempt + 1,
        maxRetries: retries,
        delayMs,
        reason: `HTTP ${res.status}`,
      });
      await waitForBackoff(delayMs, callerSignal);
    } catch (err) {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      callerSignal?.removeEventListener('abort', onCallerAbort);

      if (isAbortFromCaller(callerSignal, err) && !timedOut) {
        throw err;
      }
      lastError = timedOut ? new Error(`Request timed out after ${timeoutMs}ms`) : err;
      if (attempt >= retries) {
        if (lastResponse) return lastResponse;
        throw lastError;
      }
      const delayMs = Math.min(maxDelayMs, Math.round(baseDelayMs * Math.pow(2, attempt)));
      opts.onRetry?.({
        attempt: attempt + 1,
        maxRetries: retries,
        delayMs,
        reason: errorSummary(lastError),
      });
      await waitForBackoff(delayMs, callerSignal);
    }
  }

  if (lastResponse) return lastResponse;
  throw lastError ?? new Error('Fetch failed after retries');
}

/**
 * Forces a clean cache-bypassing reload so browsers stuck on stale `304 Not Modified` HTML
 * or outdated chunk hashes fetch a fresh `index.html` from the origin.
 */
export async function forceCacheBustReload(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator) {
      const regs = await Promise.race([
        navigator.serviceWorker.getRegistrations(),
        new Promise<readonly ServiceWorkerRegistration[]>((resolve) => setTimeout(() => resolve([]), 1000)),
      ]);
      if (regs.length > 0) {
        await Promise.race([
          Promise.allSettled(regs.map((r) => r.update())),
          new Promise<void>((resolve) => setTimeout(resolve, 1500)),
        ]);
      }
    }
  } catch {
    // Ignore SW update failures
  }
  try {
    const next = new URL(window.location.href);
    next.searchParams.set('__jyx3_reload', String(Date.now()));
    window.location.replace(next.href);
  } catch {
    window.location.reload();
  }
}

let preloadRecoveryInstalled = false;

/**
 * Listens for Vite's `vite:preloadError` (thrown when a lazy CSS/JS chunk fails to load after a
 * redeploy or flaky CDN transfer) and performs a throttled cache-bypassing recovery reload once.
 */
export function installVitePreloadErrorRecovery(): void {
  if (preloadRecoveryInstalled || typeof window === 'undefined') return;
  preloadRecoveryInstalled = true;
  const RELOAD_STAMP_KEY = 'jyx3.preloadReloadAt.v1';

  window.addEventListener('vite:preloadError', (event) => {
    try {
      const now = Date.now();
      const prev = Number(window.sessionStorage.getItem(RELOAD_STAMP_KEY) || '0');
      // Avoid infinite reload loops: allow at most one automatic reload per 30 seconds.
      if (Number.isFinite(prev) && now - prev < 30_000) return;
      window.sessionStorage.setItem(RELOAD_STAMP_KEY, String(now));
      event.preventDefault();
      void forceCacheBustReload();
    } catch {
      // Fall back to default Vite error handling if sessionStorage is unavailable.
    }
  });
}
