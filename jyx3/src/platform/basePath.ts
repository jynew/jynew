/**
 * Normalizes a Vite/Web deployment base path (`'/'`, `'/jynew/'`, `'jynew'` -> `'/jynew/'`).
 */
export function normalizeBasePath(raw: string | undefined | null): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || trimmed === '/' || trimmed === '.' || trimmed === './') {
    return '/';
  }
  const stripped = trimmed.replace(/^\/+/, '').replace(/\/+$/, '');
  return stripped ? `/${stripped}/` : '/';
}

/**
 * Returns the active runtime base path configured via Vite (`import.meta.env.BASE_URL`).
 */
export function getAppBasePath(): string {
  try {
    const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
    return normalizeBasePath(env?.BASE_URL);
  } catch {
    return '/';
  }
}

/**
 * Prefixes root-relative `/assets/...` or `/mods/...` URLs with the active base path
 * when deployed under a subpath (e.g. GitHub Pages `https://org.github.io/jynew/`).
 * Leaves external URLs (`http(s):`, `blob:`, `data:`, `//`), relative paths, and
 * already-prefixed paths untouched.
 */
export function withBasePath(url: string, baseOverride?: string): string {
  if (!url) return url;
  const base = normalizeBasePath(baseOverride ?? getAppBasePath());
  if (base === '/') return url;
  if (/^(https?:|blob:|data:|jyx3mod:|\/\/)/i.test(url)) return url;
  if (url.startsWith(base)) return url;
  if (url.startsWith('/')) {
    return `${base}${url.slice(1)}`;
  }
  return url;
}
