import type { CharacterDef, ItemDef, ItemType, ModPackage } from '../schema/modSchema';
import { GameSaveDataSchema, type GameSaveData, type InventoryEntry, type RoleInstance } from '../schema/saveSchema';
import { addInventoryItem, createRoleInstance } from '../rpg/roleLogic';
import { normalizeSex } from '../rpg/sex';
import { DEBUG_SAVE_SLOT_ID } from './saveIsolation';

export const CREATE_TEAM_DEBUG_FILENAME = 'CreateTeamDebug.txt';

export const CREATE_TEAM_DEBUG_TEMPLATE = `// CreateTeamDebug.txt — 启动 MOD 后自动生成临时调试存档（不覆盖手动存档与自动档）
// 兼容 V1 原版 5 条语法，并支持 V2 队友属性/武功/装备/银两/场景/标记扩展：
//
// [hero]
// props=Hp,999|MaxHp,999|Mp,999|MaxMp,999|Zuoyouhubo,1|Attack,100|Defence,98|Qinggong,100|MpType,2
// skills=61,900|64,900|25,10
// equip=117,125,41
// teammates=76|58
// items=174,5000|20,99|26,99
// allItem: 1,2,3
//
// [role:76]
// props=Attack,100|Defence,100|Qinggong,100
// skills=61,10
//
// silver=50000
// scene=70
// pos=0,0,0,0
// flags=debug_mode,1
`;

export interface CreateTeamDebugResult {
  save: GameSaveData | null;
  warnings: string[];
  hasEntries: boolean;
}

type MpTypeValue = 'yin' | 'yang' | 'harmony';

const V1_TYPE_MAP: Record<string, ItemType[]> = {
  '0': ['quest'],
  '1': ['weapon', 'armor'],
  '2': ['manual'],
  '3': ['consumable'],
  '4': ['hidden_weapon'],
  quest: ['quest'],
  weapon: ['weapon'],
  armor: ['armor'],
  manual: ['manual'],
  consumable: ['consumable'],
  hidden_weapon: ['hidden_weapon'],
  all: ['quest', 'weapon', 'armor', 'manual', 'consumable', 'hidden_weapon'],
};

const ITEM_TYPE_TO_V1: Record<ItemType, number> = {
  quest: 0,
  weapon: 1,
  armor: 1,
  manual: 2,
  consumable: 3,
  hidden_weapon: 4,
};

const PROP_ALIASES: Record<string, string> = {
  name: 'name',
  姓名: 'name',
  sex: 'sex',
  性别: 'sex',
  level: 'level',
  等级: 'level',
  exp: 'exp',
  经验: 'exp',
  hp: 'hp',
  生命: 'hp',
  maxhp: 'maxHp',
  最大生命: 'maxHp',
  生命上限: 'maxHp',
  mp: 'mp',
  内力: 'mp',
  maxmp: 'maxMp',
  最大内力: 'maxMp',
  内力上限: 'maxMp',
  mptype: 'mpType',
  内力属性: 'mpType',
  内力性质: 'mpType',
  attack: 'attack',
  攻击: 'attack',
  defence: 'defence',
  defense: 'defence',
  防御: 'defence',
  qinggong: 'qinggong',
  轻功: 'qinggong',
  heal: 'heal',
  医疗: 'heal',
  usepoison: 'usePoison',
  用毒: 'usePoison',
  depoison: 'dePoison',
  解毒: 'dePoison',
  antipoison: 'antiPoison',
  抗毒: 'antiPoison',
  quanzhang: 'quanzhang',
  拳掌: 'quanzhang',
  yujian: 'yujian',
  御剑: 'yujian',
  shuadao: 'shuadao',
  耍刀: 'shuadao',
  qimen: 'qimen',
  特殊: 'qimen',
  奇门: 'qimen',
  anqi: 'anqi',
  暗器: 'anqi',
  wuxuechangshi: 'wuxuechangshi',
  武学: 'wuxuechangshi',
  武学常识: 'wuxuechangshi',
  pinde: 'pinde',
  品德: 'pinde',
  shengwang: 'shengwang',
  声望: 'shengwang',
  attackpoison: 'attackPoison',
  攻击带毒: 'attackPoison',
  zuoyouhubo: 'zuoyouhubo',
  左右互搏: 'zuoyouhubo',
  互搏: 'zuoyouhubo',
  iq: 'iq',
  资质: 'iq',
  hpinc: 'hpInc',
  tili: 'tili',
  体力: 'tili',
  hurt: 'hurt',
  受伤: 'hurt',
  poison: 'poison',
  中毒: 'poison',
  expforitem: 'expForItem',
  expformakeitem: 'expForMakeItem',
  weapon: 'weaponId',
  weaponid: 'weaponId',
  武器: 'weaponId',
  armor: 'armorId',
  armorid: 'armorId',
  防具: 'armorId',
  xiulianwupin: 'xiulianItemId',
  xiulian: 'xiulianItemId',
  xiulianitemid: 'xiulianItemId',
  修炼: 'xiulianItemId',
};

function parseSkillLevel(raw: number): { level: number; exp: number } {
  const n = Math.trunc(raw);
  if (n >= 100) {
    return {
      level: Math.max(1, Math.min(99, Math.floor(n / 100) + 1)),
      exp: Math.max(0, Math.min(99, n % 100)),
    };
  }
  if (n <= 0) return { level: 1, exp: 0 };
  return { level: Math.max(1, Math.min(99, n)), exp: 0 };
}

function parseMpType(raw: string): MpTypeValue | null {
  const s = raw.trim().toLowerCase();
  if (s === '0' || s === 'yin' || s === '阴' || s === '阴性') return 'yin';
  if (s === '1' || s === 'yang' || s === '阳' || s === '阳性') return 'yang';
  if (s === '2' || s === 'harmony' || s === '调和') return 'harmony';
  return null;
}

function parseFlagValue(raw: string): string | number | boolean {
  const s = raw.trim();
  if (s.toLowerCase() === 'true') return true;
  if (s.toLowerCase() === 'false') return false;
  if (/^[+-]?\d+$/.test(s)) return Number(s);
  return s;
}

function findCharacterDef(mod: Pick<ModPackage, 'characters'>, token: string): CharacterDef | undefined {
  const t = token.trim();
  if (!t) return undefined;
  return mod.characters.find((c) => c.id === t) ?? mod.characters.find((c) => c.name === t);
}

function findItemDef(mod: Pick<ModPackage, 'items'>, token: string): ItemDef | undefined {
  const t = token.trim();
  if (!t) return undefined;
  return mod.items.find((it) => it.id === t) ?? mod.items.find((it) => it.name === t);
}

function findSkillId(mod: Pick<ModPackage, 'skills'>, token: string): string | undefined {
  const t = token.trim();
  if (!t) return undefined;
  return (mod.skills.find((s) => s.id === t) ?? mod.skills.find((s) => s.name === t))?.id;
}

interface ParsedDirective {
  sectionRole: string | null; // null = hero
  kind:
    | 'skills'
    | 'teammates'
    | 'items'
    | 'allItem'
    | 'props'
    | 'equip'
    | 'role_props'
    | 'role_skills'
    | 'role_equip'
    | 'silver'
    | 'scene'
    | 'pos'
    | 'flags'
    | 'label';
  target?: string;
  value: string;
  lineNo: number;
}

export interface ParsedCreateTeamDebug {
  directives: ParsedDirective[];
  joinedFromSections: string[];
  warnings: string[];
}

export function parseCreateTeamDebug(text: string): ParsedCreateTeamDebug {
  const directives: ParsedDirective[] = [];
  const joinedFromSections: string[] = [];
  const warnings: string[] = [];
  let currentRole: string | null = null;

  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('//') || raw.startsWith('#')) continue;

    const secMatch = /^\[([^\]]+)\]$/.exec(raw);
    if (secMatch) {
      const sec = secMatch[1].trim();
      const lower = sec.toLowerCase();
      if (lower === 'hero' || lower === 'player' || lower === 'protagonist') {
        currentRole = null;
      } else if (lower.startsWith('role:')) {
        currentRole = sec.slice(5).trim() || null;
      } else if (lower.startsWith('teammate:')) {
        const token = sec.slice(9).trim();
        if (token) {
          currentRole = token;
          joinedFromSections.push(token);
        }
      } else {
        warnings.push(`L${lineNo}: unknown section [${sec}]`);
      }
      continue;
    }

    const roleDotMatch = /^role\.([^.=]+)\.(props|skills|equip)\s*[:=]\s*(.*)$/i.exec(raw);
    if (roleDotMatch) {
      const kind =
        roleDotMatch[2].toLowerCase() === 'props'
          ? 'role_props'
          : roleDotMatch[2].toLowerCase() === 'skills'
            ? 'role_skills'
            : 'role_equip';
      directives.push({
        sectionRole: currentRole,
        kind,
        target: roleDotMatch[1].trim(),
        value: roleDotMatch[3].trim(),
        lineNo,
      });
      continue;
    }

    const eqMatch = /^([a-zA-Z_]+)\s*[:=]\s*(.*)$/.exec(raw);
    if (!eqMatch) {
      warnings.push(`L${lineNo}: ignored unrecognized line`);
      continue;
    }
    const key = eqMatch[1].toLowerCase();
    const val = eqMatch[2].trim();

    if (key === 'skills' || key === 'skill') {
      directives.push({ sectionRole: currentRole, kind: 'skills', value: val, lineNo });
    } else if (key === 'teammates' || key === 'teammate' || key === 'team') {
      directives.push({ sectionRole: currentRole, kind: 'teammates', value: val, lineNo });
    } else if (key === 'items' || key === 'item') {
      directives.push({ sectionRole: currentRole, kind: 'items', value: val, lineNo });
    } else if (key === 'allitem' || key === 'allitems') {
      directives.push({ sectionRole: currentRole, kind: 'allItem', value: val, lineNo });
    } else if (key === 'props' || key === 'prop' || key === 'attrs') {
      directives.push({ sectionRole: currentRole, kind: 'props', value: val, lineNo });
    } else if (key === 'equip') {
      directives.push({ sectionRole: currentRole, kind: 'equip', value: val, lineNo });
    } else if (key === 'teammate_props' || key === 'teammateprops') {
      const colonIdx = val.indexOf(':');
      if (colonIdx > 0) {
        directives.push({
          sectionRole: currentRole,
          kind: 'role_props',
          target: val.slice(0, colonIdx).trim(),
          value: val.slice(colonIdx + 1).trim(),
          lineNo,
        });
      } else {
        warnings.push(`L${lineNo}: expected roleId:prop,val`);
      }
    } else if (key === 'teammate_skills' || key === 'teammateskills') {
      const colonIdx = val.indexOf(':');
      if (colonIdx > 0) {
        directives.push({
          sectionRole: currentRole,
          kind: 'role_skills',
          target: val.slice(0, colonIdx).trim(),
          value: val.slice(colonIdx + 1).trim(),
          lineNo,
        });
      } else {
        warnings.push(`L${lineNo}: expected roleId:skillId,level`);
      }
    } else if (key === 'silver' || key === 'money') {
      directives.push({ sectionRole: currentRole, kind: 'silver', value: val, lineNo });
    } else if (key === 'scene' || key === 'map') {
      directives.push({ sectionRole: currentRole, kind: 'scene', value: val, lineNo });
    } else if (key === 'pos' || key === 'position') {
      directives.push({ sectionRole: currentRole, kind: 'pos', value: val, lineNo });
    } else if (key === 'flags' || key === 'flag') {
      directives.push({ sectionRole: currentRole, kind: 'flags', value: val, lineNo });
    } else if (key === 'label') {
      directives.push({ sectionRole: currentRole, kind: 'label', value: val, lineNo });
    } else {
      warnings.push(`L${lineNo}: unknown directive "${eqMatch[1]}"`);
    }
  }

  return { directives, joinedFromSections, warnings };
}

/**
 * Builds an in-memory temporary debug save from `CreateTeamDebug.txt` text.
 * Returns `{ save: null, hasEntries: false }` when the file contains only comments / whitespace.
 */
export function buildDebugSaveFromConfig(
  mod: ModPackage,
  text: string,
  opts?: { sourcePath?: string }
): CreateTeamDebugResult {
  const parsed = parseCreateTeamDebug(text);
  if (parsed.directives.length === 0 && parsed.joinedFromSections.length === 0) {
    return { save: null, warnings: parsed.warnings, hasEntries: false };
  }

  const warnings = [...parsed.warnings];
  const moneyId = mod.jyx2Meta?.moneyItemId ?? '174';
  const startScene = mod.scenes.find((s) => s.id === mod.startSceneId) ?? mod.scenes[0];
  let sceneId = startScene.id;
  let playerPos = { ...startScene.spawnPoint };
  let silver = mod.startingSilver ?? 0;
  let inventory: InventoryEntry[] = [];
  for (const e of mod.startingItems ?? []) {
    if (e.itemId === moneyId) silver += e.count;
    else inventory = addInventoryItem(inventory, e.itemId, e.count);
  }
  const flags: Record<string, string | number | boolean> = {};
  const itemOwners: Record<string, string> = {};
  const party: RoleInstance[] = [];
  const allRoles: Record<string, RoleInstance> = {};
  const explicitHp = new Set<string>();
  const explicitMp = new Set<string>();
  const maxHpTouched = new Set<string>();
  const maxMpTouched = new Set<string>();
  let customLabel: string | undefined;

  const ensureRole = (charDef: CharacterDef): RoleInstance => {
    const existingParty = party.find((r) => r.characterId === charDef.id);
    if (existingParty) return existingParty;
    if (allRoles[charDef.id]) return allRoles[charDef.id];
    const created = createRoleInstance(charDef);
    allRoles[charDef.id] = created;
    return created;
  };

  const syncRole = (role: RoleInstance) => {
    allRoles[role.characterId] = role;
    const idx = party.findIndex((r) => r.characterId === role.characterId);
    if (idx >= 0) party[idx] = role;
  };

  const joinCharacter = (charDef: CharacterDef) => {
    if (party.some((r) => r.characterId === charDef.id)) return;
    const role = ensureRole(charDef);
    party.push(role);
    for (const it of charDef.items ?? []) {
      if (it.itemId === moneyId) silver += it.count;
      else inventory = addInventoryItem(inventory, it.itemId, it.count);
    }
    flags[`joined_items_${charDef.id}`] = true;
    for (const itemId of [role.weaponId, role.armorId, role.xiulianItemId]) {
      if (itemId && !itemOwners[itemId]) itemOwners[itemId] = role.characterId;
    }
  };

  const protDef = findCharacterDef(mod, mod.protagonistId) ?? mod.characters[0];
  joinCharacter(protDef);
  for (const tid of mod.startingPartyIds ?? []) {
    const def = findCharacterDef(mod, tid);
    if (def) joinCharacter(def);
  }
  for (const token of parsed.joinedFromSections) {
    const def = findCharacterDef(mod, token);
    if (!def) {
      warnings.push(`teammate section not found: ${token}`);
      continue;
    }
    joinCharacter(def);
  }

  const resolveTargetRole = (token: string | null | undefined, lineNo: number): RoleInstance | null => {
    if (!token) return party[0];
    const def = findCharacterDef(mod, token);
    if (!def) {
      warnings.push(`L${lineNo}: role not found "${token}"`);
      return null;
    }
    return ensureRole(def);
  };

  const assignEquip = (role: RoleInstance, slot: 'weaponId' | 'armorId' | 'xiulianItemId', rawVal: string, lineNo: number) => {
    const v = rawVal.trim();
    const prev = role[slot];
    if (prev && itemOwners[prev] === role.characterId) {
      delete itemOwners[prev];
    }
    if (!v || v === '-1') {
      role[slot] = undefined;
      return;
    }
    const item = findItemDef(mod, v);
    if (!item) {
      warnings.push(`L${lineNo}: equip item not found "${v}"`);
      return;
    }
    role[slot] = item.id;
    if (!inventory.some((e) => e.itemId === item.id && e.count > 0)) {
      inventory = addInventoryItem(inventory, item.id, 1);
    }
    itemOwners[item.id] = role.characterId;
  };

  const applyProps = (role: RoleInstance, raw: string, lineNo: number) => {
    for (const pair of raw.split('|')) {
      const seg = pair.trim();
      if (!seg) continue;
      const commaIdx = seg.indexOf(',');
      if (commaIdx <= 0) {
        warnings.push(`L${lineNo}: invalid prop "${seg}"`);
        continue;
      }
      const rawKey = seg.slice(0, commaIdx).trim();
      const rawVal = seg.slice(commaIdx + 1).trim();
      const mapped = PROP_ALIASES[rawKey.toLowerCase()];
      if (!mapped) {
        warnings.push(`L${lineNo}: unknown prop "${rawKey}"`);
        continue;
      }
      if (mapped === 'name') {
        if (rawVal) role.name = rawVal;
      } else if (mapped === 'mpType') {
        const mp = parseMpType(rawVal);
        if (mp) role.mpType = mp;
        else warnings.push(`L${lineNo}: invalid mpType "${rawVal}"`);
      } else if (mapped === 'zuoyouhubo') {
        role.zuoyouhubo = rawVal.toLowerCase() === 'true' || Number(rawVal) > 0;
      } else if (mapped === 'sex') {
        role.sex = normalizeSex(rawVal);
      } else if (mapped === 'weaponId' || mapped === 'armorId' || mapped === 'xiulianItemId') {
        assignEquip(role, mapped, rawVal, lineNo);
      } else {
        const n = Number(rawVal);
        if (!Number.isFinite(n)) {
          warnings.push(`L${lineNo}: non-numeric value "${rawVal}" for prop "${rawKey}"`);
          continue;
        }
        const intVal = Math.trunc(n);
        if (mapped === 'hp') {
          role.hp = Math.max(0, intVal);
          explicitHp.add(role.characterId);
        } else if (mapped === 'maxHp') {
          role.maxHp = Math.max(1, intVal);
          maxHpTouched.add(role.characterId);
        } else if (mapped === 'mp') {
          role.mp = Math.max(0, intVal);
          explicitMp.add(role.characterId);
        } else if (mapped === 'maxMp') {
          role.maxMp = Math.max(0, intVal);
          maxMpTouched.add(role.characterId);
        } else if (mapped === 'level' || mapped === 'iq' || mapped === 'hpInc') {
          (role as unknown as Record<string, unknown>)[mapped] = Math.max(1, intVal);
        } else {
          (role as unknown as Record<string, unknown>)[mapped] = Math.max(0, intVal);
        }
      }
    }
    syncRole(role);
  };

  const applySkills = (role: RoleInstance, raw: string, lineNo: number) => {
    for (const pair of raw.split('|')) {
      const seg = pair.trim();
      if (!seg) continue;
      const parts = seg.split(',');
      const skillToken = parts[0]?.trim() ?? '';
      const skillId = findSkillId(mod, skillToken);
      if (!skillId) {
        warnings.push(`L${lineNo}: skill not found "${skillToken}"`);
        continue;
      }
      const rawLevel = parts[1] !== undefined && parts[1].trim() !== '' ? Number(parts[1].trim()) : 1;
      const { level, exp } = parseSkillLevel(Number.isFinite(rawLevel) ? rawLevel : 1);
      const existing = role.skills.find((s) => s.skillId === skillId);
      if (existing) {
        existing.level = level;
        existing.exp = exp;
      } else {
        role.skills.push({ skillId, level, exp });
      }
    }
    syncRole(role);
  };

  const applyEquipLine = (role: RoleInstance, raw: string, lineNo: number) => {
    const parts = raw.split(',');
    if (parts[0] !== undefined) assignEquip(role, 'weaponId', parts[0], lineNo);
    if (parts[1] !== undefined) assignEquip(role, 'armorId', parts[1], lineNo);
    if (parts[2] !== undefined) assignEquip(role, 'xiulianItemId', parts[2], lineNo);
    syncRole(role);
  };

  for (const d of parsed.directives) {
    if (d.kind === 'teammates') {
      for (const tok of d.value.split('|')) {
        const clean = tok.trim();
        if (!clean) continue;
        const def = findCharacterDef(mod, clean);
        if (!def) {
          warnings.push(`L${d.lineNo}: teammate not found "${clean}"`);
          continue;
        }
        joinCharacter(def);
      }
    } else if (d.kind === 'items') {
      for (const pair of d.value.split('|')) {
        const seg = pair.trim();
        if (!seg) continue;
        const parts = seg.split(',');
        const itemToken = parts[0]?.trim() ?? '';
        const count = parts[1] !== undefined && parts[1].trim() !== '' ? Math.trunc(Number(parts[1].trim())) : 1;
        if (!Number.isFinite(count) || count === 0) continue;
        if (itemToken === moneyId) {
          silver = Math.max(0, silver + count);
          continue;
        }
        const item = findItemDef(mod, itemToken);
        if (!item) {
          warnings.push(`L${d.lineNo}: item not found "${itemToken}"`);
          continue;
        }
        if (item.id === moneyId) silver = Math.max(0, silver + count);
        else if (count > 0) inventory = addInventoryItem(inventory, item.id, count);
      }
    } else if (d.kind === 'allItem') {
      const wantedTypes = new Set<ItemType>();
      for (const tok of d.value.split(/[,|]/)) {
        const clean = tok.trim().toLowerCase();
        if (!clean) continue;
        const mapped = V1_TYPE_MAP[clean];
        if (!mapped) {
          warnings.push(`L${d.lineNo}: unknown item type "${tok.trim()}"`);
          continue;
        }
        for (const t of mapped) wantedTypes.add(t);
      }
      if (wantedTypes.size > 0) {
        for (const item of mod.items) {
          if (item.id === moneyId) continue;
          const matchesV1 =
            item.jyx2ItemType !== undefined &&
            Array.from(wantedTypes).some((wt) => ITEM_TYPE_TO_V1[wt] === item.jyx2ItemType);
          if (wantedTypes.has(item.type) || matchesV1) {
            inventory = addInventoryItem(inventory, item.id, 99);
          }
        }
      }
    } else if (d.kind === 'props') {
      const role = resolveTargetRole(d.sectionRole, d.lineNo);
      if (role) applyProps(role, d.value, d.lineNo);
    } else if (d.kind === 'skills') {
      const role = resolveTargetRole(d.sectionRole, d.lineNo);
      if (role) applySkills(role, d.value, d.lineNo);
    } else if (d.kind === 'equip') {
      const role = resolveTargetRole(d.sectionRole, d.lineNo);
      if (role) applyEquipLine(role, d.value, d.lineNo);
    } else if (d.kind === 'role_props') {
      const role = resolveTargetRole(d.target, d.lineNo);
      if (role) applyProps(role, d.value, d.lineNo);
    } else if (d.kind === 'role_skills') {
      const role = resolveTargetRole(d.target, d.lineNo);
      if (role) applySkills(role, d.value, d.lineNo);
    } else if (d.kind === 'role_equip') {
      const role = resolveTargetRole(d.target, d.lineNo);
      if (role) applyEquipLine(role, d.value, d.lineNo);
    } else if (d.kind === 'silver') {
      const n = Number(d.value);
      if (Number.isFinite(n)) silver = Math.max(0, Math.trunc(n));
      else warnings.push(`L${d.lineNo}: invalid silver "${d.value}"`);
    } else if (d.kind === 'scene') {
      const sc = mod.scenes.find((s) => s.id === d.value || s.name === d.value || s.unitySceneName === d.value);
      if (sc) {
        sceneId = sc.id;
        playerPos = { ...sc.spawnPoint };
      } else {
        warnings.push(`L${d.lineNo}: scene not found "${d.value}"`);
      }
    } else if (d.kind === 'pos') {
      const nums = d.value.split(',').map((x) => Number(x.trim()));
      if (nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite)) {
        playerPos = {
          x: nums[0],
          y: nums[1],
          z: nums[2],
          rotY: Number.isFinite(nums[3]) ? nums[3] : playerPos.rotY,
        };
      } else {
        warnings.push(`L${d.lineNo}: invalid pos "${d.value}"`);
      }
    } else if (d.kind === 'flags') {
      for (const pair of d.value.split('|')) {
        const seg = pair.trim();
        if (!seg) continue;
        const commaIdx = seg.indexOf(',');
        if (commaIdx <= 0) continue;
        const fk = seg.slice(0, commaIdx).trim();
        const fv = seg.slice(commaIdx + 1).trim();
        if (fk) flags[fk] = parseFlagValue(fv);
      }
    } else if (d.kind === 'label') {
      if (d.value) customLabel = d.value;
    }
  }

  // Keep hp/mp consistent when only MaxHp/MaxMp was raised or when explicit Hp/Mp exceeds new max.
  for (const role of Object.values(allRoles)) {
    if (maxHpTouched.has(role.characterId) && !explicitHp.has(role.characterId)) {
      role.hp = role.maxHp;
    } else if (role.hp > role.maxHp) {
      role.hp = role.maxHp;
    }
    if (maxMpTouched.has(role.characterId) && !explicitMp.has(role.characterId)) {
      role.mp = role.maxMp;
    } else if (role.mp > role.maxMp) {
      role.mp = role.maxMp;
    }
    syncRole(role);
  }

  const targetScene = mod.scenes.find((s) => s.id === sceneId) ?? startScene;
  const save = GameSaveDataSchema.parse({
    slotId: DEBUG_SAVE_SLOT_ID,
    modId: mod.meta.id,
    modName: mod.meta.name,
    label: customLabel ?? `CreateTeamDebug${opts?.sourcePath ? '' : ' (Temp)'}`,
    savedAt: new Date().toISOString(),
    playtimeSec: 0,
    sceneId: targetScene.id,
    sceneName: targetScene.name,
    playerPos,
    silver,
    party,
    allRoles,
    inventory,
    flags,
    itemOwners,
  });

  return { save, warnings, hasEntries: true };
}
