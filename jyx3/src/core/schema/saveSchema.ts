import { z } from 'zod';
import { ROLE_ATTR_ABS_LIMIT, Vec3Schema } from './modSchema';

/**
 * Role attributes only need to be finite integers here: the real per-MOD limits live in
 * `ModRules.attrCaps` / `attrMins` and are applied by `limitRoleAttrs`.
 */
const attrInt = (min: number) => z.number().int().min(min).max(ROLE_ATTR_ABS_LIMIT);

export const RoleSkillInstanceSchema = z.object({
  skillId: z.string().min(1),
  level: z.number().int().min(1).max(99).default(1),
  exp: z.number().int().min(0).default(0),
});
export type RoleSkillInstance = z.infer<typeof RoleSkillInstanceSchema>;

export const RoleInstanceSchema = z.object({
  characterId: z.string().min(1),
  name: z.string().min(1),
  title: z.string().default(''),
  portraitId: z.string().default('hero_azure'),
  modelStyle: z.string().default('hero'),
  sex: z.enum(['male', 'female', 'eunuch']).default('male'),
  level: z.number().int().min(1).default(1),
  exp: z.number().int().min(0).default(0),
  hp: attrInt(0),
  maxHp: attrInt(1),
  mp: attrInt(0),
  maxMp: attrInt(0),
  mpType: z.enum(['yin', 'yang', 'harmony']).default('harmony'),
  tili: attrInt(0).default(100),
  hurt: attrInt(0).default(0),
  poison: attrInt(0).default(0),
  attack: attrInt(1),
  defence: attrInt(0),
  qinggong: attrInt(1),
  iq: attrInt(1),
  heal: attrInt(0),
  usePoison: attrInt(0),
  dePoison: attrInt(0),
  antiPoison: attrInt(0),
  quanzhang: attrInt(0),
  yujian: attrInt(0),
  shuadao: attrInt(0),
  qimen: attrInt(0),
  anqi: attrInt(0),
  wuxuechangshi: attrInt(0),
  pinde: attrInt(-ROLE_ATTR_ABS_LIMIT),
  shengwang: attrInt(0),
  attackPoison: attrInt(0),
  zuoyouhubo: z.boolean().default(false),
  hpInc: z.number().int().min(1).default(18),
  skills: z.array(RoleSkillInstanceSchema).default([]),
  weaponId: z.string().optional(),
  armorId: z.string().optional(),
  xiulianItemId: z.string().optional(),
  expForItem: z.number().int().min(0).default(0),
  expForMakeItem: z.number().int().min(0).default(0),
});
export type RoleInstance = z.infer<typeof RoleInstanceSchema>;

export const InventoryEntrySchema = z.object({
  itemId: z.string().min(1),
  count: z.number().int().min(1),
});
export type InventoryEntry = z.infer<typeof InventoryEntrySchema>;

export const GameSaveDataSchema = z.object({
  version: z.literal('1.0.0').default('1.0.0'),
  slotId: z.string().min(1),
  label: z.string().default('江湖存档'),
  modId: z.string().min(1),
  modName: z.string().default(''),
  savedAt: z.string(),
  playtimeSec: z.number().min(0).default(0),
  sceneId: z.string().min(1),
  sceneName: z.string().default(''),
  playerPos: Vec3Schema.extend({ rotY: z.number().default(0) }),
  lastWorldPos: Vec3Schema.extend({ rotY: z.number().default(0) }).optional(),
  silver: z.number().int().min(0).default(0),
  party: z.array(RoleInstanceSchema).min(1),
  inventory: z.array(InventoryEntrySchema).default([]),
  flags: z.record(z.string(), z.union([z.boolean(), z.number(), z.string()])).default({}),
  openedChests: z.array(z.string()).default([]),
  triggeredOnce: z.array(z.string()).default([]),
  hiddenEntities: z.array(z.string()).default([]),
  eventOverrides: z
    .record(
      z.string(),
      z.object({
        interactiveEventId: z.string().optional(),
        useItemEventId: z.string().optional(),
        enterEventId: z.string().optional(),
        visible: z.boolean().optional(),
        eventNum: z.number().int().optional(),
      })
    )
    .default({}),
  questLog: z.array(z.string()).default([]),
  allRoles: z.record(z.string(), z.lazy(() => RoleInstanceSchema)).default({}),
  eventCounters: z.record(z.string(), z.number().int()).default({}),
  eventPics: z.record(z.string(), z.number().int()).default({}),
  fixObjectFlags: z.record(z.string(), z.string()).default({}),
  sceneObjectStates: z.record(z.string(), z.boolean()).default({}),
  sceneRoleAnimations: z.record(z.string(), z.string()).optional(),
  shopBoughtCounts: z.record(z.string(), z.number().int()).default({}),
  itemOwners: z.record(z.string(), z.string()).default({}),
  openedChestIds: z.array(z.string()).default([]),
  leaveMusicOverride: z.record(z.string(), z.string()).default({}),
  worldBoat: z
    .object({
      x: z.number(),
      y: z.number(),
      z: z.number(),
      rotY: z.number(),
      onBoat: z.boolean(),
      areaMask: z.number().int(),
    })
    .optional(),
  startDateIso: z.string().optional(),
  modData: z.record(z.string(), z.unknown()).optional(),
});
export type GameSaveData = z.infer<typeof GameSaveDataSchema>;
