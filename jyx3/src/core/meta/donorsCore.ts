/**
 * Pure headless donor model, tier classification, sanitization, merging,
 * and LeaferJS-style Markdown rendering shared by runtime UI and CI sync scripts.
 *
 * Strictly zero React, DOM, or Node-only imports so `src/core/` stays platform-agnostic.
 */

export type DonorTier = 1 | 2 | 3 | 4 | 5;
export type DonorSource = 'afdian' | 'github' | 'manual';
export type DonorPeriod = 'jyx2';

export interface DonorEntry {
  /** Stable deduplicated key, e.g. "afdian:<userId>", "github:<login>", "manual:<id>", "jyx2:<id>" */
  id: string;
  /** Sanitized plain-text display name (max 24 chars, no raw URLs/HTML/Markdown) */
  name: string;
  /** Optional safe HTTPS avatar URL (from Afdian or GitHub API only) */
  avatarUrl?: string;
  /** Optional safe HTTPS profile URL (GitHub profile URLs or vetted manual entries) */
  profileUrl?: string;
  /** Highest visual tier (1..5) achieved across all donations by this supporter */
  tier: DonorTier;
  /** Contribution platforms */
  sources: DonorSource[];
  /** ISO date (YYYY-MM-DD) of the latest donation */
  latestDate?: string;
  /** Number of donation orders/sponsorship records merged */
  count?: number;
  /** True when the donor requested anonymity */
  anonymous?: boolean;
  /** Optional historical donation era marker (e.g. "jyx2" for JYX2 development era donations) */
  period?: DonorPeriod;
}

export interface DonorsSnapshot {
  schemaVersion: 1;
  /** ISO timestamp (UTC) when donor list content last changed */
  updatedAt: string;
  donors: DonorEntry[];
}

export interface ManualDonorInput {
  id: string;
  name: string;
  tier: DonorTier;
  avatarUrl?: string;
  profileUrl?: string;
  latestDate?: string;
  sources?: DonorSource[];
  anonymous?: boolean;
  count?: number;
  period?: DonorPeriod;
}

export interface DonorsOverrides {
  /** Maps Afdian shop `plan_id` directly to Tier 1..5 */
  afdianPlanTiers?: Record<string, DonorTier>;
  /** Override display name by donor id (e.g. "afdian:<userId>" or "github:<login>") */
  renames?: Record<string, string>;
  /** Donor ids or raw Afdian order ids (`out_trade_no`) excluded from public display */
  hidden?: string[];
  /** Manually maintained donors (e.g. historical or offline supporters) */
  manual?: ManualDonorInput[];
}

export interface DonorTierMeta {
  tier: DonorTier;
  /** zh-CN i18n key for the tier heading */
  labelKey: string;
  /** Short badge text in zh-CN (localized via `t()`) */
  badgeKey: string;
  /** Reference CNY threshold matching Afdian Tier 1..5 */
  minCny: number;
  /** Reference USD threshold matching GitHub Sponsors */
  minUsd: number;
}

/** Ordered from highest prominence (Tier 5) down to Tier 1 (LeaferJS-style showcase) */
export const DONOR_TIER_META: readonly DonorTierMeta[] = [
  { tier: 5, labelKey: '特别鸣谢 · Tier 5', badgeKey: 'Tier 5 · ￥298 / $50', minCny: 298, minUsd: 50 },
  { tier: 4, labelKey: '核心支持 · Tier 4', badgeKey: 'Tier 4 · ￥98 / $18', minCny: 98, minUsd: 18 },
  { tier: 3, labelKey: '热心支持 · Tier 3', badgeKey: 'Tier 3 · ￥48 / $10', minCny: 48, minUsd: 10 },
  { tier: 2, labelKey: '清茶支持 · Tier 2', badgeKey: 'Tier 2 · ￥18 / $6', minCny: 18, minUsd: 6 },
  { tier: 1, labelKey: '心意支持 · Tier 1', badgeKey: 'Tier 1 · ￥6 / $1', minCny: 6, minUsd: 1 },
] as const;

export const ANONYMOUS_DISPLAY_NAME = '匿名支持者';

const ANONYMOUS_PATTERNS = [
  /^匿名$/i,
  /^匿名支持者?$/i,
  /^匿名捐赠者?$/i,
  /^不公开$/i,
  /^不署名$/i,
  /^anonymous$/i,
  /^anon$/i,
  /^hide$/i,
  /^private$/i,
];

/** Returns true when a donor's custom note explicitly asks to remain anonymous. */
export function isAnonymousRequest(raw: string | undefined | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return ANONYMOUS_PATTERNS.some((re) => re.test(trimmed));
}

/**
 * Sanitizes untrusted donor display names / remarks before storing or rendering in
 * Markdown / HTML / React UI: strips URLs, control chars, HTML tags, Markdown syntax,
 * collapses whitespace, and caps length to 24 visible characters.
 *
 * When `preserveMask` is true (used for vetted manual records such as masked WeChat/Alipay
 * payer names like `*快`, `**洋`, `w*i`), asterisks and harmless display characters are kept
 * while URLs, HTML tags, and injection characters remain stripped.
 */
export function sanitizeDonorName(
  raw: string | undefined | null,
  maxChars = 24,
  options?: { preserveMask?: boolean }
): string {
  if (!raw) return '';
  const stripChars = options?.preserveMask ? /[\\`_\[\]()#<>|]/g : /[\\`*_{}\[\]()#<>|]/g;
  let text = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    // Strip URLs so remarks cannot inject spam links into public donor walls
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\bwww\.\S+/gi, '')
    // Strip HTML tags and dangerous Markdown control chars
    .replace(/<[^>]*>/g, '')
    .replace(stripChars, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';
  const chars = [...text];
  if (chars.length > maxChars) {
    text = chars.slice(0, maxChars).join('').trim();
  }
  return text;
}

/** Picks a meaningful single-character initial for avatar circles, skipping mask asterisks. */
export function getDonorInitial(name: string): string {
  const chars = [...name.trim()];
  if (chars.length === 0) return '侠';
  const letterOrDigit = chars.find((ch) => /[\p{L}\p{N}]/u.test(ch));
  if (letterOrDigit) return letterOrDigit.toUpperCase();
  const visibleSymbol = chars.find((ch) => !/[\s*{}().。、'^$（）]/.test(ch));
  return visibleSymbol || '侠';
}

/** Accepts only clean HTTPS image/profile URLs; rejects javascript:, data:, http:, etc. */
export function sanitizeHttpsUrl(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!/^https:\/\/[^\s"'<>]+$/i.test(trimmed)) return undefined;
  return trimmed;
}

/** Maps cumulative or single CNY amount to Tier 1..5 (matching Afdian 6/18/48/98/298). */
export function resolveTierFromCny(amountCny: number): DonorTier {
  if (amountCny >= 298) return 5;
  if (amountCny >= 98) return 4;
  if (amountCny >= 48) return 3;
  if (amountCny >= 18) return 2;
  return 1;
}

/** Maps cumulative or single USD amount to Tier 1..5 (GitHub Sponsors 1/6/10/18/50 parity). */
export function resolveTierFromUsd(amountUsd: number): DonorTier {
  if (amountUsd >= 50) return 5;
  if (amountUsd >= 18) return 4;
  if (amountUsd >= 10) return 3;
  if (amountUsd >= 6) return 2;
  return 1;
}

export function clampTier(n: number): DonorTier {
  if (n >= 5) return 5;
  if (n === 4) return 4;
  if (n === 3) return 3;
  if (n === 2) return 2;
  return 1;
}

export interface RawDonorRecord {
  id: string;
  name?: string;
  remark?: string;
  avatarUrl?: string;
  profileUrl?: string;
  tier: DonorTier;
  source: DonorSource;
  date?: string;
  /** Optional raw order id for blocklist filtering */
  orderId?: string;
  anonymous?: boolean;
  count?: number;
  period?: DonorPeriod;
}

/** Normalizes ISO timestamps or Unix seconds into YYYY-MM-DD (UTC). */
export function normalizeIsoDate(input: string | number | undefined | null): string | undefined {
  if (input === undefined || input === null || input === '') return undefined;
  if (typeof input === 'number' && Number.isFinite(input) && input > 0) {
    const ms = input > 1e12 ? input : input * 1000;
    return new Date(ms).toISOString().slice(0, 10);
  }
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  }
  return undefined;
}

/**
 * Merges and deduplicates raw donor records from Afdian, GitHub Sponsors, and manual overrides.
 * Sorts deterministically: highest tier first, then latestDate descending, then name/id.
 */
export function mergeDonorRecords(
  records: readonly RawDonorRecord[],
  overrides: DonorsOverrides = {}
): DonorEntry[] {
  const hiddenSet = new Set((overrides.hidden ?? []).map((x) => x.trim()).filter(Boolean));
  const renames = overrides.renames ?? {};

  const byId = new Map<string, DonorEntry>();

  const ingest = (rec: RawDonorRecord) => {
    const id = rec.id.trim();
    if (!id || hiddenSet.has(id)) return;
    if (rec.orderId && hiddenSet.has(rec.orderId.trim())) return;

    const preserveMask = rec.source === 'manual';
    const wantsAnon = Boolean(rec.anonymous) || isAnonymousRequest(rec.remark);
    const preferredFromRemark = !wantsAnon ? sanitizeDonorName(rec.remark) : '';
    const fallbackName = !wantsAnon ? sanitizeDonorName(rec.name, 24, { preserveMask }) : '';
    const overrideName = sanitizeDonorName(renames[id], 24, { preserveMask: true });

    const resolvedName = overrideName
      ? overrideName
      : wantsAnon
        ? ANONYMOUS_DISPLAY_NAME
        : preferredFromRemark || fallbackName || ANONYMOUS_DISPLAY_NAME;

    const isAnonFinal = !overrideName && (wantsAnon || resolvedName === ANONYMOUS_DISPLAY_NAME);
    const avatarUrl = isAnonFinal ? undefined : sanitizeHttpsUrl(rec.avatarUrl);
    const profileUrl = isAnonFinal ? undefined : sanitizeHttpsUrl(rec.profileUrl);
    const date = normalizeIsoDate(rec.date);
    const countInc = Math.max(1, rec.count ?? 1);

    const existing = byId.get(id);
    if (!existing) {
      byId.set(id, {
        id,
        name: resolvedName,
        ...(avatarUrl ? { avatarUrl } : {}),
        ...(profileUrl ? { profileUrl } : {}),
        tier: clampTier(rec.tier),
        sources: [rec.source],
        ...(date ? { latestDate: date } : {}),
        count: countInc,
        ...(isAnonFinal ? { anonymous: true } : {}),
        ...(rec.period ? { period: rec.period } : {}),
      });
      return;
    }

    existing.tier = clampTier(Math.max(existing.tier, rec.tier));
    if (!existing.sources.includes(rec.source)) {
      existing.sources.push(rec.source);
    }
    existing.count = (existing.count ?? 1) + countInc;
    if (rec.period && !existing.period) {
      existing.period = rec.period;
    }

    if (date && (!existing.latestDate || date > existing.latestDate)) {
      existing.latestDate = date;
      // If a newer order provides an explicit non-anonymous remark or asks for anonymity, update
      if (!overrideName) {
        if (wantsAnon) {
          existing.name = ANONYMOUS_DISPLAY_NAME;
          existing.anonymous = true;
          delete existing.avatarUrl;
          delete existing.profileUrl;
        } else if (preferredFromRemark) {
          existing.name = preferredFromRemark;
          delete existing.anonymous;
        }
      }
    }

    if (!existing.anonymous) {
      if (!existing.avatarUrl && avatarUrl) existing.avatarUrl = avatarUrl;
      if (!existing.profileUrl && profileUrl) existing.profileUrl = profileUrl;
      if (existing.name === ANONYMOUS_DISPLAY_NAME && resolvedName !== ANONYMOUS_DISPLAY_NAME) {
        existing.name = resolvedName;
      }
    }
  };

  for (const rec of records) {
    ingest(rec);
  }

  for (const m of overrides.manual ?? []) {
    const manualSources: DonorSource[] = m.sources?.length ? m.sources : ['manual'];
    const manualId = m.id.startsWith('manual:') || m.id.includes(':') ? m.id : `manual:${m.id}`;
    ingest({
      id: manualId,
      name: m.name,
      tier: clampTier(m.tier),
      avatarUrl: m.avatarUrl,
      profileUrl: m.profileUrl,
      date: m.latestDate,
      source: manualSources[0],
      anonymous: m.anonymous,
      count: m.count,
      period: m.period,
    });
    const entry = byId.get(manualId);
    if (entry && manualSources.length > 1) {
      for (const s of manualSources) {
        if (!entry.sources.includes(s)) entry.sources.push(s);
      }
    }
  }

  const sourceOrder: Record<DonorSource, number> = { github: 0, afdian: 1, manual: 2 };
  const result = [...byId.values()];
  for (const item of result) {
    item.sources.sort((a, b) => sourceOrder[a] - sourceOrder[b]);
  }

  result.sort((a, b) => {
    if (b.tier !== a.tier) return b.tier - a.tier;
    const da = a.latestDate ?? '';
    const db = b.latestDate ?? '';
    if (db !== da) return db.localeCompare(da);
    const na = a.name.localeCompare(b.name, 'zh-CN');
    if (na !== 0) return na;
    return a.id.localeCompare(b.id);
  });

  return result;
}

export interface GroupedDonorTier {
  meta: DonorTierMeta;
  donors: DonorEntry[];
}

export interface PartitionedDonors {
  current: DonorEntry[];
  jyx2: DonorEntry[];
}

export function partitionDonorsByPeriod(donors: readonly DonorEntry[]): PartitionedDonors {
  const current: DonorEntry[] = [];
  const jyx2: DonorEntry[] = [];
  for (const d of donors) {
    if (d.period === 'jyx2') jyx2.push(d);
    else current.push(d);
  }
  return { current, jyx2 };
}

export function groupDonorsByTier(donors: readonly DonorEntry[]): GroupedDonorTier[] {
  return DONOR_TIER_META.map((meta) => ({
    meta,
    donors: donors.filter((d) => d.tier === meta.tier),
  })).filter((g) => g.donors.length > 0);
}

/** Deterministic equality check ignoring `updatedAt` so CI commits only on real donor changes. */
export function areDonorListsEqual(a: readonly DonorEntry[], b: readonly DonorEntry[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Escapes HTML plus Markdown/KaTeX delimiters (`*`, `_`, `~`, backtick, `$`) for safe inline HTML inside `.md`. */
function escapeMdHtml(text: string): string {
  return escapeHtml(text)
    .replace(/\*/g, '&#42;')
    .replace(/_/g, '&#95;')
    .replace(/~/g, '&#126;')
    .replace(/`/g, '&#96;')
    .replace(/\$/g, '&#36;');
}

export interface DonorMarkdownLinks {
  githubSponsorsUrl: string;
  afdianUrl: string;
  donorsDocUrl: string;
}

export type ReadmeLocale = 'en' | 'zh-CN' | 'zh-TW' | 'ja' | 'ko';

const TIER_MD_TITLES: Record<ReadmeLocale, Record<DonorTier, string>> = {
  'zh-CN': {
    5: '特别鸣谢 · Tier 5（￥298 / $50）',
    4: '核心支持 · Tier 4（￥98 / $18）',
    3: '热心支持 · Tier 3（￥48 / $10）',
    2: '清茶支持 · Tier 2（￥18 / $6）',
    1: '心意支持 · Tier 1（￥6 / $1）',
  },
  'zh-TW': {
    5: '特別鳴謝 · Tier 5（￥298 / $50）',
    4: '核心支持 · Tier 4（￥98 / $18）',
    3: '熱心支持 · Tier 3（￥48 / $10）',
    2: '清茶支持 · Tier 2（￥18 / $6）',
    1: '心意支持 · Tier 1（￥6 / $1）',
  },
  en: {
    5: 'Special Thanks · Tier 5 ($50+)',
    4: 'Core Supporters · Tier 4 ($18+)',
    3: 'Enthusiast Supporters · Tier 3 ($10+)',
    2: 'Tea Supporters · Tier 2 ($6+)',
    1: 'Kind Supporters · Tier 1 ($1+)',
  },
  ja: {
    5: '特別感謝 · Tier 5（$50+）',
    4: 'コアサポーター · Tier 4（$18+）',
    3: '熱心な支援者 · Tier 3（$10+）',
    2: 'お茶支援 · Tier 2（$6+）',
    1: '応援サポーター · Tier 1（$1+）',
  },
  ko: {
    5: '특별 감사 · Tier 5 ($50+)',
    4: '핵심 후원자 · Tier 4 ($18+)',
    3: '열정 후원자 · Tier 3 ($10+)',
    2: '따뜻한 후원 · Tier 2 ($6+)',
    1: '마음 후원 · Tier 1 ($1+)',
  },
};

function renderAvatarHtml(donor: DonorEntry, size: number): string {
  const safeName = escapeMdHtml(donor.name);
  if (donor.avatarUrl) {
    return `<img src="${escapeHtml(donor.avatarUrl)}" width="${size}" height="${size}" alt="${safeName}" style="border-radius:50%;" />`;
  }
  const initial = escapeMdHtml(getDonorInitial(donor.name));
  return `<code>${initial}</code>`;
}

function formatDonorSourceBadge(donor: DonorEntry, locale: ReadmeLocale = 'zh-CN'): string {
  if (donor.period === 'jyx2') {
    if (locale === 'zh-TW') return 'JYX2 開發期間捐款';
    if (locale === 'en') return 'JYX2 Era Donation';
    if (locale === 'ja') return 'JYX2 開発期間寄付';
    if (locale === 'ko') return 'JYX2 개발 기간 후원';
    return 'JYX2 开发期间捐款';
  }
  return donor.sources
    .map((s) =>
      s === 'github'
        ? 'GitHub'
        : s === 'afdian'
          ? locale === 'en' || locale === 'ko'
            ? 'Afdian'
            : locale === 'ja'
              ? '愛発電'
              : locale === 'zh-TW'
                ? '愛發電'
                : '爱发电'
          : 'Community'
    )
    .join(' · ');
}

function getLocalizedDonorName(donor: DonorEntry, locale: ReadmeLocale): string {
  if (!donor.anonymous) return donor.name;
  if (locale === 'zh-TW') return '匿名支持者';
  if (locale === 'en') return 'Anonymous';
  if (locale === 'ja') return '匿名サポーター';
  if (locale === 'ko') return '익명 후원자';
  return ANONYMOUS_DISPLAY_NAME;
}

function renderDonorHtmlCell(donor: DonorEntry, tier: DonorTier, locale: ReadmeLocale = 'zh-CN'): string {
  const size = tier >= 5 ? 64 : tier === 4 ? 52 : tier === 3 ? 44 : 38;
  const displayName = getLocalizedDonorName(donor, locale);
  const safeName = escapeMdHtml(displayName);
  const avatar = renderAvatarHtml({ ...donor, name: displayName }, size);
  const countSuffix = (donor.count ?? 1) > 1 ? ` ×${donor.count}` : '';
  const nameHtml = donor.profileUrl
    ? `<a href="${escapeHtml(donor.profileUrl)}"><b>${safeName}</b></a>${countSuffix}`
    : `<b>${safeName}</b>${countSuffix}`;
  const sourceBadge = formatDonorSourceBadge(donor, locale);
  const sub = donor.latestDate ? `${sourceBadge} · ${donor.latestDate}` : sourceBadge;
  return `<td align="center" valign="top" width="${tier >= 4 ? '160' : '125'}">${avatar}<br/>${nameHtml}<br/><sub>${escapeMdHtml(sub)}</sub></td>`;
}

function renderDonorTableHtml(
  donors: readonly DonorEntry[],
  tier: DonorTier,
  locale: ReadmeLocale = 'zh-CN'
): string {
  const cols = tier >= 5 ? 4 : tier === 4 ? 5 : 6;
  const rows: string[] = [];
  for (let i = 0; i < donors.length; i += cols) {
    const slice = donors.slice(i, i + cols);
    rows.push(
      `  <tr>\n${slice.map((d) => `    ${renderDonorHtmlCell(d, tier, locale)}`).join('\n')}\n  </tr>`
    );
  }
  return `<table>\n${rows.join('\n')}\n</table>`;
}

function renderCompactDonorPillsHtml(donors: readonly DonorEntry[], locale: ReadmeLocale = 'zh-CN'): string {
  const pills = donors.map((d) => {
    const label = getLocalizedDonorName(d, locale);
    const countSuffix = (d.count ?? 1) > 1 ? ` ×${d.count}` : '';
    return `<code>${escapeMdHtml(`${label}${countSuffix}`)}</code>`;
  });
  return `<p>${pills.join(' ')}</p>`;
}

const README_EMPTY_COPY: Record<
  ReadmeLocale,
  {
    empty: string;
    currentInvite: string;
    afdianLabel: string;
    afdian: string;
    gh: string;
    full: string;
    jyx2Summary: (count: number) => string;
    jyx2Note: string;
  }
> = {
  'zh-CN': {
    empty: '虚位以待 — 欢迎成为首批自愿无偿捐赠支持者，名单将通过 GitHub Actions 每 6 小时自动同步更新。',
    currentInvite: '爱发电与 GitHub Sponsors 新捐赠将通过 GitHub Actions 每 6 小时自动同步展示于此。',
    afdianLabel: '爱发电_Afdian',
    afdian: '微信 / 支付宝',
    gh: '海外支持',
    full: '查看完整捐赠者名单 (`DONORS.md`)',
    jyx2Summary: (count) => `JYX2 开发期间捐款名单（2022-03 ~ 2023-02，共 ${count} 位支持者） — 点击展开`,
    jyx2Note: '以下支持者于 JYX2 开发期间（2022-03-24 至 2023-02-02）通过微信 / 支付宝自愿捐赠（仅统计捐款者，不含支出）。',
  },
  'zh-TW': {
    empty: '虛位以待 — 歡迎成為首批自願無償贊助支持者，名單將透過 GitHub Actions 每 6 小時自動同步更新。',
    currentInvite: '愛發電與 GitHub Sponsors 新捐贈將透過 GitHub Actions 每 6 小時自動同步展示於此。',
    afdianLabel: '愛發電_Afdian',
    afdian: '微信 / 支付寶',
    gh: '海外支持',
    full: '查看完整捐贈者名單 (`DONORS.md`)',
    jyx2Summary: (count) => `JYX2 開發期間捐款名單（2022-03 ~ 2023-02，共 ${count} 位支持者） — 點擊展開`,
    jyx2Note: '以下支持者於 JYX2 開發期間（2022-03-24 至 2023-02-02）透過微信 / 支付寶自願捐贈（僅統計捐款者，不含支出）。',
  },
  en: {
    empty: 'Be among the first voluntary supporters — this donor wall is automatically synced every 6 hours via GitHub Actions from GitHub Sponsors and Afdian.',
    currentInvite: 'New GitHub Sponsors and Afdian donations are automatically synced here every 6 hours via GitHub Actions.',
    afdianLabel: 'Afdian',
    afdian: 'WeChat Pay / Alipay',
    gh: 'Support Globally',
    full: 'View full donor wall (`DONORS.md`)',
    jyx2Summary: (count) => `JYX2 Development Era Donors (2022-03 ~ 2023-02, ${count} supporters) — Click to expand`,
    jyx2Note: 'The supporters below donated voluntarily during the JYX2 development period (2022-03-24 to 2023-02-02 via WeChat Pay / Alipay; donors only).',
  },
  ja: {
    empty: '最初の任意支援者になりませんか？この支援者リストは GitHub Actions により 6 時間ごとに GitHub Sponsors と愛発電（Afdian）から自動同期されます。',
    currentInvite: 'GitHub Sponsors・愛発電（Afdian）からの新規寄付は GitHub Actions により 6 時間ごとに自動同期されます。',
    afdianLabel: '愛発電_Afdian',
    afdian: 'WeChat Pay / Alipay',
    gh: 'グローバル支援',
    full: '支援者一覧の全文を見る (`DONORS.md`)',
    jyx2Summary: (count) => `JYX2 開発期間寄付者一覧（2022-03 ~ 2023-02、合計 ${count} 名） — クリックして展開`,
    jyx2Note: '以下は JYX2 開発期間中（2022-03-24〜2023-02-02）に WeChat Pay / Alipay を通じて任意寄付いただいた支援者の皆様です。',
  },
  ko: {
    empty: '첫 번째 자발적 후원자가 되어 주세요 — 후원자 명단은 GitHub Actions를 통해 6시간마다 GitHub Sponsors와 Afdian에서 자동 동기화됩니다.',
    currentInvite: 'GitHub Sponsors 및 Afdian 신규 후원은 GitHub Actions를 통해 6시간마다 자동 동기화됩니다.',
    afdianLabel: 'Afdian',
    afdian: 'WeChat Pay / Alipay',
    gh: '글로벌 후원',
    full: '전체 후원자 명단 보기 (`DONORS.md`)',
    jyx2Summary: (count) => `JYX2 개발 기간 후원자 명단 (2022-03 ~ 2023-02, 총 ${count}명) — 클릭하여 펼치기`,
    jyx2Note: '아래 후원자분들은 JYX2 개발 기간(2022-03-24 ~ 2023-02-02)에 WeChat Pay / Alipay를 통해 자발적으로 후원해 주셨습니다.',
  },
};

/**
 * Renders the LeaferJS-style embedded donor wall snippet placed between
 * `<!-- DONORS:START -->` and `<!-- DONORS:END -->` in each root README.
 */
export function renderReadmeDonorsBlock(
  snapshot: DonorsSnapshot,
  locale: ReadmeLocale,
  links: DonorMarkdownLinks
): string {
  const copy = README_EMPTY_COPY[locale];
  const { current, jyx2 } = partitionDonorsByPeriod(snapshot.donors);
  const currentGroups = groupDonorsByTier(current);
  const jyx2Groups = groupDonorsByTier(jyx2);
  const ctaLine = `<p align="center">\n  <a href="${escapeHtml(links.githubSponsorsUrl)}"><img src="https://img.shields.io/badge/GitHub_Sponsors-${encodeURIComponent(copy.gh)}-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="GitHub Sponsors" /></a>\n  <a href="${escapeHtml(links.afdianUrl)}"><img src="https://img.shields.io/badge/${encodeURIComponent(copy.afdianLabel)}-${encodeURIComponent(copy.afdian)}-b91c1c?style=for-the-badge" alt="Afdian" /></a>\n</p>`;

  if (currentGroups.length === 0 && jyx2Groups.length === 0) {
    return [
      ctaLine,
      '',
      `<p align="center"><sub>${copy.empty} · <a href="./DONORS.md">${copy.full.replace(/`/g, '')}</a></sub></p>`,
    ].join('\n');
  }

  const parts: string[] = [ctaLine];

  if (currentGroups.length > 0) {
    parts.push(
      '',
      ...currentGroups.map((g) => {
        const title = TIER_MD_TITLES[locale][g.meta.tier];
        return `#### ${title}\n\n${renderDonorTableHtml(g.donors, g.meta.tier, locale)}`;
      })
    );
  } else {
    parts.push('', `<p align="center"><sub>${copy.currentInvite}</sub></p>`);
  }

  if (jyx2Groups.length > 0) {
    const jyx2Sections = jyx2Groups.map((g) => {
      const title = TIER_MD_TITLES[locale][g.meta.tier];
      return `#### ${title} (${g.donors.length})\n\n${renderCompactDonorPillsHtml(g.donors, locale)}`;
    });
    parts.push(
      '',
      `<details>\n<summary><b>${escapeHtml(copy.jyx2Summary(jyx2.length))}</b></summary>\n\n<p><sub>${escapeHtml(copy.jyx2Note)}</sub></p>\n\n${jyx2Sections.join('\n\n')}\n\n</details>`
    );
  }

  const updatedDate = snapshot.updatedAt.slice(0, 10);
  const footer =
    locale === 'zh-CN'
      ? `<sub>共 ${snapshot.donors.length} 位支持者${jyx2.length > 0 ? `（含 JYX2 开发期间捐款 ${jyx2.length} 位）` : ''} · 最近同步：${updatedDate} · <a href="./DONORS.md">查看完整捐赠者名单</a></sub>`
      : locale === 'zh-TW'
        ? `<sub>共 ${snapshot.donors.length} 位支持者${jyx2.length > 0 ? `（含 JYX2 開發期間捐款 ${jyx2.length} 位）` : ''} · 最近同步：${updatedDate} · <a href="./DONORS.md">查看完整捐贈者名單</a></sub>`
        : locale === 'ja'
          ? `<sub>支援者合計 ${snapshot.donors.length} 名${jyx2.length > 0 ? `（うち JYX2 開発期間寄付 ${jyx2.length} 名）` : ''} · 最終同期：${updatedDate} · <a href="./DONORS.md">支援者一覧を見る</a></sub>`
          : locale === 'ko'
            ? `<sub>총 후원자 ${snapshot.donors.length}명${jyx2.length > 0 ? ` (JYX2 개발 기간 후원 ${jyx2.length}명 포함)` : ''} · 최근 동기화: ${updatedDate} · <a href="./DONORS.md">전체 후원자 명단 보기</a></sub>`
            : `<sub>${snapshot.donors.length} supporters${jyx2.length > 0 ? ` (including ${jyx2.length} from the JYX2 development era)` : ''} · Last synced: ${updatedDate} · <a href="./DONORS.md">View full donor wall</a></sub>`;

  parts.push('', `<p align="center">${footer}</p>`);
  return parts.join('\n');
}

/**
 * Renders the standalone root `DONORS.md` page (bilingual zh-CN / en, LeaferJS-style tiered wall).
 */
export function renderDonorsMarkdown(
  snapshot: DonorsSnapshot,
  links: DonorMarkdownLinks
): string {
  const { current, jyx2 } = partitionDonorsByPeriod(snapshot.donors);
  const currentGroups = groupDonorsByTier(current);
  const jyx2Groups = groupDonorsByTier(jyx2);
  const updatedDate = snapshot.updatedAt.slice(0, 10);

  const lines: string[] = [
    '<!-- AUTO-GENERATED by `jyx3/scripts/sync-donors.ts` — do not edit manually; use `jyx3/src/core/meta/donors.overrides.json` for manual entries/overrides. -->',
    '',
    '<div align="center">',
    '',
    '# 捐赠与支持者名单 · Supporters & Donors',
    '',
    '**《群侠传，启动！》（Wuxia GO!）· 侠启STUDIO**',
    '',
    '衷心感谢每一位自愿无偿捐赠支持本项目的朋友。本项目核心功能、内置范例与编辑器永久免费，所有自愿捐赠将全部用于持续开发、测试与必要的基础设施维护。',
    '',
    '<sub>Heartfelt thanks to every voluntary supporter of Wuxia GO! and XiaStart STUDIO. All core features and the built-in editor are permanently free; voluntary donations fund development and infrastructure.</sub>',
    '',
    `<a href="${escapeHtml(links.githubSponsorsUrl)}"><img src="https://img.shields.io/badge/GitHub_Sponsors-Support_Globally-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="GitHub Sponsors" /></a>`,
    `<a href="${escapeHtml(links.afdianUrl)}"><img src="https://img.shields.io/badge/%E7%88%B1%E5%8F%91%E7%94%B5_Afdian-%E5%BE%AE%E4%BF%A1_%2F_%E6%94%AF%E4%BB%98%E5%AE%9D-b91c1c?style=for-the-badge" alt="Afdian" /></a>`,
    '',
    '</div>',
    '',
    '---',
    '',
  ];

  if (currentGroups.length === 0) {
    lines.push(
      '> **当前阶段（爱发电 / GitHub Sponsors）虚位以待 · Current Era (Afdian & GitHub Sponsors)**',
      '>',
      '> 名单由 GitHub Actions 每 **6 小时**自动从 **爱发电（Afdian）** 与 **GitHub Sponsors** 同步更新，并同步展示于应用内「版本信息 / 编辑器信息」的捐赠致谢页。',
      '>',
      '> This wall is automatically synced every **6 hours** via GitHub Actions from **Afdian** and **GitHub Sponsors**, and mirrored inside the in-app About dialogs.',
      ''
    );
  } else {
    for (const g of currentGroups) {
      const zhTitle = TIER_MD_TITLES['zh-CN'][g.meta.tier];
      const enTitle = TIER_MD_TITLES.en[g.meta.tier];
      lines.push(`## ${zhTitle} · ${enTitle}`, '', renderDonorTableHtml(g.donors, g.meta.tier, 'zh-CN'), '');
    }
  }

  if (jyx2Groups.length > 0) {
    lines.push(
      '---',
      '',
      '## JYX2 开发期间捐款名单（2022-03 ~ 2023-02） · JYX2 Development Era Donors',
      '',
      `> 以下共 **${jyx2.length}** 位支持者为项目在 **JYX2 开发期间**（2022-03-24 至 2023-02-02，微信 / 支付宝渠道）收到并登记的自愿捐赠名单（仅统计捐款者，不含支出）。微信 / 支付宝原始记录中已脱敏的署名按原样保留，备注“匿名 / 不需要公开”的支持者已做匿名处理。`,
      '>',
      `> <sub>The **${jyx2.length}** voluntary supporters below donated during the **JYX2 development period** (2022-03-24 to 2023-02-02 via WeChat Pay / Alipay; donors only). Masked payer names are preserved verbatim; donors who requested anonymity are credited anonymously.</sub>`,
      ''
    );

    for (const g of jyx2Groups) {
      const zhTitle = TIER_MD_TITLES['zh-CN'][g.meta.tier];
      const enTitle = TIER_MD_TITLES.en[g.meta.tier];
      lines.push(`### ${zhTitle} · ${enTitle} (${g.donors.length})`, '');
      if (g.meta.tier >= 4) {
        lines.push(renderDonorTableHtml(g.donors, g.meta.tier, 'zh-CN'), '');
      } else {
        lines.push(renderCompactDonorPillsHtml(g.donors, 'zh-CN'), '');
      }
    }
  }

  lines.push(
    '---',
    '',
    '### 说明 · Notes',
    '',
    '- **全档位均为纯自愿无偿捐赠**：`Tier 1 (￥6 / $1)` / `Tier 2 (￥18 / $6)` / `Tier 3 (￥48 / $10)` / `Tier 4 (￥98 / $18)` / `Tier 5 (￥298 / $50)` 权益一致，按心意与能力自由选择即可。',
    '- **历史捐赠说明**：`JYX2 开发期间捐款` 板块记录项目在 JYX2 开发期间（2022-03 ~ 2023-02）通过微信 / 支付宝收到的自愿捐赠（同渠道多次捐赠已按累计金额合并计算档位）。',
    '- **匿名与更名**：在爱发电下单备注“匿名”将自动匿名处理；如需修改已展示署名、补全历史脱敏署名或隐藏条目，可通过 GitHub Issue 或联系邮箱告知。',
    `- **自动同步状态**：当前共记录 **${snapshot.donors.length}** 位支持者${jyx2.length > 0 ? `（其中 JYX2 开发期间捐款 **${jyx2.length}** 位）` : ''}，最近同步日期 \`${updatedDate}\`（数据文件：[\`jyx3/src/core/meta/donors.data.json\`](./jyx3/src/core/meta/donors.data.json)）。`,
    ''
  );

  return lines.join('\n');
}
