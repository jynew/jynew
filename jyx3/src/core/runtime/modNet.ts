/**
 * `sdk.net.request`: HTTP for MOD scripts, limited to the URL prefixes the MOD declares in
 * `mod.manifest.json` → `network.allow`. The sandbox shadows `fetch` / `XMLHttpRequest`, so this is
 * the only way a regular (non-engine) MOD script reaches the network.
 */

import type { ModNetRequest, ModNetResponse } from '../extensions/coreHookTypes';

export type { ModNetRequest, ModNetResponse };

const MAX_TEXT_LENGTH = 4 * 1024 * 1024;
const FORWARDED_HEADERS = new Set(['content-type', 'accept']);

function normalizePrefix(prefix: string): string | null {
  try {
    const u = new URL(String(prefix).trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname}`;
  } catch {
    return null;
  }
}

/** Whether `url` starts with one of the declared `allow` prefixes (scheme + host + path). */
export function isModNetUrlAllowed(url: string, allow: readonly string[] | undefined): boolean {
  let target: URL;
  try {
    target = new URL(String(url).trim());
  } catch {
    return false;
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return false;
  if (target.username || target.password) return false;
  const full = `${target.protocol}//${target.host.toLowerCase()}${target.pathname}`;
  for (const raw of allow ?? []) {
    const prefix = normalizePrefix(raw);
    if (!prefix) continue;
    if (full === prefix || full.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)) return true;
  }
  return false;
}

export function buildModNetUrl(url: string, query?: ModNetRequest['query']): string {
  const u = new URL(String(url).trim());
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null) continue;
    u.searchParams.set(k, String(v));
  }
  return u.toString();
}

export async function performModNetRequest(
  req: ModNetRequest,
  allow: readonly string[] | undefined,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<ModNetResponse> {
  let url: string;
  try {
    url = buildModNetUrl(req?.url, req?.query);
  } catch {
    return { ok: false, status: 0, text: '', error: 'bad-request', url: String(req?.url ?? '') };
  }
  if (!isModNetUrlAllowed(url, allow)) {
    return { ok: false, status: 0, text: '', error: 'not-allowed', url };
  }
  const method = req.method === 'POST' ? 'POST' : 'GET';
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers ?? {})) {
    if (FORWARDED_HEADERS.has(k.toLowerCase()) && typeof v === 'string') headers[k.toLowerCase()] = v;
  }
  let body: string | undefined;
  if (method === 'POST' && req.body !== undefined) {
    if (typeof req.body === 'string') {
      body = req.body;
    } else {
      body = JSON.stringify(req.body);
      headers['content-type'] ??= 'application/json';
    }
  }
  const timeoutMs = Math.min(60000, Math.max(1000, Number(req.timeoutMs) || 15000));
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller?.abort();
  }, timeoutMs);
  try {
    const resp = await fetchImpl(url, {
      method,
      headers,
      body,
      signal: controller?.signal,
      credentials: 'omit',
      redirect: 'follow',
    });
    let text = await resp.text();
    if (text.length > MAX_TEXT_LENGTH) text = text.slice(0, MAX_TEXT_LENGTH);
    return { ok: resp.ok, status: resp.status, text, url };
  } catch {
    return { ok: false, status: 0, text: '', error: timedOut ? 'timeout' : 'network', url };
  } finally {
    clearTimeout(timer);
  }
}
