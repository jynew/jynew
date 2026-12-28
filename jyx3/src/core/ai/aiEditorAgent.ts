/**
 * Tool-calling agent loop behind the XiaStart STUDIO AI assistant (API Key mode).
 *
 * The model talks to the editor only through the tools declared here. Every write goes through
 * `applyAiModPatch()` (typed `AiModPatch` operations, Zod-validated), is rejected when it would add
 * new `validateMod()` errors, and lands in the editor as one undoable history step.
 *
 * Pure TypeScript: no React / DOM. The UI supplies an {@link AiEditorAgentHost}.
 */
import { z } from 'zod';
import {
  BattleDefSchema,
  BuffDefSchema,
  CharacterDefSchema,
  CustomTableDefSchema,
  EventGraphSchema,
  ItemDefSchema,
  ModMetaSchema,
  ModSettingEntrySchema,
  SceneAtmosphereSchema,
  SceneChestSchema,
  SceneDefSchema,
  SceneLightSchema,
  SceneNpcSchema,
  ScenePortalSchema,
  ScenePropSchema,
  SceneTriggerSchema,
  SceneVfxEmitterSchema,
  ShopDefSchema,
  SkillDefSchema,
  SkillVfxConfigSchema,
  SkillVfxLayerSchema,
  TerrainEditConfigSchema,
  type ModPackage,
} from '../schema/modSchema';
import { applyAiModPatch, AiModOperationSchema, AiModPatchSchema } from '../mod/aiModPatch';
import { buildAiContextSnapshot } from '../mod/modProjectFormat';
import { validateMod, type ValidationIssue } from '../mod/validateMod';
import { AI_DOC_SOURCES, buildPromptGuideExcerpt, readAiDocs } from './aiEditorDocs';
import { getAiEditorSkillById } from './aiSkills';
import {
  requestAiCompletion,
  type AiChatMessage,
  type AiCompletionResult,
  type AiProviderSettings,
  type AiToolCall,
  type AiToolDefinition,
  type FetchLike,
} from './aiChatProvider';

export interface AiEditorContext {
  activeTab: string;
  selectedSceneId?: string;
  selectedEventId?: string;
  selectedScriptKey?: string;
  /** Active data table tab in the editor. */
  activeDataTable?: string;
  selectedCharacterId?: string;
  selectedSkillId?: string;
  selectedItemId?: string;
  selectedBattleId?: string;
  selectedShopId?: string;
  selectedCustomRowId?: string;
  /** Short description of the current selection in the 3D scene, e.g. `npc:npc_1`. */
  selection?: string;
  uiLocale?: string;
}

export interface AiAppliedChange {
  summary: string[];
  operationsApplied: number;
  touchedSceneId?: string;
  touchedEventId?: string;
}

export interface AiVfxPrefabSummary {
  id: string;
  name: string;
  group?: string;
  duration?: number;
}

export interface AiBuiltinAssetSummary {
  id: string;
  name: string;
  category: string;
  url?: string;
}

export interface AiEditorAgentHost {
  getMod(): ModPackage;
  getEditorContext(): AiEditorContext;
  /** Commits a validated MOD (one undo step). */
  applyMod(next: ModPackage, change: AiAppliedChange): void;
  /** Loads the creator handbook Markdown (lazy). Optional: without it `read_docs` skips the handbook. */
  loadHandbook?: () => Promise<string>;
  /** Lists available VFX prefabs (built-in + MOD custom). Optional for headless tests. */
  listVfxPrefabs?: (opts: { query?: string; group?: string }) => Promise<AiVfxPrefabSummary[]>;
  /** Lists built-in or MOD assets (3D prefabs, scenes, BGM/SFX, portraits, icons). */
  listBuiltinAssets?: (opts: { category: string; query?: string }) => Promise<AiBuiltinAssetSummary[]>;
}

export const AI_TOOL_OUTPUT_LIMIT = 60_000;

const ENTITY_KINDS = [
  'meta',
  'startConfig',
  'scene',
  'character',
  'skill',
  'item',
  'battle',
  'shop',
  'event',
  'script',
  'customTable',
] as const;
type EntityKind = (typeof ENTITY_KINDS)[number];

const SCHEMA_TYPES: Record<string, z.ZodType> = {
  AiModOperation: AiModOperationSchema,
  AiModPatch: AiModPatchSchema,
  ModMeta: ModMetaSchema,
  SceneDef: SceneDefSchema,
  SceneProp: ScenePropSchema,
  SceneNpc: SceneNpcSchema,
  SceneChest: SceneChestSchema,
  ScenePortal: ScenePortalSchema,
  SceneTrigger: SceneTriggerSchema,
  SceneLight: SceneLightSchema,
  SceneAtmosphere: SceneAtmosphereSchema,
  SceneVfxEmitter: SceneVfxEmitterSchema,
  TerrainEditConfig: TerrainEditConfigSchema,
  CharacterDef: CharacterDefSchema,
  SkillDef: SkillDefSchema,
  SkillVfxConfig: SkillVfxConfigSchema,
  SkillVfxLayer: SkillVfxLayerSchema,
  ItemDef: ItemDefSchema,
  BattleDef: BattleDefSchema,
  ShopDef: ShopDefSchema,
  EventGraph: EventGraphSchema,
  CustomTableDef: CustomTableDefSchema,
  BuffDef: BuffDefSchema,
  ModSettingEntry: ModSettingEntrySchema,
};

const ASSET_CATEGORIES = ['prefab', 'scene', 'bgm', 'sfx', 'portrait', 'icon', 'mod_asset'] as const;

export const AI_EDITOR_TOOLS: AiToolDefinition[] = [
  {
    name: 'get_mod_overview',
    description:
      'Returns a compact index of the open MOD: meta, start config, enum value lists, and every scene / character / skill / item / battle / shop / event / script id with key fields. Call this first.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_entity',
    description:
      'Returns the full JSON definition of one or more entities. kind=meta|startConfig need no id. Pass id for one entity, or ids (up to 12) to batch-read multiple entities of the same kind in a single call. kind=script uses the script key (e.g. "index", "events/intro") and returns its TypeScript source.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: [...ENTITY_KINDS] },
        id: { type: 'string', description: 'Entity id (or script key).' },
        ids: {
          type: 'array',
          items: { type: 'string' },
          maxItems: 12,
          description: 'Optional list of up to 12 entity ids (or script keys) to fetch in one batch.',
        },
      },
      required: ['kind'],
      additionalProperties: false,
    },
  },
  {
    name: 'search_mod',
    description:
      'Case-insensitive text search across entity ids, names, dialogue text and TypeScript scripts. Returns matching locations.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_schema',
    description: `Returns the JSON Schema of a MOD data type so you can write valid objects. type is one of: ${Object.keys(SCHEMA_TYPES).join(', ')}.`,
    parameters: {
      type: 'object',
      properties: { type: { type: 'string', enum: Object.keys(SCHEMA_TYPES) } },
      required: ['type'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_docs',
    description:
      'Reads JYX3 MOD development documentation. source=mod_guide: this project\'s AGENTS.md authoring guide (pass section number/heading, or query). source=sdk_types: the `jyx3` SDK TypeScript declarations (pass query = type/hook/function name; no query lists names). source=handbook: the Chinese creator handbook (pass section heading or query). Use it before writing scripts, EventGraphs or unfamiliar data.',
    parameters: {
      type: 'object',
      properties: {
        source: { type: 'string', enum: [...AI_DOC_SOURCES] },
        section: { type: 'string', description: 'Section number (e.g. "6") or heading text.' },
        query: { type: 'string', description: 'Keyword to search for.' },
      },
      required: ['source'],
      additionalProperties: false,
    },
  },
  {
    name: 'validate_mod',
    description: 'Runs the MOD validator on the current editor state and returns errors and warnings.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_vfx_prefabs',
    description:
      'Lists available skill VFX prefabs (built-in and MOD custom catalogs) so you can compose castVfx / blockVfx / blockVfxAdd layers with real prefabIds. Returns up to 40 matches.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword filter (e.g. "ice", "fire", "slash", "heal").' },
        group: { type: 'string', description: 'Optional catalog group filter.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_builtin_assets',
    description:
      'Lists real built-in or MOD assets so you do not guess URLs or IDs. category is one of: prefab (3D GLB props), scene (GLB base maps), bgm, sfx, portrait, icon, mod_asset. Returns up to 40 matches.',
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: [...ASSET_CATEGORIES] },
        query: { type: 'string', description: 'Optional keyword filter.' },
      },
      required: ['category'],
      additionalProperties: false,
    },
  },
  {
    name: 'apply_mod_patch',
    description: [
      'Applies an AiModPatch to the open MOD. All operations are applied atomically as ONE undoable editor step.',
      'The patch is rejected (nothing changes) if any operation fails schema validation, script syntax check, or the result would add new validator errors; fix and retry.',
      'Operation shapes ("op" field): updateMeta{meta}, updateStartConfig{startSceneId?,protagonistId?,startingSilver?,startingPartyIds?,startingItems?},',
      'upsertScene{scene}, patchScene{sceneId,patch}, deleteScene{sceneId}, applyTerrainStamps{sceneId,stamps},',
      'upsertProp{sceneId,prop}, deleteProp{sceneId,propId}, upsertNpc{sceneId,npc}, deleteNpc{sceneId,npcId},',
      'upsertChest{sceneId,chest}, deleteChest{sceneId,chestId}, upsertPortal{sceneId,portal}, deletePortal{sceneId,portalId},',
      'upsertTrigger{sceneId,trigger}, deleteTrigger{sceneId,triggerId}, upsertLight{sceneId,light}, deleteLight{sceneId,lightId}, setBattleGridCells{sceneId,cells,gridConfig?,replace?},',
      'upsertCharacter{character}, patchCharacter{characterId,patch}, deleteCharacter{characterId},',
      'upsertSkill{skill}, patchSkill{skillId,patch}, deleteSkill{skillId},',
      'upsertItem{item}, patchItem{itemId,patch}, deleteItem{itemId},',
      'upsertBattle{battle}, patchBattle{battleId,patch}, deleteBattle{battleId},',
      'upsertShop{shop}, patchShop{shopId,patch}, deleteShop{shopId},',
      'upsertEvent{event}, patchEventNode{eventId,nodeId,patch}, deleteEvent{eventId},',
      'upsertCustomTable{table}, deleteCustomTable{tableId}, upsertCustomTableRow{tableId,row}, deleteCustomTableRow{tableId,rowId},',
      'upsertBuff{buff}, deleteBuff{buffId}, updateRules{rules}, updateSettings{settings}, updateUiTerms{uiTerms,replace?}, updateJyx2Meta{jyx2Meta},',
      'setScript{key,code}, deleteScript{key}.',
      'Prefer patch* operations when tweaking existing objects; upsert* replaces the whole object. Use get_schema for exact field lists.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'One-line summary of the change, in the user language.' },
        operations: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: { op: { type: 'string' } },
            required: ['op'],
            additionalProperties: true,
          },
        },
      },
      required: ['summary', 'operations'],
      additionalProperties: false,
    },
  },
];

export interface AiEditorSystemPrompt {
  /** Stable part (instructions + MOD authoring guide), sent first so providers can cache it. */
  prefix: string;
  /** Per-step part: open MOD and editor state. */
  dynamic: string;
}

export function buildAiEditorSystemPrompt(
  ctx: AiEditorContext,
  mod: ModPackage,
  activeSkillId?: string
): AiEditorSystemPrompt {
  const instructions = [
    'You are the built-in AI assistant of XiaStart STUDIO (侠启STUDIO), the MOD editor of JYX3, a 3D wuxia tactical RPG engine.',
    'You help the creator inspect and edit the MOD that is open in the editor, using the provided tools.',
    '',
    'How to work:',
    '- Read before you write: use get_mod_overview, get_entity, search_mod, list_vfx_prefabs, list_builtin_assets and get_schema to learn ids and exact shapes. Never invent ids that are referenced but do not exist.',
    '- Be step-efficient: issue independent read tool calls in parallel in a single turn and use get_entity with `ids` to batch-read multiple entities at once instead of reading one by one.',
    '- Continuity: when the user asks you to continue (e.g. "继续" / "continue"), review the prior assistant messages and tool results in conversation history and resume directly from the next unfinished step—never repeat already-completed reads or patches.',
    '- Follow the MOD authoring guide below. Before writing TypeScript scripts, look up the SDK APIs you use with read_docs (sdk_types); for other topics read the remaining guide sections or the handbook.',
    '- Make changes only with apply_mod_patch. Batch related operations into one patch. If a patch is rejected, read the errors, fix them, and retry (at most a few times).',
    '- Prefer patchCharacter/patchSkill/patchItem/patchBattle/patchShop/patchEventNode/patchScene when editing existing items; upsert* replaces the whole object.',
    '- Coordinates are meters, right-handed Y-up, ground is usually y = 0. Enum fields must use values from get_mod_overview.enums.',
    '- EventGraph: at least one node with type "start"; next / outputs / choices[].nextNodeId must point to nodes of the same event.',
    '- TypeScript scripts live in scripts (setScript key/code) and use the jyx3 SDK (defineMod((sdk) => ...)); keep existing exports working.',
    '- New user-visible strings in the MOD content should follow the MOD language (usually Chinese).',
    '- If the request is ambiguous or destructive (deleting a lot of content), ask a short question instead of guessing.',
    '- After changes, briefly tell the user what changed and where to see it in the editor. Changes can be undone with Ctrl+Z.',
    '- Reply in the same language the user writes in. Keep replies short; use Markdown lists when helpful.',
  ];
  const lines = [
    `Open MOD: "${mod.meta.name}" (id ${mod.meta.id}, v${mod.meta.version}); ${mod.scenes.length} scenes, ${mod.characters.length} characters, ${mod.events.length} events, ${Object.keys(mod.scripts ?? {}).length} scripts.`,
    `Editor state: active tab "${ctx.activeTab}"` +
      (ctx.selectedSceneId ? `, selected scene "${ctx.selectedSceneId}"` : '') +
      (ctx.selectedEventId ? `, selected event "${ctx.selectedEventId}"` : '') +
      (ctx.selectedScriptKey ? `, open script "${ctx.selectedScriptKey}"` : '') +
      (ctx.activeDataTable ? `, data table "${ctx.activeDataTable}"` : '') +
      (ctx.selectedCharacterId ? `, character "${ctx.selectedCharacterId}"` : '') +
      (ctx.selectedSkillId ? `, skill "${ctx.selectedSkillId}"` : '') +
      (ctx.selectedItemId ? `, item "${ctx.selectedItemId}"` : '') +
      (ctx.selectedBattleId ? `, battle "${ctx.selectedBattleId}"` : '') +
      (ctx.selectedShopId ? `, shop "${ctx.selectedShopId}"` : '') +
      (ctx.selectedCustomRowId ? `, custom row "${ctx.selectedCustomRowId}"` : '') +
      (ctx.selection ? `, selection ${ctx.selection}` : '') +
      '.',
  ];
  if (ctx.uiLocale) lines.push(`Editor UI language: ${ctx.uiLocale}.`);
  const skill = getAiEditorSkillById(activeSkillId);
  if (skill) {
    lines.push('', `# Active Skill: ${skill.title} (${skill.id})`, skill.systemGuidance);
  }
  return {
    prefix: `${instructions.join('\n')}\n\n${buildPromptGuideExcerpt(mod)}`,
    dynamic: `# Current session\n${lines.join('\n')}`,
  };
}

function clip(text: string, limit = AI_TOOL_OUTPUT_LIMIT): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n…[truncated ${text.length - limit} chars; request a narrower entity]`;
}

function toJson(value: unknown): string {
  return clip(JSON.stringify(value, null, 1));
}

function getEntity(mod: ModPackage, kind: EntityKind, id: string | undefined): unknown {
  const byId = <T extends { id: string }>(list: T[] | undefined, label: string): T => {
    const found = (list ?? []).find((x) => x.id === id);
    if (!found) {
      const ids = (list ?? []).map((x) => x.id);
      throw new Error(
        `No ${label} with id "${id ?? ''}". Existing ids: ${ids.slice(0, 80).join(', ')}${ids.length > 80 ? ', …' : ''}`
      );
    }
    return found;
  };
  switch (kind) {
    case 'meta':
      return mod.meta;
    case 'startConfig':
      return {
        startSceneId: mod.startSceneId,
        protagonistId: mod.protagonistId,
        startingSilver: mod.startingSilver,
        startingPartyIds: mod.startingPartyIds,
        startingItems: mod.startingItems,
        entryScript: mod.entryScript,
      };
    case 'scene':
      return byId(mod.scenes, 'scene');
    case 'character':
      return byId(mod.characters, 'character');
    case 'skill':
      return byId(mod.skills, 'skill');
    case 'item':
      return byId(mod.items, 'item');
    case 'battle':
      return byId(mod.battles, 'battle');
    case 'shop':
      return byId(mod.shops, 'shop');
    case 'event':
      return byId(mod.events, 'event');
    case 'customTable':
      return byId(mod.customTables, 'custom table');
    case 'script': {
      const scripts = mod.scripts ?? {};
      if (!id || !Object.prototype.hasOwnProperty.call(scripts, id)) {
        throw new Error(`No script "${id ?? ''}". Existing keys: ${Object.keys(scripts).join(', ') || '(none)'}`);
      }
      return { key: id, code: scripts[id] };
    }
  }
}

export function searchMod(mod: ModPackage, query: string, limit = 60): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: string[] = [];
  const add = (line: string) => {
    if (hits.length < limit) hits.push(line);
  };
  const check = (where: string, ...fields: Array<string | undefined>) => {
    if (fields.some((f) => f && f.toLowerCase().includes(q))) add(where);
  };
  for (const sc of mod.scenes) {
    check(`scene ${sc.id} (${sc.name})`, sc.id, sc.name, sc.subtitle);
    for (const n of sc.npcs) check(`scene ${sc.id} > npc ${n.id} (${n.displayName ?? n.characterId})`, n.id, n.displayName, n.characterId, n.eventId);
    for (const c of sc.chests) check(`scene ${sc.id} > chest ${c.id} (${c.name})`, c.id, c.name);
    for (const p of sc.portals) check(`scene ${sc.id} > portal ${p.id}`, p.id, p.targetSceneId);
    for (const tr of sc.triggers) check(`scene ${sc.id} > trigger ${tr.id}`, tr.id, tr.eventId);
    for (const p of sc.props) check(`scene ${sc.id} > prop ${p.id} (${p.kind})`, p.id, p.kind);
  }
  for (const c of mod.characters) check(`character ${c.id} (${c.name})`, c.id, c.name);
  for (const s of mod.skills) check(`skill ${s.id} (${s.name})`, s.id, s.name);
  for (const it of mod.items) check(`item ${it.id} (${it.name})`, it.id, it.name);
  for (const b of mod.battles) check(`battle ${b.id} (${b.name})`, b.id, b.name);
  for (const s of mod.shops) check(`shop ${s.id} (${s.name})`, s.id, s.name);
  for (const ev of mod.events) {
    check(`event ${ev.id} (${ev.name})`, ev.id, ev.name);
    for (const node of ev.nodes) {
      const text = JSON.stringify(node.data ?? {});
      if (text.toLowerCase().includes(q)) add(`event ${ev.id} > node ${node.id} (${node.type}): ${text.slice(0, 160)}`);
    }
  }
  for (const [key, code] of Object.entries(mod.scripts ?? {})) {
    if (key.toLowerCase().includes(q)) add(`script ${key}`);
    const lines = code.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(q)) add(`script ${key}:${i + 1}: ${lines[i].trim().slice(0, 160)}`);
    }
  }
  if (hits.length >= limit) hits.push(`…more than ${limit} matches; refine the query`);
  return hits;
}

function issueKey(i: ValidationIssue): string {
  return `${i.path}|${i.message}`;
}

function formatIssues(list: ValidationIssue[], max = 40): string[] {
  const out = list.slice(0, max).map((i) => `${i.path}: ${i.message}`);
  if (list.length > max) out.push(`…and ${list.length - max} more`);
  return out;
}

export interface AiToolExecution {
  output: string;
  isError: boolean;
  change?: AiAppliedChange;
}

/** Executes one tool call against the host. Never throws: errors are returned to the model. */
export async function executeAiEditorTool(host: AiEditorAgentHost, call: AiToolCall): Promise<AiToolExecution> {
  try {
    if (call.rawArguments !== undefined) {
      throw new Error(`Arguments are not a valid JSON object: ${call.rawArguments.slice(0, 200)}`);
    }
    const args = call.arguments;
    const mod = host.getMod();
    switch (call.name) {
      case 'get_mod_overview': {
        const v = validateMod(mod);
        return {
          output: toJson({
            ...buildAiContextSnapshot(mod),
            scriptKeys: Object.keys(mod.scripts ?? {}),
            customTableIds: (mod.customTables ?? []).map((t) => t.id),
            validation: { errors: v.errors.length, warnings: v.warnings.length },
          }),
          isError: false,
        };
      }
      case 'get_entity': {
        const kind = String(args.kind ?? '') as EntityKind;
        if (!ENTITY_KINDS.includes(kind)) throw new Error(`Unknown kind "${kind}"`);
        if (Array.isArray(args.ids) && args.ids.length > 0) {
          const ids = args.ids.slice(0, 12).map((v) => String(v));
          const items = ids.map((itemId) => {
            try {
              return { id: itemId, ok: true, data: getEntity(mod, kind, itemId) };
            } catch (e) {
              return { id: itemId, ok: false, error: (e as Error)?.message ?? String(e) };
            }
          });
          return { output: toJson({ kind, items }), isError: false };
        }
        const id = typeof args.id === 'string' ? args.id : undefined;
        return { output: toJson(getEntity(mod, kind, id)), isError: false };
      }
      case 'search_mod': {
        const hits = searchMod(mod, String(args.query ?? ''));
        return { output: hits.length ? hits.join('\n') : 'No matches.', isError: false };
      }
      case 'get_schema': {
        const type = String(args.type ?? '');
        const schema = SCHEMA_TYPES[type];
        if (!schema) throw new Error(`Unknown type "${type}". Use one of: ${Object.keys(SCHEMA_TYPES).join(', ')}`);
        const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
        return { output: clip(JSON.stringify(json)), isError: false };
      }
      case 'read_docs': {
        const text = await readAiDocs(
          mod,
          {
            source: String(args.source ?? ''),
            section: typeof args.section === 'string' ? args.section : undefined,
            query: typeof args.query === 'string' ? args.query : undefined,
          },
          host.loadHandbook
        );
        return { output: clip(text), isError: false };
      }
      case 'list_vfx_prefabs': {
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
        const group = typeof args.group === 'string' ? args.group.trim().toLowerCase() : '';
        const all = host.listVfxPrefabs ? await host.listVfxPrefabs({ query, group }) : [];
        const filtered = all.filter((p) => {
          if (group && !(p.group ?? '').toLowerCase().includes(group)) return false;
          if (query && !`${p.id} ${p.name} ${p.group ?? ''}`.toLowerCase().includes(query)) return false;
          return true;
        });
        return {
          output: toJson({
            totalMatched: filtered.length,
            prefabs: filtered.slice(0, 40),
            ...(filtered.length > 40 ? { note: 'Showing first 40; pass a narrower query/group.' } : {}),
          }),
          isError: false,
        };
      }
      case 'list_builtin_assets': {
        const category = String(args.category ?? '');
        if (!ASSET_CATEGORIES.includes(category as (typeof ASSET_CATEGORIES)[number])) {
          throw new Error(`Unknown category "${category}". Use one of: ${ASSET_CATEGORIES.join(', ')}`);
        }
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
        const all = host.listBuiltinAssets ? await host.listBuiltinAssets({ category, query }) : [];
        const filtered = all.filter(
          (a) => !query || `${a.id} ${a.name} ${a.url ?? ''}`.toLowerCase().includes(query)
        );
        return {
          output: toJson({
            category,
            totalMatched: filtered.length,
            assets: filtered.slice(0, 40),
            ...(filtered.length > 40 ? { note: 'Showing first 40; pass a narrower query.' } : {}),
          }),
          isError: false,
        };
      }
      case 'validate_mod': {
        const v = validateMod(mod);
        return {
          output: toJson({ valid: v.valid, errors: formatIssues(v.errors), warnings: formatIssues(v.warnings, 20) }),
          isError: false,
        };
      }
      case 'apply_mod_patch': {
        const operations = args.operations;
        if (!Array.isArray(operations) || operations.length === 0) {
          throw new Error('operations must be a non-empty array');
        }
        const summary = typeof args.summary === 'string' ? args.summary : undefined;
        const baseline = new Set(validateMod(mod).errors.map(issueKey));
        const res = applyAiModPatch(mod, { summary, operations });
        if (!res.ok) {
          return { output: `Patch rejected, nothing was changed: ${res.error}`, isError: true };
        }
        const newErrors = res.validation.errors.filter((e) => !baseline.has(issueKey(e)));
        if (newErrors.length) {
          return {
            output: [
              'Patch rejected, nothing was changed: it would add validator errors:',
              ...formatIssues(newErrors),
            ].join('\n'),
            isError: true,
          };
        }
        const change: AiAppliedChange = {
          summary: res.summary,
          operationsApplied: res.operationsApplied,
          touchedSceneId: res.touchedSceneId,
          touchedEventId: res.touchedEventId,
        };
        host.applyMod(res.mod, change);
        return {
          output: toJson({
            applied: true,
            operationsApplied: res.operationsApplied,
            summary: res.summary,
            remainingErrors: res.validation.errors.length,
            warnings: formatIssues(res.validation.warnings, 10),
          }),
          isError: false,
          change,
        };
      }
      default:
        throw new Error(`Unknown tool "${call.name}"`);
    }
  } catch (err) {
    return { output: `Error: ${(err as Error)?.message ?? String(err)}`, isError: true };
  }
}

export type AiAgentEvent =
  | { type: 'assistant'; text: string; toolCalls: AiToolCall[] }
  | { type: 'tool'; call: AiToolCall; result: AiToolExecution };

export const DEFAULT_AI_MAX_STEPS = 32;

const READ_ONLY_TOOLS = new Set([
  'get_mod_overview',
  'get_entity',
  'search_mod',
  'get_schema',
  'read_docs',
  'list_vfx_prefabs',
  'list_builtin_assets',
  'validate_mod',
]);

function stableToolSignature(name: string, args: Record<string, unknown>): string {
  const keys = Object.keys(args).sort();
  const normalized: Record<string, unknown> = {};
  for (const k of keys) normalized[k] = args[k];
  return `${name}:${JSON.stringify(normalized)}`;
}

/**
 * Ensures message history is strictly well-formed before sending to any OpenAI/Anthropic provider:
 * - Repairs orphaned tool_calls without matching tool results (e.g. after Stop or network drop).
 * - Inserts a brief assistant checkpoint if a legacy/paused `role: 'tool'` message is followed by `role: 'user'`.
 * - Compacts oversized (>4000 char) historical read-only tool outputs older than the recent 6 messages.
 */
export function prepareAiHistoryForRequest(messages: AiChatMessage[]): AiChatMessage[] {
  const repaired: AiChatMessage[] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === 'user' && repaired.length > 0 && repaired[repaired.length - 1].role === 'tool') {
      repaired.push({
        role: 'assistant',
        content: '（上一轮执行到此处暂停，以上为已完成工具调用的结果，接下来从断点继续。）',
      });
    }
    repaired.push(m);
    if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
      const answered = new Set<string>();
      let j = i + 1;
      while (j < messages.length && messages[j].role === 'tool') {
        answered.add((messages[j] as Extract<AiChatMessage, { role: 'tool' }>).toolCallId);
        j++;
      }
      for (const tc of m.toolCalls) {
        if (!answered.has(tc.id)) {
          repaired.push({
            role: 'tool',
            toolCallId: tc.id,
            name: tc.name,
            content: '[Tool execution interrupted before completion]',
          });
        }
      }
    }
  }

  const recentStart = Math.max(0, repaired.length - 6);
  return repaired.map((m, idx) => {
    if (
      idx < recentStart &&
      m.role === 'tool' &&
      m.name !== 'apply_mod_patch' &&
      m.content.length > 4000
    ) {
      return {
        ...m,
        content: `${m.content.slice(0, 1200)}\n…[earlier ${m.name} output compacted from ${m.content.length} chars; re-read only if modified]`,
      };
    }
    return m;
  });
}

function buildFallbackCheckpointSummary(produced: AiChatMessage[], changes: AiAppliedChange[]): string {
  const toolCounts = new Map<string, number>();
  for (const m of produced) {
    if (m.role === 'tool') {
      toolCounts.set(m.name, (toolCounts.get(m.name) ?? 0) + 1);
    }
  }
  const lines = ['本轮已达单轮步数上限，先保存当前进度断点：'];
  if (changes.length > 0) {
    lines.push('已完成修改：');
    for (const ch of changes) {
      for (const s of ch.summary) lines.push(`- ${s}`);
    }
  }
  if (toolCounts.size > 0) {
    const summary = Array.from(toolCounts.entries())
      .map(([k, v]) => `${k} ×${v}`)
      .join('、');
    lines.push(`已执行工具：${summary}。`);
  }
  lines.push('点击「继续执行」或回复「继续」，我将从当前断点接着完成剩余步骤。');
  return lines.join('\n');
}

export interface RunAiEditorTurnOptions {
  settings: AiProviderSettings;
  host: AiEditorAgentHost;
  /** Conversation so far, including the new user message as the last entry. */
  history: AiChatMessage[];
  /** Optional active built-in skill id whose domain guidance is injected into the system prompt. */
  activeSkillId?: string;
  onEvent?: (event: AiAgentEvent) => void;
  /** Called at the start of each agent step (1-indexed). */
  onStep?: (step: number, maxSteps: number) => void;
  /** Called immediately as each assistant/tool message is finalized so callers can persist progress incrementally. */
  onMessage?: (message: AiChatMessage) => void;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  /** Safety cap on model round-trips per user message. */
  maxSteps?: number;
  /** Override for tests. */
  complete?: typeof requestAiCompletion;
}

export interface RunAiEditorTurnResult {
  /** New messages produced in this turn (assistant + tool), to append to the history. */
  messages: AiChatMessage[];
  changes: AiAppliedChange[];
  stoppedAtStepLimit: boolean;
  usage: { inputTokens: number; outputTokens: number };
}

function abortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

export async function runAiEditorTurn(opts: RunAiEditorTurnOptions): Promise<RunAiEditorTurnResult> {
  const complete = opts.complete ?? requestAiCompletion;
  const maxSteps = opts.maxSteps ?? DEFAULT_AI_MAX_STEPS;
  const produced: AiChatMessage[] = [];
  const changes: AiAppliedChange[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };
  const readCache = new Set<string>();

  const pushMessage = (msg: AiChatMessage) => {
    produced.push(msg);
    opts.onMessage?.(msg);
  };

  for (let step = 0; step < maxSteps; step++) {
    if (opts.signal?.aborted) throw abortError();
    opts.onStep?.(step + 1, maxSteps);
    const system = buildAiEditorSystemPrompt(opts.host.getEditorContext(), opts.host.getMod(), opts.activeSkillId);
    const requestMessages = prepareAiHistoryForRequest([...opts.history, ...produced]);
    const result: AiCompletionResult = await complete(
      opts.settings,
      {
        systemPrefix: system.prefix,
        system: system.dynamic,
        messages: requestMessages,
        tools: AI_EDITOR_TOOLS,
      },
      { fetchImpl: opts.fetchImpl, signal: opts.signal }
    );
    usage.inputTokens += result.usage?.inputTokens ?? 0;
    usage.outputTokens += result.usage?.outputTokens ?? 0;

    const assistant: AiChatMessage = {
      role: 'assistant',
      content: result.text,
      ...(result.toolCalls.length ? { toolCalls: result.toolCalls } : {}),
      ...(result.reasoningContent !== undefined ? { reasoningContent: result.reasoningContent } : {}),
      ...(result.thinkingBlocks?.length ? { thinkingBlocks: result.thinkingBlocks } : {}),
    };
    pushMessage(assistant);
    opts.onEvent?.({ type: 'assistant', text: result.text, toolCalls: result.toolCalls });

    if (!result.toolCalls.length) {
      return { messages: produced, changes, stoppedAtStepLimit: false, usage };
    }
    for (const call of result.toolCalls) {
      if (opts.signal?.aborted) throw abortError();
      const isRead = READ_ONLY_TOOLS.has(call.name) && call.rawArguments === undefined;
      const sig = isRead ? stableToolSignature(call.name, call.arguments) : '';
      let exec: AiToolExecution;
      if (isRead && readCache.has(sig)) {
        exec = {
          output:
            '[Already fetched with identical arguments earlier in this turn and no MOD patch was applied since. Reuse the previous result above and proceed to the next step.]',
          isError: false,
        };
      } else {
        exec = await executeAiEditorTool(opts.host, call);
        if (isRead && !exec.isError) {
          readCache.add(sig);
        } else if (call.name === 'apply_mod_patch' && !exec.isError) {
          readCache.clear();
        }
      }
      if (exec.change) changes.push(exec.change);
      pushMessage({ role: 'tool', toolCallId: call.id, name: call.name, content: exec.output });
      opts.onEvent?.({ type: 'tool', call, result: exec });
    }
  }

  // Hit step cap while still executing tools: run one final tool-less checkpoint wrap-up
  // so conversation history NEVER ends on a dangling `role: 'tool'` message.
  if (produced.length > 0 && produced[produced.length - 1].role === 'tool' && !opts.signal?.aborted) {
    let summaryText = '';
    try {
      const system = buildAiEditorSystemPrompt(opts.host.getEditorContext(), opts.host.getMod(), opts.activeSkillId);
      const wrapupMessages = prepareAiHistoryForRequest([
        ...opts.history,
        ...produced,
        {
          role: 'user',
          content:
            '已到达单轮步数上限，请不要再调用工具，用简洁要点总结：1) 已完成哪些读取/修改；2) 剩余待办与下一步将要做什么，方便用户继续执行时无缝衔接。',
        },
      ]);
      const wrap = await complete(
        opts.settings,
        {
          systemPrefix: system.prefix,
          system: system.dynamic,
          messages: wrapupMessages,
          tools: [],
        },
        { fetchImpl: opts.fetchImpl, signal: opts.signal }
      );
      usage.inputTokens += wrap.usage?.inputTokens ?? 0;
      usage.outputTokens += wrap.usage?.outputTokens ?? 0;
      if (wrap.text.trim()) {
        summaryText = wrap.text.trim();
      }
    } catch {
      // Fallback to deterministic progress checkpoint below
    }
    const finalSummary = summaryText || buildFallbackCheckpointSummary(produced, changes);
    pushMessage({ role: 'assistant', content: finalSummary });
    opts.onEvent?.({ type: 'assistant', text: finalSummary, toolCalls: [] });
  }

  return { messages: produced, changes, stoppedAtStepLimit: true, usage };
}
