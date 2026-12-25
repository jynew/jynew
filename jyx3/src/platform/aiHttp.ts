import { invoke } from '@tauri-apps/api/core';
import { AiProviderError, type FetchLike } from '../core/ai/aiChatProvider';
import { isTauriRuntime } from './storage';

interface AiHttpResponsePayload {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  body: string;
}

let aiReqSeq = 0;

function headersToRecord(init?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!init) return out;
  if (init instanceof Headers) {
    init.forEach((v, k) => {
      out[k] = v;
    });
  } else if (Array.isArray(init)) {
    for (const [k, v] of init) out[k] = v;
  } else {
    for (const [k, v] of Object.entries(init)) {
      if (v !== undefined) out[k] = String(v);
    }
  }
  return out;
}

function makeAbortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

/**
 * Returns a `FetchLike` implementation suitable for AI API calls:
 * - In Tauri desktop/mobile runtime, routes requests through the Rust `reqwest` proxy command
 *   (`ai_http_request`) to eliminate CORS preflight issues and surface accurate network errors.
 * - In pure Web browsers, falls back to `window.fetch` and adds actionable diagnostics when
 *   browsers hide errors behind `TypeError: Failed to fetch`.
 */
export function createAiFetch(timeoutMs = 180_000): FetchLike {
  if (!isTauriRuntime()) {
    return async (input, init) => {
      try {
        return await fetch(input, init);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        const msg = (err as Error)?.message ?? String(err);
        if (/failed to fetch|networkerror|load failed/i.test(msg)) {
          throw new AiProviderError(
            `${msg}（网页端直连可能被接口 CORS 拦截或地址错误；请检查 Base URL 是否包含 /v1，或使用 PC 桌面客户端自动走本地代理）`
          );
        }
        throw err;
      }
    };
  }

  return async (input, init) => {
    if (init?.signal?.aborted) throw makeAbortError();
    const requestId = `ai_${Date.now().toString(36)}_${(aiReqSeq++).toString(36)}`;
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = headersToRecord(init?.headers);
    const body = typeof init?.body === 'string' ? init.body : undefined;

    let cancelled = false;
    const onAbort = () => {
      cancelled = true;
      void invoke('ai_http_cancel', { requestId }).catch(() => {});
    };
    init?.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const res = await invoke<AiHttpResponsePayload>('ai_http_request', {
        payload: {
          requestId,
          method,
          url: input,
          headers,
          body,
          timeoutMs,
        },
      });
      if (cancelled) throw makeAbortError();
      const responseHeaders = new Headers();
      for (const [k, v] of Object.entries(res.headers ?? {})) {
        try {
          responseHeaders.append(k, v);
        } catch {
          // ignore restricted response header names
        }
      }
      // Create a Response with the exact status and body text.
      const nullBody = res.status === 204 || res.status === 205 || res.status === 304;
      return new Response(nullBody ? null : res.body, {
        status: res.status,
        headers: responseHeaders,
      });
    } catch (err) {
      if (cancelled || String(err) === 'ABORTED' || (err as Error)?.name === 'AbortError') {
        throw makeAbortError();
      }
      throw new AiProviderError(typeof err === 'string' ? err : ((err as Error)?.message ?? String(err)));
    } finally {
      init?.signal?.removeEventListener('abort', onAbort);
    }
  };
}
