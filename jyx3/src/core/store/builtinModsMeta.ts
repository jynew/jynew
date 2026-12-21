import { t } from '../i18n';
import type { ModCategory } from './modSourceSchema';

export const ALL_BUILTIN_MOD_KEYS = ['sample', 'roguelike', 'jyx2', 'autochess'] as const;
export type BuiltinModKey = (typeof ALL_BUILTIN_MOD_KEYS)[number];

export const DEFAULT_BUILD_MOD_KEYS: readonly BuiltinModKey[] = ['sample', 'autochess'];
export const STEAM_BUILD_MOD_KEYS: readonly BuiltinModKey[] = ['sample', 'roguelike', 'autochess'];

export interface BuiltinModDescriptor {
  key: BuiltinModKey;
  id: string;
  slug: string;
  aliases: string[];
  name: string;
  subtitle: string;
  description: string;
  author: string;
  version: string;
  category: ModCategory;
  tags: string[];
  jsonFile?: string;
  coverUrl?: string;
  logoUrl?: string;
  featured: boolean;
}

export const BUILTIN_MOD_DESCRIPTORS: Record<BuiltinModKey, BuiltinModDescriptor> = {
  sample: {
    key: 'sample',
    id: 'jyx2-sample-ducheng',
    slug: 'sample',
    aliases: ['sample', 'ducheng', 'jyx2-sample-ducheng', '渡城残魂传'],
    name: '渡城残魂传',
    subtitle: '官方剧情样例 · 莫穿林七日破案主线',
    description:
      '《群侠传，启动！》官方原版样例 MOD，扮演灵魂附身于小乞丐的莫桥山庄掌门“莫穿林”，在七日之内多线探索、结交队友、习得十余种武学并揭开死亡真相。',
    author: 'qige2016 / jynew 社区',
    version: '1.0.0',
    category: 'wuxia',
    tags: ['官方默认', '剧情推理', '多结局', '经典样例'],
    jsonFile: 'sample.json',
    coverUrl: '/assets/jyx2/ui/sample-banner.png',
    featured: true,
  },
  roguelike: {
    key: 'roguelike',
    id: 'xiastart-roguelike',
    slug: 'roguelike',
    aliases: ['roguelike', 'rougelike', 'xiastart_roguelike', 'xiastart-roguelike', '肉鸽'],
    name: '无限肉鸽武侠 DEMO',
    subtitle: '无名谷爬塔挑战 · 秘境气运阁扩展样例',
    description:
      '原版 Roguelike 武侠模组：困于无名山谷，向南贤开启逐层战斗挑战，击败随机强敌后在北丑处抽取神兵、秘笈与江湖队友；内置「秘境气运阁」自定义 UI 面板、6 大肉鸽秘宝与核心扩展脚本样例。',
    author: '知大虾',
    version: '1.0.0',
    category: 'roguelike',
    tags: ['Roguelike', '爬塔挑战', '自动战斗', 'Build构筑'],
    jsonFile: 'roguelike.json',
    coverUrl: '/assets/jyx2/ui/roguelike-banner.png',
    featured: true,
  },
  autochess: {
    key: 'autochess',
    id: 'jianghu-auto-chess',
    slug: 'autochess',
    aliases: ['auto-chess', '江湖棋局', '联机自走棋'],
    name: '江湖棋局·联机自走棋',
    subtitle: '2–8 人联机 · 自选侠客，招募升星',
    description:
      '开局从四名随机侠客中选一名，侠客和武学均从 1 级起步。每轮所有玩家看到相同的侠客、神兵和秘籍，各自购买。重复招募可升星，攒银两吃利息，升级商店能让更多侠客上阵。2–8 人自动交锋，最多 10 轮，由亚服结算排名。断线可重连，网页与 Steam 大厅独立。',
    author: 'JYX3 Creator',
    version: '3.0.0',
    category: 'sandbox',
    tags: ['自走棋', '联机', '局内成长', '战棋'],
    jsonFile: 'autochess.json',
    coverUrl: '/assets/mods/autochess-banner.webp',
    featured: true,
  },
  jyx2: {
    key: 'jyx2',
    id: 'jyx2-remake',
    slug: 'jyx2',
    aliases: ['jyx2', 'jyx2-remake', '金庸群侠传3d', '金庸群侠传', '金庸群侠传3d复刻版'],
    name: '金庸群侠传3D复刻版',
    subtitle: '原作：河洛工作室 · 85实景 · 320人物 · 14天书经典复刻',
    description:
      '原作：河洛工作室《金庸群侠传》。1:1 完整复刻全部 85 个实景地图、320 位江湖侠客、98 门武功、203 种道具秘籍、1,020+ 段原版剧情脚本与经典 14 本天书主线。',
    author: '原作者：河洛工作室 · jynew 开源社区',
    version: '1.0.0',
    category: 'classic',
    tags: ['3D复刻版', '河洛工作室', '开放江湖', '14天书'],
    jsonFile: 'jyx2.json',
    coverUrl: '/assets/jyx2/ui/jyx2-banner.png',
    featured: true,
  },
};

const ALIAS_MAP = new Map<string, BuiltinModKey>();
for (const desc of Object.values(BUILTIN_MOD_DESCRIPTORS)) {
  ALIAS_MAP.set(desc.key, desc.key);
  ALIAS_MAP.set(desc.id.toLowerCase(), desc.key);
  ALIAS_MAP.set(desc.slug.toLowerCase(), desc.key);
  for (const a of desc.aliases) {
    ALIAS_MAP.set(a.toLowerCase(), desc.key);
  }
}

/**
 * Parses CLI / env MOD selector like `"sample,roguelike,jyx2,autochess"` or `"all"`.
 */
export function parseSelectedModKeys(
  raw: string | undefined,
  fallback: readonly BuiltinModKey[] = DEFAULT_BUILD_MOD_KEYS
): BuiltinModKey[] {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return [...fallback];
  }
  if (trimmed.toLowerCase() === 'all') {
    return [...ALL_BUILTIN_MOD_KEYS];
  }
  const tokens = trimmed
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) {
    return [...fallback];
  }

  const out: BuiltinModKey[] = [];
  const seen = new Set<BuiltinModKey>();
  for (const tok of tokens) {
    const resolved = ALIAS_MAP.get(tok.toLowerCase());
    if (!resolved) {
      throw new Error(
        t('未知 MOD 标识 "{tok}"，可选值: {options}', {
          tok,
          options: `${ALL_BUILTIN_MOD_KEYS.join(', ')}, all`,
        })
      );
    }
    if (!seen.has(resolved)) {
      seen.add(resolved);
      out.push(resolved);
    }
  }
  return out;
}

const BUILTIN_MOD_BY_ID = new Map<string, BuiltinModDescriptor>(
  Object.values(BUILTIN_MOD_DESCRIPTORS).map((d) => [d.id, d])
);

/**
 * Returns localized display metadata for an official built-in MOD entry, or passes
 * through community / custom MOD fields unchanged.
 */
export function localizeModDisplayFields<
  T extends {
    id: string;
    name: string;
    subtitle?: string;
    description?: string;
    author?: string;
    tags?: string[];
  },
>(entry: T): T {
  const builtin = BUILTIN_MOD_BY_ID.get(entry.id);
  if (!builtin) return entry;
  return {
    ...entry,
    name: entry.name === builtin.name ? t(builtin.name) : entry.name,
    subtitle:
      entry.subtitle === builtin.subtitle
        ? t(builtin.subtitle)
        : entry.subtitle
          ? t(entry.subtitle)
          : entry.subtitle,
    description:
      entry.description === builtin.description
        ? t(builtin.description)
        : entry.description,
    author: entry.author === builtin.author ? t(builtin.author) : entry.author,
    tags: entry.tags ? entry.tags.map((tag) => t(tag)) : entry.tags,
  };
}
