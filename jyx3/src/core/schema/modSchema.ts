import { z } from 'zod';

export const Vec3Schema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
});
export type Vec3 = z.infer<typeof Vec3Schema>;

export const SkillCoverTypeSchema = z.enum([
  'POINT',
  'LINE',
  'CROSS',
  'RECT',
  'RHOMBUS',
]);
export type SkillCoverType = z.infer<typeof SkillCoverTypeSchema>;

export const SkillCategorySchema = z.enum([
  'quanzhang',
  'yujian',
  'shuadao',
  'qimen',
  'anqi',
  'neigong',
  'heal',
  'poison',
]);
export type SkillCategory = z.infer<typeof SkillCategorySchema>;

export const SkillVfxStyleSchema = z.enum([
  'slash',
  'palm',
  'beam',
  'sword_rain',
  'poison_mist',
  'golden_heal',
  'frost',
  'flame',
]);
export type SkillVfxStyle = z.infer<typeof SkillVfxStyleSchema>;

export const SkillVfxLayerSchema = z.object({
  prefabId: z.string().min(1),
  delay: z.number().min(0).default(0),
  offset: Vec3Schema.default({ x: 0, y: 0, z: 0 }),
  scale: z.number().min(0.05).max(30).default(1),
  duration: z.number().min(0).max(20).optional(),
});
export type SkillVfxLayer = z.infer<typeof SkillVfxLayerSchema>;

export const SkillVfxConfigSchema = z.object({
  primaryColor: z.string().optional(),
  secondaryColor: z.string().optional(),
  scale: z.number().min(0.25).max(4).optional(),
  speed: z.number().min(0.25).max(4).optional(),
  particleCount: z.number().int().min(4).max(48).optional(),
  textureUrl: z.string().optional(),
  modelUrl: z.string().optional(),
});
export type SkillVfxConfig = z.infer<typeof SkillVfxConfigSchema>;

export const SkillLevelEntrySchema = z.object({
  power: z.number(),
  /** 0 = only the caster's own cell. */
  castRange: z.number().int().min(0),
  coverSize: z.number().int().min(1),
  addMp: z.number().default(0),
  killMp: z.number().default(0),
});
export type SkillLevelEntry = z.infer<typeof SkillLevelEntrySchema>;

export const CustomSkillMotionClipsSchema = z.object({
  idle: z.string().min(1).optional(),
  move: z.string().min(1).optional(),
  attack: z.string().min(1).optional(),
  hurt: z.string().min(1).optional(),
  stun: z.string().min(1).optional(),
});
export type CustomSkillMotionClips = z.infer<typeof CustomSkillMotionClipsSchema>;

export const SkillDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: SkillCategorySchema,
  coverType: SkillCoverTypeSchema,
  castRange: z.number().int().min(0).max(15),
  coverSize: z.number().int().min(1).max(8),
  mpCost: z.number().int().min(0),
  tiliCost: z.number().int().min(0).default(5),
  basePower: z.number().int().min(0),
  levelBonus: z.number().int().min(0).default(28),
  poisonPower: z.number().int().min(0).default(0),
  healPower: z.number().int().min(0).default(0),
  detoxPower: z.number().int().min(0).default(0),
  vfxStyle: SkillVfxStyleSchema.default('slash'),
  vfxConfig: SkillVfxConfigSchema.optional(),
  animationDelay: z.number().min(0).optional(),
  castVfx: SkillVfxLayerSchema.optional(),
  blockVfx: SkillVfxLayerSchema.optional(),
  blockVfxAdd: SkillVfxLayerSchema.optional(),
  description: z.string().default(''),
  damageType: z.number().int().optional(),
  levels: z.array(SkillLevelEntrySchema).optional(),
  audio: z.string().optional(),
  audioDelay: z.number().min(0).optional(),
  audio2: z.string().optional(),
  audioDelay2: z.number().min(0).optional(),
  behitDelay: z.number().min(0).optional(),
  duration: z.number().min(0).optional(),
  weaponCode: z.number().int().optional(),
  isGhostShadowOn: z.boolean().optional(),
  ghostShadowColor: z.string().optional(),
  /**
   * Motion bank clip ids for this skill's battle stance (idle/attack/move/hurt/stun). Overrides the
   * bank's own lookup by skill id/name; -1 or a missing key keeps the default clip.
   */
  motion: z
    .object({
      idle: z.number().int().optional(),
      attack: z.number().int().optional(),
      move: z.number().int().optional(),
      hurt: z.number().int().optional(),
      stun: z.number().int().optional(),
    })
    .optional(),
  /**
   * Custom GLB animation clip names for this skill's battle stance (idle/move/attack/hurt/stun),
   * used by custom-rig characters (#1560).
   */
  customMotionClips: CustomSkillMotionClipsSchema.optional(),
  /**
   * Optional custom icon image (URL or MOD-relative `assets/...` path). Empty or omitted falls
   * back to the built-in category sprite art.
   */
  iconUrl: z.string().optional(),
});
export type SkillDef = z.infer<typeof SkillDefSchema>;

export const CharacterItemEntrySchema = z.object({
  itemId: z.string().min(1),
  count: z.number().int().min(1).default(1),
});

export const ItemTypeSchema = z.enum([
  'weapon',
  'armor',
  'consumable',
  'manual',
  'hidden_weapon',
  'quest',
]);
export type ItemType = z.infer<typeof ItemTypeSchema>;

export const ItemDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  iconId: z.string().default('scroll'),
  type: ItemTypeSchema,
  price: z.number().int().min(0).default(0),
  description: z.string().default(''),
  attack: z.number().int().default(0),
  defence: z.number().int().default(0),
  qinggong: z.number().int().default(0),
  maxHp: z.number().int().default(0),
  maxMp: z.number().int().default(0),
  hpRestore: z.number().int().default(0),
  mpRestore: z.number().int().default(0),
  tiliRestore: z.number().int().default(0),
  hurtRestore: z.number().int().default(0),
  poisonRestore: z.number().int().default(0),
  poisonAttack: z.number().int().default(0),
  healGain: z.number().int().optional(),
  usePoisonGain: z.number().int().optional(),
  dePoisonGain: z.number().int().optional(),
  antiPoisonGain: z.number().int().optional(),
  quanzhangGain: z.number().int().optional(),
  yujianGain: z.number().int().optional(),
  shuadaoGain: z.number().int().optional(),
  qimenGain: z.number().int().optional(),
  anqiGain: z.number().int().optional(),
  wuxueGain: z.number().int().optional(),
  pindeGain: z.number().int().optional(),
  grantsZuoyouhubo: z.boolean().optional(),
  /** Inner-force type a role gets once it finishes cultivating this manual (jyx2 ChangeMPType). */
  setsMpType: z.enum(['yin', 'yang', 'harmony']).optional(),
  teachesSkillId: z.string().optional(),
  onlySuitableRoleId: z.string().optional(),
  needCastration: z.boolean().optional(),
  /** Sex id(s) allowed to cultivate / use this item (see `rules.sexes`), e.g. `2` or `[1, 3]`. */
  needSexual: z.union([z.number().int().min(0), z.array(z.number().int().min(0)).min(1)]).optional(),
  needMpType: z.enum(['yin', 'yang', 'harmony']).optional(),
  conditions: z.record(z.string(), z.number()).optional(),
  makeItems: z.array(CharacterItemEntrySchema).optional(),
  needMaterialId: z.string().optional(),
  expForMakeItem: z.number().int().min(0).optional(),
  requiredStat: z
    .object({
      stat: z.enum([
        'iq',
        'quanzhang',
        'yujian',
        'shuadao',
        'qimen',
        'anqi',
        'maxMp',
        'attack',
        'qinggong',
        'heal',
        'dePoison',
        'usePoison',
      ]),
      min: z.number().int().min(0),
    })
    .optional(),
  expNeeded: z.number().int().min(1).default(120),
  consumable: z.boolean().default(true),
  jyx2ItemType: z.number().int().optional(),
  /**
   * The bag's "use" button uses this item without picking a role (any type). The engine runs the
   * `rpg.onUseItemNoTarget` hook; by default it runs `useScript`.
   */
  usableFromBag: z.boolean().optional(),
  /**
   * Script run when the item is used from the bag without a target: `events/<file>#<fn>`,
   * `lua:<key>` or `api:<name>` (called with `[itemId]`).
   */
  useScript: z.string().optional(),
});
export type ItemDef = z.infer<typeof ItemDefSchema>;

/** Absolute bound the schemas accept for role attributes; real limits come from `ModRules`. */
export const ROLE_ATTR_ABS_LIMIT = 1_000_000_000;

/** Engine meaning of a sex id: castration turns `male` into `eunuch`; story checks look for `female`. */
export type SexKind = 'male' | 'female' | 'eunuch' | 'other';
export interface SexDef {
  id: number;
  name: string;
  kind?: SexKind;
}
const LEGACY_SEX: Record<string, number> = { male: 0, female: 1, eunuch: 2 };
/** Int sex (JYX2 `Sexual`); the pre-2.0.10 strings `male` / `female` / `eunuch` map to 0 / 1 / 2. */
export function legacySexToInt(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  if (typeof value === 'string') {
    if (value in LEGACY_SEX) return LEGACY_SEX[value];
    const n = Number(value);
    if (value.trim() !== '' && Number.isFinite(n)) return Math.max(0, Math.trunc(n));
  }
  return 0;
}
/** Role / character sex: an int id from `rules.sexes` (classic 0 male, 1 female, 2 eunuch). */
export const SexSchema = z.preprocess(
  (v) => (v === undefined ? undefined : legacySexToInt(v)),
  z.number().int().min(0).max(99).default(0)
);

/** Role attributes `ModRules.attrCaps` / `attrMins` may bound. */
export const RoleAttrKeySchema = z.enum([
  'maxHp', 'maxMp', 'tili', 'hurt', 'poison', 'attack', 'defence', 'qinggong', 'iq', 'heal',
  'usePoison', 'dePoison', 'antiPoison', 'quanzhang', 'yujian', 'shuadao', 'qimen', 'anqi',
  'wuxuechangshi', 'pinde', 'shengwang', 'attackPoison',
]);

export const CharacterSkillEntrySchema = z.object({
  skillId: z.string().min(1),
  level: z.number().int().min(1).max(99).default(1),
});

export const ModelStyleSchema = z.enum([
  'hero',
  'swordswoman',
  'elder',
  'monk',
  'bandit',
  'villain',
  'scholar',
  'merchant',
  'none',
]);
export type ModelStyle = z.infer<typeof ModelStyleSchema>;

export const CharacterDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  title: z.string().default('江湖侠士'),
  portraitId: z.string().default('0'),
  modelStyle: ModelStyleSchema.default('hero'),
  gltfUrl: z.string().optional(),
  sex: SexSchema,
  level: z.number().int().min(1).max(ROLE_ATTR_ABS_LIMIT).default(1),
  exp: z.number().int().min(0).default(0),
  maxHp: z.number().int().min(10).default(180),
  maxMp: z.number().int().min(0).default(120),
  mpType: z.enum(['yin', 'yang', 'harmony']).default('harmony'),
  attack: z.number().int().min(1).default(28),
  defence: z.number().int().min(0).default(20),
  qinggong: z.number().int().min(1).default(30),
  iq: z.number().int().min(1).max(ROLE_ATTR_ABS_LIMIT).default(65),
  heal: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(10),
  usePoison: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(0),
  dePoison: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(5),
  antiPoison: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(15),
  quanzhang: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(20),
  yujian: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(20),
  shuadao: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(15),
  qimen: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(10),
  anqi: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(10),
  wuxuechangshi: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(20),
  /** May be negative; the engine clamps it to `rules.attrMins.pinde`..`rules.attrCaps.pinde`. */
  pinde: z.number().int().min(-ROLE_ATTR_ABS_LIMIT).max(ROLE_ATTR_ABS_LIMIT).default(60),
  shengwang: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(0),
  attackPoison: z.number().int().min(0).max(ROLE_ATTR_ABS_LIMIT).default(0),
  zuoyouhubo: z.boolean().default(false),
  hpInc: z.number().int().min(1).default(18),
  skills: z.array(CharacterSkillEntrySchema).default([]),
  weaponId: z.string().optional(),
  armorId: z.string().optional(),
  items: z.array(CharacterItemEntrySchema).default([]),
  leaveEventId: z.string().optional(),
  bio: z.string().default(''),
  /** Optional one-line dialogue spoken when interacting with an NPC that has no bound event/script. */
  defaultDialogue: z.string().optional(),
});
export type CharacterDef = z.infer<typeof CharacterDefSchema>;

export const SceneThemeSchema = z.enum([
  'village',
  'bamboo',
  'manor',
  'world',
  'altar',
  'snow',
  'night_inn',
]);
export type SceneTheme = z.infer<typeof SceneThemeSchema>;

export const PropKindSchema = z.enum([
  'pavilion',
  'house',
  'gate',
  'pagoda',
  'bridge',
  'lantern',
  'banner',
  'altar',
  'pine',
  'bamboo',
  'rock',
  'water',
  'campfire',
  'blossom_tree',
]);
export type PropKind = z.infer<typeof PropKindSchema>;

export const WindSwayModeSchema = z.enum(['grass', 'tree_trunk', 'tree_leaf']);
export type WindSwayMode = z.infer<typeof WindSwayModeSchema>;

export const WindSwayConfigSchema = z.object({
  enabled: z.boolean().default(false),
  mode: WindSwayModeSchema.default('tree_leaf'),
  /** Displacement amplitude multiplier (world meters at normalized top height). */
  amplitude: z.number().min(0).max(2).optional(),
  /** Sway frequency multiplier (`1.0` = default breeze speed). */
  frequency: z.number().min(0.1).max(6).optional(),
  /** Extra high-frequency per-vertex flutter when `mode === 'tree_leaf'`. */
  leafFlutter: z.number().min(0).max(2).optional(),
  /** Local Y anchor where sway starts (`0` = model ground base). */
  baseY: z.number().optional(),
  /** Height over which sway ramps from 0 to full amplitude (auto-detected from model box when omitted). */
  heightScale: z.number().min(0.2).max(30).optional(),
});
export type WindSwayConfig = z.infer<typeof WindSwayConfigSchema>;

export const CustomMaterialShaderSchema = z.enum([
  'auto',
  'static',
  'leaf',
  'foliage',
  'grass',
  'character',
  'mktoon',
  'unlit',
]);
export type CustomMaterialShader = z.infer<typeof CustomMaterialShaderSchema>;

const MATERIAL_OVERRIDE_FIELDS = {
  shader: CustomMaterialShaderSchema.optional(),
  /** Shared texture path (e.g. `assets/textures/pine.png`) or URL. */
  map: z.string().optional(),
  /** Optional shared emissive map path or URL. */
  emissiveMap: z.string().optional(),
  color: z.string().optional(),
  emissive: z.string().optional(),
  emissiveIntensity: z.number().min(0).max(10).optional(),
  alphaTest: z.number().min(0).max(1).optional(),
  transparent: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
  doubleSide: z.boolean().optional(),
  repeat: z.tuple([z.number(), z.number()]).optional(),
  offset: z.tuple([z.number(), z.number()]).optional(),
  flipY: z.boolean().optional(),
  normalLift: z.number().min(0).max(0.98).optional(),
  wind: WindSwayConfigSchema.optional(),
  /** Explicitly opt this material in or out of camera-to-actor occlusion cutout. */
  occlusionCutout: z.boolean().optional(),
};

export const CustomMaterialDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  ...MATERIAL_OVERRIDE_FIELDS,
});
export type CustomMaterialDef = z.infer<typeof CustomMaterialDefSchema>;

export const MaterialSlotOverrideSchema = z.object({
  /** Reference to a reusable material definition in `ModPackage.materials`. */
  materialId: z.string().optional(),
  ...MATERIAL_OVERRIDE_FIELDS,
});
export type MaterialSlotOverride = z.infer<typeof MaterialSlotOverrideSchema>;

export const ScenePropSchema = z.object({
  id: z.string().min(1),
  name: z.string().default('摆件'),
  kind: PropKindSchema,
  gltfUrl: z.string().optional(),
  position: Vec3Schema,
  rotation: Vec3Schema.default({ x: 0, y: 0, z: 0 }),
  scale: Vec3Schema.default({ x: 1, y: 1, z: 1 }),
  colorTint: z.string().optional(),
  /** Optional custom emissive glow color (hex e.g. `#ffaa44`) applied on top of prop materials. */
  emissive: z.string().optional(),
  /** Optional custom emissive intensity multiplier (`0..20`, pairs with `emissive` or existing `emissiveMap`). */
  emissiveIntensity: z.number().min(0).max(20).optional(),
  /** Optional per-instance material slot overrides layered on top of `modelProfiles[gltfUrl]` (#1572). */
  materialOverrides: z.record(z.string(), MaterialSlotOverrideSchema).optional(),
  /**
   * Whether this prop blocks player movement (`true` = solid collider, `false` = walkthrough).
   * When omitted (`undefined`), grass/flowers/foliage/water/rugs/bridges default to non-collidable
   * while solid structures, trees, and rocks default to collidable.
   */
  collidable: z.boolean().optional(),
});
export type SceneProp = z.infer<typeof ScenePropSchema>;

const NON_COLLIDABLE_PROP_NAME_RE =
  /(?:^|[^a-z])(?:grass|tallgrass|shortgrass|seagrass|flower|flowers|wildflower|wildflowers|sunflower|bush|shrub|fern|weed|herb|plant|foliage|leaf|leaves|vine|moss|reed|lotus|lily|petal|meadow|lawn|carpet|rug|decal|shadow|water|pond|river|lake|bridge|road|path|floor|ground)(?:[^a-z]|$)|草|花|灌木|藤|苔|莲|荷|萍|叶|地毯/i;

/** Returns `true` when a prop should default to walkthrough (no collision blocker) unless explicitly enabled. */
export function isPropNonCollidableByDefault(prop: {
  kind?: string;
  name?: string;
  gltfUrl?: string;
}): boolean {
  if (prop.kind === 'water' || prop.kind === 'bridge') return true;
  const label = prop.name ?? '';
  if (label && NON_COLLIDABLE_PROP_NAME_RE.test(label)) return true;
  if (prop.gltfUrl) {
    const base = prop.gltfUrl.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') ?? '';
    if (base && NON_COLLIDABLE_PROP_NAME_RE.test(base)) return true;
  }
  return false;
}

/** Resolves effective collision state for a scene prop (explicit `collidable` always wins). */
export function resolvePropCollidable(prop: {
  kind?: string;
  name?: string;
  gltfUrl?: string;
  collidable?: boolean;
}): boolean {
  if (prop.collidable !== undefined) return prop.collidable;
  return !isPropNonCollidableByDefault(prop);
}

export const NpcBehaviorWaypointSchema = z.object({
  position: Vec3Schema,
  rotY: z.number().optional(),
  waitSec: z.number().min(0).max(300).optional(),
  moveAnimation: z.string().optional(),
  arriveAnimation: z.string().optional(),
});
export type NpcBehaviorWaypoint = z.infer<typeof NpcBehaviorWaypointSchema>;

export const NpcBehaviorSchema = z.object({
  enabled: z.boolean().default(true),
  trigger: z.enum(['auto', 'event']).default('auto'),
  loop: z.enum(['once', 'loop', 'pingpong']).default('once'),
  speed: z.number().min(0.1).max(30).default(2.2),
  turnSpeed: z.number().min(0.5).max(40).optional(),
  moveAnimation: z.string().default('walk'),
  arriveAnimation: z.string().optional(),
  snapToGround: z.boolean().default(true),
  waypoints: z.array(NpcBehaviorWaypointSchema).default([]),
});
export type NpcBehavior = z.infer<typeof NpcBehaviorSchema>;

export const SceneNpcSchema = z.object({
  id: z.string().min(1),
  characterId: z.string().min(1),
  displayName: z.string().optional(),
  position: Vec3Schema,
  rotY: z.number().default(0),
  scale: Vec3Schema.optional(),
  gltfUrl: z.string().optional(),
  /** Optional default action/idle animation clip name (`idle`, `walk`, `laying`, raw GLB clip name, `jyx2:...`, or `none` to hold frame 0). */
  idleAnimation: z.string().optional(),
  /** Optional waypoint movement & animation behavior script (#1570). */
  behavior: NpcBehaviorSchema.optional(),
  bakedOrigin: Vec3Schema.extend({ rotY: z.number().default(0) }).optional(),
  eventId: z.string().optional(),
  useItemEventId: z.string().optional(),
  enterEventId: z.string().optional(),
  eventIndex: z.number().int().optional(),
  entityKind: z.enum(['npc', 'chest', 'bed', 'object']).optional(),
  interactRadius: z.number().min(0.8).max(8).default(2.8),
  halfExtents: z.object({ x: z.number().positive(), z: z.number().positive() }).optional(),
  /** `false`: the player may walk through this character (default: a small body collider blocks). */
  collidable: z.boolean().optional(),
  hiddenByDefault: z.boolean().default(false),
  embeddedInScene: z.boolean().optional(),
  targetNodePaths: z.array(z.string()).optional(),
  mapPic: z.number().int().optional(),
  chestId: z.string().optional(),
  displayType: z.enum(['hide', 'setOpened']).optional(),
  prefabKey: z.string().optional(),
});
export type SceneNpc = z.infer<typeof SceneNpcSchema>;

export const SceneChestSchema = z.object({
  id: z.string().min(1),
  name: z.string().default('宝箱'),
  position: Vec3Schema,
  rotY: z.number().default(0),
  scale: Vec3Schema.optional(),
  gltfUrl: z.string().optional(),
  /** Optional default action/idle animation clip name (`idle`, `walk`, `laying`, raw GLB clip name, `jyx2:...`, or `none` to hold frame 0). */
  idleAnimation: z.string().optional(),
  bakedOrigin: Vec3Schema.extend({ rotY: z.number().default(0) }).optional(),
  items: z.array(CharacterItemEntrySchema).default([]),
  silver: z.number().int().min(0).default(0),
  eventId: z.string().optional(),
  useItemEventId: z.string().optional(),
  enterEventId: z.string().optional(),
  eventIndex: z.number().int().optional(),
  requiredFlag: z.string().optional(),
  embeddedInScene: z.boolean().optional(),
  targetNodePaths: z.array(z.string()).optional(),
  chestId: z.string().optional(),
  displayType: z.enum(['hide', 'setOpened']).optional(),
  prefabKey: z.string().optional(),
  isLocked: z.boolean().optional(),
});
export type SceneChest = z.infer<typeof SceneChestSchema>;

export const SceneNodeOverrideSchema = z.object({
  position: Vec3Schema.optional(),
  rotation: Vec3Schema.optional(),
  scale: Vec3Schema.optional(),
  visible: z.boolean().optional(),
  /** `false`: hold the node's embedded animation on its first frame (e.g. a statue exported with an idle clip). */
  animate: z.boolean().optional(),
  /** `false`: no body collider for this character node (see scene NPC `collidable`). */
  collidable: z.boolean().optional(),
  /** Optional emissive color override (hex) for this embedded GLB node. */
  emissive: z.string().optional(),
  /** Optional emissive intensity override (`0..20`) for this embedded GLB node. */
  emissiveIntensity: z.number().min(0).max(20).optional(),
});
export type SceneNodeOverride = z.infer<typeof SceneNodeOverrideSchema>;

/** Whether an override moves, scales or hides the node (`animate` / `collidable` alone do not). */
export function overridesNodeTransform(ov: SceneNodeOverride | undefined): boolean {
  return Boolean(ov && (ov.position || ov.rotation || ov.scale || ov.visible !== undefined));
}

export const ScenePortalSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  position: Vec3Schema,
  radius: z.number().min(0.8).max(8).default(2.6),
  targetSceneId: z.string().min(1),
  targetSpawn: Vec3Schema.extend({ rotY: z.number().default(0) }).optional(),
  requiredFlag: z.string().optional(),
  enterCondition: z.number().int().optional(),
  extraCommand: z.string().optional(),
  targetNodePaths: z.array(z.string()).optional(),
  hiddenByDefault: z.boolean().optional(),
  nodePath: z.string().optional(),
});
export type ScenePortal = z.infer<typeof ScenePortalSchema>;

export const SceneTriggerSchema = z.object({
  id: z.string().min(1),
  name: z.string().default('触发器'),
  position: Vec3Schema,
  radius: z.number().min(1).max(16).default(3),
  halfExtents: z.object({ x: z.number().positive(), z: z.number().positive() }).optional(),
  eventId: z.string().min(1),
  eventIndex: z.number().int().optional(),
  once: z.boolean().default(true),
  autoTrigger: z.boolean().default(true),
  targetNodePaths: z.array(z.string()).optional(),
});
export type SceneTrigger = z.infer<typeof SceneTriggerSchema>;

export const GridCellTypeSchema = z.enum([
  'walkable',
  'blocked',
  'player_spawn',
  'enemy_spawn',
]);
export type GridCellType = z.infer<typeof GridCellTypeSchema>;

export const WalkableCellOverrideSchema = z.enum(['walkable', 'blocked']);
export type WalkableCellOverride = z.infer<typeof WalkableCellOverrideSchema>;

export const WalkableAreaConfigSchema = z.object({
  cellSize: z.number().min(0.4).max(4).default(1.0),
  cells: z.record(z.string(), WalkableCellOverrideSchema).default({}),
  defaultY: z.number().optional(),
  autoUpdateFromObstacles: z.boolean().default(true),
});
export type WalkableAreaConfig = z.infer<typeof WalkableAreaConfigSchema>;

export const TerrainPaintLayerIdSchema = z.enum([
  'grass',
  'dirt',
  'stone',
  'sand',
  'rock',
  'snow',
]);
export type TerrainPaintLayerId = z.infer<typeof TerrainPaintLayerIdSchema>;

export const TerrainCustomLayerSchema = z.object({
  id: z.string().min(1).max(48),
  label: z.string().min(1).max(40),
  swatch: z.string().default('#7a9a58'),
  textureUrl: z.string().min(1),
  desc: z.string().optional(),
});
export type TerrainCustomLayer = z.infer<typeof TerrainCustomLayerSchema>;

export const TerrainBoundsSchema = z.object({
  minX: z.number(),
  maxX: z.number(),
  minZ: z.number(),
  maxZ: z.number(),
});
export type TerrainBounds = z.infer<typeof TerrainBoundsSchema>;

export const TerrainEditConfigSchema = z.object({
  gridSize: z.number().int().min(16).max(128).default(64),
  bounds: TerrainBoundsSchema.optional(),
  heightDeltas: z.record(z.string(), z.number()).default({}),
  splatWeights: z.record(z.string(), z.record(z.string(), z.number())).default({}),
  tileRepeat: z.number().min(2).max(40).default(10),
  /** Optional custom texture URL overrides for built-in layers (`grass`, `dirt`, `stone`, `sand`, `rock`, `snow`). */
  layerTextures: z.record(z.string(), z.string()).optional(),
  /** Optional custom terrain paint layers (max 8, alongside the 6 built-in layers). */
  customLayers: z.array(TerrainCustomLayerSchema).max(8).optional(),
});
export type TerrainEditConfig = z.infer<typeof TerrainEditConfigSchema>;

/** Compact `[x, y, z, rotY, scale]` transform tuple for a single GPU-instanced foliage tuft. */
export const FoliageInstanceTupleSchema = z.tuple([
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number(),
]);
export type FoliageInstanceTuple = z.infer<typeof FoliageInstanceTupleSchema>;

export const FoliageLayerSchema = z.object({
  speciesId: z.string().min(1),
  gltfUrl: z.string().optional(),
  colorTint: z.string().optional(),
  instances: z.array(FoliageInstanceTupleSchema).default([]),
});
export type FoliageLayer = z.infer<typeof FoliageLayerSchema>;

export const SceneFoliageConfigSchema = z.object({
  layers: z.array(FoliageLayerSchema).default([]),
});
export type SceneFoliageConfig = z.infer<typeof SceneFoliageConfigSchema>;

export const SceneWaterConfigSchema = z.object({
  gridSize: z.number().int().min(16).max(128).default(64),
  bounds: TerrainBoundsSchema.optional(),
  /** Sparse painted water surface cells `"gx,gz" -> waterSurfaceWorldY`. */
  cells: z.record(z.string(), z.number()).default({}),
  deepColor: z.string().default('#143c5e'),
  shallowColor: z.string().default('#3c8ca8'),
  opacity: z.number().min(0.1).max(1).default(0.84),
  waveScale: z.number().min(0.1).max(5).default(1.0),
  blockWalkable: z.boolean().default(true),
});
export type SceneWaterConfig = z.infer<typeof SceneWaterConfigSchema>;

export const SceneLightTypeSchema = z.enum(['point', 'spot', 'directional']);
export type SceneLightType = z.infer<typeof SceneLightTypeSchema>;

export const SceneLightSchema = z.object({
  id: z.string().min(1),
  name: z.string().default('灯光'),
  type: SceneLightTypeSchema.default('point'),
  position: Vec3Schema.default({ x: 0, y: 3, z: 0 }),
  /** Euler rotation in radians (local -Z is forward for spot/directional lights). */
  rotation: Vec3Schema.default({ x: -Math.PI / 3, y: 0, z: 0 }),
  color: z.string().default('#ffe3b3'),
  intensity: z.number().min(0).max(50).default(2.5),
  /** Effective range in meters (point & spot; 0 = unlimited). */
  distance: z.number().min(0).max(200).default(12),
  decay: z.number().min(0).max(4).default(1.5),
  /** Spot outer cone half-angle in degrees (1..89). */
  angleDeg: z.number().min(1).max(89).default(38),
  /** Spot soft edge penumbra (0..1). */
  penumbra: z.number().min(0).max(1).default(0.35),
  castShadow: z.boolean().default(false),
  enabled: z.boolean().default(true),
  /** Source GLB URL when imported from embedded `KHR_lights_punctual` lights. */
  sourceGltfUrl: z.string().optional(),
  sourceNodePath: z.string().optional(),
});
export type SceneLight = z.infer<typeof SceneLightSchema>;

export const BattleGridConfigSchema = z.object({
  cols: z.number().int().min(6).max(64).default(12),
  rows: z.number().int().min(6).max(64).default(10),
  cellSize: z.number().min(0.5).max(4).default(2.2),
  originX: z.number().default(-12),
  originZ: z.number().default(-10),
  cells: z.record(z.string(), GridCellTypeSchema).default({}),
  worldCells: z.record(z.string(), Vec3Schema).optional(),
  isRealBattlebox: z.boolean().optional(),
  playerSpawnOrder: z
    .array(z.object({ col: z.number().int(), row: z.number().int() }))
    .optional(),
  enemySpawnOrder: z
    .array(z.object({ col: z.number().int(), row: z.number().int() }))
    .optional(),
});
export type BattleGridConfig = z.infer<typeof BattleGridConfigSchema>;

/** Missing fields inherit the lighting of this specific scene, including its exported lights. */
export const AtmosphereParticleSchema = z.enum([
  'none', 'motes', 'blossom', 'snow', 'firefly', 'embers', 'dust', 'rain', 'hail',
]);
const tint = z.string().regex(/^#[0-9a-f]{6}$/i);
export const SceneAtmosphereSchema = z.object({
  sunElevation: z.number().min(4).max(88),
  sunAzimuth: z.number().min(0).max(360),
  sunIntensity: z.number().min(0).max(3),
  sunColor: tint,
  shadowStrength: z.number().min(0).max(1),
  exposure: z.number().min(0.5).max(2),
  contrast: z.number().min(0.7).max(1.35),
  saturation: z.number().min(0).max(1.8),
  tint,
  shadowTint: tint,
  vignette: z.number().min(0).max(0.65),
  sharpness: z.number().min(0).max(1),
  bloomStrength: z.number().min(0).max(1.5),
  ambientOcclusion: z.number().min(0).max(2),
  occlusionRadius: z.number().min(0.2).max(3),
  lightShafts: z.number().min(0).max(2),
  cloudShadows: z.number().min(0).max(1),
  aerialPerspective: z.number().min(0).max(0.6),
  fogDensity: z.number().min(0).max(0.05),
  windStrength: z.number().min(0).max(3),
  particleMode: AtmosphereParticleSchema,
  particleDensity: z.number().min(0).max(2),
}).partial();
export type SceneAtmosphere = z.infer<typeof SceneAtmosphereSchema>;

export const SceneAtmospherePresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  theme: SceneThemeSchema.optional(),
  ambientColor: z.string().optional(),
  fogColor: z.string().optional(),
  atmosphere: SceneAtmosphereSchema,
});
export type SceneAtmospherePreset = z.infer<typeof SceneAtmospherePresetSchema>;

export const SceneVfxEmitterSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['smoke', 'butterflies', 'bees', 'water_foam', 'water_splash']).default('smoke'),
  position: Vec3Schema,
  targetNodePath: z.string().optional(),
  hiddenByDefault: z.boolean().optional(),
  color: z.string().default('#ffffff'),
  opacity: z.number().min(0).max(1).default(0.5),
  size: z.number().min(0.05).max(30).default(1.0),
  speed: z.number().min(0).max(10).default(0.25),
  lifetime: z.number().min(0.2).max(30).default(6),
  spread: z.number().min(0).max(20).default(0.15),
  maxParticles: z.number().int().min(1).max(120).default(30),
  rotY: z.number().optional(),
  textureUrl: z.string().optional(),
  prewarm: z.boolean().default(true),
});
export type SceneVfxEmitter = z.infer<typeof SceneVfxEmitterSchema>;

export const SceneBoatSpawnSchema = z.object({
  nodePath: z.string().optional(),
  modelUrl: z.string().optional(),
  x: z.number(),
  y: z.number(),
  z: z.number(),
  rotY: z.number().default(0),
  modelYawOffset: z.number().optional(),
  scale: z.number().positive().default(1),
  minShoreY: z.number().optional(),
});
export type SceneBoatSpawn = z.infer<typeof SceneBoatSpawnSchema>;

export const SceneVariantSchema = z.object({
  sceneGltfUrl: z.string().optional(),
  sceneMetaUrl: z.string().optional(),
  theme: SceneThemeSchema.optional(),
  atmosphere: SceneAtmosphereSchema.optional(),
  ambientColor: z.string().optional(),
  fogColor: z.string().optional(),
});
export type SceneVariantDef = z.infer<typeof SceneVariantSchema>;

export const SceneDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  subtitle: z.string().default(''),
  unitySceneName: z.string().optional(),
  sceneGltfUrl: z.string().optional(),
  sceneMetaUrl: z.string().optional(),
  /** Optional custom loading screen background image (URL or MOD-relative `assets/...` path) for entering this scene. */
  loadingImageUrl: z.string().optional(),
  /** Optional named visual variants (e.g. `{ night: { sceneGltfUrl, sceneMetaUrl } }`) switchable via `sdk.game.setSceneWeather({ sceneVariant })`. */
  variants: z.record(z.string(), SceneVariantSchema).optional(),
  isWorldMap: z.boolean().default(false),
  isBattleScene: z.boolean().optional(),
  /** Optional per-scene player movement speed override (m/s). Overrides `rules.explorePlayerSpeed` / `rules.worldMapPlayerSpeed`. */
  playerSpeed: z.number().min(1).max(40).optional(),
  hasPointLight: z.boolean().optional(),
  noNavAgent: z.boolean().optional(),
  shadowOnlyNodePaths: z.array(z.string()).optional(),
  hiddenSelfNodePaths: z.array(z.string()).optional(),
  sceneVfx: z.array(SceneVfxEmitterSchema).optional(),
  boatSpawn: SceneBoatSpawnSchema.optional(),
  theme: SceneThemeSchema.default('village'),
  atmosphere: SceneAtmosphereSchema.optional(),
  groundSize: z.number().min(20).max(320).default(64),
  bgmId: z.string().default('0'),
  outMusicId: z.string().optional(),
  ambientColor: z.string().default('#a8c0d8'),
  fogColor: z.string().default('#1c2530'),
  spawnPoint: Vec3Schema.extend({ rotY: z.number().default(0) }).default({
    x: 0,
    y: 0,
    z: 8,
    rotY: 0,
  }),
  props: z.array(ScenePropSchema).default([]),
  npcs: z.array(SceneNpcSchema).default([]),
  chests: z.array(SceneChestSchema).default([]),
  portals: z.array(ScenePortalSchema).default([]),
  triggers: z.array(SceneTriggerSchema).default([]),
  lights: z.array(SceneLightSchema).optional(),
  sceneNodeOverrides: z.record(z.string(), SceneNodeOverrideSchema).optional(),
  walkableArea: WalkableAreaConfigSchema.optional(),
  terrainEdits: TerrainEditConfigSchema.optional(),
  foliage: SceneFoliageConfigSchema.optional(),
  water: SceneWaterConfigSchema.optional(),
  battleGrid: BattleGridConfigSchema.default({
    cols: 12,
    rows: 10,
    cellSize: 2.2,
    originX: -12,
    originZ: -10,
    cells: {},
  }),
});
export type SceneDef = z.infer<typeof SceneDefSchema>;

export const BattleEnemySlotSchema = z.object({
  characterId: z.string().min(1),
  levelOverride: z.number().int().min(1).optional(),
  /**
   * Role fields that replace the character's own for this fight only (attributes, `skills`,
   * `maxHp`...): mirrored teams, uploaded snapshots, boss scaling. `hp`/`mp` default to the max.
   */
  role: z.record(z.string(), z.unknown()).optional(),
  /** Display name for this unit (defaults to the character's). */
  name: z.string().min(1).optional(),
  /** Initial `BattleUnit.tags` (read back with `sdk.battle.getTag`). */
  tags: z.record(z.string(), z.unknown()).optional(),
  /** Items this enemy carries (`BattleUnit.items`); its AI may use them (`actionKind: 'item'`). */
  items: z.array(z.object({ itemId: z.string().min(1), count: z.number().int().min(1) })).optional(),
});
export type BattleEnemySlot = z.infer<typeof BattleEnemySlotSchema>;

export const BattleDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  sceneId: z.string().min(1),
  battleSceneGltfUrl: z.string().optional(),
  battleSceneMetaUrl: z.string().optional(),
  /** Optional custom loading screen background image (URL or MOD-relative `assets/...` path) for entering this battle. */
  loadingImageUrl: z.string().optional(),
  shadowOnlyNodePaths: z.array(z.string()).optional(),
  battleGrid: BattleGridConfigSchema.optional(),
  /**
   * Pin the battle camera to the arena's own framing: it does not follow the acting unit and the
   * player cannot orbit, pan or zoom it (e.g. a chessboard arena). Overrides the player's setting.
   */
  fixedCamera: z.boolean().optional(),
  bgmId: z.string().default('5'),
  canRetreat: z.boolean().default(true),
  maxPartySize: z.number().int().min(1).max(30).default(6),
  teamMates: z.array(z.string()).optional(),
  autoTeamMates: z.array(z.string()).optional(),
  enemies: z.array(BattleEnemySlotSchema).min(1),
  rewardExp: z.number().int().min(0).default(120),
  rewardSilver: z.number().int().min(0).default(0),
  rewardItems: z.array(CharacterItemEntrySchema).default([]),
});
export type BattleDef = z.infer<typeof BattleDefSchema>;

export const ShopItemEntrySchema = z.object({
  itemId: z.string().min(1),
  price: z.number().int().min(0),
  stock: z.number().int().min(-1).default(-1),
});

export const ShopDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  keeperName: z.string().default('掌柜'),
  triggerEventId: z.string().optional(),
  items: z.array(ShopItemEntrySchema).default([]),
});
export type ShopDef = z.infer<typeof ShopDefSchema>;

export const EventNodeTypeSchema = z.enum([
  'start',
  'talk',
  'choice',
  'askYesNo',
  'showMessage',
  'startBattle',
  'addItem',
  'removeItem',
  'checkItem',
  'joinTeam',
  'leaveTeam',
  'checkTeam',
  'modifyStat',
  'setFlag',
  'checkFlag',
  'rest',
  'openShop',
  'teleport',
  'setEntityVisible',
  'npcBehavior',
  'playAudio',
  'endGame',
]);
export type EventNodeType = z.infer<typeof EventNodeTypeSchema>;

export const ChoiceOptionSchema = z.object({
  label: z.string().min(1),
  nextNodeId: z.string().optional(),
});

export const EventNodeSchema = z.object({
  id: z.string().min(1),
  type: EventNodeTypeSchema,
  label: z.string().optional(),
  position: z.object({
    x: z.number(),
    y: z.number(),
  }),
  data: z.record(z.string(), z.unknown()).default({}),
  next: z.string().optional(),
  outputs: z.record(z.string(), z.string()).default({}),
  choices: z.array(ChoiceOptionSchema).optional(),
});
export type EventNode = z.infer<typeof EventNodeSchema>;

export const EventGraphSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  nodes: z.array(EventNodeSchema).min(1),
});
export type EventGraph = z.infer<typeof EventGraphSchema>;

export const ModMetaSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().default('1.0.0'),
  author: z.string().default('群侠传创作者'),
  description: z.string().default(''),
  tags: z.array(z.string()).default(['wuxia', 'rpg']),
  /**
   * Extra permissions the MOD requests. `engine` unlocks `jyx3.engine` after the player
   * consents (see docs/ENGINE_MOD_PERMISSION_DESIGN.md). Unknown values are rejected.
   */
  permissions: z.array(z.enum(['engine'])).optional(),
  /** Semver range of the engine override API the MOD was written for, e.g. "^1". Required with `engine`. */
  engineApi: z.string().optional(),
  /** Optional custom images (URLs or MOD-relative `assets/...` paths) cycled on the full-screen MOD preload screen. */
  loadingImages: z.array(z.string().min(1)).optional(),
  /** Optional random loading screen background pool for scene transitions (falls back to `loadingImages`). */
  sceneLoadingImages: z.array(z.string().min(1)).optional(),
  /** Optional random loading screen background pool for battle transitions (falls back to `loadingImages`). */
  battleLoadingImages: z.array(z.string().min(1)).optional(),
  /** Optional custom tips cycled on the full-screen MOD preload screen. */
  loadingTips: z.array(z.string().min(1)).optional(),
  /** Optional custom UI font file (URL or MOD-relative `assets/...` .woff2/.ttf/.otf) applied while playing this MOD. */
  uiFontUrl: z.string().min(1).optional(),
});
export type ModMeta = z.infer<typeof ModMetaSchema>;

export const Jyx2ModMetaSchema = z.object({
  assetHeadPrefix: z.string().default('head'),
  assetMusicPrefix: z.string().optional(),
  titleLogoUrl: z.string().optional(),
  titleBgUrl: z.string().optional(),
  moneyItemId: z.string().default('174'),
  worldMapSceneId: z.string().default('1000'),
  /** Ids this MOD had in the 1.x (Unity) game, so its old saves can be transferred. Default: the MOD's own id. */
  v1SaveIds: z.array(z.string().min(1)).optional(),
  titleMusicId: z.string().default('16'),
  defaultRoleName: z.string().default('小虾米'),
  useJyx2Roller: z.boolean().default(true),
  autoBattleOnly: z.boolean().optional(),
  battleTimeScale: z.number().min(0.5).max(4).optional(),
  assetBaseUrl: z.string().optional(),
  storyIdNameFixes: z.record(z.string(), z.string()).optional(),
  /**
   * Head picture for story-only speaker ids (same ids as `storyIdNameFixes`): id → image URL or
   * MOD asset path (e.g. `assets/head/6001.png`). Without an entry the id is a built-in head id.
   */
  storyIdHeadFixes: z.record(z.string(), z.string()).optional(),
  /** Manual saves are only allowed on the world map (autosave is not affected). */
  saveWorldMapOnly: z.boolean().optional(),
});
export type Jyx2ModMeta = z.infer<typeof Jyx2ModMetaSchema>;

/** Values that can be persisted by a MOD-defined entry in the game settings screen. */
export const ModSettingValueSchema = z.union([z.string(), z.number(), z.boolean()]);
export type ModSettingValue = z.infer<typeof ModSettingValueSchema>;

export const ModSettingOptionSchema = z.object({
  value: ModSettingValueSchema,
  label: z.string().min(1),
});
export type ModSettingOption = z.infer<typeof ModSettingOptionSchema>;

/** Declarative game setting that can be edited without writing a UI hook. */
export const ModSettingEntrySchema = z.object({
  id: z
    .string()
    .min(1)
    .regex(/^[a-zA-Z_][a-zA-Z0-9_-]*$/, '设置项 ID 必须以字母或下划线开头'),
  label: z.string().min(1),
  type: z.enum(['toggle', 'select']),
  options: z.array(ModSettingOptionSchema).optional(),
  default: ModSettingValueSchema.optional(),
  hint: z.string().optional(),
});
export type ModSettingEntry = z.infer<typeof ModSettingEntrySchema>;

export const ModAssetCategorySchema = z.enum([
  'prop',
  'character',
  'scene',
  'chest',
  'portrait',
  'icon',
  'audio',
  'vfx',
  'ui',
  'video',
  'terrain',
  'animation',
  'texture',
]);
export type ModAssetCategory = z.infer<typeof ModAssetCategorySchema>;

export const ModAssetFormatSchema = z.enum([
  'glb',
  'gltf',
  'fbx',
  'obj',
  'png',
  'jpg',
  'webp',
  'svg',
  'mp3',
  'wav',
  'ogg',
  'mp4',
  'webm',
  'woff2',
  'woff',
  'ttf',
  'otf',
]);
export type ModAssetFormat = z.infer<typeof ModAssetFormatSchema>;

export const DEFAULT_BUILTIN_COLLECTION = '默认集合';
export const DEFAULT_LOCAL_COLLECTION = '本地集合';

export const ModAssetEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  path: z.string().min(1),
  category: ModAssetCategorySchema.default('prop'),
  format: ModAssetFormatSchema.default('glb'),
  collection: z.string().min(1).optional(),
  tags: z.array(z.string()).optional(),
  description: z.string().optional(),
  sizeBytes: z.number().int().min(0).optional(),
  addedAt: z.string().optional(),
});
export type ModAssetEntry = z.infer<typeof ModAssetEntrySchema>;

export const CustomFieldTypeSchema = z.enum([
  'string',
  'number',
  'boolean',
  'enum',
  'ref',
  'stringList',
  'json',
]);
export type CustomFieldType = z.infer<typeof CustomFieldTypeSchema>;

export const CustomFieldDefSchema = z.object({
  key: z
    .string()
    .min(1)
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, '字段 key 必须为合法标识符（字母/下划线开头）'),
  label: z.string().min(1),
  type: CustomFieldTypeSchema.default('string'),
  required: z.boolean().optional(),
  defaultValue: z.unknown().optional(),
  options: z.array(z.string()).optional(),
  /** Target table for `ref` fields: builtin (`characters`/`skills`/`items`/`scenes`/`battles`/`shops`) or another custom table ID. */
  refTarget: z.string().optional(),
  description: z.string().optional(),
});
export type CustomFieldDef = z.infer<typeof CustomFieldDefSchema>;

export const CustomTableRowSchema = z
  .object({
    id: z.string().min(1),
  })
  .catchall(z.unknown());
export type CustomTableRow = z.infer<typeof CustomTableRowSchema>;

export const CustomTableDefSchema = z.object({
  id: z
    .string()
    .min(1)
    .regex(/^[a-zA-Z_][a-zA-Z0-9_-]*$/, '自定义表 ID 必须以字母或下划线开头'),
  name: z.string().min(1),
  description: z.string().optional(),
  icon: z.string().optional(),
  fields: z.array(CustomFieldDefSchema).default([]),
  rows: z.array(CustomTableRowSchema).default([]),
});
export type CustomTableDef = z.infer<typeof CustomTableDefSchema>;

/** Per-stack numbers of a battle buff (`BuffDef.perStack`); negative values weaken. */
export const BuffStatsSchema = z.object({
  /** Added to attack in the damage formula. */
  attack: z.number().optional(),
  /** Added to defence in the damage formula. */
  defence: z.number().optional(),
  /** Added to qinggong (move range). */
  qinggong: z.number().optional(),
  /** Added to move points after qinggong. */
  movePoints: z.number().optional(),
  /** Percent added to damage this unit deals (10 = +10%). */
  damageDealtPct: z.number().optional(),
  /** Percent added to damage this unit takes (-20 = takes 20% less). */
  damageTakenPct: z.number().optional(),
  /** HP change each tick (negative = damage over time). */
  hpPerTurn: z.number().optional(),
  /** MP change each tick. */
  mpPerTurn: z.number().optional(),
  /** Poison change each tick. */
  poisonPerTurn: z.number().optional(),
});
export type BuffStats = z.infer<typeof BuffStatsSchema>;

/**
 * A battle status effect (`data/buffs.json`). Units hold stacks in `BattleUnit.buffs[id]`; a buff
 * with a `duration` counts down on its bearer's own turns. Stacks of an id without a definition are
 * left to the MOD's scripts; the HUD does not show them.
 */
export const BuffDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  /** Image path (MOD asset or URL), or one or two characters drawn as the icon. */
  icon: z.string().optional(),
  /**
   * Shown in the battle HUD as text instead of an icon. Rich text (`<color=#64ff00>…</color>`); `$n`
   * is replaced by the stacks. An empty string shows nothing.
   */
  text: z.string().optional(),
  /** Icon tint and the side it counts for. */
  kind: z.enum(['buff', 'debuff', 'neutral']).optional(),
  color: z.string().optional(),
  /** Stack cap (default 99). */
  maxStacks: z.number().int().min(1).max(999).optional(),
  /** Turns it lasts, counted on the bearer's turns; omitted = until removed. */
  duration: z.number().int().min(1).max(999).optional(),
  /** Applying it again: `add` stacks (default), keep the `max`, or `replace` them. Each resets the duration. */
  stacking: z.enum(['add', 'max', 'replace']).optional(),
  /** When it ticks (per-turn effects, countdown): end of the bearer's turn (default) or its start. */
  tickOn: z.enum(['turnStart', 'turnEnd']).optional(),
  /** When the duration runs out: remove `all` stacks (default) or drop `oneStack` and start again. */
  expire: z.enum(['all', 'oneStack']).optional(),
  /** Not shown in the HUD. */
  hidden: z.boolean().optional(),
  perStack: BuffStatsSchema.optional(),
});
export type BuffDef = z.infer<typeof BuffDefSchema>;

/**
 * How the engine should present one character model, keyed in `ModPackage.modelProfiles` by the
 * exact model URL a character uses (`gltfUrl`). A `#variant` suffix on that URL lets several
 * profiles share one GLB, e.g. `/assets/jyx2-3d/models/ShaolinDizi.glb#elite` with other textures.
 */
/**
 * Engine limits a MOD may change (see `src/core/rules/modRules.ts`). Omitted keys keep the classic
 * values: skill level 10, team 6, battle party 6, max level 30, attributes 100 (HP/MP 999).
 */
export const ModRulesSchema = z.object({
  maxSkillLevel: z.number().int().min(1).max(99).optional(),
  maxTeamSize: z.number().int().min(1).max(30).optional(),
  maxBattlePartySize: z.number().int().min(1).max(30).optional(),
  /** Level cap when no `rpg.getMaxLevel` hook answers. */
  defaultMaxLevel: z.number().int().min(1).max(999).optional(),
  /** How many different skills a role may know (classic 10). */
  maxSkillCount: z.number().int().min(1).max(99).optional(),
  /** Upper bound per role attribute used by the default `limitRoleAttrs`. */
  attrCaps: z.partialRecord(RoleAttrKeySchema, z.number().int().min(1).max(ROLE_ATTR_ABS_LIMIT)).optional(),
  /**
   * Lower bound per role attribute used by the default `limitRoleAttrs` (classic 0; 1 for
   * maxHp / attack / qinggong / iq). Only `pinde` may go below that floor, e.g. `{ pinde: -100 }`
   * for negative morality; other keys can only raise their floor.
   */
  attrMins: z
    .partialRecord(RoleAttrKeySchema, z.number().int().min(-ROLE_ATTR_ABS_LIMIT).max(ROLE_ATTR_ABS_LIMIT))
    .optional(),
  /**
   * Speeds the battle HUD speed button cycles through (each 0.5–8, e.g. `[1, 2, 3, 5]`); default
   * `[1, 2, 3]`. `sdk.battle.setSpeedSteps` overrides it at runtime.
   */
  battleSpeedSteps: z.array(z.number().min(0.5).max(8)).min(1).max(8).optional(),
  /**
   * Split a battle's `rewardExp` evenly among the surviving party members who fought (classic
   * JYX2). Default `false`: each of them gets the full amount. Members who sat out never get any.
   */
  battleExpSplit: z.boolean().optional(),
  /**
   * Default level-up growth when no `rpg.onLevelUp` hook answers. `'default'`: HP +hpInc+level/2,
   * MP from IQ, attack/defence/qinggong +2. `'jyx2'`: the original formulas (HP (hpInc+0..2)×3,
   * MP and attack/defence/qinggong by a random roll that grows with IQ). Both refill HP/MP/stamina,
   * clear injury and poison, and grow heal / poison / weapon skills of 20+ by 0–2.
   */
  levelUpFormula: z.enum(['default', 'jyx2']).optional(),
  /**
   * Sex ids and their names (default JYX2: 0 男 male, 1 女 female, 2 太监 eunuch). `kind` tells the
   * engine which id castration starts from / ends at and which counts as a woman; extra ids (妖, 魔…)
   * may leave it out. Items gate on ids with `needSexual`.
   */
  sexes: z
    .array(
      z.object({
        id: z.number().int().min(0).max(99),
        name: z.string().min(1),
        kind: z.enum(['male', 'female', 'eunuch', 'other']).optional(),
      })
    )
    .min(1)
    .optional(),
  /**
   * Default visibility of target names in exploration interaction prompts (non-portal NPC/chest/trigger).
   * Default `true` shows `对话 · <name>`; `false` shows generic `交互`. Players can override globally.
   */
  showInteractTargetName: z.boolean().optional(),
  /** Default player movement speed (m/s) in exploration scenes when the scene does not set `playerSpeed`. */
  explorePlayerSpeed: z.number().min(1).max(40).optional(),
  /** Default player movement speed (m/s) on the world map when the scene does not set `playerSpeed`. */
  worldMapPlayerSpeed: z.number().min(1).max(40).optional(),
});
export type ModRules = z.infer<typeof ModRulesSchema>;

/**
 * Hosts the MOD's scripts may call through `sdk.net.request`. Each entry is an `http(s)://` URL
 * prefix (`https://example.com/api/`); requests to anything else are refused.
 */
export const ModNetworkSchema = z.object({
  allow: z.array(z.string().regex(/^https?:\/\/[^\s/]+/i)).max(16).default([]),
  /** Opt in to native Steam matchmaking. The runtime prefixes this protocol version with the MOD id. */
  steamLobby: z.string().regex(/^[a-zA-Z0-9._-]{1,40}$/).optional(),
  /** Why the MOD goes online, shown to players. */
  reason: z.string().max(200).optional(),
});
export type ModNetwork = z.infer<typeof ModNetworkSchema>;

export const SpringColliderConfigSchema = z.object({
  /** Bone name to attach collider to (e.g. `"Bip001 Head"`, `"Bip001 Spine2"`). */
  boneName: z.string().min(1),
  shape: z.enum(['sphere', 'capsule']).default('sphere'),
  /** Offset in bone-local space `[x, y, z]` (meters). */
  offset: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  /** Collider radius in meters. */
  radius: z.number().min(0.01).max(2).default(0.12),
  /** Capsule second endpoint offset in bone-local space `[x, y, z]`. */
  tailOffset: z.tuple([z.number(), z.number(), z.number()]).optional(),
});
export type SpringColliderConfig = z.infer<typeof SpringColliderConfigSchema>;

export const SpringBoneConfigSchema = z.object({
  /** Root bone name of the dynamic chain (e.g. `"Hair_Back_01"`, `"Skirt_L_01"`). */
  rootBone: z.string().min(1),
  /** Return-to-rest stiffness (0..4, default 0.85). */
  stiffness: z.number().min(0).max(4).default(0.85),
  /** Velocity damping / drag (0..1, default 0.45). */
  drag: z.number().min(0).max(1).default(0.45),
  /** Gravity pull strength (0..4, default 0.35). */
  gravity: z.number().min(0).max(4).default(0.35),
  /** Gravity direction vector in world space (default `[0, -1, 0]`). */
  gravityDir: z.tuple([z.number(), z.number(), z.number()]).optional(),
  /** Collision radius of each joint tip in meters (default 0.03). */
  hitRadius: z.number().min(0).max(0.5).default(0.03),
  /** Maximum deflection angle from rest pose in degrees (default 60). */
  maxAngleDeg: z.number().min(5).max(165).default(60),
  /** Wind gust sensitivity multiplier (0..3, default 0.4). */
  windFactor: z.number().min(0).max(3).default(0.4),
  /** Start/stop/turn acceleration inertia multiplier (0..1, default 0.55). */
  inertia: z.number().min(0).max(1).optional(),
  /** Exclude the terminal leaf bone from simulation (default false). */
  excludeEndBone: z.boolean().optional(),
});
export type SpringBoneConfig = z.infer<typeof SpringBoneConfigSchema>;

export const HumanoidAvatarConfigSchema = z.object({
  /** Enable runtime retargeting of built-in motion.bin clips via this humanoid bone map (#1561). */
  enabled: z.boolean().default(true),
  /** Canonical humanoid bone key (e.g. `hips`, `leftUpperArm`) -> GLB bone/node name. */
  boneMap: z.record(z.string(), z.string()).default({}),
  /** Auto-align limb rest directions to canonical T-Pose before computing retarget deltas. */
  autoAlignTPose: z.boolean().default(true),
  /** Per-bone manual Euler XYZ offset (degrees) layered on top of T-Pose calibration. */
  tPoseOffsets: z
    .record(z.string(), z.tuple([z.number(), z.number(), z.number()]))
    .optional(),
  /** Manual forward-facing yaw override in degrees (when omitted, inferred from arm span). */
  facingYawDeg: z.number().min(-180).max(180).optional(),
});
export type HumanoidAvatarConfig = z.infer<typeof HumanoidAvatarConfigSchema>;

export const CustomAnimationClipDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  glbPath: z.string().min(1),
  clipName: z.string().optional(),
  duration: z.number().min(0).optional(),
  sourceAvatar: HumanoidAvatarConfigSchema.optional(),
  category: SkillCategorySchema.optional(),
});
export type CustomAnimationClipDef = z.infer<typeof CustomAnimationClipDefSchema>;

export const CustomVfxShaderKindSchema = z.enum([
  'add',
  'add_alpha8',
  'alpha_blend',
  'sword_slash',
  'dissolve',
  'distortion',
]);

export const CustomVfxMaterialSchema = z.object({
  shaderKind: CustomVfxShaderKindSchema,
  mainTexUrl: z.string().optional(),
  mainScale: z.tuple([z.number(), z.number()]).optional(),
  mainOffset: z.tuple([z.number(), z.number()]).optional(),
  noiseTexUrl: z.string().optional(),
  noiseScale: z.tuple([z.number(), z.number()]).optional(),
  noiseOffset: z.tuple([z.number(), z.number()]).optional(),
  maskTexUrl: z.string().optional(),
  emissionTexUrl: z.string().optional(),
  tintColor: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  addColor: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  emission: z.number(),
  opacity: z.number().optional(),
  speedUV: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  useCenterGlow: z.boolean().optional(),
});

export const CustomVfxBurstSchema = z.object({
  time: z.number(),
  minCount: z.number(),
  maxCount: z.number(),
  cycles: z.number(),
  interval: z.number(),
});

export const CustomVfxShapeSchema = z.object({
  type: z.number(),
  radius: z.number(),
  radiusThickness: z.number(),
  angle: z.number(),
  arc: z.number(),
  length: z.number(),
  scale: z.tuple([z.number(), z.number(), z.number()]),
  pos: z.tuple([z.number(), z.number(), z.number()]),
  rot: z.tuple([z.number(), z.number(), z.number()]),
  randomDir: z.number(),
});

export const CustomVfxColorGradientSchema = z.object({
  colorKeys: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])),
  alphaKeys: z.array(z.tuple([z.number(), z.number()])),
});

export const CustomVfxEmitterSchema = z.object({
  name: z.string(),
  localPos: z.tuple([z.number(), z.number(), z.number()]),
  localRot: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  localScale: z.tuple([z.number(), z.number(), z.number()]),
  duration: z.number(),
  startDelay: z.tuple([z.number(), z.number()]),
  simulationSpeed: z.number(),
  worldSpace: z.boolean(),
  maxParticles: z.number(),
  scalingMode: z.number(),
  startLifetime: z.tuple([z.number(), z.number()]),
  startSpeed: z.tuple([z.number(), z.number()]),
  startSize: z.tuple([z.number(), z.number()]),
  startSize3D: z
    .tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()])
    .optional(),
  startRotation: z.tuple([z.number(), z.number()]),
  startRotation3D: z
    .tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()])
    .optional(),
  startColorMode: z.number(),
  startColorA: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  startColorB: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  gravity: z.number(),
  rateOverTime: z.number(),
  bursts: z.array(CustomVfxBurstSchema),
  shape: CustomVfxShapeSchema.optional(),
  velocity: z
    .object({
      x: z.tuple([z.number(), z.number()]),
      y: z.tuple([z.number(), z.number()]),
      z: z.tuple([z.number(), z.number()]),
      orbital: z.tuple([z.number(), z.number(), z.number()]),
      radial: z.number(),
      worldSpace: z.boolean(),
    })
    .optional(),
  force: z
    .object({
      x: z.number(),
      y: z.number(),
      z: z.number(),
      worldSpace: z.boolean(),
    })
    .optional(),
  limitVelocity: z
    .object({
      dampen: z.number(),
      speed: z.number(),
    })
    .optional(),
  colorOverLifetime: CustomVfxColorGradientSchema.optional(),
  sizeOverLifetime: z.array(z.tuple([z.number(), z.number()])).optional(),
  rotOverLifetime: z
    .object({
      x: z.tuple([z.number(), z.number()]),
      y: z.tuple([z.number(), z.number()]),
      z: z.tuple([z.number(), z.number()]),
    })
    .optional(),
  uvSheet: z
    .object({
      tilesX: z.number(),
      tilesY: z.number(),
      cycles: z.number(),
      startFrame: z.tuple([z.number(), z.number()]),
      frameEnd: z.number(),
    })
    .optional(),
  renderMode: z.number(),
  velocityScale: z.number(),
  lengthScale: z.number(),
  pivot: z.tuple([z.number(), z.number(), z.number()]),
  sortingOrder: z.number(),
  meshUrl: z.string().optional(),
  material: CustomVfxMaterialSchema,
});

export const CustomVfxFlipbookSchema = z.object({
  name: z.string(),
  material: CustomVfxMaterialSchema,
  tilesX: z.number(),
  tilesY: z.number(),
  frameCount: z.number(),
  fps: z.number(),
  size: z.tuple([z.number(), z.number(), z.number()]),
  lightColor: z.tuple([z.number(), z.number(), z.number()]).optional(),
  lightRange: z.number().optional(),
});

export const CustomVfxMeshObjectSchema = z.object({
  name: z.string(),
  meshUrl: z.string(),
  localPos: z.tuple([z.number(), z.number(), z.number()]),
  localRot: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  localScale: z.tuple([z.number(), z.number(), z.number()]),
  material: CustomVfxMaterialSchema,
  isDragon: z.boolean().optional(),
});

export const CustomVfxPrefabDefSchema = z.object({
  id: z.string().min(1),
  guid: z.string(),
  name: z.string().min(1),
  sourcePath: z.string(),
  group: z.string(),
  duration: z.number(),
  rotateBlock: z.boolean(),
  emitters: z.array(CustomVfxEmitterSchema),
  flipbooks: z.array(CustomVfxFlipbookSchema).optional(),
  meshes: z.array(CustomVfxMeshObjectSchema).optional(),
});
export type CustomVfxPrefabDef = z.infer<typeof CustomVfxPrefabDefSchema>;

export const ModelProfileSchema = z.object({
  /**
   * Built-in motion bank rig whose animations drive this model (e.g. `"Heyunduo"`). The model's
   * bones must use the same names as that rig. Without it a MOD's own GLB plays its own clips.
   */
  motionRig: z.string().min(1).optional(),
  /** Replace the base-colour texture of materials by name (`"*"` matches every material). */
  materialTextures: z.record(z.string(), z.string()).optional(),
  /** Per-material-slot custom material binding & parameter overrides (`"*"` matches all slots) (#1572). */
  materialOverrides: z.record(z.string(), MaterialSlotOverrideSchema).optional(),
  /**
   * Skinned mesh names of the same character inside scene GLBs. When a story switches such an actor's
   * animation controller and the scene skeleton is not one the motion bank knows, this model stands in
   * for it (it needs a `motionRig`).
   */
  sceneSkins: z.array(z.string().min(1)).optional(),
  /** Dynamic secondary-motion bone chains (hair, ribbons, cloaks, sleeves, skirts) (#1547). */
  springBones: z.array(SpringBoneConfigSchema).optional(),
  /** Body sphere/capsule colliders preventing spring bones from clipping through the character. */
  springColliders: z.array(SpringColliderConfigSchema).optional(),
  /** Character animation slot -> GLB clip name overrides (#1560). */
  clipMap: z.record(z.string(), z.string()).optional(),
  /** Per-skill custom GLB animation overrides for this model (skillId -> stance clips) (#1560). */
  skillClipMap: z.record(z.string(), CustomSkillMotionClipsSchema).optional(),
  /** Unity-Avatar-style humanoid bone mapping for sharing built-in motion.bin clips (#1561). */
  humanoidAvatar: HumanoidAvatarConfigSchema.optional(),
});
export type ModelProfile = z.infer<typeof ModelProfileSchema>;

const WeaponVec3Schema = z.tuple([z.number(), z.number(), z.number()]);

/** One weapon mesh of a MOD weapon catalog; MOD-local `assets/...` paths resolve against the MOD. */
export const WeaponMeshDefSchema = z
  .object({
    /** `.glb` / `.gltf` / `.fbx` mesh (by extension). */
    url: z.string().min(1).optional(),
    /** Legacy FBX field of the built-in catalog. */
    fbxUrl: z.string().min(1).optional(),
    /** Base-colour texture; when set (or with `colorHex`) it replaces the mesh's own materials. */
    textureUrl: z.string().min(1).optional(),
    colorHex: z.string().optional(),
    /** Zero the mesh root's own transform (built-in Unity FBX exports). Default false. */
    stripRootTransform: z.boolean().optional(),
    /** Blade direction along local Z, used when a mount made for another weapon is reused. */
    bladeAxisZ: z.union([z.literal(1), z.literal(-1)]).optional(),
  })
  .refine((d) => Boolean(d.url || d.fbxUrl), { message: 'url or fbxUrl is required' });

/** Where a weapon hangs: local transform under `bindBone` (glTF / Three.js space). */
export const WeaponMountDefSchema = z.object({
  /** Built-in or MOD weapon id. */
  weaponId: z.string().min(1),
  /** e.g. `mixamorig:RightHand`; omitted = auto-detected right hand. */
  bindBone: z.string().optional(),
  position: WeaponVec3Schema.optional(),
  quaternion: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  /** Uniform number or `[x, y, z]`. */
  scale: z.union([z.number(), WeaponVec3Schema]).optional(),
});

/** key -> weaponCode (`'1'` sword, `'2'` knife, `'3'` spear/staff…) -> mount. */
const WeaponMountTableSchema = z.record(z.string(), z.record(z.string().regex(/^\d+$/), WeaponMountDefSchema));

/**
 * A MOD's own weapons, merged over the built-in JYX2 weapon catalog while the MOD is active
 * (same shape as `/assets/jyx2-3d/weapons/weapon-catalog.json`, every part optional).
 */
export const WeaponCatalogOverlaySchema = z.object({
  version: z.literal(1).optional(),
  defaults: z.record(z.string(), z.string()).optional(),
  weapons: z.record(z.string(), WeaponMeshDefSchema).optional(),
  /** Model URL or file name (e.g. `assets/models/hero.glb`) -> weaponCode -> mount. */
  byModel: WeaponMountTableSchema.optional(),
  /** Character name -> weaponCode -> mount. */
  byRoleName: WeaponMountTableSchema.optional(),
  /** `CharacterDef.id` -> weaponCode -> mount (checked first). */
  byCharacterId: WeaponMountTableSchema.optional(),
});
export type WeaponCatalogOverlayDef = z.infer<typeof WeaponCatalogOverlaySchema>;

/**
 * How many save slots the MOD shows and where autosaves go (see `src/core/save/saveIsolation.ts`).
 * - `{ manual: 1, autosave: 'shared' }` — one slot: manual saves and `sdk.game.autoSave()` both write `slot_1`.
 * - `{ manual: 5, autosave: 'separate' }` — five manual slots plus the autosave slot listed last (6th).
 */
export const ModSaveSlotsSchema = z.object({
  /** Manual slots `slot_1` … `slot_N` (default 3). */
  manual: z.number().int().min(1).max(10).optional(),
  /**
   * `separate` (default): autosaves write their own `autosave` slot, listed after the manual slots when loading.
   * `shared`: autosaves overwrite `slot_1`, so no separate autosave slot exists.
   */
  autosave: z.enum(['separate', 'shared']).optional(),
});
export type ModSaveSlots = z.infer<typeof ModSaveSlotsSchema>;

export const ModMediaPackDeclSchema = z.object({
  id: z.string().min(1).regex(/^[a-zA-Z0-9_-]+$/),
  label: z.string().optional(),
  filenames: z.array(z.string().min(1)).optional(),
});
export type ModMediaPackDecl = z.infer<typeof ModMediaPackDeclSchema>;

export const ModPackageSchema = z.object({
  schemaVersion: z.literal('1.0.0').default('1.0.0'),
  meta: ModMetaSchema,
  jyx2Meta: Jyx2ModMetaSchema.optional(),
  /** Optional declarations of sibling/bundled `media_pack*.zip` archives for auto-discovery on desktop/mobile directory sources. */
  mediaPacks: z.array(ModMediaPackDeclSchema).optional(),
  startSceneId: z.string().min(1),
  protagonistId: z.string().min(1),
  startingPartyIds: z.array(z.string()).default([]),
  startingSilver: z.number().int().min(0).default(200),
  startingItems: z.array(CharacterItemEntrySchema).default([]),
  characters: z.array(CharacterDefSchema).min(1),
  skills: z.array(SkillDefSchema).min(1),
  items: z.array(ItemDefSchema).default([]),
  scenes: z.array(SceneDefSchema).min(1),
  battles: z.array(BattleDefSchema).default([]),
  shops: z.array(ShopDefSchema).default([]),
  events: z.array(EventGraphSchema).default([]),
  /** User-defined abstract data tables editable as spreadsheets and accessible in TS scripts via `sdk.data.table(id)` / `sdk.data.tables[id]`. */
  customTables: z.array(CustomTableDefSchema).optional(),
  /** Engine limits (skill level, team size, attribute caps...) this MOD raises or lowers. */
  rules: ModRulesSchema.optional(),
  /** URL prefixes reachable through `sdk.net.request`. */
  network: ModNetworkSchema.optional(),
  /** Per-model presentation overrides (borrowed motion rig, re-skinned textures), keyed by model URL. */
  modelProfiles: z.record(z.string(), ModelProfileSchema).optional(),
  /** Shared reusable custom material definitions (`data/materials.json`) (#1572). */
  materials: z.record(z.string(), CustomMaterialDefSchema).optional(),
  /** The MOD's own weapon meshes and hand mounts, merged over the built-in weapon catalog. */
  weaponCatalog: WeaponCatalogOverlaySchema.optional(),
  /** Battle status effects (`data/buffs.json`): icon, stacks, duration and per-stack effects. */
  buffs: z.array(BuffDefSchema).optional(),
  /** Gameplay rule preset inherited by this MOD (defaults to classic-wuxia). */
  preset: z.enum(['classic-wuxia', 'blank']).optional(),
  /** Unified TypeScript MOD scripts (`scripts/<key>.ts`), e.g. `index`, `rules/battle`, `ui/panel`, `events/0`. */
  scripts: z.record(z.string(), z.string()).optional(),
  /** Declarative MOD settings shown in the game's Settings → MOD tab. */
  settings: z.array(ModSettingEntrySchema).optional(),
  /** Optional explicit entry script key (defaults to `"index"` when `scripts["index"]` exists). */
  entryScript: z.string().min(1).optional(),
  assets: z.array(ModAssetEntrySchema).optional(),
  ignoredAssetPaths: z.array(z.string()).optional(),
  assetCollections: z.array(z.string()).optional(),
  builtinAssetCollections: z.record(z.string(), z.string()).optional(),
  /** Optional per-locale translation dictionaries (`locales['en']['key'] = '...'`) for multi-language MODs. */
  locales: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  /**
   * Per-locale overrides for the engine's own UI terms, keyed by the engine's zh-CN message key
   * (`uiTerms['zh-CN']['武力'] = '攻击'`). Applied to every engine `t()` lookup while this MOD is
   * active (attribute names, menu words, ...). Locales without an entry keep the engine text.
   */
  uiTerms: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  /**
   * Distribution-only: custom files from the MOD's `assets/` folder embedded as base64 `data:` URLs
   * (`"assets/portraits/hero.png" -> "data:image/png;base64,..."`), so one `.jyx3mod.json` carries
   * everything. Importers unpack these into the MOD's asset storage and remove the field.
   */
  bundledAssets: z.record(z.string(), z.string()).optional(),
  /** Optional custom lighting & post-processing presets shared across scenes in this MOD (#1577). */
  atmospherePresets: z.array(SceneAtmospherePresetSchema).optional(),
  /** Optional shared custom animation clip library (`assets/animations/*.glb`) reusable across characters & skills (#1566). */
  customClips: z.array(CustomAnimationClipDefSchema).optional(),
  /** Optional MOD custom particle VFX prefabs (`data/custom-vfx.json`) (#1564). */
  customVfx: z.array(CustomVfxPrefabDefSchema).optional(),
  /** Save-slot layout (manual slot count, shared or separate autosave). Omitted = 3 manual + separate autosave. */
  saveSlots: ModSaveSlotsSchema.optional(),
  /** True for packages unpacked from a protected (play-only) distribution envelope. */
  protected: z.boolean().optional(),
});
export type ModPackage = z.infer<typeof ModPackageSchema>;
