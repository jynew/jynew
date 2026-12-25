import React from 'react';
import { t } from '../core/i18n';
import { forceCacheBustReload } from './resilientFetch';

export interface LazyRetryOptions {
  retries?: number;
  baseDelayMs?: number;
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

/**
 * Drop-in `React.lazy` wrapper that retries transient dynamic-chunk network errors.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  opts?: LazyRetryOptions
): React.LazyExoticComponent<T> {
  return React.lazy(() => importWithRetry(factory, opts));
}

interface ChunkErrorBoundaryProps {
  onBack?: () => void;
  children: React.ReactNode;
}

interface ChunkErrorBoundaryState {
  error: Error | null;
  retryKey: number;
}

/**
 * Catches lazy route load failures (after `importWithRetry` exhausts all attempts) and presents an
 * ink-paper recovery screen with in-place retry and cache-bypass reload buttons.
 */
export class ChunkErrorBoundary extends React.Component<
  ChunkErrorBoundaryProps,
  ChunkErrorBoundaryState
> {
  override state: ChunkErrorBoundaryState = { error: null, retryKey: 0 };

  static getDerivedStateFromError(error: Error): Partial<ChunkErrorBoundaryState> {
    return { error };
  }

  private handleRetry = () => {
    this.setState((s) => ({ error: null, retryKey: s.retryKey + 1 }));
  };

  override render() {
    if (this.state.error) {
      return (
        <div className="ink-boot ink-boot-page" role="alert">
          <div className="ink-boot-card">
            <div className="ink-boot-brand">
              <span className="ink-seal">{t('江湖')}</span>
              <div>
                <strong>{t('资源加载失败')}</strong>
                <p>{t('网络连接不稳定或静态资源已更新，请重试加载或强制刷新页面。')}</p>
              </div>
            </div>
            <div className="ink-boot-actions">
              <button type="button" className="ink-btn ink-boot-primary" onClick={this.handleRetry}>
                {t('重新连接')}
              </button>
              <button
                type="button"
                className="ink-btn"
                onClick={() => void forceCacheBustReload()}
              >
                {t('强制刷新')}
              </button>
              {this.props.onBack && (
                <button type="button" className="ink-btn" onClick={this.props.onBack}>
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
