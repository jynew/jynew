/**
 * Pure fuzzy search, extension filtering, and relevance ranking for the Asset Center.
 * Zero DOM dependencies — 100% unit-testable in Vitest.
 */

export interface SearchableAssetItem {
  key: string;
  name: string;
  subtitle?: string;
  url: string;
  format?: string;
  collection: string;
  origin: 'local' | 'builtin';
  typeBucket: string;
  tags?: string[];
  vfxPrefabId?: string;
  builtinId?: string;
}

export function normalizeAssetExtension(format?: string, urlOrPath?: string): string {
  const fromFormat = (format ?? '').trim().toLowerCase().replace(/^\./, '');
  if (fromFormat && /^[a-z0-9]{1,10}$/.test(fromFormat)) {
    return fromFormat;
  }
  const cleanUrl = (urlOrPath ?? '').split(/[?#]/)[0].trim();
  const dot = cleanUrl.lastIndexOf('.');
  if (dot >= 0 && dot < cleanUrl.length - 1) {
    const ext = cleanUrl.slice(dot + 1).toLowerCase();
    if (/^[a-z0-9]{1,10}$/.test(ext)) return ext;
  }
  return fromFormat || 'unknown';
}

export function isVideoAssetExt(ext: string): boolean {
  const clean = ext.toLowerCase().replace(/^\./, '');
  return clean === 'mp4' || clean === 'webm' || clean === 'mov' || clean === 'm4v';
}

/**
 * Scores how well `token` matches `target` (0 = no match, higher = better match).
 * Supports exact match, prefix, contiguous substring, and ordered subsequence fuzzy lookup.
 */
export function scoreFuzzyToken(token: string, target: string): number {
  if (!token) return 1;
  if (!target) return 0;
  const q = token.toLowerCase();
  const t = target.toLowerCase();

  if (t === q) return 1000;
  if (t.startsWith(q)) return 750 - Math.min(200, t.length - q.length);
  const subIdx = t.indexOf(q);
  if (subIdx >= 0) {
    const boundary = subIdx === 0 || /[\s/_\-.#]/.test(t[subIdx - 1]);
    return (boundary ? 560 : 420) - Math.min(180, subIdx * 2);
  }

  // Fuzzy subsequence matching (e.g. "jf_png" or "qzx" matching "quanzhang_x")
  let qi = 0;
  let score = 0;
  let consecutive = 0;
  let firstMatch = -1;
  let lastMatch = -1;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      if (firstMatch < 0) firstMatch = i;
      const isBoundary = i === 0 || /[\s/_\-.#]/.test(t[i - 1]);
      if (lastMatch === i - 1) {
        consecutive++;
        score += 18 + consecutive * 6;
      } else {
        consecutive = 0;
        score += isBoundary ? 22 : 10;
      }
      lastMatch = i;
      qi++;
    }
  }
  if (qi < q.length) return 0;
  const spanPenalty = Math.min(120, Math.max(0, lastMatch - firstMatch - q.length));
  return Math.max(20, 140 + score - spanPenalty);
}

export interface ParsedAssetQuery {
  extTokens: string[];
  textTokens: string[];
}

/**
 * Parses a search query into optional extension filters (`.png`, `ext:glb`) and
 * fuzzy filename/metadata tokens.
 */
export function parseAssetSearchQuery(raw: string): ParsedAssetQuery {
  const parts = raw.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const extTokens: string[] = [];
  const textTokens: string[] = [];
  for (const part of parts) {
    if (part.startsWith('ext:') && part.length > 4) {
      extTokens.push(part.slice(4).replace(/^\./, ''));
    } else if (/^\.[a-z0-9]{1,8}$/.test(part)) {
      extTokens.push(part.slice(1));
    } else {
      textTokens.push(part);
    }
  }
  return { extTokens, textTokens };
}

export function matchAssetItem(
  item: SearchableAssetItem,
  parsed: ParsedAssetQuery,
  extFilter: string
): { matched: boolean; score: number; ext: string } {
  const ext = normalizeAssetExtension(item.format, item.url);
  if (extFilter && extFilter !== 'all' && ext !== extFilter.toLowerCase()) {
    return { matched: false, score: 0, ext };
  }
  for (const reqExt of parsed.extTokens) {
    if (ext !== reqExt && !ext.startsWith(reqExt)) {
      return { matched: false, score: 0, ext };
    }
  }
  if (parsed.textTokens.length === 0) {
    return { matched: true, score: 1, ext };
  }

  const fileName = (item.url.split(/[?#]/)[0].split('/').pop() ?? item.name).toLowerCase();
  const fields = [
    { text: item.name, weight: 1.5 },
    { text: fileName, weight: 1.4 },
    { text: item.subtitle ?? '', weight: 1.0 },
    { text: `.${ext}`, weight: 1.1 },
    { text: item.vfxPrefabId ?? '', weight: 1.1 },
    { text: item.builtinId ?? '', weight: 1.0 },
    { text: (item.tags ?? []).join(' '), weight: 1.0 },
    { text: item.collection, weight: 0.8 },
  ];

  let totalScore = 0;
  for (const tok of parsed.textTokens) {
    let best = 0;
    for (const f of fields) {
      if (!f.text) continue;
      const s = scoreFuzzyToken(tok, f.text) * f.weight;
      if (s > best) best = s;
    }
    if (best <= 0) {
      return { matched: false, score: 0, ext };
    }
    totalScore += best;
  }

  return { matched: true, score: totalScore, ext };
}

export function countAssetsByExtension<T extends SearchableAssetItem>(
  items: ReadonlyArray<T>
): Array<{ ext: string; count: number }> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const ext = normalizeAssetExtension(item.format, item.url);
    counts.set(ext, (counts.get(ext) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([ext, count]) => ({ ext, count }))
    .sort((a, b) => b.count - a.count || a.ext.localeCompare(b.ext));
}

export function filterAndRankAssets<T extends SearchableAssetItem>(
  items: ReadonlyArray<T>,
  opts: {
    query?: string;
    originFilter?: 'all' | 'local' | 'builtin';
    collectionFilter?: string;
    typeFilter?: string;
    extFilter?: string;
  }
): T[] {
  const parsed = parseAssetSearchQuery(opts.query ?? '');
  const extFilter = opts.extFilter ?? 'all';
  const scored: Array<{ item: T; score: number; index: number }> = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (opts.originFilter && opts.originFilter !== 'all' && item.origin !== opts.originFilter) {
      continue;
    }
    if (opts.collectionFilter && opts.collectionFilter !== 'ALL' && item.collection !== opts.collectionFilter) {
      continue;
    }
    if (opts.typeFilter && opts.typeFilter !== 'all' && item.typeBucket !== opts.typeFilter) {
      continue;
    }
    const m = matchAssetItem(item, parsed, extFilter);
    if (!m.matched) continue;
    scored.push({ item, score: m.score, index: i });
  }

  if (parsed.textTokens.length > 0) {
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
  }
  return scored.map((s) => s.item);
}
