import type { ModCategory } from './modSourceSchema';

export type BuiltinModKey = 'sample' | 'roguelike' | 'jyx2' | 'azure';

export const DEFAULT_BUILD_MOD_KEYS: readonly BuiltinModKey[] = ['sample'];
export const ALL_BUILTIN_MOD_KEYS: readonly BuiltinModKey[] = [
  'sample',
  'roguelike',
  'jyx2',
  'azure',
];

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
  inlineBuiltin?: boolean;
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
    coverUrl: '/assets/jyx2/ui/sample-bg.png',
    featured: true,
  },
  roguelike: {
    key: 'roguelike',
    id: 'xiastart-roguelike',
    slug: 'roguelike',
    aliases: ['roguelike', 'rougelike', 'xiastart_roguelike', 'xiastart-roguelike', '肉鸽'],
    name: '无限肉鸽武侠 DEMO',
    subtitle: '无名谷爬塔挑战 · 自动战斗 Build 构筑',
    description:
      '原版 Roguelike 武侠模组：困于无名山谷，向南贤开启逐层战斗挑战，击败随机强敌后在北丑处抽取神兵、秘笈与江湖队友，体验纯自动战棋 Build 构筑与无 S/L 挑战。',
    author: '知大虾',
    version: '1.0.0',
    category: 'roguelike',
    tags: ['Roguelike', '爬塔挑战', '自动战斗', 'Build构筑'],
    jsonFile: 'roguelike.json',
    coverUrl: '/assets/jyx2/ui/roguelike-bg.png',
    featured: true,
  },
  jyx2: {
    key: 'jyx2',
    id: 'jyx2-remake',
    slug: 'jyx2',
    aliases: ['jyx2', 'jyx2-remake', '金庸群侠传3d', '金庸群侠传'],
    name: '金庸群侠传 3D 重制版',
    subtitle: '85实景 · 320人物 · 14天书经典完整复刻',
    description:
      '1:1 完整还原《金庸群侠传3D重制版》全部 85 个实景地图、320 位江湖侠客、98 门武功、203 种道具秘籍、1,020+ 段原版 Lua 剧情脚本与经典 14 本天书主线。',
    author: '金庸群侠传3D重制版社区',
    version: '1.0.0',
    category: 'classic',
    tags: ['3D重制版', '开放江湖', '14天书', '完整复刻'],
    jsonFile: 'jyx2.json',
    coverUrl: '/assets/jyx2/ui/Login/imagelogin1.png',
    logoUrl: '/assets/jyx2/ui/Login/imagelogo.png',
    featured: true,
  },
  azure: {
    key: 'azure',
    id: 'azure-cloud-chronicles',
    slug: 'azure',
    aliases: ['azure', 'azure-cloud', 'azure-cloud-chronicles', '青云残卷'],
    name: '《青云残卷》官方示例MOD',
    subtitle: '零依赖纯前端原创示例 · 可视化剧情节点图',
    description:
      '完全独立于旧版资产的原创武侠战棋 RPG 示例工程，包含江湖大地图、青云村、竹林古道、苍剑山庄、幽冥祭坛五大 3D 场景与双结局，适合在 MOD 编辑器中直接学习与二次创作。',
    author: 'JYX3 Core Team',
    version: '1.0.0',
    category: 'sandbox',
    tags: ['编辑器示例', '零依赖', '节点剧情', '双结局'],
    featured: false,
    inlineBuiltin: true,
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
 * Parses CLI / env MOD selector like `"sample,roguelike,jyx2"` or `"all"`.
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
        `未知 MOD 标识 "${tok}"，可选值: ${ALL_BUILTIN_MOD_KEYS.join(', ')}, all`
      );
    }
    if (!seen.has(resolved)) {
      seen.add(resolved);
      out.push(resolved);
    }
  }
  return out;
}
