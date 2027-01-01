import React from 'react';
import { t } from '../core/i18n';
import { forceCacheBustReload } from './resilientFetch';

export interface LazyRetryOptions {
  retries?: number;
  baseDelayMs?: number;
}

const CHUNK_ERROR_RE =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk|MIME type/i;

export function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? '');
  return CHUNK_ERROR_RE.test(msg);
}

/**
 * Executes an async dynamic import with exponential backoff retries (and online-reconnect wakeup)
 * so transient CDN / network drops never leave a lazy route permanently broken.
 */
export async function importWithRetry<T>(
  factory: () => Promise<T>,
  opts: LazyRetryOptions = {}
): Promise<T> {
  const retries = Math.max(0, Math.trunc(opts.retries ?? 3));
  const baseDelayMs = Math.max(0, opts.baseDelayMs ?? 600);
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await factory();
    } catch (err) {
      lastError = err;
      if (attempt >= retries) break;
      const delayMs = Math.min(4500, Math.round(baseDelayMs * Math.pow(2, attempt)));
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (typeof window !== 'undefined') window.removeEventListener('online', finish);
          resolve();
        };
        const timer = setTimeout(finish, delayMs);
        if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false) {
          window.addEventListener('online', finish, { once: true });
        }
      });
    }
  }
  throw lastError;
}

const lazyResetRegistry = new Set<() => void>();

/**
 * Drop-in `React.lazy` wrapper that retries transient dynamic-chunk network errors AND recreates
 * its underlying `React.lazy` instance when `ChunkErrorBoundary` triggers a retry so a rejected
 * lazy promise never deadlocks the "Reconnect" button.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  opts?: LazyRetryOptions
): React.FC<React.ComponentProps<T>> {
  let LazyComp = React.lazy(() => importWithRetry(factory, opts));
  const reset = () => {
    LazyComp = React.lazy(() => importWithRetry(factory, opts));
  };
  lazyResetRegistry.add(reset);
  const Wrapper: React.FC<React.ComponentProps<T>> = (props) => <LazyComp {...props} />;
  Wrapper.displayName = 'LazyWithRetry';
  return Wrapper;
}

export function resetLazyRetryComponents(): void {
  for (const reset of lazyResetRegistry) reset();
}

interface ChunkErrorBoundaryProps {
  onBack?: () => void;
  resetKey?: string | number;
  children: React.ReactNode;
}

interface ChunkErrorBoundaryState {
  error: Error | null;
  retryKey: number;
  prevResetKey?: string | number;
}

/**
 * Catches lazy route load failures (after `importWithRetry` exhausts all attempts) and presents an
 * ink-paper recovery screen pinned above every gameplay overlay (`z-index: 300`, `data-game-scope`)
 * with working reconnect and cache-bypass reload buttons.
 */
export class ChunkErrorBoundary extends React.Component<
  ChunkErrorBoundaryProps,
  ChunkErrorBoundaryState
> {
  override state: ChunkErrorBoundaryState = {
    error: null,
    retryKey: 0,
    prevResetKey: this.props.resetKey,
  };

  static getDerivedStateFromError(error: Error): Partial<ChunkErrorBoundaryState> {
    return { error };
  }

  static getDerivedStateFromProps(
    props: ChunkErrorBoundaryProps,
    state: ChunkErrorBoundaryState
  ): Partial<ChunkErrorBoundaryState> | null {
    if (props.resetKey !== state.prevResetKey) {
      return { error: null, prevResetKey: props.resetKey };
    }
    return null;
  }

  override componentDidCatch(error: Error): void {
    console.error('[JYX3] Route/chunk error caught by ChunkErrorBoundary:', error);
  }

  private handleRetry = () => {
    const err = this.state.error;
    // Browsers permanently cache failed ES module specifier errors in the module map;
    // when a stale hashed chunk fails after a redeploy, a cache-busted reload recovers cleanly.
    if (isChunkLoadError(err) && typeof window !== 'undefined') {
      void forceCacheBustReload();
      return;
    }
    resetLazyRetryComponents();
    this.setState((s) => ({ error: null, retryKey: s.retryKey + 1 }));
  };

  override render() {
    if (this.state.error) {
      const chunkErr = isChunkLoadError(this.state.error);
      const errDetail = this.state.error?.message?.trim();
      return (
        <div
          className="ink-boot ink-boot-page"
          role="alertdialog"
          aria-modal="true"
          data-game-scope="chunk-error"
          data-layer="300"
          data-testid="chunk-error-overlay"
        >
          <div className="ink-boot-card">
            <div className="ink-boot-brand">
              <span className="ink-seal">{t('江湖')}</span>
              <div>
                <strong>{chunkErr ? t('资源加载失败') : t('画面或程序运行异常')}</strong>
                <p>
                  {chunkErr
                    ? t('网络连接不稳定或静态资源已更新，请重试加载或强制刷新页面。')
                    : t('渲染器或当前界面遇到意外错误，请尝试重新进入或返回首页。')}
                </p>
                {!chunkErr && errDetail && (
                  <p className="mt-2 break-all rounded bg-black/5 px-2 py-1 font-mono text-[11px] opacity-80">
                    {errDetail.slice(0, 320)}
                  </p>
                )}
              </div>
            </div>
            <div className="ink-boot-actions">
              <button
                type="button"
                className="ink-btn ink-boot-primary"
                onClick={this.handleRetry}
              >
                {chunkErr ? t('重新连接') : t('重新加载')}
              </button>
              <button
                type="button"
                className="ink-btn"
                onClick={() => void forceCacheBustReload()}
              >
                {t('强制刷新')}
              </button>
              {this.props.onBack && (
                <button
                  type="button"
                  className="ink-btn"
                  onClick={() => {
                    resetLazyRetryComponents();
                    this.setState({ error: null });
                    this.props.onBack?.();
                  }}
                >
                  {t('返回广场')}
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }
    return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
  }
}
