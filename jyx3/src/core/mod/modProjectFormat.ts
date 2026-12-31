import { z } from 'zod';
import {
  BattleDefSchema,
  CharacterDefSchema,
  CharacterItemEntrySchema,
  CustomAnimationClipDefSchema,
  CustomMaterialDefSchema,
  CustomTableDefSchema,
  CustomVfxPrefabDefSchema,
  type CustomMaterialDef,
  type CustomVfxPrefabDef,
  DEFAULT_LOCAL_COLLECTION,
  EventGraphSchema,
  EventNodeTypeSchema,
  GridCellTypeSchema,
  ItemDefSchema,
  ItemTypeSchema,
  Jyx2ModMetaSchema,
  ModAssetEntrySchema,
  ModMetaSchema,
  ModPackageSchema,
  ModSettingEntrySchema,
  ModelProfileSchema,
  BuffDefSchema,
  WeaponCatalogOverlaySchema,
  ModNetworkSchema,
  ModMediaPackDeclSchema,
  ModRulesSchema,
  ModSaveSlotsSchema,
  ModelStyleSchema,
  PropKindSchema,
  SceneAtmospherePresetSchema,
  SceneDefSchema,
  SceneThemeSchema,
  ShopDefSchema,
  SkillCategorySchema,
  SkillCoverTypeSchema,
  SkillDefSchema,
  SkillVfxStyleSchema,
  type ModAssetCategory,
  type ModAssetEntry,
  type ModelProfile,
  type BuffDef,
  type WeaponCatalogOverlayDef,
  type ModAssetFormat,
  type ModPackage,
} from '../schema/modSchema';
import { ModCloneOriginSchema, type ModCloneOrigin } from '../store/modSourceSchema';
import { DEFAULT_MOD_TSCONFIG_JSON, JYX3_SDK_DTS } from '../../sdk/generatedSdkDts';
import { generateCustomTablesDtsAugmentation } from '../editor/customTables';
import {
  generateProjectAgentsMarkdown as buildFullProjectAgentsMarkdown,
  JYX3_GITHUB_REPO_URL,
} from './modAgentsDocs';
import { t as tr } from '../i18n';
import { isProtectedModEnvelope, unpackProtectedModEnvelope } from './modProtection';

export { JYX3_GITHUB_REPO_URL };

export const PROJECT_FORMAT_VERSION = '1.0.0';
export const MANAGED_PRUNE_PREFIXES = ['scenes/', 'events/', 'scripts/'] as const;

export const ProjectMarkerSchema = z.object({
  formatVersion: z.string().default(PROJECT_FORMAT_VERSION),
  modId: z.string().min(1),
  modName: z.string().min(1),
  updatedAt: z.string(),
  clonedFrom: ModCloneOriginSchema.optional(),
});
export type ProjectMarker = z.infer<typeof ProjectMarkerSchema>;

export const ModManifestSchema = z.object({
  schemaVersion: z.literal('1.0.0').default('1.0.0'),
  meta: ModMetaSchema,
  jyx2Meta: Jyx2ModMetaSchema.optional(),
  rules: ModRulesSchema.optional(),
  network: ModNetworkSchema.optional(),
  saveSlots: ModSaveSlotsSchema.optional(),
  mediaPacks: z.array(ModMediaPackDeclSchema).optional(),
  atmospherePresets: z.array(SceneAtmospherePresetSchema).optional(),
  customClips: z.array(CustomAnimationClipDefSchema).optional(),
  startSceneId: z.string().min(1),
  protagonistId: z.string().min(1),
  startingPartyIds: z.array(z.string()).default([]),
  startingSilver: z.number().int().min(0).default(200),
  startingItems: z.array(CharacterItemEntrySchema).default([]),
  sceneOrder: z.array(z.string()).default([]),
  eventOrder: z.array(z.string()).default([]),
  preset: z.enum(['classic-wuxia', 'blank']).optional(),
  entryScript: z.string().min(1).optional(),
  settings: z.array(ModSettingEntrySchema).optional(),
  scriptKeyMap: z.record(z.string(), z.string()).optional(),
  assets: z.array(ModAssetEntrySchema).optional(),
  ignoredAssetPaths: z.array(z.string()).optional(),
  assetCollections: z.array(z.string()).optional(),
  builtinAssetCollections: z.record(z.string(), z.string()).optional(),
  /** See `ModPackage.uiTerms`: per-locale overrides of engine UI terms. */
  uiTerms: z.record(z.string(), z.record(z.string(), z.string())).optional(),
});
export type ModManifest = z.infer<typeof ModManifestSchema>;

export interface AiModContextSnapshot {
  schemaVersion: string;
  engineRepository: string;
  mod: {
    id: string;
    name: string;
    version: string;
    author: string;
    description: string;
    startSceneId: string;
    protagonistId: string;
    startingSilver: number;
    startingPartyIds: string[];
  };
  enums: {
    sceneThemes: readonly string[];
    propKinds: readonly string[];
    modelStyles: readonly string[];
    skillCategories: readonly string[];
    skillCoverTypes: readonly string[];
    skillVfxStyles: readonly string[];
    itemTypes: readonly string[];
    eventNodeTypes: readonly string[];
    gridCellTypes: readonly string[];
  };
  scenes: Array<{
    id: string;
    name: string;
    theme: string;
    bgmId: string;
    groundSize: number;
    isWorldMap: boolean;
    hasRealGlb: boolean;
    sceneGltfUrl?: string;
    sceneMetaUrl?: string;
    nodeOverrideCount: number;
    walkableOverrideCount: number;
    spawnPoint: { x: number; y: number; z: number; rotY: number };
    battleGrid: { cols: number; rows: number; cellSize: number; originX: number; originZ: number };
    npcs: Array<{ id: string; characterId: string; displayName?: string; position: { x: number; y: number; z: number }; eventId?: string }>;
    chests: Array<{ id: string; name: string; position: { x: number; y: number; z: number }; silver: number; items: Array<{ itemId: string; count: number }> }>;
    portals: Array<{ id: string; label: string; targetSceneId: string; position: { x: number; y: number; z: number } }>;
    triggers: Array<{ id: string; name: string; eventId: string; position: { x: number; y: number; z: number } }>;
    propCount: number;
  }>;
  characters: Array<{ id: string; name: string; title: string; level: number; modelStyle: string }>;
  skills: Array<{ id: string; name: string; category: string; coverType: string; basePower: number }>;
  items: Array<{ id: string; name: string; type: string; price: number; teachesSkillId?: string }>;
  battles: Array<{ id: string; name: string; sceneId: string; enemies: string[] }>;
  shops: Array<{ id: string; name: string; keeperName: string; itemCount: number }>;
  customTables?: Array<{
    id: string;
    name: string;
    description?: string;
    fields: Array<{ key: string; label: string; type: string; refTarget?: string }>;
    rowCount: number;
  }>;
  events: Array<{ id: string; name: string; nodeCount: number }>;
  scriptKeys: string[];
  entryScriptKey?: string;
  assetCollections: string[];
  assets: Array<{ id: string; name: string; path: string; category: string; format: string; collection?: string }>;
}

export type DeserializeProjectResult =
  | {
      ok: true;
      mod: ModPackage;
      marker?: ProjectMarker;
      format: 'directory' | 'single-file';
    }
  | {
      ok: false;
      error: string;
    };

const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

export function sanitizeProjectFileStem(raw: string): string {
  let cleaned = raw
    .trim()
    .replace(/[<>:"/\\|?*\s\x00-\x1f]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) cleaned = 'entry';
  if (WINDOWS_RESERVED_NAMES.has(cleaned.toUpperCase())) {
    cleaned = `_${cleaned}`;
  }
  return cleaned;
}

export function sanitizeAssetFileName(rawName: string): string {
  const normalized = rawName.trim().replace(/\\/g, '/').split('/').pop() || 'model.glb';
  const dotIdx = normalized.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === normalized.length - 1) {
    return `${sanitizeProjectFileStem(normalized)}.glb`;
  }
  const stem = sanitizeProjectFileStem(normalized.slice(0, dotIdx));
  const ext = normalized
    .slice(dotIdx + 1)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return `${stem}.${ext || 'glb'}`;
}

export function inferModelFormatFromPath(raw: string): 'glb' | 'gltf' | 'fbx' | 'obj' | null {
  const clean = raw.split(/[?#]/)[0].trim().toLowerCase();
  if (clean.endsWith('.glb')) return 'glb';
  if (clean.endsWith('.gltf')) return 'gltf';
  if (clean.endsWith('.fbx')) return 'fbx';
  if (clean.endsWith('.obj')) return 'obj';
  return null;
}

export function inferAssetFormatFromPath(raw: string): ModAssetFormat | null {
  const modelFmt = inferModelFormatFromPath(raw);
  if (modelFmt) return modelFmt;
  const clean = raw.split(/[?#]/)[0].trim().toLowerCase();
  if (clean.endsWith('.png')) return 'png';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'jpg';
  if (clean.endsWith('.webp')) return 'webp';
  if (clean.endsWith('.svg')) return 'svg';
  if (clean.endsWith('.mp3')) return 'mp3';
  if (clean.endsWith('.wav')) return 'wav';
  if (clean.endsWith('.ogg')) return 'ogg';
  if (clean.endsWith('.mp4')) return 'mp4';
  if (clean.endsWith('.webm')) return 'webm';
  if (clean.endsWith('.woff2')) return 'woff2';
  if (clean.endsWith('.woff')) return 'woff';
  if (clean.endsWith('.ttf')) return 'ttf';
  if (clean.endsWith('.otf')) return 'otf';
  return null;
}

export function isModelAssetFormat(fmt: ModAssetFormat): boolean {
  return fmt === 'glb' || fmt === 'gltf' || fmt === 'fbx' || fmt === 'obj';
}

export function isImageAssetFormat(fmt: ModAssetFormat): boolean {
  return fmt === 'png' || fmt === 'jpg' || fmt === 'webp' || fmt === 'svg';
}

export function isAudioAssetFormat(fmt: ModAssetFormat): boolean {
  return fmt === 'mp3' || fmt === 'wav' || fmt === 'ogg';
}

export function isVideoAssetFormat(fmt: ModAssetFormat): boolean {
  return fmt === 'mp4' || fmt === 'webm';
}

export function inferAssetCategoryFromPath(relPath: string): ModAssetCategory {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  if (norm.startsWith('assets/portraits/')) return 'portrait';
  if (norm.startsWith('assets/icons/')) return 'icon';
  if (norm.startsWith('assets/audio/')) return 'audio';
  if (norm.startsWith('assets/vfx/')) return 'vfx';
  if (norm.startsWith('assets/ui/')) return 'ui';
  if (norm.startsWith('assets/video/')) return 'video';
  if (norm.startsWith('assets/terrain/')) return 'terrain';
  if (norm.startsWith('assets/animations/')) return 'animation';
  if (norm.startsWith('assets/textures/')) return 'texture';
  const fmt = inferAssetFormatFromPath(norm);
  if (fmt && isVideoAssetFormat(fmt)) return 'video';
  if (fmt && isAudioAssetFormat(fmt)) return 'audio';
  if (fmt && isImageAssetFormat(fmt)) return 'ui';
  return 'prop';
}

export function mergeDiscoveredModelAssets(
  existing: ModAssetEntry[] | undefined,
  discovered: Array<{ path: string; sizeBytes?: number }>,
  ignoredPaths?: string[]
): ModAssetEntry[] {
  const ignoredSet = new Set(
    (ignoredPaths ?? []).map((p) => p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase())
  );
  const byPath = new Map<string, ModAssetEntry>();
  const out: ModAssetEntry[] = [];
  for (const entry of existing ?? []) {
    const normPath = entry.path.replace(/\\/g, '/').replace(/^\.\//, '');
    const normalizedEntry: ModAssetEntry = {
      ...entry,
      path: normPath,
      collection: entry.collection?.trim() || DEFAULT_LOCAL_COLLECTION,
    };
    if (!byPath.has(normPath)) {
      byPath.set(normPath, normalizedEntry);
      out.push(normalizedEntry);
    }
  }
  for (const disc of discovered) {
    const normPath = disc.path.replace(/\\/g, '/').replace(/^\.\//, '');
    if (ignoredSet.has(normPath.toLowerCase())) continue;
    if (byPath.has(normPath)) {
      const cur = byPath.get(normPath)!;
      if (disc.sizeBytes !== undefined && cur.sizeBytes === undefined) {
        cur.sizeBytes = disc.sizeBytes;
      }
      continue;
    }
    const lower = normPath.toLowerCase();
    // Skip sidecar textures inside assets/models/ (only primary 3D models belong in registry there)
    const format = lower.startsWith('assets/models/')
      ? inferModelFormatFromPath(normPath)
      : inferAssetFormatFromPath(normPath);
    if (!format) continue;
    const fileName = normPath.split('/').pop() || normPath;
    const baseName = fileName.replace(/\.[^.]+$/, '') || fileName;
    const stem = sanitizeProjectFileStem(
      normPath.replace(/^assets\/(?:models|portraits|icons|audio|vfx|ui|textures)\//i, '').replace(/\.[^.]+$/, '')
    );
    const entry: ModAssetEntry = {
      id: `asset_${stem}`,
      name: baseName,
      path: normPath,
      category: inferAssetCategoryFromPath(normPath),
      format,
      collection: DEFAULT_LOCAL_COLLECTION,
      ...(disc.sizeBytes !== undefined ? { sizeBytes: disc.sizeBytes } : {}),
    };
    byPath.set(normPath, entry);
    out.push(entry);
  }
  return out;
}
/** Error code raised by every disk backend when a new project would land in a non-empty directory. */
export const PROJECT_DIR_NOT_EMPTY = 'PROJECT_DIR_NOT_EMPTY';

const IGNORED_PROJECT_DIR_ENTRIES = new Set(['.git', '.ds_store', 'desktop.ini', 'thumbs.db']);

/** Whether a directory entry counts as existing content (VCS/OS metadata does not). */
export function isProjectDirContent(entryName: string): boolean {
  return !IGNORED_PROJECT_DIR_ENTRIES.has(entryName.toLowerCase());
}

/** `used` holds lowercased stems: Windows/macOS file names are case-insensitive. */
function allocateUniqueStem(raw: string, used: Set<string>): string {
  const base = sanitizeProjectFileStem(raw);
  const lower = base.toLowerCase();
  if (!used.has(lower)) {
    used.add(lower);
    return base;
  }
  let idx = 2;
  while (used.has(`${lower}_${idx}`)) {
    idx++;
  }
  used.add(`${lower}_${idx}`);
  return `${base}_${idx}`;
}

/**
 * Sanitizes a hierarchical TypeScript script key (e.g. `events/101`, `rules/rogueRules`, `ui/fortunePavilion`)
 * while preserving safe nested `/` path segments and guaranteeing collision-free file paths on Windows/POSIX.
 */
function allocateUniqueScriptPath(rawKey: string, used: Set<string>): string {
  const normalized = rawKey.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const segments = normalized
    .split('/')
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .map((seg) => sanitizeProjectFileStem(seg));
  const base = segments.length > 0 ? segments.join('/') : 'entry';
  const lower = base.toLowerCase();
  if (!used.has(lower)) {
    used.add(lower);
    return base;
  }
  let idx = 2;
  while (used.has(`${lower}_${idx}`)) {
    idx++;
  }
  const unique = `${base}_${idx}`;
  used.add(`${lower}_${idx}`);
  return unique;
}

export function buildAiContextSnapshot(mod: ModPackage): AiModContextSnapshot {
  return {
    schemaVersion: mod.schemaVersion,
    engineRepository: JYX3_GITHUB_REPO_URL,
    mod: {
      id: mod.meta.id,
      name: mod.meta.name,
      version: mod.meta.version,
      author: mod.meta.author,
      description: mod.meta.description,
      startSceneId: mod.startSceneId,
      protagonistId: mod.protagonistId,
      startingSilver: mod.startingSilver,
      startingPartyIds: mod.startingPartyIds,
    },
    enums: {
      sceneThemes: SceneThemeSchema.options,
      propKinds: PropKindSchema.options,
      modelStyles: ModelStyleSchema.options,
      skillCategories: SkillCategorySchema.options,
      skillCoverTypes: SkillCoverTypeSchema.options,
      skillVfxStyles: SkillVfxStyleSchema.options,
      itemTypes: ItemTypeSchema.options,
      eventNodeTypes: EventNodeTypeSchema.options,
      gridCellTypes: GridCellTypeSchema.options,
    },
    scenes: mod.scenes.map((sc) => ({
      id: sc.id,
      name: sc.name,
      theme: sc.theme,
      bgmId: sc.bgmId,
      groundSize: sc.groundSize,
      isWorldMap: sc.isWorldMap,
      hasRealGlb: Boolean(sc.sceneGltfUrl),
      ...(sc.sceneGltfUrl ? { sceneGltfUrl: sc.sceneGltfUrl } : {}),
      ...(sc.sceneMetaUrl ? { sceneMetaUrl: sc.sceneMetaUrl } : {}),
      nodeOverrideCount: Object.keys(sc.sceneNodeOverrides ?? {}).length,
      walkableOverrideCount: Object.keys(sc.walkableArea?.cells ?? {}).length,
      spawnPoint: sc.spawnPoint,
      battleGrid: {
        cols: sc.battleGrid.cols,
        rows: sc.battleGrid.rows,
        cellSize: sc.battleGrid.cellSize,
        originX: sc.battleGrid.originX,
        originZ: sc.battleGrid.originZ,
      },
      npcs: sc.npcs.map((n) => ({
        id: n.id,
        characterId: n.characterId,
        displayName: n.displayName,
        position: n.position,
        eventId: n.eventId,
      })),
      chests: sc.chests.map((c) => ({
        id: c.id,
        name: c.name,
        position: c.position,
        silver: c.silver,
        items: c.items.map((it) => ({ itemId: it.itemId, count: it.count })),
      })),
      portals: sc.portals.map((p) => ({
        id: p.id,
        label: p.label,
        targetSceneId: p.targetSceneId,
        position: p.position,
      })),
      triggers: sc.triggers.map((t) => ({
        id: t.id,
        name: t.name,
        eventId: t.eventId,
        position: t.position,
      })),
      propCount: sc.props.length,
    })),
    characters: mod.characters.map((c) => ({
      id: c.id,
      name: c.name,
      title: c.title,
      level: c.level,
      modelStyle: c.modelStyle,
    })),
    skills: mod.skills.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      coverType: s.coverType,
      basePower: s.basePower,
    })),
    items: mod.items.map((i) => ({
      id: i.id,
      name: i.name,
      type: i.type,
      price: i.price,
      teachesSkillId: i.teachesSkillId,
    })),
    battles: mod.battles.map((b) => ({
      id: b.id,
      name: b.name,
      sceneId: b.sceneId,
      enemies: b.enemies.map((e) => e.characterId),
    })),
    shops: mod.shops.map((sh) => ({
      id: sh.id,
      name: sh.name,
      keeperName: sh.keeperName,
      itemCount: sh.items.length,
    })),
    ...(mod.customTables && mod.customTables.length > 0
      ? {
          customTables: mod.customTables.map((t) => ({
            id: t.id,
            name: t.name,
            description: t.description,
            fields: t.fields.map((f) => ({
              key: f.key,
              label: f.label,
              type: f.type,
              ...(f.refTarget ? { refTarget: f.refTarget } : {}),
            })),
            rowCount: t.rows.length,
          })),
        }
      : {}),
    events: mod.events.map((ev) => ({
      id: ev.id,
      name: ev.name,
      nodeCount: ev.nodes.length,
    })),
    scriptKeys: Object.keys(mod.scripts ?? {}),
    entryScriptKey: mod.entryScript ?? (mod.scripts?.['index'] !== undefined ? 'index' : undefined),
    assetCollections: mod.assetCollections ?? [],
    assets: (mod.assets ?? []).map((a) => ({
      id: a.id,
      name: a.name,
      path: a.path,
      category: a.category,
      format: a.format,
      collection: a.collection,
    })),
  };
}

export function generateProjectAgentsMarkdown(
  mod: ModPackage,
  clonedFrom?: ModCloneOrigin
): string {
  const ctx = buildAiContextSnapshot(mod);
  return buildFullProjectAgentsMarkdown(mod, ctx, clonedFrom);
}

export function serializeModToProjectFiles(
  mod: ModPackage,
  options?: { clonedFrom?: ModCloneOrigin; updatedAt?: string }
): Record<string, string> {
  const files: Record<string, string> = {};
  const updatedAt = options?.updatedAt ?? new Date().toISOString();

  const scriptEntries = Object.entries(mod.scripts ?? {});
  const usedScriptPaths = new Set<string>();
  const scriptKeyMap: Record<string, string> = {};
  for (const [key, code] of scriptEntries) {
    const relPath = allocateUniqueScriptPath(key, usedScriptPaths);
    if (relPath !== key) scriptKeyMap[relPath] = key;
    files[`scripts/${relPath}.ts`] = code;
  }

  const manifest: ModManifest = {
    schemaVersion: mod.schemaVersion,
    meta: mod.meta,
    ...(mod.jyx2Meta ? { jyx2Meta: mod.jyx2Meta } : {}),
    ...(mod.rules ? { rules: mod.rules } : {}),
    ...(mod.network ? { network: mod.network } : {}),
    ...(mod.saveSlots ? { saveSlots: mod.saveSlots } : {}),
    ...(mod.mediaPacks && mod.mediaPacks.length > 0 ? { mediaPacks: mod.mediaPacks } : {}),
    ...(mod.atmospherePresets && mod.atmospherePresets.length > 0
      ? { atmospherePresets: mod.atmospherePresets }
      : {}),
    ...(mod.customClips && mod.customClips.length > 0 ? { customClips: mod.customClips } : {}),
    startSceneId: mod.startSceneId,
    protagonistId: mod.protagonistId,
    startingPartyIds: mod.startingPartyIds,
    startingSilver: mod.startingSilver,
    startingItems: mod.startingItems,
    sceneOrder: mod.scenes.map((s) => s.id),
    eventOrder: mod.events.map((e) => e.id),
    ...(mod.preset ? { preset: mod.preset } : {}),
    ...(mod.entryScript ? { entryScript: mod.entryScript } : {}),
    ...(mod.settings && mod.settings.length > 0 ? { settings: mod.settings } : {}),
    ...(Object.keys(scriptKeyMap).length > 0 ? { scriptKeyMap } : {}),
    ...(mod.assets && mod.assets.length > 0 ? { assets: mod.assets } : {}),
    ...(mod.ignoredAssetPaths && mod.ignoredAssetPaths.length > 0
      ? { ignoredAssetPaths: mod.ignoredAssetPaths }
      : {}),
    ...(mod.assetCollections && mod.assetCollections.length > 0
      ? { assetCollections: mod.assetCollections }
      : {}),
    ...(mod.builtinAssetCollections && Object.keys(mod.builtinAssetCollections).length > 0
      ? { builtinAssetCollections: mod.builtinAssetCollections }
      : {}),
    ...(mod.uiTerms && Object.keys(mod.uiTerms).length > 0 ? { uiTerms: mod.uiTerms } : {}),
  };

  const marker: ProjectMarker = {
    formatVersion: PROJECT_FORMAT_VERSION,
    modId: mod.meta.id,
    modName: mod.meta.name,
    updatedAt,
    ...(options?.clonedFrom ? { clonedFrom: options.clonedFrom } : {}),
  };

  files['.jyx3-project.json'] = JSON.stringify(marker, null, 2);
  files['mod.manifest.json'] = JSON.stringify(manifest, null, 2);
  files['data/characters.json'] = JSON.stringify(mod.characters, null, 2);
  files['data/skills.json'] = JSON.stringify(mod.skills, null, 2);
  files['data/items.json'] = JSON.stringify(mod.items, null, 2);
  files['data/battles.json'] = JSON.stringify(mod.battles, null, 2);
  files['data/shops.json'] = JSON.stringify(mod.shops, null, 2);
  files['data/custom-tables.json'] = JSON.stringify(mod.customTables ?? [], null, 2);
  if (mod.modelProfiles && Object.keys(mod.modelProfiles).length > 0) {
    files['data/model-profiles.json'] = JSON.stringify(mod.modelProfiles, null, 2);
  }
  if (mod.materials && Object.keys(mod.materials).length > 0) {
    files['data/materials.json'] = JSON.stringify(mod.materials, null, 2);
  }
  if (mod.buffs?.length) {
    files['data/buffs.json'] = JSON.stringify(mod.buffs, null, 2);
  }
  if (mod.weaponCatalog) {
    files['data/weapon-catalog.json'] = JSON.stringify(mod.weaponCatalog, null, 2);
  }
  if (mod.customVfx && mod.customVfx.length > 0) {
    files['data/custom-vfx.json'] = JSON.stringify(mod.customVfx, null, 2);
  }

  const usedSceneStems = new Set<string>();
  for (const scene of mod.scenes) {
    const stem = allocateUniqueStem(scene.id, usedSceneStems);
    files[`scenes/${stem}.scene.json`] = JSON.stringify(scene, null, 2);
  }

  const usedEventStems = new Set<string>();
  for (const ev of mod.events) {
    const stem = allocateUniqueStem(ev.id, usedEventStems);
    files[`events/${stem}.event.json`] = JSON.stringify(ev, null, 2);
  }

  if (mod.locales) {
    for (const [localeId, dict] of Object.entries(mod.locales)) {
      const safeLocale = localeId.replace(/[^a-zA-Z0-9_-]/g, '');
      if (safeLocale && dict && Object.keys(dict).length > 0) {
        files[`locales/${safeLocale}.json`] = JSON.stringify(dict, null, 2);
      }
    }
  }

  files['ai/ai-context.json'] = JSON.stringify(buildAiContextSnapshot(mod), null, 2);
  files['AGENTS.md'] = generateProjectAgentsMarkdown(mod, options?.clonedFrom);
  files['tsconfig.json'] = DEFAULT_MOD_TSCONFIG_JSON;
  const customDts = generateCustomTablesDtsAugmentation(mod.customTables);
  files['.jyx3/jyx3.d.ts'] = customDts ? `${JYX3_SDK_DTS}\n${customDts}\n` : JYX3_SDK_DTS;

  return files;
}

function normalizeFilesMap(rawFiles: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawFiles)) {
    const norm = k.replace(/\\/g, '/').replace(/^\.\//, '');
    out[norm] = v;
  }
  return out;
}

function parseJsonSafe<T>(
  raw: string,
  filePath: string
): { ok: true; data: T } | { ok: false; error: string } {
  try {
    return { ok: true, data: JSON.parse(raw) as T };
  } catch (err) {
    return {
      ok: false,
      error: tr('解析 {filePath} 失败: {message}', { filePath, message: (err as Error).message }),
    };
  }
}

/** Subfolders looked into when a folder has no manifest of its own (keeps big folders cheap). */
const MAX_WRAPPER_SUBDIRS = 8;

/** Subfolders worth checking for a wrapped project; empty when there are too many. */
export function wrapperCandidates<T extends { name: string }>(subDirs: readonly T[]): T[] {
  const dirs = subDirs.filter((d) => !d.name.startsWith('.') && d.name !== '__MACOSX');
  return dirs.length > MAX_WRAPPER_SUBDIRS ? [] : dirs;
}

/**
 * Extracting a shared MOD zip often yields `<id>/<id>/mod.manifest.json`. Given the
 * subfolders of a folder without a manifest, returns the only one holding a project;
 * undefined when there is none or more than one.
 */
export async function findWrappedProject<T extends { name: string }>(
  subDirs: readonly T[],
  hasManifest: (dir: T) => boolean | Promise<boolean>
): Promise<T | undefined> {
  const candidates = wrapperCandidates(subDirs);
  const flags = await Promise.all(candidates.map((d) => hasManifest(d)));
  const hits = candidates.filter((_, i) => flags[i]);
  return hits.length === 1 ? hits[0] : undefined;
}

export function deserializeProjectFilesToMod(
  rawFiles: Record<string, string>,
  opts?: { allowProtectedForPlay?: boolean }
): DeserializeProjectResult {
  const files = normalizeFilesMap(rawFiles);
  let marker: ProjectMarker | undefined;

  if (files['.jyx3-project.json']) {
    const mRes = parseJsonSafe<unknown>(files['.jyx3-project.json'], '.jyx3-project.json');
    if (mRes.ok) {
      const parsedMarker = ProjectMarkerSchema.safeParse(mRes.data);
      if (parsedMarker.success) {
        marker = parsedMarker.data;
      }
    }
  }

  if (files['mod.manifest.json']) {
    const manifestJson = parseJsonSafe<unknown>(files['mod.manifest.json'], 'mod.manifest.json');
    if (!manifestJson.ok) return manifestJson;

    const manifestParsed = ModManifestSchema.safeParse(manifestJson.data);
    if (!manifestParsed.success) {
      const iss = manifestParsed.error.issues[0];
      return {
        ok: false,
        error: tr('mod.manifest.json 校验失败 ({val}: {message})', { val: iss?.path.join('.') || 'root', message: iss?.message ?? tr('格式错误') }),
      };
    }
    const manifest = manifestParsed.data;

    const parseDataArray = <T>(
      filePath: string,
      itemSchema: z.ZodType<T>,
      required: boolean
    ): { ok: true; items: T[] } | { ok: false; error: string } => {
      const raw = files[filePath];
      if (!raw) {
        if (required) {
          return { ok: false, error: tr('缺少必需的数据文件: {filePath}', { filePath }) };
        }
        return { ok: true, items: [] };
      }
      const parsedJson = parseJsonSafe<unknown>(raw, filePath);
      if (!parsedJson.ok) return parsedJson;
      const arrRes = z.array(itemSchema).safeParse(parsedJson.data);
      if (!arrRes.success) {
        const iss = arrRes.error.issues[0];
        return {
          ok: false,
          error: tr('{filePath} 校验失败 ({val}: {message})', { filePath, val: iss?.path.join('.') || 'root', message: iss?.message ?? tr('格式错误') }),
        };
      }
      return { ok: true, items: arrRes.data };
    };

    const charsRes = parseDataArray('data/characters.json', CharacterDefSchema, true);
    if (!charsRes.ok) return charsRes;
    const skillsRes = parseDataArray('data/skills.json', SkillDefSchema, true);
    if (!skillsRes.ok) return skillsRes;
    const itemsRes = parseDataArray('data/items.json', ItemDefSchema, false);
    if (!itemsRes.ok) return itemsRes;
    const battlesRes = parseDataArray('data/battles.json', BattleDefSchema, false);
    if (!battlesRes.ok) return battlesRes;
    const shopsRes = parseDataArray('data/shops.json', ShopDefSchema, false);
    if (!shopsRes.ok) return shopsRes;
    const customTablesRes = parseDataArray('data/custom-tables.json', CustomTableDefSchema, false);
    if (!customTablesRes.ok) return customTablesRes;
    let modelProfiles: Record<string, ModelProfile> | undefined;
    if (files['data/model-profiles.json'] !== undefined) {
      const j = parseJsonSafe<unknown>(files['data/model-profiles.json'], 'data/model-profiles.json');
      if (!j.ok) return j;
      const res = z.record(z.string(), ModelProfileSchema).safeParse(j.data);
      if (!res.success) {
        const iss = res.error.issues[0];
        return {
          ok: false,
          error: tr('{sf} 校验失败 ({val}: {message})', {
            sf: 'data/model-profiles.json',
            val: iss?.path.join('.') || 'root',
            message: iss?.message ?? tr('格式错误'),
          }),
        };
      }
      modelProfiles = res.data;
    }
    const buffsRes = parseDataArray('data/buffs.json', BuffDefSchema, false);
    if (!buffsRes.ok) return buffsRes;
    const buffs: BuffDef[] = buffsRes.items;
    let weaponCatalog: WeaponCatalogOverlayDef | undefined;
    if (files['data/weapon-catalog.json'] !== undefined) {
      const j = parseJsonSafe<unknown>(files['data/weapon-catalog.json'], 'data/weapon-catalog.json');
      if (!j.ok) return j;
      const res = WeaponCatalogOverlaySchema.safeParse(j.data);
      if (!res.success) {
        const iss = res.error.issues[0];
        return {
          ok: false,
          error: tr('{sf} 校验失败 ({val}: {message})', {
            sf: 'data/weapon-catalog.json',
            val: iss?.path.join('.') || 'root',
            message: iss?.message ?? tr('格式错误'),
          }),
        };
      }
      weaponCatalog = res.data;
    }

    let customVfx: CustomVfxPrefabDef[] | undefined;
    if (files['data/custom-vfx.json'] !== undefined) {
      const j = parseJsonSafe<unknown>(files['data/custom-vfx.json'], 'data/custom-vfx.json');
      if (!j.ok) return j;
      const res = z.array(CustomVfxPrefabDefSchema).safeParse(j.data);
      if (!res.success) {
        const iss = res.error.issues[0];
        return {
          ok: false,
          error: tr('{sf} 校验失败 ({val}: {message})', {
            sf: 'data/custom-vfx.json',
            val: iss?.path.join('.') || 'root',
            message: iss?.message ?? tr('格式错误'),
          }),
        };
      }
      customVfx = res.data;
    }

    let materials: Record<string, CustomMaterialDef> | undefined;
    if (files['data/materials.json'] !== undefined) {
      const j = parseJsonSafe<unknown>(files['data/materials.json'], 'data/materials.json');
      if (!j.ok) return j;
      const res = z.record(z.string(), CustomMaterialDefSchema).safeParse(j.data);
      if (!res.success) {
        const iss = res.error.issues[0];
        return {
          ok: false,
          error: tr('{sf} 校验失败 ({val}: {message})', {
            sf: 'data/materials.json',
            val: iss?.path.join('.') || 'root',
            message: iss?.message ?? tr('格式错误'),
          }),
        };
      }
      materials = res.data;
    }

    const sceneFiles = Object.keys(files)
      .filter((k) => k.startsWith('scenes/') && k.endsWith('.scene.json'))
      .sort();
    const parsedScenes = [];
    for (const sf of sceneFiles) {
      const j = parseJsonSafe<unknown>(files[sf], sf);
      if (!j.ok) return j;
      const sRes = SceneDefSchema.safeParse(j.data);
      if (!sRes.success) {
        const iss = sRes.error.issues[0];
        return {
          ok: false,
          error: tr('{sf} 校验失败 ({val}: {message})', { sf, val: iss?.path.join('.') || 'root', message: iss?.message ?? tr('格式错误') }),
        };
      }
      parsedScenes.push(sRes.data);
    }

    const sceneOrderIndex = new Map<string, number>();
    manifest.sceneOrder.forEach((id, idx) => sceneOrderIndex.set(id, idx));
    parsedScenes.sort((a, b) => {
      const ia = sceneOrderIndex.get(a.id);
      const ib = sceneOrderIndex.get(b.id);
      if (ia !== undefined && ib !== undefined) return ia - ib;
      if (ia !== undefined) return -1;
      if (ib !== undefined) return 1;
      return a.id.localeCompare(b.id);
    });

    const eventFiles = Object.keys(files)
      .filter((k) => k.startsWith('events/') && k.endsWith('.event.json'))
      .sort();
    const parsedEvents = [];
    for (const ef of eventFiles) {
      const j = parseJsonSafe<unknown>(files[ef], ef);
      if (!j.ok) return j;
      const eRes = EventGraphSchema.safeParse(j.data);
      if (!eRes.success) {
        const iss = eRes.error.issues[0];
        return {
          ok: false,
          error: tr('{ef} 校验失败 ({val}: {message})', { ef, val: iss?.path.join('.') || 'root', message: iss?.message ?? tr('格式错误') }),
        };
      }
      parsedEvents.push(eRes.data);
    }

    const eventOrderIndex = new Map<string, number>();
    manifest.eventOrder.forEach((id, idx) => eventOrderIndex.set(id, idx));
    parsedEvents.sort((a, b) => {
      const ia = eventOrderIndex.get(a.id);
      const ib = eventOrderIndex.get(b.id);
      if (ia !== undefined && ib !== undefined) return ia - ib;
      if (ia !== undefined) return -1;
      if (ib !== undefined) return 1;
      return a.id.localeCompare(b.id);
    });

    const scriptFiles = Object.keys(files)
      .filter((k) => k.startsWith('scripts/') && k.endsWith('.ts'))
      .sort();
    const scripts: Record<string, string> = {};
    for (const sf of scriptFiles) {
      const stem = sf.slice('scripts/'.length, -'.ts'.length);
      const originalKey = manifest.scriptKeyMap?.[stem] ?? stem;
      scripts[originalKey] = files[sf];
    }

    const locales: Record<string, Record<string, string>> = {};
    for (const [filePath, raw] of Object.entries(files)) {
      const m = filePath.match(/^locales\/([a-zA-Z0-9_-]+)\.json$/);
      if (!m) continue;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const dict: Record<string, string> = {};
          for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof v === 'string') dict[k] = v;
          }
          if (Object.keys(dict).length > 0) {
            locales[m[1]] = dict;
          }
        }
      } catch {
        // Ignore invalid locale JSON file
      }
    }

    const assembled = {
      schemaVersion: manifest.schemaVersion,
      meta: manifest.meta,
      ...(manifest.jyx2Meta ? { jyx2Meta: manifest.jyx2Meta } : {}),
      ...(manifest.rules ? { rules: manifest.rules } : {}),
      ...(manifest.network ? { network: manifest.network } : {}),
      ...(manifest.saveSlots ? { saveSlots: manifest.saveSlots } : {}),
      ...(manifest.mediaPacks && manifest.mediaPacks.length > 0 ? { mediaPacks: manifest.mediaPacks } : {}),
      ...(manifest.atmospherePresets && manifest.atmospherePresets.length > 0
        ? { atmospherePresets: manifest.atmospherePresets }
        : {}),
      ...(manifest.customClips && manifest.customClips.length > 0
        ? { customClips: manifest.customClips }
        : {}),
      startSceneId: manifest.startSceneId,
      protagonistId: manifest.protagonistId,
      startingPartyIds: manifest.startingPartyIds,
      startingSilver: manifest.startingSilver,
      startingItems: manifest.startingItems,
      characters: charsRes.items,
      skills: skillsRes.items,
      items: itemsRes.items,
      scenes: parsedScenes,
      battles: battlesRes.items,
      shops: shopsRes.items,
      ...(customTablesRes.items.length > 0 ? { customTables: customTablesRes.items } : {}),
      ...(modelProfiles && Object.keys(modelProfiles).length > 0 ? { modelProfiles } : {}),
      ...(materials && Object.keys(materials).length > 0 ? { materials } : {}),
      ...(buffs?.length ? { buffs } : {}),
      ...(weaponCatalog ? { weaponCatalog } : {}),
      ...(customVfx?.length ? { customVfx } : {}),
      events: parsedEvents,
      ...(manifest.preset ? { preset: manifest.preset } : {}),
      ...(manifest.entryScript ? { entryScript: manifest.entryScript } : {}),
      ...(manifest.settings && manifest.settings.length > 0 ? { settings: manifest.settings } : {}),
      ...(Object.keys(scripts).length > 0 ? { scripts } : {}),
      ...(manifest.assets && manifest.assets.length > 0 ? { assets: manifest.assets } : {}),
      ...(manifest.ignoredAssetPaths && manifest.ignoredAssetPaths.length > 0
        ? { ignoredAssetPaths: manifest.ignoredAssetPaths }
        : {}),
      ...(manifest.assetCollections && manifest.assetCollections.length > 0
        ? { assetCollections: manifest.assetCollections }
        : {}),
      ...(manifest.builtinAssetCollections &&
      Object.keys(manifest.builtinAssetCollections).length > 0
        ? { builtinAssetCollections: manifest.builtinAssetCollections }
        : {}),
      ...(manifest.uiTerms && Object.keys(manifest.uiTerms).length > 0
        ? { uiTerms: manifest.uiTerms }
        : {}),
      ...(Object.keys(locales).length > 0 ? { locales } : {}),
    };

    const pkgRes = ModPackageSchema.safeParse(assembled);
    if (!pkgRes.success) {
      const iss = pkgRes.error.issues[0];
      return {
        ok: false,
        error: tr('组装 ModPackage 校验失败 ({val}: {message})', { val: iss?.path.join('.') || 'root', message: iss?.message ?? tr('格式错误') }),
      };
    }

    return {
      ok: true,
      mod: pkgRes.data,
      marker,
      format: 'directory',
    };
  }

  // Fallback: single .jyx3mod.json / mod.json / *.json file in root
  const candidates = Object.keys(files)
    .filter((k) => !k.includes('/') && k.endsWith('.json') && k !== '.jyx3-project.json' && k !== 'catalog.json')
    .sort((a, b) => {
      const aScore = a.endsWith('.jyx3mod.json') ? 0 : a === 'mod.json' ? 1 : 2;
      const bScore = b.endsWith('.jyx3mod.json') ? 0 : b === 'mod.json' ? 1 : 2;
      return aScore - bScore || a.localeCompare(b);
    });

  for (const cand of candidates) {
    const j = parseJsonSafe<unknown>(files[cand], cand);
    if (!j.ok) continue;
    if (isProtectedModEnvelope(j.data)) {
      if (!opts?.allowProtectedForPlay) {
        return {
          ok: false,
          error: tr('该文件为加密 MOD 发行包，仅支持在「数据源设置」导入游玩，无法直接作为工程打开'),
        };
      }
      const unpacked = unpackProtectedModEnvelope(j.data, { forEdit: false });
      if (!unpacked.ok) {
        return { ok: false, error: unpacked.error || tr('加密 MOD 解包失败') };
      }
      const pkgRes = ModPackageSchema.safeParse(unpacked.mod);
      if (!pkgRes.success) {
        const iss = pkgRes.error.issues[0];
        return {
          ok: false,
          error: tr('加密 MOD 校验失败 ({val}: {message})', { val: iss?.path.join('.') || 'root', message: iss?.message ?? tr('格式错误') }),
        };
      }
      return {
        ok: true,
        mod: { ...pkgRes.data, protected: true },
        marker,
        format: 'single-file',
      };
    }
    const pkgRes = ModPackageSchema.safeParse(j.data);
    if (pkgRes.success) {
      return {
        ok: true,
        mod: pkgRes.data,
        marker,
        format: 'single-file',
      };
    }
  }

  return {
    ok: false,
    error: tr('未找到有效的 mod.manifest.json 或 .jyx3mod.json 工程文件'),
  };
}
