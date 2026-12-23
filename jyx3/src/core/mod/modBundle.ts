/**
 * Self-contained single-file MOD packages.
 *
 * A plain `.jyx3mod.json` only stores data: files under the MOD's own `assets/` folder (custom
 * portraits, models, music...) are referenced by path and are NOT inside the file. Shared on its
 * own, such a file loses every custom asset. A "bundled" package carries those files inline in
 * `bundledAssets` (`assets/...` path -> base64 `data:` URL). Importers unpack them back into the
 * MOD's asset storage and drop the field, so the runtime never reads `bundledAssets` directly.
 *
 * Pure module: no DOM, no platform access.
 */
import type { ModPackage } from '../schema/modSchema';
import { normalizeModAssetPath } from '../store/modAssetPlan';

export const BUNDLED_ASSETS_FIELD = 'bundledAssets';

/** Above this total size the export UI warns that the file gets heavy to share. */
export const BUNDLE_SIZE_WARN_BYTES = 80 * 1024 * 1024;

const SCRIPT_ASSET_LITERAL_RE = /(['"`])((?:\.\/)?assets\/[^'"`\s]+?)\1/g;

/**
 * Strips JS/TS (`//`, `/*...*\/`) and Lua (`--`, `--[[...]]`) comments while keeping string
 * literals (`'...'`, `"..."`, `` `...` ``) intact so URLs like `https://` or `--` inside strings
 * are never corrupted, while commented-out examples like `` `assets/audio/*.wav` `` are ignored.
 */
export function stripSourceComments(src: string): string {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];

    // String literals: preserve verbatim (respecting backslash escapes).
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i++;
      while (i < n) {
        const c = src[i];
        out += c;
        if (c === '\\' && i + 1 < n) {
          out += src[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      continue;
    }

    // JS/TS line comment: // ...
    if (ch === '/' && next === '/') {
      out += ' ';
      i += 2;
      while (i < n && src[i] !== '\n') i++;
      continue;
    }

    // JS/TS block comment: /* ... */
    if (ch === '/' && next === '*') {
      out += ' ';
      i += 2;
      while (i < n) {
        if (src[i] === '*' && src[i + 1] === '/') {
          i += 2;
          break;
        }
        if (src[i] === '\n') out += '\n';
        i++;
      }
      continue;
    }

    // Lua comments: --[[ ... ]] (with optional '=' level) or -- ...
    if (ch === '-' && next === '-') {
      out += ' ';
      i += 2;
      if (src[i] === '[') {
        let eqCount = 0;
        let j = i + 1;
        while (j < n && src[j] === '=') {
          eqCount++;
          j++;
        }
        if (src[j] === '[') {
          const close = `]${'='.repeat(eqCount)}]`;
          i = j + 1;
          const endIdx = src.indexOf(close, i);
          if (endIdx === -1) {
            break;
          }
          for (let k = i; k < endIdx; k++) {
            if (src[k] === '\n') out += '\n';
          }
          i = endIdx + close.length;
          continue;
        }
      }
      while (i < n && src[i] !== '\n') i++;
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

/**
 * Every MOD-local `assets/...` file the package refers to: data fields, the asset registry, and
 * string literals inside TypeScript / Lua sources (paths a script passes to `sdk.audio.playClip`).
 * Fragments such as `#node=` are dropped; results are de-duplicated and sorted.
 */
export function collectModAssetPaths(mod: ModPackage): string[] {
  const found = new Set<string>();
  const add = (raw: string) => {
    const norm = normalizeModAssetPath(raw);
    if (norm) found.add(norm);
  };
  const scanSource = (src: string) => {
    const cleaned = stripSourceComments(src);
    for (const m of cleaned.matchAll(SCRIPT_ASSET_LITERAL_RE)) {
      if (m[1] === '`' && m[2].includes('${')) continue;
      add(m[2]);
    }
  };

  const walk = (node: unknown, key: string | null): void => {
    if (typeof node === 'string') {
      if (key === '__source__') scanSource(node);
      else add(node);
    } else if (Array.isArray(node)) {
      for (const item of node) walk(item, key);
    } else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (k === BUNDLED_ASSETS_FIELD) continue;
        walk(v, k);
      }
    }
  };

  const { scripts, luaScripts, ...rest } = mod as ModPackage & {
    luaScripts?: Record<string, string>;
  };
  walk(rest, null);
  for (const src of Object.values(scripts ?? {})) scanSource(src);
  for (const src of Object.values(luaScripts ?? {})) scanSource(src);
  return [...found].sort();
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_CHUNK_BYTES = 24_576; // Multiple of 3 for clean chunk boundaries

/** Base64-encodes bytes in chunks without `btoa` stack/string limits (works for large binaries). */
export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  if (typeof btoa === 'function') {
    const chunks: string[] = [];
    for (let off = 0; off < bytes.length; off += BASE64_CHUNK_BYTES) {
      const end = Math.min(off + BASE64_CHUNK_BYTES, bytes.length);
      let bin = '';
      for (let i = off; i < end; i++) bin += String.fromCharCode(bytes[i]);
      chunks.push(btoa(bin));
    }
    return chunks.join('');
  }
  const chunks: string[] = [];
  for (let off = 0; off < bytes.length; off += BASE64_CHUNK_BYTES) {
    const end = Math.min(off + BASE64_CHUNK_BYTES, bytes.length);
    const out: string[] = [];
    let i = off;
    for (; i + 2 < end; i += 3) {
      const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out.push(
        BASE64_CHARS[(n >> 18) & 63],
        BASE64_CHARS[(n >> 12) & 63],
        BASE64_CHARS[(n >> 6) & 63],
        BASE64_CHARS[n & 63]
      );
    }
    const rem = end - i;
    if (rem === 1) {
      const n = bytes[i] << 16;
      out.push(BASE64_CHARS[(n >> 18) & 63], BASE64_CHARS[(n >> 12) & 63], '==');
    } else if (rem === 2) {
      const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
      out.push(
        BASE64_CHARS[(n >> 18) & 63],
        BASE64_CHARS[(n >> 12) & 63],
        BASE64_CHARS[(n >> 6) & 63],
        '='
      );
    }
    chunks.push(out.join(''));
  }
  return chunks.join('');
}

const BASE64_LOOKUP: Record<string, number> = Object.fromEntries(
  [...BASE64_CHARS].map((c, i) => [c, i])
);

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = BASE64_LOOKUP[clean[i]] ?? 0;
    const b = BASE64_LOOKUP[clean[i + 1]] ?? 0;
    const c = BASE64_LOOKUP[clean[i + 2]];
    const d = BASE64_LOOKUP[clean[i + 3]];
    out[o++] = (a << 2) | (b >> 4);
    if (c !== undefined) out[o++] = ((b & 15) << 4) | (c >> 2);
    if (d !== undefined) out[o++] = ((c! & 3) << 6) | d;
  }
  return out.subarray(0, o);
}

export function encodeAssetDataUrl(bytes: Uint8Array, mimeType: string): string {
  return `data:${mimeType || 'application/octet-stream'};base64,${bytesToBase64(bytes)}`;
}

export function decodeAssetDataUrl(dataUrl: string): { bytes: Uint8Array; mimeType: string } | null {
  const m = /^data:([^;,]*)(;[^,]*)?,(.*)$/s.exec(dataUrl);
  if (!m || !/;base64/i.test(m[2] ?? '')) return null;
  return { bytes: base64ToBytes(m[3]), mimeType: m[1] || 'application/octet-stream' };
}

export interface UnbundledAsset {
  path: string;
  bytes: Uint8Array;
  mimeType: string;
}

/**
 * Splits a bundled package into the plain package (without `bundledAssets`) and its files.
 * Entries with an unsafe path (outside `assets/`, `..`) or a malformed data URL are skipped and
 * reported, never written.
 */
export function splitBundledAssets(mod: ModPackage): {
  mod: ModPackage;
  files: UnbundledAsset[];
  rejected: string[];
} {
  const raw = (mod as ModPackage & { bundledAssets?: Record<string, string> }).bundledAssets;
  if (!raw || typeof raw !== 'object') return { mod, files: [], rejected: [] };
  const { bundledAssets: _drop, ...plain } = mod as ModPackage & { bundledAssets?: unknown };
  const files: UnbundledAsset[] = [];
  const rejected: string[] = [];
  for (const [p, url] of Object.entries(raw)) {
    const norm = normalizeModAssetPath(p);
    const decoded = norm && typeof url === 'string' ? decodeAssetDataUrl(url) : null;
    if (!norm || !decoded) {
      rejected.push(p);
      continue;
    }
    files.push({ path: norm, bytes: decoded.bytes, mimeType: decoded.mimeType });
  }
  return { mod: plain as ModPackage, files, rejected };
}

export function hasBundledAssets(mod: unknown): boolean {
  const raw = (mod as { bundledAssets?: unknown } | null)?.bundledAssets;
  return Boolean(raw && typeof raw === 'object' && Object.keys(raw).length > 0);
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
