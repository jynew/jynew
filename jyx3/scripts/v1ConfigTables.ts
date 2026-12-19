/**
 * Keep every column of a V1.x MOD's generated `Configs/Lua` tables.
 *
 * `buildJyxModPackage` maps only the columns the 2.0 data model has (see the SCHEMA in
 * import-jyx2.ts). V1.x MODs often add their own columns (item lore pages, role types, AI
 * kinds…) that their Lua reads. Those stay with the MOD: each table's extra columns become a
 * custom table `v1_<table>` (one row per config row, keyed by its `Id`) that the MOD's
 * TypeScript reads with `sdk.data.table('v1_item')`. Tables 2.0 does not import at all are kept
 * whole.
 */
import fs from 'node:fs';
import path from 'node:path';
import { LuaFactory } from 'wasmoon';
import type { CustomFieldDef, CustomTableDef } from '../src/core/schema/modSchema';

/** Columns `buildJyxModPackage` already maps into characters/skills/items/... */
export const IMPORTED_V1_COLUMNS: Record<string, readonly string[]> = {
  Character: [
    'Id', 'Pic', 'HpInc', 'Name', 'Sexual', 'Level', 'Exp', 'MaxHp', 'Weapon', 'Armor',
    'MpType', 'MaxMp', 'Attack', 'Qinggong', 'Defence', 'Heal', 'UsePoison', 'DePoison',
    'AntiPoison', 'Quanzhang', 'Yujian', 'Shuadao', 'Qimen', 'Anqi', 'Wuxuechangshi',
    'Pinde', 'AttackPoison', 'Zuoyouhubo', 'IQ', 'Skills', 'Items', 'LeaveStoryId', 'ModelFileKey',
  ],
  Skill: ['Id', 'Name', 'DamageType', 'SkillCoverType', 'MpCost', 'Poison', 'Levels', 'DisplayFileName'],
  Item: [
    'Id', 'Name', 'Desc', 'Skill', 'EquipmentType', 'ItemType', 'AddHp', 'AddMaxHp', 'ChangePoisonLevel',
    'AddTili', 'ChangeMPType', 'AddMp', 'AddMaxMp', 'Attack', 'Qinggong', 'Defence', 'Heal',
    'UsePoison', 'DePoison', 'AntiPoison', 'Quanzhang', 'Yujian', 'Shuadao', 'Qimen', 'Anqi',
    'Wuxuechangshi', 'AddPinde', 'Zuoyouhubo', 'AttackPoison', 'OnlySuitableRole', 'NeedMPType',
    'ConditionMp', 'ConditionAttack', 'ConditionQinggong', 'ConditionPoison', 'ConditionHeal',
    'ConditionDePoison', 'ConditionQuanzhang', 'ConditionYujian', 'ConditionShuadao',
    'ConditionQimen', 'ConditionAnqi', 'ConditionIQ', 'NeedExp', 'NeedCastration',
    'GenerateItemNeedExp', 'GenerateItemNeedCost', 'GenerateItems',
  ],
  Map: ['Id', 'Name', 'MapScene', 'TransportToMap', 'InMusic', 'OutMusic', 'EnterCondition', 'Tags'],
  Battle: ['Id', 'Name', 'MapScene', 'Exp', 'Music', 'TeamMates', 'AutoTeamMates', 'Enemies'],
  Shop: ['Id', 'ShopItems', 'Trigger'],
  Settings: ['Id', 'Name', 'Value'],
};

export interface V1ConfigTable {
  name: string;
  fields: string[];
  rows: Array<Record<string, unknown>>;
}

/** Read every generated config table with all of its columns, as plain JSON values. */
export async function loadV1ConfigTablesRaw(configDir: string): Promise<V1ConfigTable[]> {
  const lua = await new LuaFactory().createEngine();
  const tables: V1ConfigTable[] = [];
  let currentFields: string[] = [];
  try {
    lua.global.set('__fieldNames', () => currentFields);
    lua.global.set('__register', (name: string, json: string) => {
      const rows = JSON.parse(json) as unknown[][];
      tables.push({
        name,
        fields: currentFields,
        rows: rows.map((r) => Object.fromEntries(currentFields.map((f, i) => [f, r[i] ?? null]))),
      });
    });
    await lua.doString(`
      jy_utils = { prequire = function() return {} end }
      local function enc(v)
        local t = type(v)
        if t == 'nil' then return 'null' end
        if t == 'boolean' then return v and 'true' or 'false' end
        if t == 'number' then
          if v ~= v or v == math.huge or v == -math.huge then return 'null' end
          if math.type(v) == 'integer' then return tostring(v) end
          return string.format('%.17g', v)
        end
        if t == 'string' then
          return '"' .. v:gsub('[%c"\\\\]', function(c)
            if c == '"' then return '\\\\"' end
            if c == '\\\\' then return '\\\\\\\\' end
            return string.format('\\\\u%04x', c:byte())
          end) .. '"'
        end
        if t == 'table' then
          local n = rawlen(v)
          local parts = {}
          for i = 1, n do parts[i] = enc(rawget(v, i)) end
          return '[' .. table.concat(parts, ',') .. ']'
        end
        return 'null'
      end
      local mgr = {}
      function mgr:AddConfigTable(name, data)
        local fields = __fieldNames()
        local rows = {}
        for _, row in pairs(data) do
          local out = {}
          for i = 1, #fields do out[i] = enc(rawget(row, i)) end
          rows[#rows + 1] = '[' .. table.concat(out, ',') .. ']'
        end
        __register(name, '[' .. table.concat(rows, ',') .. ']')
      end
      Jyx2 = { GetModule = function() return mgr end }
    `);
    for (const file of fs.readdirSync(configDir).filter((f) => f.endsWith('.lua')).sort()) {
      const code = fs.readFileSync(path.join(configDir, file), 'utf-8').replace(/^﻿/, '');
      const idx = [...code.matchAll(/^fieldIdx\.([A-Za-z0-9_]+)\s*=\s*(\d+)/gm)];
      currentFields = [];
      for (const [, name, pos] of idx) currentFields[Number(pos) - 1] = name;
      currentFields = currentFields.map((f, i) => f ?? `col${i + 1}`);
      await lua.doString(code);
    }
  } finally {
    lua.global.close();
  }
  return tables;
}

function inferFieldType(values: unknown[]): CustomFieldDef['type'] {
  const present = values.filter((v) => v !== null && v !== undefined && v !== '');
  if (present.length === 0) return 'string';
  if (present.every((v) => typeof v === 'number')) return 'number';
  if (present.every((v) => typeof v === 'boolean')) return 'boolean';
  if (present.every((v) => typeof v === 'string' || typeof v === 'number')) return 'string';
  return 'json';
}

/** Custom tables holding the columns 2.0 does not map (whole table when 2.0 skips it). */
export function buildV1ExtensionTables(tables: V1ConfigTable[]): CustomTableDef[] {
  const out: CustomTableDef[] = [];
  for (const table of tables) {
    const imported = new Set(IMPORTED_V1_COLUMNS[table.name] ?? ['Id']);
    const extra = table.fields.filter((f) => !imported.has(f));
    if (extra.length === 0) continue;
    const fields: CustomFieldDef[] = extra.map((key) => {
      const type = inferFieldType(table.rows.map((r) => r[key]));
      return { key, label: key, type };
    });
    const rows = table.rows.map((r) => {
      const row: Record<string, unknown> = { id: String(r.Id ?? '') };
      for (const f of fields) {
        const v = r[f.key];
        row[f.key] = f.type === 'string' && typeof v === 'number' ? String(v) : (v ?? null);
      }
      return row as CustomTableDef['rows'][number];
    });
    out.push({
      id: `v1_${table.name.toLowerCase()}`,
      name: `V1 ${table.name}`,
      description: IMPORTED_V1_COLUMNS[table.name]
        ? `V1.x 配置表 ${table.name} 中 2.0 未映射的列，按 Id 对应。`
        : `V1.x 配置表 ${table.name}（2.0 不直接导入，整表保留）。`,
      fields,
      rows: rows.filter((r) => r.id !== ''),
    });
  }
  return out;
}
