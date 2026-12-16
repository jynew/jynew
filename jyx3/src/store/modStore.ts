import { create } from 'zustand';
import { validateMod } from '../core/mod/validateMod';
import type { ModPackage } from '../core/schema/modSchema';
import {
  BUILTIN_MOD_DESCRIPTORS,
  DEFAULT_BUILD_MOD_KEYS,
  type BuiltinModKey,
} from '../core/store/builtinModsMeta';
import {
  buildEntryFromModPackage,
  parseModSourcePayload,
  rewriteModAssetUrls,
  type ModCatalogEntry,
  type ModSourceConfig,
  type ModSourceState,
  type ModStorePrefs,
  type ResolvedStoreModItem,
} from '../core/store/modSourceSchema';
import { SAMPLE_MOD } from '../data/sampleMod';
import {
  listModSources,
  loadStorePrefs,
  saveModSources,
  saveStorePrefs,
} from '../platform/storage';

export const BUILTIN_SOURCE_ID = 'jyx3-builtin';
export const LOCAL_CUSTOM_SOURCE_ID = 'jyx3-local-custom';

function getBuildMeta(): {
  bundledMods: BuiltinModKey[];
  defaultSourceUrl: string;
  sourceName: string;
} {
  if (typeof __JYX3_BUILD_CONFIG__ !== 'undefined') {
    return {
      bundledMods: __JYX3_BUILD_CONFIG__.bundledMods,
      defaultSourceUrl: __JYX3_BUILD_CONFIG__.defaultSourceUrl,
      sourceName: __JYX3_BUILD_CONFIG__.sourceName,
    };
  }
  return {
    bundledMods: [...DEFAULT_BUILD_MOD_KEYS],
    defaultSourceUrl: '/mods/catalog.json',
    sourceName: 'JYX3 官方内置数据源',
  };
}

function buildFallbackBuiltinEntries(): ModCatalogEntry[] {
  const { bundledMods } = getBuildMeta();
  const keys = bundledMods.length > 0 ? bundledMods : [...DEFAULT_BUILD_MOD_KEYS];
  return keys.map((key) => {
    const desc = BUILTIN_MOD_DESCRIPTORS[key];
    if (desc.inlineBuiltin) {
      return buildEntryFromModPackage(SAMPLE_MOD, {
        id: desc.id,
        slug: desc.slug,
        name: desc.name,
        subtitle: desc.subtitle,
        description: desc.description,
        author: desc.author,
        version: desc.version,
        category: desc.category,
        tags: desc.tags,
        featured: desc.featured,
      });
    }
    return {
      id: desc.id,
      slug: desc.slug,
      name: desc.name,
      subtitle: desc.subtitle,
      description: desc.description,
      version: desc.version,
      author: desc.author,
      category: desc.category,
      tags: desc.tags,
      coverUrl: desc.coverUrl,
      logoUrl: desc.logoUrl,
      packageUrl: desc.jsonFile ? `/mods/${desc.jsonFile}` : undefined,
      featured: desc.featured,
    };
  });
}

function buildLocalEntries(customMods: ModPackage[]): ModCatalogEntry[] {
  return customMods.map((mod) =>
    buildEntryFromModPackage(mod, {
      inlinePackage: mod,
      category: 'community',
      tags: mod.meta.tags?.length ? mod.meta.tags : ['本地自制', '编辑器工程'],
    })
  );
}

const resolvedPkgCache = new Map<string, ModPackage>();

export interface SourcePreviewResult {
  ok: boolean;
  sourceName?: string;
  description?: string;
  modsCount?: number;
  modsPreview?: ModCatalogEntry[];
  error?: string;
}

export interface ModStoreState {
  sources: ModSourceState[];
  prefs: ModStorePrefs;
  syncingAll: boolean;
  launchingKey: string | null;

  initSources: (customMods: ModPackage[]) => Promise<void>;
  syncLocalSource: (customMods: ModPackage[]) => void;
  refreshSource: (sourceId: string) => Promise<void>;
  refreshAllSources: (customMods?: ModPackage[]) => Promise<void>;

  previewRemoteSource: (url: string) => Promise<SourcePreviewResult>;
  previewJsonSource: (rawJson: string) => SourcePreviewResult;
  addRemoteSource: (input: {
    name?: string;
    url: string;
    description?: string;
  }) => Promise<{ ok: boolean; error?: string; sourceId?: string }>;
  addInlineJsonSource: (input: {
    name?: string;
    rawJson: string;
    description?: string;
  }) => { ok: boolean; error?: string; sourceId?: string };

  toggleSourceEnabled: (sourceId: string) => void;
  removeSource: (sourceId: string) => void;
  updateSourceMeta: (
    sourceId: string,
    patch: { name?: string; url?: string; description?: string }
  ) => Promise<{ ok: boolean; error?: string }>;
  exportSourcesJson: () => string;
  importSourcesJson: (rawJson: string) => Promise<{ ok: boolean; added: number; error?: string }>;

  toggleFavorite: (modId: string) => void;
  recordPlayed: (modId: string) => void;
  resolveModPackage: (item: ResolvedStoreModItem) => Promise<ModPackage>;
  setLaunchingKey: (key: string | null) => void;
}

function createBuiltinInitialState(): ModSourceState {
  const buildMeta = getBuildMeta();
  return {
    config: {
      id: BUILTIN_SOURCE_ID,
      name: buildMeta.sourceName,
      kind: 'builtin',
      enabled: true,
      url: buildMeta.defaultSourceUrl,
      description: `随包构建包含: ${buildMeta.bundledMods
        .map((k) => BUILTIN_MOD_DESCRIPTORS[k]?.name ?? k)
        .join('、')}`,
      addedAt: '2026-12-16T00:00:00.000Z',
    },
    status: 'idle',
    mods: buildFallbackBuiltinEntries(),
  };
}

function createLocalSourceState(customMods: ModPackage[]): ModSourceState {
  return {
    config: {
      id: LOCAL_CUSTOM_SOURCE_ID,
      name: '本地自制与导入数据源',
      kind: 'local',
      enabled: true,
      description: '通过本地 .jyx3mod.json 导入或 MOD 编辑器保存的自制工程',
      addedAt: '2026-12-16T00:00:00.000Z',
    },
    status: 'ready',
    lastSyncedAt: new Date().toISOString(),
    mods: buildLocalEntries(customMods),
  };
}

function persistUserSources(sources: ModSourceState[]): void {
  const userConfigs = sources
    .map((s) => s.config)
    .filter((c) => c.kind === 'remote' || c.kind === 'inline-json');
  saveModSources(userConfigs);
}

export const useModStore = create<ModStoreState>((set, get) => ({
  sources: [createBuiltinInitialState(), createLocalSourceState([])],
  prefs: loadStorePrefs(),
  syncingAll: false,
  launchingKey: null,

  initSources: async (customMods) => {
    const savedUserConfigs = listModSources();
    const userStates: ModSourceState[] = savedUserConfigs.map((cfg) => {
      if (cfg.kind === 'inline-json' && cfg.rawJson) {
        try {
          const parsed = parseModSourcePayload(JSON.parse(cfg.rawJson), undefined, cfg.name);
          if (parsed.ok) {
            return {
              config: cfg,
              status: 'ready',
              lastSyncedAt: new Date().toISOString(),
              mods: parsed.catalog.mods,
            };
          }
        } catch {
          // handled below
        }
      }
      return {
        config: cfg,
        status: cfg.enabled ? 'idle' : 'idle',
        mods: [],
      };
    });

    set({
      sources: [
        createBuiltinInitialState(),
        ...userStates,
        createLocalSourceState(customMods),
      ],
      prefs: loadStorePrefs(),
    });

    await get().refreshAllSources(customMods);
  },

  syncLocalSource: (customMods) => {
    set((s) => {
      const idx = s.sources.findIndex((st) => st.config.id === LOCAL_CUSTOM_SOURCE_ID);
      const nextLocal = createLocalSourceState(customMods);
      if (idx < 0) {
        return { sources: [...s.sources, nextLocal] };
      }
      const next = [...s.sources];
      next[idx] = {
        ...nextLocal,
        config: {
          ...nextLocal.config,
          enabled: s.sources[idx].config.enabled,
        },
      };
      return { sources: next };
    });
  },

  refreshSource: async (sourceId) => {
    const target = get().sources.find((s) => s.config.id === sourceId);
    if (!target) return;
    const { config } = target;

    if (config.kind === 'local') {
      return;
    }

    if (config.kind === 'inline-json') {
      try {
        const raw = JSON.parse(config.rawJson ?? '{}');
        const res = parseModSourcePayload(raw, undefined, config.name);
        set((s) => ({
          sources: s.sources.map((st) =>
            st.config.id === sourceId
              ? {
                  ...st,
                  status: res.ok ? 'ready' : 'error',
                  error: res.ok ? undefined : res.error,
                  lastSyncedAt: new Date().toISOString(),
                  mods: res.ok ? res.catalog.mods : [],
                }
              : st
          ),
        }));
      } catch (err) {
        set((s) => ({
          sources: s.sources.map((st) =>
            st.config.id === sourceId
              ? {
                  ...st,
                  status: 'error',
                  error: `JSON 解析失败: ${(err as Error).message}`,
                }
              : st
          ),
        }));
      }
      return;
    }

    const url = config.url?.trim();
    if (!url || typeof fetch === 'undefined') return;

    set((s) => ({
      sources: s.sources.map((st) =>
        st.config.id === sourceId ? { ...st, status: 'loading', error: undefined } : st
      ),
    }));

    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const resp = await fetch(url, { cache: 'no-cache' });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
      }
      const json = (await resp.json()) as unknown;
      const parsed = parseModSourcePayload(json, url, config.name);
      if (!parsed.ok) {
        throw new Error(parsed.error);
      }
      const latencyMs = Math.round(
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
      );
      if (parsed.singleModPackage) {
        resolvedPkgCache.set(`${sourceId}::${parsed.singleModPackage.meta.id}`, parsed.singleModPackage);
      }
      set((s) => ({
        sources: s.sources.map((st) =>
          st.config.id === sourceId
            ? {
                ...st,
                config:
                  config.kind === 'builtin'
                    ? {
                        ...st.config,
                        name: parsed.catalog.sourceName || st.config.name,
                        description: parsed.catalog.description || st.config.description,
                      }
                    : st.config,
                status: 'ready',
                error: undefined,
                latencyMs,
                lastSyncedAt: new Date().toISOString(),
                mods: parsed.catalog.mods,
              }
            : st
        ),
      }));
    } catch (err) {
      const msg = (err as Error).message || '拉取失败';
      set((s) => ({
        sources: s.sources.map((st) => {
          if (st.config.id !== sourceId) return st;
          // Builtin source keeps fallback list even when catalog fetch isn't available (e.g. unit tests)
          if (config.kind === 'builtin') {
            return {
              ...st,
              status: 'ready',
              error: undefined,
              mods:
                st.mods.length > 0 ? st.mods : buildFallbackBuiltinEntries(),
            };
          }
          return {
            ...st,
            status: 'error',
            error: msg,
          };
        }),
      }));
    }
  },

  refreshAllSources: async (customMods) => {
    if (customMods) {
      get().syncLocalSource(customMods);
    }
    set({ syncingAll: true });
    try {
      const targets = get().sources.filter(
        (s) => s.config.kind === 'builtin' || (s.config.enabled && s.config.kind !== 'local')
      );
      await Promise.all(targets.map((t) => get().refreshSource(t.config.id)));
    } finally {
      set({ syncingAll: false });
    }
  },

  previewRemoteSource: async (url) => {
    const cleanUrl = url.trim();
    if (!cleanUrl) return { ok: false, error: '请输入数据源 URL 地址' };
    try {
      const parsedUrl = new URL(
        cleanUrl,
        typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
      );
      const resp = await fetch(parsedUrl.href, { cache: 'no-cache' });
      if (!resp.ok) {
        return { ok: false, error: `请求失败: HTTP ${resp.status}` };
      }
      const json = (await resp.json()) as unknown;
      const res = parseModSourcePayload(json, parsedUrl.href);
      if (!res.ok) return { ok: false, error: res.error };
      return {
        ok: true,
        sourceName: res.catalog.sourceName,
        description: res.catalog.description,
        modsCount: res.catalog.mods.length,
        modsPreview: res.catalog.mods,
      };
    } catch (err) {
      return {
        ok: false,
        error: `无法读取远程源（请检查地址及 CORS 设置）: ${(err as Error).message}`,
      };
    }
  },

  previewJsonSource: (rawJson) => {
    try {
      const parsed = JSON.parse(rawJson);
      const res = parseModSourcePayload(parsed);
      if (!res.ok) return { ok: false, error: res.error };
      return {
        ok: true,
        sourceName: res.catalog.sourceName,
        description: res.catalog.description,
        modsCount: res.catalog.mods.length,
        modsPreview: res.catalog.mods,
      };
    } catch (err) {
      return { ok: false, error: `JSON 语法错误: ${(err as Error).message}` };
    }
  },

  addRemoteSource: async ({ name, url, description }) => {
    const cleanUrl = url.trim();
    if (!cleanUrl) return { ok: false, error: '请输入有效 URL' };
    const prev = await get().previewRemoteSource(cleanUrl);
    if (!prev.ok) return { ok: false, error: prev.error };

    const id = `src_remote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cfg: ModSourceConfig = {
      id,
      name: name?.trim() || prev.sourceName || '远程 MOD 数据源',
      kind: 'remote',
      enabled: true,
      url: cleanUrl,
      description: description?.trim() || prev.description || '',
      addedAt: new Date().toISOString(),
    };
    const nextState: ModSourceState = {
      config: cfg,
      status: 'ready',
      lastSyncedAt: new Date().toISOString(),
      mods: prev.modsPreview ?? [],
    };
    set((s) => {
      const next = [...s.sources, nextState];
      persistUserSources(next);
      return { sources: next };
    });
    return { ok: true, sourceId: id };
  },

  addInlineJsonSource: ({ name, rawJson, description }) => {
    const prev = get().previewJsonSource(rawJson);
    if (!prev.ok) return { ok: false, error: prev.error };
    const id = `src_json_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cfg: ModSourceConfig = {
      id,
      name: name?.trim() || prev.sourceName || '自定义 JSON 源',
      kind: 'inline-json',
      enabled: true,
      rawJson,
      description: description?.trim() || prev.description || '',
      addedAt: new Date().toISOString(),
    };
    const nextState: ModSourceState = {
      config: cfg,
      status: 'ready',
      lastSyncedAt: new Date().toISOString(),
      mods: prev.modsPreview ?? [],
    };
    set((s) => {
      const next = [...s.sources, nextState];
      persistUserSources(next);
      return { sources: next };
    });
    return { ok: true, sourceId: id };
  },

  toggleSourceEnabled: (sourceId) => {
    set((s) => {
      const next = s.sources.map((st) =>
        st.config.id === sourceId
          ? { ...st, config: { ...st.config, enabled: !st.config.enabled } }
          : st
      );
      persistUserSources(next);
      return { sources: next };
    });
  },

  removeSource: (sourceId) => {
    set((s) => {
      const target = s.sources.find((st) => st.config.id === sourceId);
      if (!target || target.config.kind === 'builtin' || target.config.kind === 'local') {
        return s;
      }
      const next = s.sources.filter((st) => st.config.id !== sourceId);
      persistUserSources(next);
      return { sources: next };
    });
  },

  updateSourceMeta: async (sourceId, patch) => {
    const target = get().sources.find((s) => s.config.id === sourceId);
    if (!target) return { ok: false, error: '数据源不存在' };
    set((s) => {
      const next = s.sources.map((st) =>
        st.config.id === sourceId
          ? {
              ...st,
              config: {
                ...st.config,
                ...(patch.name !== undefined ? { name: patch.name.trim() || st.config.name } : {}),
                ...(patch.url !== undefined ? { url: patch.url.trim() } : {}),
                ...(patch.description !== undefined
                  ? { description: patch.description.trim() }
                  : {}),
              },
            }
          : st
      );
      persistUserSources(next);
      return { sources: next };
    });
    if (patch.url !== undefined && target.config.kind === 'remote') {
      await get().refreshSource(sourceId);
    }
    return { ok: true };
  },

  exportSourcesJson: () => {
    const userSources = get()
      .sources.map((s) => s.config)
      .filter((c) => c.kind === 'remote' || c.kind === 'inline-json');
    return JSON.stringify(
      {
        schemaVersion: '1.0.0',
        exportedAt: new Date().toISOString(),
        sources: userSources,
      },
      null,
      2
    );
  },

  importSourcesJson: async (rawJson) => {
    try {
      const parsed = JSON.parse(rawJson) as { sources?: unknown } | unknown[];
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { sources?: unknown }).sources)
          ? ((parsed as { sources: unknown[] }).sources)
          : null;
      if (!list) {
        return { ok: false, added: 0, error: '订阅表 JSON 格式无效，需包含 sources 数组' };
      }

      const existingUrls = new Set(
        get()
          .sources.map((s) => s.config.url)
          .filter(Boolean)
      );
      let added = 0;
      const toRefresh: string[] = [];

      set((s) => {
        const next = [...s.sources];
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Partial<ModSourceConfig>;
          if (rec.kind === 'remote' && rec.url && !existingUrls.has(rec.url)) {
            const id = `src_remote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            next.push({
              config: {
                id,
                name: rec.name || '导入的远程数据源',
                kind: 'remote',
                enabled: rec.enabled !== false,
                url: rec.url,
                description: rec.description || '',
                addedAt: rec.addedAt || new Date().toISOString(),
              },
              status: 'idle',
              mods: [],
            });
            existingUrls.add(rec.url);
            toRefresh.push(id);
            added++;
          } else if (rec.kind === 'inline-json' && rec.rawJson) {
            const prev = get().previewJsonSource(rec.rawJson);
            if (prev.ok) {
              const id = `src_json_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
              next.push({
                config: {
                  id,
                  name: rec.name || prev.sourceName || '导入的 JSON 数据源',
                  kind: 'inline-json',
                  enabled: rec.enabled !== false,
                  rawJson: rec.rawJson,
                  description: rec.description || prev.description || '',
                  addedAt: rec.addedAt || new Date().toISOString(),
                },
                status: 'ready',
                lastSyncedAt: new Date().toISOString(),
                mods: prev.modsPreview ?? [],
              });
              added++;
            }
          }
        }
        persistUserSources(next);
        return { sources: next };
      });

      await Promise.all(toRefresh.map((id) => get().refreshSource(id)));
      return { ok: true, added };
    } catch (err) {
      return { ok: false, added: 0, error: `解析失败: ${(err as Error).message}` };
    }
  },

  toggleFavorite: (modId) => {
    set((s) => {
      const exists = s.prefs.favorites.includes(modId);
      const favorites = exists
        ? s.prefs.favorites.filter((id) => id !== modId)
        : [...s.prefs.favorites, modId];
      const prefs = { ...s.prefs, favorites };
      saveStorePrefs(prefs);
      return { prefs };
    });
  },

  recordPlayed: (modId) => {
    set((s) => {
      const prefs: ModStorePrefs = {
        ...s.prefs,
        recentPlayed: {
          ...s.prefs.recentPlayed,
          [modId]: new Date().toISOString(),
        },
      };
      saveStorePrefs(prefs);
      return { prefs };
    });
  },

  resolveModPackage: async (item) => {
    const cacheKey = `${item.sourceId}::${item.entry.id}`;
    if (item.entry.inlinePackage) {
      const rw = rewriteModAssetUrls(item.entry.inlinePackage, item.entry.assetBaseUrl);
      resolvedPkgCache.set(cacheKey, rw);
      return rw;
    }
    if (item.entry.id === SAMPLE_MOD.meta.id && !item.entry.packageUrl) {
      return SAMPLE_MOD;
    }
    const cached = resolvedPkgCache.get(cacheKey);
    if (cached) return cached;

    if (!item.entry.packageUrl) {
      throw new Error(`MOD【${item.entry.name}】缺少 packageUrl 或内嵌数据包`);
    }
    const resp = await fetch(item.entry.packageUrl);
    if (!resp.ok) {
      throw new Error(`下载 MOD 包失败: HTTP ${resp.status}`);
    }
    const rawPkg = (await resp.json()) as ModPackage;
    const report = validateMod(rawPkg);
    if (!report.valid) {
      throw new Error(`MOD 校验失败: ${report.errors[0]?.message ?? '格式无效'}`);
    }
    const rewritten = rewriteModAssetUrls(rawPkg, item.entry.assetBaseUrl);
    resolvedPkgCache.set(cacheKey, rewritten);
    return rewritten;
  },

  setLaunchingKey: (key) => set({ launchingKey: key }),
}));

export function collectEnabledStoreMods(
  sources: ModSourceState[],
  prefs: ModStorePrefs,
  saveCountsByModId: Record<string, number>
): ResolvedStoreModItem[] {
  const favSet = new Set(prefs.favorites);
  const out: ResolvedStoreModItem[] = [];
  for (const src of sources) {
    if (!src.config.enabled) continue;
    for (const entry of src.mods) {
      out.push({
        key: `${src.config.id}::${entry.id}`,
        sourceId: src.config.id,
        sourceName: src.config.name,
        sourceKind: src.config.kind,
        entry,
        isFavorite: favSet.has(entry.id),
        saveCount: saveCountsByModId[entry.id] ?? 0,
        lastPlayedAt: prefs.recentPlayed[entry.id],
      });
    }
  }
  return out;
}
