/**
 * Automated donor wall synchronizer for Wuxia GO! (`jynew`).
 *
 * Pulls voluntary donation records from:
 *   1. Afdian (爱发电) OpenAPI: `query-order` (including shop/电铺 items) + `query-sponsor`
 *   2. GitHub Sponsors GraphQL API (`sponsorshipsAsMaintainer`, public sponsors only)
 *   3. Local manual overrides (`jyx3/src/core/meta/donors.overrides.json`)
 *
 * Writes:
 *   - `jyx3/src/core/meta/donors.data.json` (bundled into the app About dialogs)
 *   - `DONORS.md` (standalone LeaferJS-style bilingual donor wall)
 *   - `<!-- DONORS:START --> ... <!-- DONORS:END -->` blocks in all 5 root READMEs
 *
 * Usage (from `jyx3/`):
 *   pnpm run sync:donors              # Live fetch + update files
 *   pnpm run sync:donors -- --offline # Regenerate Markdown/JSON from existing data + overrides
 *   pnpm run sync:donors -- --check   # Dry-run without modifying disk
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  areDonorListsEqual,
  clampTier,
  mergeDonorRecords,
  normalizeIsoDate,
  renderDonorsMarkdown,
  renderReadmeDonorsBlock,
  resolveTierFromCny,
  resolveTierFromUsd,
  type DonorEntry,
  type DonorMarkdownLinks,
  type DonorsOverrides,
  type DonorsSnapshot,
  type DonorTier,
  type RawDonorRecord,
  type ReadmeLocale,
} from '../src/core/meta/donorsCore';

const AFDIAN_API_BASE = 'https://ifdian.net/api/open';
const GITHUB_GRAPHQL_ENDPOINT = 'https://api.github.com/graphql';
const DEFAULT_GH_SPONSORS_LOGIN = 'chenggongchina';

const LINKS: DonorMarkdownLinks = {
  githubSponsorsUrl: 'https://github.com/sponsors/chenggongchina',
  afdianUrl: 'https://ifdian.net/a/jynew',
  donorsDocUrl: 'https://github.com/jynew/jynew/blob/main/DONORS.md',
};

const README_TARGETS: ReadonlyArray<{ file: string; locale: ReadmeLocale }> = [
  { file: 'README.md', locale: 'en' },
  { file: 'README.zh-CN.md', locale: 'zh-CN' },
  { file: 'README.zh-TW.md', locale: 'zh-TW' },
  { file: 'README.ja.md', locale: 'ja' },
  { file: 'README.ko.md', locale: 'ko' },
];

const MARKER_START = '<!-- DONORS:START -->';
const MARKER_END = '<!-- DONORS:END -->';

/** Computes the documented Afdian OpenAPI MD5 request signature. */
export function signAfdianRequest(
  token: string,
  userId: string,
  paramsJson: string,
  ts: number
): string {
  const payload = `${token}params${paramsJson}ts${ts}user_id${userId}`;
  return crypto.createHash('md5').update(payload, 'utf8').digest('hex');
}

interface AfdianApiEnvelope<T> {
  ec: number;
  em?: string;
  data?: T;
}

interface AfdianOrder {
  out_trade_no: string;
  user_id: string;
  plan_id?: string;
  total_amount?: string;
  show_amount?: string;
  status?: number;
  remark?: string;
  product_type?: number;
  create_time?: number;
}

interface AfdianOrderPage {
  total_count?: number;
  total_page?: number;
  list?: AfdianOrder[];
}

interface AfdianSponsorItem {
  user?: {
    user_id?: string;
    name?: string;
    avatar?: string;
  };
  all_sum_amount?: string;
  first_pay_time?: number;
  last_pay_time?: number;
  create_time?: number;
}

interface AfdianSponsorPage {
  total_count?: number;
  total_page?: number;
  list?: AfdianSponsorItem[];
}

async function callAfdianApi<T>(
  endpoint: 'query-order' | 'query-sponsor' | 'ping',
  userId: string,
  token: string,
  params: Record<string, unknown>
): Promise<T> {
  const paramsJson = JSON.stringify(params);
  const ts = Math.floor(Date.now() / 1000);
  const sign = signAfdianRequest(token, userId, paramsJson, ts);

  const res = await fetch(`${AFDIAN_API_BASE}/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId, params: paramsJson, ts, sign }),
  });
  if (!res.ok) {
    throw new Error(`Afdian ${endpoint} HTTP ${res.status}`);
  }
  const json = (await res.json()) as AfdianApiEnvelope<T>;
  if (json.ec !== 200 || !json.data) {
    throw new Error(`Afdian ${endpoint} failed (ec=${json.ec}): ${json.em ?? 'unknown error'}`);
  }
  return json.data;
}

function parseMoney(raw: string | number | undefined): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (!raw) return 0;
  const n = Number.parseFloat(String(raw));
  return Number.isFinite(n) ? n : 0;
}

function parseAfdianOrderDate(order: AfdianOrder): string | undefined {
  if (order.create_time) return normalizeIsoDate(order.create_time);
  // Afdian out_trade_no starts with YYYYMMDDHHmmss...
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(order.out_trade_no || '');
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return undefined;
}

async function fetchAfdianDonors(
  userId: string,
  token: string,
  planTiers: Record<string, DonorTier>
): Promise<RawDonorRecord[]> {
  const orders: AfdianOrder[] = [];
  const seenTradeNos = new Set<string>();

  // 1. Paginate all succeeded orders (includes both shop/电铺 product_type=1 and plans product_type=0)
  for (let page = 1; page <= 100; page++) {
    const data = await callAfdianApi<AfdianOrderPage>('query-order', userId, token, {
      page,
      per_page: 100,
    });
    const list = data.list ?? [];
    for (const o of list) {
      if (o.status !== 2) continue;
      if (!o.out_trade_no || seenTradeNos.has(o.out_trade_no)) continue;
      seenTradeNos.add(o.out_trade_no);
      orders.push(o);
    }
    const totalPage = data.total_page ?? 1;
    if (page >= totalPage || list.length === 0) break;
  }

  // 2. Resolve display names & avatars via `query-sponsor` (both batch lookup by user_id and paginated list)
  const profileByUserId = new Map<string, { name?: string; avatar?: string; allSumCny: number; lastPayTime?: number }>();

  const uniqueUserIds = [...new Set(orders.map((o) => o.user_id).filter(Boolean))];
  for (let i = 0; i < uniqueUserIds.length; i += 50) {
    const chunk = uniqueUserIds.slice(i, i + 50);
    try {
      const data = await callAfdianApi<AfdianSponsorPage>('query-sponsor', userId, token, {
        user_id: chunk.join(','),
        per_page: 100,
      });
      for (const s of data.list ?? []) {
        const uid = s.user?.user_id;
        if (!uid) continue;
        profileByUserId.set(uid, {
          name: s.user?.name,
          avatar: s.user?.avatar,
          allSumCny: parseMoney(s.all_sum_amount),
          lastPayTime: s.last_pay_time || s.first_pay_time || s.create_time,
        });
      }
    } catch (err) {
      console.warn(`[sync-donors] Afdian query-sponsor batch lookup warning: ${(err as Error).message}`);
    }
  }

  // Also paginate `query-sponsor` to include any historical subscribers not returned by recent orders
  for (let page = 1; page <= 50; page++) {
    try {
      const data = await callAfdianApi<AfdianSponsorPage>('query-sponsor', userId, token, {
        page,
        per_page: 100,
      });
      const list = data.list ?? [];
      for (const s of list) {
        const uid = s.user?.user_id;
        if (!uid) continue;
        const prev = profileByUserId.get(uid);
        profileByUserId.set(uid, {
          name: s.user?.name || prev?.name,
          avatar: s.user?.avatar || prev?.avatar,
          allSumCny: Math.max(parseMoney(s.all_sum_amount), prev?.allSumCny ?? 0),
          lastPayTime: Math.max(s.last_pay_time || s.first_pay_time || s.create_time || 0, prev?.lastPayTime ?? 0) || undefined,
        });
      }
      const totalPage = data.total_page ?? 1;
      if (page >= totalPage || list.length === 0) break;
    } catch (err) {
      console.warn(`[sync-donors] Afdian query-sponsor page ${page} warning: ${(err as Error).message}`);
      break;
    }
  }

  // 3. Aggregate cumulative CNY per Afdian user so multiple donations upgrade tier smoothly
  const cnyTotalByUser = new Map<string, number>();
  for (const o of orders) {
    if (!o.user_id) continue;
    const amt = parseMoney(o.total_amount || o.show_amount);
    cnyTotalByUser.set(o.user_id, (cnyTotalByUser.get(o.user_id) ?? 0) + amt);
  }

  const records: RawDonorRecord[] = [];
  const coveredUsers = new Set<string>();

  for (const o of orders) {
    if (!o.user_id) continue;
    coveredUsers.add(o.user_id);
    const prof = profileByUserId.get(o.user_id);
    const planTier = o.plan_id ? planTiers[o.plan_id] : undefined;
    const sumCny = Math.max(cnyTotalByUser.get(o.user_id) ?? 0, prof?.allSumCny ?? 0);
    const amountTier = resolveTierFromCny(sumCny);
    const tier: DonorTier = clampTier(Math.max(planTier ?? 1, amountTier));
    const suffix = o.user_id.slice(-4);
    const fallbackName = prof?.name || (suffix ? `爱发电支持者 #${suffix}` : undefined);

    records.push({
      id: `afdian:${o.user_id}`,
      name: fallbackName,
      remark: o.remark,
      avatarUrl: prof?.avatar,
      tier,
      source: 'afdian',
      date: parseAfdianOrderDate(o),
      orderId: o.out_trade_no,
    });
  }

  // Include sponsor-only records (if any have paid amount > 0 and weren't already covered via orders)
  for (const [uid, prof] of profileByUserId.entries()) {
    if (coveredUsers.has(uid) || prof.allSumCny <= 0) continue;
    records.push({
      id: `afdian:${uid}`,
      name: prof.name || `爱发电支持者 #${uid.slice(-4)}`,
      avatarUrl: prof.avatar,
      tier: resolveTierFromCny(prof.allSumCny),
      source: 'afdian',
      date: normalizeIsoDate(prof.lastPayTime),
    });
  }

  return records;
}

interface GitHubSponsorNode {
  createdAt?: string;
  isActive?: boolean;
  isOneTimePayment?: boolean;
  tier?: {
    monthlyPriceInDollars?: number;
  } | null;
  sponsorEntity?: {
    login?: string;
    name?: string | null;
    avatarUrl?: string | null;
    url?: string | null;
  } | null;
}

interface GitHubSponsorsQueryResponse {
  data?: {
    user?: {
      hasSponsorsListing?: boolean;
      sponsorshipsAsMaintainer?: {
        nodes?: Array<GitHubSponsorNode | null>;
        pageInfo?: {
          hasNextPage?: boolean;
          endCursor?: string | null;
        };
      } | null;
    } | null;
  };
  errors?: Array<{ message: string }>;
}

export function parseGitHubSponsorsNodes(nodes: readonly (GitHubSponsorNode | null)[]): RawDonorRecord[] {
  const usdTotalByLogin = new Map<string, number>();
  for (const node of nodes) {
    const login = node?.sponsorEntity?.login?.trim();
    if (!login) continue;
    const price = node?.tier?.monthlyPriceInDollars ?? 0;
    usdTotalByLogin.set(login, (usdTotalByLogin.get(login) ?? 0) + Math.max(0, price));
  }

  const out: RawDonorRecord[] = [];
  for (const node of nodes) {
    const entity = node?.sponsorEntity;
    const login = entity?.login?.trim();
    if (!login) continue;
    const totalUsd = usdTotalByLogin.get(login) ?? 0;
    out.push({
      id: `github:${login.toLowerCase()}`,
      name: entity?.name?.trim() || login,
      avatarUrl: entity?.avatarUrl ?? undefined,
      profileUrl: entity?.url ?? `https://github.com/${login}`,
      tier: resolveTierFromUsd(totalUsd),
      source: 'github',
      date: normalizeIsoDate(node?.createdAt),
    });
  }
  return out;
}

async function fetchGitHubSponsors(login: string, token: string): Promise<{ ok: boolean; records: RawDonorRecord[] }> {
  const query = `
    query($login: String!, $cursor: String) {
      user(login: $login) {
        hasSponsorsListing
        sponsorshipsAsMaintainer(first: 100, after: $cursor, includePrivate: false, activeOnly: false) {
          nodes {
            createdAt
            isActive
            isOneTimePayment
            tier {
              monthlyPriceInDollars
            }
            sponsorEntity {
              ... on User { login name avatarUrl url }
              ... on Organization { login name avatarUrl url }
            }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    }
  `;

  const allNodes: GitHubSponsorNode[] = [];
  let cursor: string | null = null;

  for (let page = 1; page <= 20; page++) {
    const res = await fetch(GITHUB_GRAPHQL_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'jynew-sync-donors',
      },
      body: JSON.stringify({ query, variables: { login, cursor } }),
    });
    if (!res.ok) {
      throw new Error(`GitHub GraphQL HTTP ${res.status}`);
    }
    const body = (await res.json()) as GitHubSponsorsQueryResponse;
    if (body.errors?.length) {
      throw new Error(`GitHub GraphQL error: ${body.errors.map((e) => e.message).join('; ')}`);
    }
    const user = body.data?.user;
    if (!user?.hasSponsorsListing) {
      console.log(`[sync-donors] GitHub Sponsors listing for @${login} is not live yet; skipping.`);
      return { ok: false, records: [] };
    }
    const conn = user.sponsorshipsAsMaintainer;
    for (const n of conn?.nodes ?? []) {
      if (n) allNodes.push(n);
    }
    if (!conn?.pageInfo?.hasNextPage || !conn.pageInfo.endCursor) break;
    cursor = conn.pageInfo.endCursor;
  }

  return { ok: true, records: parseGitHubSponsorsNodes(allNodes) };
}

function existingRecordsForSource(existing: readonly DonorEntry[], source: 'afdian' | 'github'): RawDonorRecord[] {
  return existing
    .filter((d) => d.sources.includes(source))
    .map((d) => ({
      id: d.id,
      name: d.name,
      avatarUrl: d.avatarUrl,
      profileUrl: d.profileUrl,
      tier: d.tier,
      source,
      date: d.latestDate,
      anonymous: d.anonymous,
      count: d.count,
      period: d.period,
    }));
}

function replaceReadmeDonorsBlock(content: string, block: string): string {
  const startIdx = content.indexOf(MARKER_START);
  const endIdx = content.indexOf(MARKER_END);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) return content;
  const before = content.slice(0, startIdx + MARKER_START.length);
  const after = content.slice(endIdx);
  return `${before}\n${block}\n${after}`;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const offline = args.has('--offline');
  const checkOnly = args.has('--check') || args.has('--dry-run');

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const jyx3Root = path.resolve(scriptDir, '..');
  const repoRoot = path.resolve(jyx3Root, '..');
  const dataPath = path.join(jyx3Root, 'src/core/meta/donors.data.json');
  const overridesPath = path.join(jyx3Root, 'src/core/meta/donors.overrides.json');
  const donorsMdPath = path.join(repoRoot, 'DONORS.md');

  const previousSnapshot: DonorsSnapshot = fs.existsSync(dataPath)
    ? (JSON.parse(fs.readFileSync(dataPath, 'utf8')) as DonorsSnapshot)
    : { schemaVersion: 1, updatedAt: new Date().toISOString(), donors: [] };

  const overrides: DonorsOverrides = fs.existsSync(overridesPath)
    ? (JSON.parse(fs.readFileSync(overridesPath, 'utf8')) as DonorsOverrides)
    : {};

  const collected: RawDonorRecord[] = [];

  if (offline) {
    console.log('[sync-donors] Running in --offline mode (preserving existing synced records + applying overrides).');
    collected.push(
      ...existingRecordsForSource(previousSnapshot.donors, 'afdian'),
      ...existingRecordsForSource(previousSnapshot.donors, 'github')
    );
  } else {
    // 1. Afdian
    const afdianUserId = process.env.AFDIAN_USER_ID?.trim();
    const afdianToken = process.env.AFDIAN_TOKEN?.trim();
    if (afdianUserId && afdianToken) {
      try {
        const afdianRecords = await fetchAfdianDonors(
          afdianUserId,
          afdianToken,
          overrides.afdianPlanTiers ?? {}
        );
        console.log(`[sync-donors] Afdian synced ${afdianRecords.length} record(s).`);
        collected.push(...afdianRecords);
      } catch (err) {
        console.warn(`[sync-donors] Afdian fetch failed, preserving previous Afdian records: ${(err as Error).message}`);
        collected.push(...existingRecordsForSource(previousSnapshot.donors, 'afdian'));
      }
    } else {
      console.log('[sync-donors] AFDIAN_USER_ID / AFDIAN_TOKEN not set; preserving previous Afdian records.');
      collected.push(...existingRecordsForSource(previousSnapshot.donors, 'afdian'));
    }

    // 2. GitHub Sponsors
    const ghLogin = process.env.GH_SPONSORS_LOGIN?.trim() || DEFAULT_GH_SPONSORS_LOGIN;
    const ghToken = process.env.GH_SPONSORS_TOKEN?.trim() || process.env.GITHUB_TOKEN?.trim();
    if (ghToken) {
      try {
        const ghRes = await fetchGitHubSponsors(ghLogin, ghToken);
        if (ghRes.ok) {
          console.log(`[sync-donors] GitHub Sponsors (@${ghLogin}) synced ${ghRes.records.length} record(s).`);
          collected.push(...ghRes.records);
        } else {
          collected.push(...existingRecordsForSource(previousSnapshot.donors, 'github'));
        }
      } catch (err) {
        console.warn(`[sync-donors] GitHub Sponsors fetch failed, preserving previous GitHub records: ${(err as Error).message}`);
        collected.push(...existingRecordsForSource(previousSnapshot.donors, 'github'));
      }
    } else {
      console.log('[sync-donors] GH_SPONSORS_TOKEN / GITHUB_TOKEN not set; preserving previous GitHub records.');
      collected.push(...existingRecordsForSource(previousSnapshot.donors, 'github'));
    }
  }

  const mergedDonors = mergeDonorRecords(collected, overrides);
  const unchanged = areDonorListsEqual(previousSnapshot.donors, mergedDonors);
  const nextSnapshot: DonorsSnapshot = {
    schemaVersion: 1,
    updatedAt: unchanged ? previousSnapshot.updatedAt : new Date().toISOString(),
    donors: mergedDonors,
  };

  const nextDataJson = `${JSON.stringify(nextSnapshot, null, 2)}\n`;
  const nextDonorsMd = renderDonorsMarkdown(nextSnapshot, LINKS);

  const pendingWrites: Array<{ filePath: string; content: string }> = [
    { filePath: dataPath, content: nextDataJson },
    { filePath: donorsMdPath, content: nextDonorsMd },
  ];

  for (const target of README_TARGETS) {
    const readmePath = path.join(repoRoot, target.file);
    if (!fs.existsSync(readmePath)) continue;
    const current = fs.readFileSync(readmePath, 'utf8');
    if (!current.includes(MARKER_START) || !current.includes(MARKER_END)) continue;
    const eol = current.includes('\r\n') ? '\r\n' : '\n';
    const block = renderReadmeDonorsBlock(nextSnapshot, target.locale, LINKS);
    const updated = replaceReadmeDonorsBlock(current.replace(/\r\n/g, '\n'), block).replace(/\n/g, eol);
    pendingWrites.push({ filePath: readmePath, content: updated });
  }

  let changedCount = 0;
  for (const w of pendingWrites) {
    const existing = fs.existsSync(w.filePath) ? fs.readFileSync(w.filePath, 'utf8') : null;
    if (existing === w.content) continue;
    changedCount++;
    const rel = path.relative(repoRoot, w.filePath);
    if (checkOnly) {
      console.log(`[sync-donors] Would update: ${rel}`);
    } else {
      fs.writeFileSync(w.filePath, w.content, 'utf8');
      console.log(`[sync-donors] Updated: ${rel}`);
    }
  }

  console.log(
    `[sync-donors] Done. Total donors: ${mergedDonors.length} (${changedCount} file(s) ${checkOnly ? 'would change' : 'updated'}).`
  );
}

const isMainModule =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  main().catch((err) => {
    console.error('[sync-donors] Fatal error:', err);
    process.exit(1);
  });
}
