import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ANONYMOUS_DISPLAY_NAME,
  areDonorListsEqual,
  DONOR_TIER_META,
  getDonorInitial,
  groupDonorsByTier,
  isAnonymousRequest,
  mergeDonorRecords,
  partitionDonorsByPeriod,
  renderDonorsMarkdown,
  renderReadmeDonorsBlock,
  resolveTierFromCny,
  resolveTierFromUsd,
  sanitizeDonorName,
  sanitizeHttpsUrl,
  type DonorsSnapshot,
} from '../meta/donorsCore';
import { DONORS_SNAPSHOT, JYX2_DONORS_LIST } from '../meta/donors';
import { parseGitHubSponsorsNodes, signAfdianRequest } from '../../../scripts/sync-donors';

describe('Donor Wall Core, Sanitization & Multi-Platform Sync', () => {
  it('computes documented Afdian OpenAPI MD5 signature format accurately', () => {
    const sign = signAfdianRequest('my_secret_token', 'u12345', '{"page":1}', 1700000000);
    expect(sign).toMatch(/^[a-f0-9]{32}$/);
    // Deterministic for identical inputs, changes on any altered field
    expect(signAfdianRequest('my_secret_token', 'u12345', '{"page":1}', 1700000000)).toBe(sign);
    expect(signAfdianRequest('other_token', 'u12345', '{"page":1}', 1700000000)).not.toBe(sign);
  });

  it('sanitizes untrusted donor remarks against XSS, Markdown injection, URLs, and overlong names', () => {
    expect(sanitizeDonorName('  令狐冲 \n')).toBe('令狐冲');
    expect(sanitizeDonorName('侠客 https://evil.example/spam 推广')).toBe('侠客 推广');
    expect(sanitizeDonorName('<script>alert(1)</script>**[bad](https://x.io)**')).toBe('alert1bad');
    expect(sanitizeDonorName('一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十')).toHaveLength(24);
    expect(sanitizeDonorName('**洋', 24, { preserveMask: true })).toBe('**洋');
    expect(sanitizeDonorName('w*i https://spam.example', 24, { preserveMask: true })).toBe('w*i');
    expect(sanitizeDonorName('<img src=x>*快', 24, { preserveMask: true })).toBe('*快');
    expect(getDonorInitial('*快')).toBe('快');
    expect(getDonorInitial('**洋')).toBe('洋');
    expect(getDonorInitial('w*i')).toBe('W');
    expect(getDonorInitial('*')).toBe('侠');
    expect(getDonorInitial('*🚀')).toBe('🚀');
    expect(sanitizeHttpsUrl('https://avatars.githubusercontent.com/u/1')).toBe(
      'https://avatars.githubusercontent.com/u/1'
    );
    expect(sanitizeHttpsUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeHttpsUrl('http://insecure.example/a.png')).toBeUndefined();
  });

  it('detects anonymous donor requests cleanly across Chinese and English variants', () => {
    expect(isAnonymousRequest('匿名')).toBe(true);
    expect(isAnonymousRequest('  不公开 ')).toBe(true);
    expect(isAnonymousRequest('Anonymous')).toBe(true);
    expect(isAnonymousRequest('小虾米')).toBe(false);
  });

  it('maps CNY and USD donation amounts to Tier 1..5 consistently', () => {
    expect(resolveTierFromCny(6)).toBe(1);
    expect(resolveTierFromCny(18)).toBe(2);
    expect(resolveTierFromCny(48)).toBe(3);
    expect(resolveTierFromCny(98)).toBe(4);
    expect(resolveTierFromCny(298)).toBe(5);
    expect(resolveTierFromCny(600)).toBe(5);

    expect(resolveTierFromUsd(1)).toBe(1);
    expect(resolveTierFromUsd(5)).toBe(1);
    expect(resolveTierFromUsd(6)).toBe(2);
    expect(resolveTierFromUsd(10)).toBe(3);
    expect(resolveTierFromUsd(18)).toBe(4);
    expect(resolveTierFromUsd(50)).toBe(5);
    expect(DONOR_TIER_META.map((m) => m.tier)).toEqual([5, 4, 3, 2, 1]);
    expect(DONOR_TIER_META.map((m) => m.minUsd)).toEqual([50, 18, 10, 6, 1]);
  });

  it('merges Afdian, GitHub Sponsors, and manual overrides with dedup, tier upgrades, renames, and blocklist', () => {
    const ghRecords = parseGitHubSponsorsNodes([
      {
        createdAt: '2026-12-20T10:00:00Z',
        isActive: true,
        isOneTimePayment: false,
        tier: { monthlyPriceInDollars: 20 },
        sponsorEntity: {
          login: 'HeroDev',
          name: 'Hero Dev',
          avatarUrl: 'https://avatars.githubusercontent.com/u/42',
          url: 'https://github.com/HeroDev',
        },
      },
      {
        createdAt: '2026-12-21T10:00:00Z',
        isActive: true,
        isOneTimePayment: true,
        tier: { monthlyPriceInDollars: 30 },
        sponsorEntity: {
          login: 'HeroDev',
          name: 'Hero Dev',
          avatarUrl: 'https://avatars.githubusercontent.com/u/42',
          url: 'https://github.com/HeroDev',
        },
      },
    ]);

    const merged = mergeDonorRecords(
      [
        ...ghRecords,
        {
          id: 'afdian:u1',
          name: '原昵称',
          remark: '风清扬',
          avatarUrl: 'https://pic1.afdiancdn.com/avatar1.png',
          tier: 2,
          source: 'afdian',
          date: '2026-12-19',
          orderId: 'trade_1',
        },
        {
          id: 'afdian:u1',
          name: '原昵称',
          tier: 4,
          source: 'afdian',
          date: '2026-12-21',
          orderId: 'trade_2',
        },
        {
          id: 'afdian:anon1',
          name: '真实昵称不应暴露',
          remark: '匿名',
          avatarUrl: 'https://pic1.afdiancdn.com/anon.png',
          tier: 3,
          source: 'afdian',
          date: '2026-12-20',
        },
        {
          id: 'afdian:spammer',
          name: '广告号',
          tier: 5,
          source: 'afdian',
          date: '2026-12-21',
        },
      ],
      {
        hidden: ['afdian:spammer'],
        renames: { 'afdian:u1': '独孤求败' },
        manual: [{ id: 'steam-1', name: '热心老玩家', tier: 1, latestDate: '2026-12-18' }],
      }
    );

    expect(merged.map((d) => d.id)).toEqual([
      'github:herodev',
      'afdian:u1',
      'afdian:anon1',
      'manual:steam-1',
    ]);
    // GitHub user summed 20 + 30 = $50 -> Tier 5
    expect(merged[0].tier).toBe(5);
    expect(merged[0].count).toBe(2);
    // Afdian u1 upgraded from Tier 2 -> Tier 4 and renamed via overrides
    expect(merged[1].tier).toBe(4);
    expect(merged[1].name).toBe('独孤求败');
    // Anonymous donor hides real nickname and avatar
    expect(merged[2].name).toBe(ANONYMOUS_DISPLAY_NAME);
    expect(merged[2].anonymous).toBe(true);
    expect(merged[2].avatarUrl).toBeUndefined();

    const groups = groupDonorsByTier(merged);
    expect(groups.map((g) => g.meta.tier)).toEqual([5, 4, 3, 1]);
    expect(areDonorListsEqual(merged, [...merged])).toBe(true);
  });

  it('renders LeaferJS-style Markdown donor wall and README blocks safely across locales', () => {
    const links = {
      githubSponsorsUrl: 'https://github.com/sponsors/chenggongchina',
      afdianUrl: 'https://ifdian.net/a/jynew',
      donorsDocUrl: 'https://github.com/jynew/jynew/blob/main/DONORS.md',
    };
    const snapshot: DonorsSnapshot = {
      schemaVersion: 1,
      updatedAt: '2026-12-21T12:00:00.000Z',
      donors: [
        {
          id: 'github:alice',
          name: 'Alice',
          avatarUrl: 'https://avatars.githubusercontent.com/u/1',
          profileUrl: 'https://github.com/alice',
          tier: 5,
          sources: ['github'],
          latestDate: '2026-12-21',
        },
        {
          id: 'jyx2:wx-001',
          name: 'w*i',
          tier: 5,
          sources: ['manual'],
          latestDate: '2022-10-31',
          period: 'jyx2',
        },
        {
          id: 'jyx2:wx-002',
          name: '*$',
          tier: 1,
          sources: ['manual'],
          latestDate: '2022-05-11',
          period: 'jyx2',
        },
      ],
    };

    const partitioned = partitionDonorsByPeriod(snapshot.donors);
    expect(partitioned.current.map((d) => d.id)).toEqual(['github:alice']);
    expect(partitioned.jyx2.map((d) => d.id)).toEqual(['jyx2:wx-001', 'jyx2:wx-002']);

    const fullMd = renderDonorsMarkdown(snapshot, links);
    expect(fullMd).toContain('特别鸣谢 · Tier 5');
    expect(fullMd).toContain('https://ifdian.net/a/jynew');
    expect(fullMd).toContain('https://github.com/sponsors/chenggongchina');
    expect(fullMd).toContain('Alice');
    expect(fullMd).toContain('JYX2 开发期间捐款名单');
    expect(fullMd).toContain('w&#42;i');
    expect(fullMd).toContain('&#42;&#36;');

    for (const locale of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko'] as const) {
      const block = renderReadmeDonorsBlock(snapshot, locale, links);
      expect(block).toContain('Alice');
      expect(block).toContain('DONORS.md');
      expect(block).toContain('JYX2');
      expect(block).toContain('w&#42;i');
      // Avoid duplicated platform labels on for-the-badge CTAs
      expect(block).not.toContain('GitHub_Sponsors-GitHub%20Sponsors');
      expect(block).not.toContain('Afdian-Afdian');
      // Must obey README wording invariants (no JYX3, no calling project MIT/open-source)
      expect(block).not.toMatch(/JYX3|开源武侠|jynew开源|open-source wuxia/i);
    }
  });

  it('validates committed donors.data.json and donors.overrides.json integrity', () => {
    expect(DONORS_SNAPSHOT.schemaVersion).toBe(1);
    expect(Array.isArray(DONORS_SNAPSHOT.donors)).toBe(true);
    expect(JYX2_DONORS_LIST.length).toBeGreaterThanOrEqual(300);
    for (const d of DONORS_SNAPSHOT.donors) {
      expect(d.id.length).toBeGreaterThan(0);
      expect(d.name.length).toBeGreaterThan(0);
      expect([1, 2, 3, 4, 5]).toContain(d.tier);
    }
    for (const d of JYX2_DONORS_LIST) {
      expect(d.period).toBe('jyx2');
    }

    const overridesPath = path.resolve(process.cwd(), 'src/core/meta/donors.overrides.json');
    expect(fs.existsSync(overridesPath)).toBe(true);
    const overrides = JSON.parse(fs.readFileSync(overridesPath, 'utf8')) as {
      afdianPlanTiers?: Record<string, number>;
    };
    expect(Object.keys(overrides.afdianPlanTiers ?? {})).toHaveLength(5);
  });
});
