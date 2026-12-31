import { z } from 'zod';
import { ModPackageSchema, type ModPackage } from '../schema/modSchema';
import { isProtectedModEnvelope, unpackProtectedModEnvelope } from '../mod/modProtection';
import { SUPPORTED_LOCALES, t as tr, tForLocale } from '../i18n';

const LOCAL_CLONE_TAG = '本地克隆';

export const ModCategorySchema = z.enum([
  'wuxia',
  'roguelike',
  'classic',
  'sandbox',
  'community',
]);
export type ModCategory = z.infer<typeof ModCategorySchema>;

export const MOD_CATEGORY_LABELS: Record<ModCategory, string> = {
  wuxia: '剧情武侠',
  roguelike: '肉鸽挑战',
  classic: '经典复刻',
  sandbox: '示例工程',
  community: '社区原创',
};

export const ModCatalogStatsSchema = z.object({
  scenes: z.number().int().min(0).default(0),
  characters: z.number().int().min(0).default(0),
  skills: z.number().int().min(0).default(0),
  items: z.number().int().min(0).default(0),
  battles: z.number().int().min(0).default(0),
  luaScripts: z.number().int().min(0).default(0),
});
export type ModCatalogStats = z.infer<typeof ModCatalogStatsSchema>;

export const ModSourceKindSchema = z.enum([
  'builtin',
  'remote',
  'inline-json',
  'local',
  'local-dir',
  'steam-workshop',
]);
export type ModSourceKind = z.infer<typeof ModSourceKindSchema>;

export const SteamWorkshopCompatibilitySchema = z.enum([
  'jyx3-directory',
  'jyx3-single-file',
  'jyx3-catalog',
  'legacy-jyx2',
  'not-installed',
  'unknown',
]);
export type SteamWorkshopCompatibility = z.infer<typeof SteamWorkshopCompatibilitySchema>;

export const SteamWorkshopItemMetaSchema = z.object({
  publishedFileId: z.string().min(1),
  appId: z.number().int().default(2098790),
  subscribed: z.boolean().default(false),
  installed: z.boolean().default(false),
  downloading: z.boolean().default(false),
  downloadPending: z.boolean().default(false),
  needsUpdate: z.boolean().default(false),
  downloadBytes: z.number().int().min(0).optional(),
  downloadTotalBytes: z.number().int().min(0).optional(),
  installDir: z.string().optional(),
  workshopUrl: z.string(),
  subscriptions: z.number().int().min(0).optional(),
  favorited: z.number().int().min(0).optional(),
  views: z.number().int().min(0).optional(),
  compatibility: SteamWorkshopCompatibilitySchema.default('not-installed'),
  /**
   * Compatibility guessed before download from Workshop tags: every JYX3 publish carries
   * the `群侠传2.0` tag, so an untagged item is most likely a legacy JYX2 (Unity) upload.
   */
  remoteCompat: z.enum(['jyx3-tagged', 'untagged']).optional(),
  votesUp: z.number().int().min(0).optional(),
  votesDown: z.number().int().min(0).optional(),
  /** Steam's weighted 0..1 vote score. */
  voteScore: z.number().min(0).max(1).optional(),
  visibility: z.enum(['public', 'friends', 'private', 'unlisted']).optional(),
  ownerSteamId: z.string().optional(),
  sourceOrigin: z.enum(['subscribed', 'disk', 'browse']).default('browse'),
});
export type SteamWorkshopItemMeta = z.infer<typeof SteamWorkshopItemMetaSchema>;

export const ModCloneOriginSchema = z.object({
  sourceId: z.string(),
  sourceName: z.string(),
  sourceKind: ModSourceKindSchema,
  originalModId: z.string(),
  originalName: z.string(),
  originalVersion: z.string(),
  clonedAt: z.string(),
});
export type ModCloneOrigin = z.infer<typeof ModCloneOriginSchema>;

export const ModCatalogEntrySchema = z.object({
  id: z.string().min(1),
  slug: z.string().optional(),
  name: z.string().min(1),
  subtitle: z.string().default(''),
  description: z.string().default(''),
  version: z.string().default('1.0.0'),
  author: z.string().default('社区作者'),
  category: ModCategorySchema.default('community'),
  tags: z.array(z.string()).default([]),
  coverUrl: z.string().optional(),
  logoUrl: z.string().optional(),
  /** Optional custom images cycled on the full-screen MOD preload screen before launching. */
  loadingImages: z.array(z.string().min(1)).optional(),
  /** Optional custom tips cycled on the full-screen MOD preload screen before launching. */
  loadingTips: z.array(z.string().min(1)).optional(),
  packageUrl: z.string().optional(),
  inlinePackage: ModPackageSchema.optional(),
  assetBaseUrl: z.string().optional(),
  /**
   * Extra `assets/...` paths to download in full load mode, for files the package does not name
   * directly (e.g. paths built by scripts at runtime).
   */
  assetFiles: z.array(z.string()).optional(),
  packageSizeBytes: z.number().int().min(0).optional(),
  updatedAt: z.string().optional(),
  featured: z.boolean().optional(),
  stats: ModCatalogStatsSchema.optional(),
  projectPath: z.string().optional(),
  projectFormat: z.enum(['directory', 'single-file', 'storage']).optional(),
  fsHandleKey: z.string().optional(),
  fsRelativePath: z.string().optional(),
  writable: z.boolean().optional(),
  /** True for protected (play-only) distribution packages. */
  protected: z.boolean().optional(),
  clonedFrom: ModCloneOriginSchema.optional(),
  steamWorkshop: SteamWorkshopItemMetaSchema.optional(),
  /** Display-only copy of `meta.permissions`; the package's own declaration is authoritative. */
  permissions: z.array(z.string()).optional(),
});
export type ModCatalogEntry = z.infer<typeof ModCatalogEntrySchema>;

export const ModSourceCatalogSchema = z.object({
  schemaVersion: z.string().default('1.0.0'),
  sourceId: z.string().optional(),
  sourceName: z.string().min(1),
  description: z.string().default(''),
  updatedAt: z.string().optional(),
  mods: z.array(ModCatalogEntrySchema),
});
export type ModSourceCatalog = z.infer<typeof ModSourceCatalogSchema>;

export interface ModSourceConfig {
  id: string;
  name: string;
  kind: ModSourceKind;
  enabled: boolean;
  url?: string;
  rawJson?: string;
  localPath?: string;
  fsHandleKey?: string;
  readOnly?: boolean;
  description?: string;
  addedAt: string;
}

export interface ModSourceState {
  config: ModSourceConfig;
  status: 'idle' | 'loading' | 'ready' | 'error' | 'needs-permission';
  error?: string;
  lastSyncedAt?: string;
  latencyMs?: number;
  mods: ModCatalogEntry[];
}

export interface ResolvedStoreModItem {
  key: string;
  sourceId: string;
  sourceName: string;
  sourceKind: ModSourceKind;
  entry: ModCatalogEntry;
  isFavorite: boolean;
  saveCount: number;
  lastPlayedAt?: string;
}

export interface ModStorePrefs {
  favorites: string[];
  recentPlayed: Record<string, string>;
}

/**
 * Resolves a relative or root-relative URL against an optional HTTP(S) baseUrl.
 * Already-qualified URLs (`http:`, `https:`, `data:`, `blob:`) are preserved verbatim.
 */
export function resolveRelativeUrl(
  rawUrl: string | undefined,
  baseUrl?: string
): string | undefined {
  if (!rawUrl) return rawUrl;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (/^(https?:|data:|blob:)/i.test(trimmed)) {
    return trimmed;
  }
  if (!baseUrl) {
    return trimmed;
  }
  const baseTrimmed = baseUrl.trim();
  if (!/^https?:/i.test(baseTrimmed)) {
    return trimmed;
  }
  try {
    return new URL(trimmed, baseTrimmed).href;
  } catch {
    return trimmed;
  }
}

export function inferModCategory(
  id: string,
  tags: readonly string[] = []
): ModCategory {
  const lowerTags = tags.map((t) => t.toLowerCase());
  const lowerId = id.toLowerCase();
  if (lowerTags.some((t) => t.includes('roguelike') || t.includes('肉鸽')) || lowerId.includes('roguelike')) {
    return 'roguelike';
  }
  if (lowerId === 'jyx2-remake' || lowerTags.some((t) => t.includes('classic') || t.includes('复刻') || t === '3d-remake')) {
    return 'classic';
  }
  if (lowerTags.some((t) => t.includes('sample') || t.includes('示例') || t.includes('official-sample'))) {
    return 'sandbox';
  }
  if (lowerTags.some((t) => t.includes('wuxia') || t.includes('武侠') || t.includes('story'))) {
    return 'wuxia';
  }
  return 'community';
}

export function buildEntryFromModPackage(
  mod: ModPackage,
  overrides?: Partial<ModCatalogEntry>
): ModCatalogEntry {
  const stats: ModCatalogStats = {
    scenes: mod.scenes.length,
    characters: mod.characters.length,
    skills: mod.skills.length,
    items: mod.items.length,
    battles: mod.battles.length,
    luaScripts: Object.keys(mod.scripts ?? {}).length,
  };
  const tags = overrides?.tags ?? mod.meta.tags ?? [];
  return {
    id: overrides?.id ?? mod.meta.id,
    slug: overrides?.slug,
    name: overrides?.name ?? mod.meta.name,
    subtitle:
      overrides?.subtitle ??
      tr('{scenes} 场景 · {characters} 人物 · {skills} 武学', { scenes: stats.scenes, characters: stats.characters, skills: stats.skills }),
    description: overrides?.description ?? mod.meta.description ?? '',
    version: overrides?.version ?? mod.meta.version ?? '1.0.0',
    author: overrides?.author ?? mod.meta.author ?? tr('社区作者'),
    category: overrides?.category ?? inferModCategory(mod.meta.id, tags),
    tags,
    coverUrl: overrides?.coverUrl ?? mod.jyx2Meta?.titleBgUrl,
    logoUrl: overrides?.logoUrl ?? mod.jyx2Meta?.titleLogoUrl,
    loadingImages:
      overrides?.loadingImages ??
      (mod.meta.loadingImages?.length ? [...mod.meta.loadingImages] : undefined),
    loadingTips:
      overrides?.loadingTips ??
      (mod.meta.loadingTips?.length ? [...mod.meta.loadingTips] : undefined),
    packageUrl: overrides?.packageUrl,
    inlinePackage: overrides?.inlinePackage,
    assetBaseUrl: overrides?.assetBaseUrl ?? mod.jyx2Meta?.assetBaseUrl,
    packageSizeBytes: overrides?.packageSizeBytes,
    updatedAt: overrides?.updatedAt,
    featured: overrides?.featured,
    stats: overrides?.stats ?? stats,
    projectPath: overrides?.projectPath,
    projectFormat: overrides?.projectFormat,
    fsHandleKey: overrides?.fsHandleKey,
    fsRelativePath: overrides?.fsRelativePath,
    writable: mod.protected ? false : overrides?.writable,
    protected: mod.protected ? true : overrides?.protected,
    clonedFrom: overrides?.clonedFrom,
    steamWorkshop: overrides?.steamWorkshop,
    permissions: overrides?.permissions ?? (mod.meta.permissions?.length ? [...mod.meta.permissions] : undefined),
  };
}

/** Whether a catalog entry declares the `engine` permission (display only). */
export function entryRequestsEnginePermission(entry: Pick<ModCatalogEntry, 'permissions' | 'inlinePackage'>): boolean {
  return Boolean(
    entry.permissions?.includes('engine') || entry.inlinePackage?.meta.permissions?.includes('engine')
  );
}

/**
 * Online, builtin, and inline-json sources are strictly read-only and must be
 * cloned into a local project before editing.
 */
export function isModSourceEditable(
  sourceKind: ModSourceKind,
  writable?: boolean
): boolean {
  if (sourceKind !== 'local' && sourceKind !== 'local-dir') {
    return false;
  }
  return writable !== false;
}

export function canEditStoreMod(
  item: Pick<ResolvedStoreModItem, 'sourceKind' | 'entry'>
): boolean {
  if (item.entry.protected) return false;
  return isModSourceEditable(item.sourceKind, item.entry.writable);
}

/**
 * Only local workspace projects (`local`) and local directory projects (`local-dir`)
 * can be deleted/removed as local projects. Builtin, remote, inline-json, and
 * Steam Workshop entries cannot be deleted via local project deletion.
 */
export function canDeleteStoreMod(
  item: Pick<ResolvedStoreModItem, 'sourceKind'>
): boolean {
  return item.sourceKind === 'local' || item.sourceKind === 'local-dir';
}

export type ModSourceOrigin = 'local' | 'remote';
export type ModSourceOriginTone = 'builtin' | 'local' | 'remote';

export interface ModSourceOriginBadge {
  origin: ModSourceOrigin;
  tone: ModSourceOriginTone;
  originLabel: string;
  detailLabel: string;
  label: string;
}

export function getModSourceOriginBadge(sourceKind: ModSourceKind): ModSourceOriginBadge {
  switch (sourceKind) {
    case 'builtin':
      return {
        origin: 'local',
        tone: 'builtin',
        originLabel: tr('内置'),
        detailLabel: tr('官方'),
        label: tr('内置 · 官方'),
      };
    case 'local':
      return {
        origin: 'local',
        tone: 'local',
        originLabel: tr('本地'),
        detailLabel: tr('工程'),
        label: tr('本地 · 工程'),
      };
    case 'local-dir':
      return {
        origin: 'local',
        tone: 'local',
        originLabel: tr('本地'),
        detailLabel: tr('目录'),
        label: tr('本地 · 目录'),
      };
    case 'inline-json':
      return {
        origin: 'local',
        tone: 'local',
        originLabel: tr('本地'),
        detailLabel: 'JSON',
        label: tr('本地 · JSON'),
      };
    case 'remote':
      return {
        origin: 'remote',
        tone: 'remote',
        originLabel: tr('远端'),
        detailLabel: tr('网络'),
        label: tr('远端 · 网络'),
      };
    case 'steam-workshop':
      return {
        origin: 'remote',
        tone: 'remote',
        originLabel: tr('远端'),
        detailLabel: tr('创意工坊'),
        label: tr('远端 · 创意工坊'),
      };
  }
}

export function sanitizeModId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'custom-mod';
}

export function createClonedModPackage(
  sourceMod: ModPackage,
  opts: {
    newId: string;
    newName: string;
    newAuthor?: string;
    assetBaseUrl?: string;
    tags?: string[];
  }
): ModPackage {
  const base = opts.assetBaseUrl
    ? rewriteModAssetUrls(sourceMod, opts.assetBaseUrl)
    : sourceMod;
  const cloned = JSON.parse(JSON.stringify(base)) as ModPackage;
  const baseTags = opts.tags ?? cloned.meta.tags ?? [];
  // The clone tag is stored in whatever language was active when the clone was made, so
  // recognize the canonical key and every loaded translation of it to avoid stacking duplicates.
  const cloneTagVariants = new Set<string>([
    LOCAL_CLONE_TAG,
    ...SUPPORTED_LOCALES.map((loc) => tForLocale(loc, LOCAL_CLONE_TAG)),
  ]);
  const tags = baseTags.some((tag) => cloneTagVariants.has(tag))
    ? [...baseTags]
    : [...baseTags, tr(LOCAL_CLONE_TAG)];
  cloned.meta = {
    ...cloned.meta,
    id: sanitizeModId(opts.newId),
    name: opts.newName.trim() || tr('{name}（本地克隆）', { name: cloned.meta.name }),
    author: opts.newAuthor?.trim() || cloned.meta.author || tr('群侠传创作者'),
    tags,
  };
  return cloned;
}

/**
 * Resolves relative `/assets/...` or `assets/...` URLs inside a ModPackage
 * when the MOD is loaded from a remote host (`assetBaseUrl`).
 */
export function rewriteModAssetUrls(
  mod: ModPackage,
  assetBaseUrl?: string
): ModPackage {
  if (!assetBaseUrl || !/^https?:/i.test(assetBaseUrl.trim())) {
    return mod;
  }
  const base = assetBaseUrl.trim();
  const rw = (u: string | undefined) => resolveRelativeUrl(u, base);

  return {
    ...mod,
    meta: {
      ...mod.meta,
      loadingImages: mod.meta.loadingImages?.map((u) => rw(u) ?? u),
      sceneLoadingImages: mod.meta.sceneLoadingImages?.map((u) => rw(u) ?? u),
      battleLoadingImages: mod.meta.battleLoadingImages?.map((u) => rw(u) ?? u),
    },
    jyx2Meta: mod.jyx2Meta
      ? {
          ...mod.jyx2Meta,
          assetBaseUrl: base,
          titleBgUrl: rw(mod.jyx2Meta.titleBgUrl),
          titleLogoUrl: rw(mod.jyx2Meta.titleLogoUrl),
        }
      : {
          assetHeadPrefix: 'head',
          moneyItemId: '174',
          worldMapSceneId: '1000',
          titleMusicId: '16',
          defaultRoleName: tr('小虾米'),
          useJyx2Roller: true,
          assetBaseUrl: base,
        },
    characters: mod.characters.map((c) => ({
      ...c,
      gltfUrl: rw(c.gltfUrl),
    })),
    skills: mod.skills.map((sk) => ({
      ...sk,
      iconUrl: rw(sk.iconUrl),
    })),
    scenes: mod.scenes.map((sc) => ({
      ...sc,
      sceneGltfUrl: rw(sc.sceneGltfUrl),
      sceneMetaUrl: rw(sc.sceneMetaUrl),
      loadingImageUrl: rw(sc.loadingImageUrl),
      props: sc.props.map((p) => ({
        ...p,
        gltfUrl: rw(p.gltfUrl),
      })),
    })),
    battles: mod.battles.map((b) => ({
      ...b,
      battleSceneGltfUrl: rw(b.battleSceneGltfUrl),
      battleSceneMetaUrl: rw(b.battleSceneMetaUrl),
      loadingImageUrl: rw(b.loadingImageUrl),
    })),
  };
}

export type ParseModSourceResult =
  | { ok: true; catalog: ModSourceCatalog; singleModPackage?: ModPackage }
  | { ok: false; error: string };

/**
 * Parses and validates any supported MOD source payload:
 * 1) Standard `ModSourceCatalog` JSON (`{ sourceName, mods: [...] }`)
 * 2) Single `ModPackage` JSON (`.jyx3mod.json` wrapped automatically into a 1-MOD catalog)
 * 3) Plain array of `ModCatalogEntry` items
 */
export function parseModSourcePayload(
  raw: unknown,
  sourceUrl?: string,
  fallbackName = tr('自定义数据源')
): ParseModSourceResult {
  if (raw === null || typeof raw !== 'object') {
    return { ok: false, error: tr('JSON 根节点必须是对象或 MOD 列表数组') };
  }

  const normalizeEntry = (entry: ModCatalogEntry): ModCatalogEntry => {
    const assetBase = resolveRelativeUrl(entry.assetBaseUrl, sourceUrl) ??
      (sourceUrl && /^https?:/i.test(sourceUrl) ? new URL('.', sourceUrl).href : undefined);
    return {
      ...entry,
      coverUrl: resolveRelativeUrl(entry.coverUrl, sourceUrl),
      logoUrl: resolveRelativeUrl(entry.logoUrl, sourceUrl),
      packageUrl: resolveRelativeUrl(entry.packageUrl, sourceUrl),
      assetBaseUrl: assetBase,
    };
  };

  if (Array.isArray(raw)) {
    const listRes = z.array(ModCatalogEntrySchema).safeParse(raw);
    if (!listRes.success) {
      const issue = listRes.error.issues[0];
      return {
        ok: false,
        error: tr('MOD 条目数组校验失败: {val} - {message}', { val: issue?.path.join('.') || 'root', message: issue?.message ?? tr('格式错误') }),
      };
    }
    return {
      ok: true,
      catalog: {
        schemaVersion: '1.0.0',
        sourceName: fallbackName,
        description: sourceUrl ? tr('来自 {sourceUrl}', { sourceUrl }) : '',
        mods: listRes.data.map(normalizeEntry),
      },
    };
  }

  const catalogRes = ModSourceCatalogSchema.safeParse(raw);
  if (catalogRes.success) {
    return {
      ok: true,
      catalog: {
        ...catalogRes.data,
        mods: catalogRes.data.mods.map(normalizeEntry),
      },
    };
  }

  if (isProtectedModEnvelope(raw)) {
    const unpacked = unpackProtectedModEnvelope(raw, { forEdit: false });
    if (!unpacked.ok) {
      return { ok: false, error: unpacked.error };
    }
    const pkg = unpacked.mod;
    const entry = normalizeEntry(
      buildEntryFromModPackage(pkg, {
        packageUrl: sourceUrl,
        inlinePackage: sourceUrl ? undefined : pkg,
        writable: false,
        protected: true,
      })
    );
    return {
      ok: true,
      catalog: {
        schemaVersion: '1.0.0',
        sourceName: fallbackName || pkg.meta.name,
        description: pkg.meta.description || '',
        mods: [entry],
      },
    };
  }

  const singleRes = ModPackageSchema.safeParse(raw);
  if (singleRes.success) {
    const pkg = singleRes.data;
    const entry = normalizeEntry(
      buildEntryFromModPackage(pkg, {
        packageUrl: sourceUrl,
        inlinePackage: sourceUrl ? undefined : pkg,
      })
    );
    return {
      ok: true,
      singleModPackage: pkg,
      catalog: {
        schemaVersion: '1.0.0',
        sourceName: fallbackName || tr('{name} 直连源', { name: pkg.meta.name }),
        description: pkg.meta.description || tr('单个 MOD 直连数据源'),
        mods: [entry],
      },
    };
  }

  const firstIssue = catalogRes.error.issues[0] ?? singleRes.error.issues[0];
  return {
    ok: false,
    error: tr('数据源格式不符合 ModSourceCatalog 或 ModPackage 协议 ({val}: {message})', { val: firstIssue?.path.join('.') || 'root', message: firstIssue?.message ?? tr('校验失败') }),
  };
}

export const MOD_SOURCE_TEMPLATE_JSON = JSON.stringify(
  {
    schemaVersion: '1.0.0',
    sourceId: 'community-demo-source',
    sourceName: '江湖客栈社区精选源',
    description: '支持托管在任意静态 HTTP(S) / GitHub Pages / CDN 上的多 MOD 清单',
    updatedAt: '2026-12-16',
    mods: [
      {
        id: 'example-wuxia-mod',
        name: '雪山飞狐外传（示例条目）',
        subtitle: '12场景 · 45人物 · 28武学',
        description: '指向任意可访问的 .jyx3mod.json 文件地址即可一键拉取游玩。',
        version: '1.0.0',
        author: '江湖开发者',
        category: 'wuxia',
        tags: ['剧情', '高自由度'],
        coverUrl: 'https://example.com/mods/feihu/cover.png',
        packageUrl: 'https://example.com/mods/feihu/mod.jyx3mod.json',
        assetBaseUrl: 'https://example.com/mods/feihu/',
        stats: {
          scenes: 12,
          characters: 45,
          skills: 28,
          items: 60,
          battles: 10,
          luaScripts: 32,
        },
      },
    ],
  },
  null,
  2
);
