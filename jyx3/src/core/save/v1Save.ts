/**
 * Reads the saves of the 1.x (Unity) game and turns them into 2.0 saves.
 *
 * 1.x wrote Easy Save 3 files per MOD: `archive_<n>.dat` (the whole run), `archive_summary_<n>.dat`
 * (list label + MOD id) and whatever files a MOD kept itself (e.g. `zhoumu.dat`). They are plain JSON
 * apart from unquoted numeric dictionary keys. Builds before 2022 encrypted them; those are refused.
 */
import { createRoleInstance } from '../rpg/roleLogic';
import { setSceneObjectVisible } from '../rpg/sceneObjects';
import { ROLE_ATTR_ABS_LIMIT, type ModPackage } from '../schema/modSchema';
import { GameSaveDataSchema, type GameSaveData, type RoleInstance } from '../schema/saveSchema';
import { getManualSaveSlotIds } from './saveIsolation';

type Json = Record<string, unknown>;

export interface V1SaveFile {
  /** File name without folders, e.g. `archive_0.dat`. */
  name: string;
  text: string;
  /** Last change (ISO), used as the save time. */
  modifiedAt: string;
}

export interface V1Archive {
  index: number;
  /** MOD id named by the summary file, when there is one. */
  modId?: string;
  summary?: string;
  savedAt: string;
  runtimeVersion: number;
  modArchiveVersion: number;
  /** `GameRuntimeData` as 1.x wrote it. */
  data: Json;
}

export interface V1SaveBundle {
  archives: V1Archive[];
  /** Other files as `{ key: value }`, by lower-case file name. */
  files: Record<string, Json>;
  unreadable: Array<{ name: string; reason: 'encrypted' | 'broken' }>;
}

export class V1EncryptedError extends Error {}

/** Easy Save 3 JSON → plain value. Quotes bare dictionary keys; NaN / Infinity become 0. */
export function parseEs3(text: string): unknown {
  const src = text.replace(/^\uFEFF/, '').trimStart();
  if (!src.startsWith('{')) throw new V1EncryptedError('not a plain Easy Save 3 file');
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"') {
      const start = i++;
      while (i < src.length && src[i] !== '"') i += src[i] === '\\' ? 2 : 1;
      // Easy Save also escapes “ ” and leaves other control characters raw, neither of which is JSON.
      out += src.slice(start, ++i).replace(/\\([^"\\/bfnrtu])|(\\.)/g, '$1$2').replace(/[\u0000-\u001f]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
    } else if (/[-\w]/.test(c)) {
      const word = /^[-+.\w]+/.exec(src.slice(i, i + 64))![0];
      i += word.length;
      if (/^\s*:/.test(src.slice(i, i + 16))) out += JSON.stringify(word);
      else out += /^-?(NaN|Infinity)$/.test(word) ? '0' : word;
    } else {
      out += c;
      i++;
    }
  }
  return JSON.parse(out);
}

/** An Easy Save 3 file as `{ key: value }` (drops the `__type` wrappers). */
export function parseEs3File(text: string): Json {
  const out: Json = {};
  for (const [key, entry] of Object.entries(obj(parseEs3(text)))) {
    out[key] = entry && typeof entry === 'object' && 'value' in entry ? (entry as Json).value : entry;
  }
  return out;
}

const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const int = (v: unknown, fallback = 0) => Math.trunc(num(v, fallback));

export function readV1Files(files: readonly V1SaveFile[]): V1SaveBundle {
  const bundle: V1SaveBundle = { archives: [], files: {}, unreadable: [] };
  const summaries = new Map<number, Json>();
  for (const file of files) {
    const name = file.name.toLowerCase();
    const summary = /^(?:.*_)?archive_summary_(\d+)\.dat$/.exec(name);
    const archive = /^archive_(\d+)\.dat$/.exec(name);
    try {
      const content = parseEs3File(file.text);
      if (summary) {
        const index = Number(summary[1]);
        if (name.startsWith('archive_') || !summaries.has(index)) summaries.set(index, content);
      } else if (archive) {
        const data = obj(content.GameRuntimeData);
        if (!Array.isArray(data.TeamId)) throw new Error('no GameRuntimeData');
        bundle.archives.push({
          index: Number(archive[1]),
          savedAt: file.modifiedAt,
          runtimeVersion: int(content.RuntimeVersion),
          modArchiveVersion: int(content.ModArchiveVersion),
          data,
        });
      } else bundle.files[name] = content;
    } catch (e) {
      if (!summary) bundle.unreadable.push({ name: file.name, reason: e instanceof V1EncryptedError ? 'encrypted' : 'broken' });
    }
  }
  for (const archive of bundle.archives) {
    const s = summaries.get(archive.index);
    if (typeof s?.modId === 'string' && s.modId) archive.modId = s.modId;
    if (typeof s?.summary === 'string' && s.summary) archive.summary = s.summary;
  }
  bundle.archives.sort((a, b) => a.index - b.index);
  return bundle;
}

/** Lower-case 1.x MOD ids whose saves belong to this MOD (`jyx2Meta.v1SaveIds`, else its own id). */
export function v1SaveIdsOf(mod: Pick<ModPackage, 'meta' | 'jyx2Meta'>): string[] {
  const declared = mod.jyx2Meta?.v1SaveIds;
  if (declared) return declared.map((id) => id.toLowerCase());
  return mod.meta.id === 'jyx2-remake' ? ['jyx2'] : [mod.meta.id.toLowerCase()];
}

// ---------------------------------------------------------------- conversion

/** Unity is left-handed: 2.0 scenes mirror the X axis. */
function toPos(v: unknown, rotation: unknown) {
  const p = obj(v);
  const q = obj(rotation);
  const yaw = -2 * Math.atan2(num(q.y), num(q.w, 1));
  return { x: -num(p.x), y: num(p.y), z: num(p.z), rotY: Math.atan2(Math.sin(yaw), Math.cos(yaw)) };
}

/** 1.x flags are strings; whole numbers become numbers, which is how 2.0 scripts store them. */
const flagValue = (v: unknown): string | number => {
  const s = String(v ?? '');
  return /^-?\d{1,15}$/.test(s) && String(Number(s)) === s ? Number(s) : s;
};

const ROLE_FIELDS: Array<[keyof RoleInstance, string, number]> = [
  // [2.0 field, 1.x field, lowest value]
  ['level', 'Level', 1], ['exp', 'Exp', 0], ['hp', 'Hp', 0], ['maxHp', 'MaxHp', 1], ['mp', 'Mp', 0], ['maxMp', 'MaxMp', 0],
  ['tili', 'Tili', 0], ['hurt', 'Hurt', 0], ['poison', 'Poison', 0], ['attack', 'Attack', 1], ['defence', 'Defence', 0],
  ['qinggong', 'Qinggong', 1], ['iq', 'IQ', 1], ['heal', 'Heal', 0], ['usePoison', 'UsePoison', 0], ['dePoison', 'DePoison', 0],
  ['antiPoison', 'AntiPoison', 0], ['quanzhang', 'Quanzhang', 0], ['yujian', 'Yujian', 0], ['shuadao', 'Shuadao', 0],
  ['qimen', 'Qimen', 0], ['anqi', 'Anqi', 0], ['wuxuechangshi', 'Wuxuechangshi', 0], ['pinde', 'Pinde', -Infinity],
  ['shengwang', 'Shengwang', 0], ['attackPoison', 'AttackPoison', 0], ['expForItem', 'ExpForItem', 0],
  ['expForMakeItem', 'ExpForMakeItem', 0],
];

function toRole(mod: ModPackage, id: string, raw: Json): RoleInstance | null {
  const def = mod.characters.find((c) => c.id === id);
  if (!def) return null;
  const role = createRoleInstance(def);
  const bag = role as unknown as Json;
  for (const [key, v1Key, min] of ROLE_FIELDS) {
    if (raw[v1Key] !== undefined) {
      const floor = Math.max(min, -ROLE_ATTR_ABS_LIMIT);
      bag[key] = Math.min(ROLE_ATTR_ABS_LIMIT, Math.max(floor, int(raw[v1Key], num(bag[key]))));
    }
  }
  if (typeof raw.Name === 'string' && raw.Name.trim()) role.name = raw.Name;
  role.sex = Math.max(0, int(raw.Sex, role.sex));
  role.mpType = (['yin', 'yang', 'harmony'] as const)[int(raw.MpType, -1)] ?? role.mpType;
  if (raw.Zuoyouhubo !== undefined) role.zuoyouhubo = num(raw.Zuoyouhubo) > 0;
  if (num(raw.HpInc) >= 1) role.hpInc = int(raw.HpInc); // early 1.x saves hold 0
  if (Array.isArray(raw.Wugongs)) {
    // 1.x keeps level and progress in one number: (level - 1) * 100 + progress.
    role.skills = raw.Wugongs.map(obj).flatMap((w) => {
      const skillId = String(w.Key);
      const points = Math.max(0, int(w.Level));
      if (!mod.skills.some((s) => s.id === skillId)) return [];
      return [{ skillId, level: Math.min(99, Math.floor(points / 100) + 1), exp: points % 100 }];
    });
  }
  const equipped = (v: unknown) => {
    const itemId = String(int(v, -1));
    return mod.items.some((it) => it.id === itemId) ? itemId : undefined;
  };
  if (raw.Weapon !== undefined) role.weaponId = equipped(raw.Weapon);
  if (raw.Armor !== undefined) role.armorId = equipped(raw.Armor);
  role.xiulianItemId = equipped(raw.Xiulianwupin);
  return role;
}

const eventId = (v: string) => (int(v, -1) >= 0 ? `lua:${int(v)}` : '-1');

/** One 1.x archive as a 2.0 save of `mod`, or `null` when nobody of its party exists in the MOD. */
export function convertV1Archive(mod: ModPackage, archive: V1Archive, slotId: string): GameSaveData | null {
  const v1 = archive.data;
  const roles = obj(v1.AllRoles);
  const party = (v1.TeamId as unknown[]).flatMap((id) => toRole(mod, String(id), obj(roles[String(id)])) ?? []);
  if (!party.length) return null;

  // Only roles the run has changed: everybody else still equals the MOD's definition.
  const allRoles: Record<string, RoleInstance> = {};
  for (const [id, raw] of Object.entries(roles)) {
    const inParty = party.find((p) => p.characterId === id);
    const role = inParty ?? toRole(mod, id, obj(raw));
    const def = mod.characters.find((c) => c.id === id);
    if (role && def && (inParty || JSON.stringify(role) !== JSON.stringify(createRoleInstance(def)))) {
      allRoles[id] = structuredClone(role);
    }
  }

  const moneyId = mod.jyx2Meta?.moneyItemId ?? '174';
  let silver = 0;
  const inventory: GameSaveData['inventory'] = [];
  for (const [itemId, raw] of Object.entries(obj(v1.Items))) {
    // `(count, time)` tuple; plain count before 1.2.
    const count = int(typeof raw === 'object' ? obj(raw).Item1 : raw);
    if (count <= 0) continue;
    if (itemId === moneyId) silver = count;
    else if (mod.items.some((it) => it.id === itemId)) inventory.push({ itemId, count });
  }

  const flags: GameSaveData['flags'] = {};
  const eventOverrides: GameSaveData['eventOverrides'] = {};
  const fixObjectFlags: Record<string, string> = {};
  const sceneRoleAnimations: Record<string, string> = {};
  const openedChestIds: string[] = [];
  let objects = { hiddenEntities: [] as string[], sceneObjectStates: {} as Record<string, boolean> };
  for (const [key, raw] of Object.entries(obj(v1.KeyValues))) {
    if (raw === null || raw === undefined) continue;
    const value = String(raw);
    const evt = /^evt_(-?\d+)_(-?\d+)$/.exec(key);
    if (evt) {
      const [interactive, useItem, enter] = value.split('_');
      eventOverrides[`${evt[1]}:${evt[2]}`] = {
        interactiveEventId: eventId(interactive),
        useItemEventId: eventId(useItem),
        enterEventId: eventId(enter),
      };
    } else if (key.startsWith('CustomerFlag_')) {
      const flagKey = key.slice('CustomerFlag_'.length);
      flags[flagKey] = flagValue(value);
      // V1 `Jyx2LuaBridge_SceneApi.cs` encodes scene flags as `CustomerFlag_SceneFlag:<sceneId>@<key>`
      // and scene object toggles as `CustomerFlag_SceneObj:<sceneId>@<path>`.
      const sceneFlagMatch = /^SceneFlag:(-?\d+)@(.+)$/.exec(flagKey);
      if (sceneFlagMatch) {
        const innerKey = sceneFlagMatch[2];
        if (innerKey !== 'call_once_func' && !(innerKey in flags)) {
          flags[innerKey] = flagValue(value);
        }
      } else {
        const sceneObjMatch = /^SceneObj:(-?\d+)@(.+)$/.exec(flagKey);
        if (sceneObjMatch && (value === '1' || value === '-1' || value === '0')) {
          objects = setSceneObjectVisible(mod, objects, sceneObjMatch[1], sceneObjMatch[2], value === '1');
        }
      }
    }
    else if (key.startsWith('SceneEntraceCondition_')) flags[key] = int(value);
    else if (key.startsWith('chest.')) {
      if (value === '1') openedChestIds.push(key.slice('chest.'.length));
    } else if (key.startsWith('scene_')) {
      const sceneId = key.slice('scene_'.length);
      let nodes: Json = {};
      try {
        nodes = obj(parseEs3(value));
      } catch {
        // one unreadable scene record must not lose the rest of the save
      }
      for (const [path, state] of Object.entries(nodes)) {
        const s = String(state ?? '');
        if (s.startsWith('controller:')) sceneRoleAnimations[`${sceneId}:${path}`] = s.slice('controller:'.length);
        else objects = setSceneObjectVisible(mod, objects, sceneId, path, s !== '' && s !== '0');
      }
    } else fixObjectFlags[key] = value;
  }
  const openedChests = mod.scenes.flatMap((s) =>
    s.chests.filter((c) => c.chestId && openedChestIds.includes(c.chestId)).map((c) => c.id)
  );

  const eventCounters: Record<string, number> = {};
  for (const [key, raw] of Object.entries(obj(v1.EventCounter))) {
    const [scene, event, slot] = key.split('_');
    eventCounters[`${scene}:${event}:${slot}`] = int(raw);
    if (slot === '0') eventCounters[`${scene}:${event}`] = int(raw);
  }
  const eventPics = Object.fromEntries(
    Object.entries(obj(v1.MapPic)).map(([key, pic]) => [key.replace('_', ':'), int(pic)])
  );

  // 1.x counted purchases per item over all shops.
  const shopBoughtCounts: Record<string, number> = {};
  const bought = obj(v1.ShopItems);
  for (const shop of mod.shops) {
    for (const entry of shop.items) if (num(bought[entry.itemId]) > 0) shopBoughtCounts[`${shop.id}:${entry.itemId}`] = int(bought[entry.itemId]);
  }

  const world = v1.WorldData ? obj(v1.WorldData) : null;
  const sub = v1.SubMapData ? obj(v1.SubMapData) : null;
  const worldId = mod.jyx2Meta?.worldMapSceneId ?? '1000';
  const worldScene = mod.scenes.find((s) => s.id === worldId);
  // Before runtime version 2 (2022) the world map was a different scene, so its coordinates mean nothing now.
  const sameWorld = archive.runtimeVersion >= 2;
  const lastWorldPos = sameWorld && world ? toPos(world.WorldPosition, world.WorldRotation) : undefined;
  let scene = sub ? mod.scenes.find((s) => s.id === String(sub.MapId)) : undefined;
  let playerPos = sub ? toPos(sub.CurrentPos, sub.CurrentOri) : undefined;
  if (!scene || scene.id === worldId) {
    if (worldScene && (lastWorldPos || !sameWorld)) {
      [scene, playerPos] = [worldScene, lastWorldPos ?? { ...worldScene.spawnPoint }];
    }
  }
  if (!scene || !playerPos) {
    scene = mod.scenes.find((s) => s.id === mod.startSceneId) ?? mod.scenes[0];
    playerPos = { ...scene.spawnPoint };
  }

  const itemOwners: Record<string, string> = {};
  for (const role of party) {
    for (const id of [role.weaponId, role.armorId, role.xiulianItemId]) if (id) itemOwners[id] = role.characterId;
  }

  // .NET ticks of a local time (100 ns since year 1).
  const startMs = num(obj(v1._startDate).ticks) / 10000 - 62135596800000;
  const start = new Date(startMs + new Date(Math.max(0, startMs) || 0).getTimezoneOffset() * 60000);

  const result = GameSaveDataSchema.safeParse({
    slotId,
    label: archive.summary || `${party[0].level}级 · ${scene.name} · 队伍:${party.length}人`,
    modId: mod.meta.id,
    modName: mod.meta.name,
    savedAt: archive.savedAt,
    sceneId: scene.id,
    sceneName: scene.name,
    playerPos,
    lastWorldPos,
    silver,
    party,
    allRoles,
    inventory,
    flags,
    openedChests,
    openedChestIds,
    hiddenEntities: objects.hiddenEntities,
    sceneObjectStates: objects.sceneObjectStates,
    eventOverrides,
    eventCounters,
    eventPics,
    fixObjectFlags,
    sceneRoleAnimations,
    shopBoughtCounts,
    itemOwners,
    worldBoat: sameWorld && world?.BoatWorldPos
      ? { ...toPos(world.BoatWorldPos, world.BoatRotate), onBoat: num(world.OnBoat) > 0, areaMask: int(world.areaMask) }
      : undefined,
    startDateIso: startMs > 0 ? start.toISOString() : archive.savedAt,
  });
  if (!result.success) {
    console.warn(`[JYX3 V1Save] archive_${archive.index} failed schema validation:`, result.error.issues.slice(0, 8));
    return null;
  }
  return result.data;
}

/** Free slots for `count` imported saves: empty manual slots first, then extra `v1_slot_<n>` rows. */
export function pickImportSlots(mod: Pick<ModPackage, 'saveSlots'>, taken: readonly string[], count: number): string[] {
  const free = getManualSaveSlotIds(mod.saveSlots).filter((id) => !taken.includes(id));
  for (let n = 1; free.length < count; n++) if (!taken.includes(`v1_slot_${n}`)) free.push(`v1_slot_${n}`);
  return free.slice(0, count);
}
