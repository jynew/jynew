import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { LuaFactory } from 'wasmoon';
import { validateMod } from '../src/core/mod/validateMod';
import { applyRoguelikeTsScripts } from '../src/data/roguelikeTsScripts';
import { transpileLuaEventToTs } from './luaToTsTranspiler';
import {
  applyJyx2GameplayFixups,
  assignRoamingShopEvents,
  dedupeChestIds,
  deferShadowingSlotEvents,
  makeSlotTriggersRepeatable,
} from './jyx2ImportFixups';
import { resolveModRules } from '../src/core/rules/modRules';
import type {
  BattleDef,
  BattleGridConfig,
  CharacterDef,
  ItemDef,
  ItemType,
  ModelStyle,
  ModPackage,
  ModRules,
  SceneChest,
  SceneDef,
  SceneNpc,
  ScenePortal,
  SceneProp,
  SceneTheme,
  SceneTrigger,
  ShopDef,
  SkillCategory,
  SkillCoverType,
  SkillDef,
  SkillVfxLayer,
} from '../src/core/schema/modSchema';

const JYX3_ROOT = process.cwd();
const JYX2_ROOT = path.resolve(JYX3_ROOT, '..', 'jyx2');
const PUBLIC_ASSETS = path.join(JYX3_ROOT, 'public', 'assets', 'jyx2');
const PUBLIC_3D_ASSETS = path.join(JYX3_ROOT, 'public', 'assets', 'jyx2-3d');
const PUBLIC_MODS = path.join(JYX3_ROOT, 'public', 'mods');

interface ExportedMetaJson {
  sceneName: string;
  isWorldMap: boolean;
  isBattle: boolean;
  bounds: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
  skybox: { baseUrl: string } | null;
  ambient: { sky: string; equator: string; ground: string; intensity: number };
  fog: { enabled: boolean; color: string; density: number; start: number; end: number };
  camera?: { offset: { x: number; y: number; z: number }; fov: number };
  playerScale?: number;
  playerSpeed?: number;
  spawns: Array<{ name: string; x: number; y: number; z: number; rotY: number }>;
  portals: Array<{
    name: string;
    label: string;
    transportTriggerName: string;
    extraCommand?: string;
    x: number;
    y: number;
    z: number;
    radius: number;
    targetNodeNames?: string[];
    targetNodePaths?: string[];
    /** Written by exporters that have no `.unity` source to re-parse (V1.x bundle scenes). */
    isActive?: boolean;
    nodePath?: string;
  }>;
  /** Renderers that only cast shadows (bundle exports; otherwise parsed from the `.unity`). */
  shadowOnlyNodePaths?: string[];
  events: Array<{
    name: string;
    eventIndex: number;
    x: number;
    y: number;
    z: number;
    radius: number;
    halfExtents?: { x: number; z: number };
    interactiveEventId: string;
    useItemEventId: string;
    enterEventId: string;
    targetNodePaths?: string[];
    nodePath?: string;
  }>;
  chests?: Array<{
    id: string;
    nodePath: string;
    displayType: 'hide' | 'setOpened';
    prefabKey: string;
    isLock: boolean;
    x: number;
    y: number;
    z: number;
  }>;
  battleCells?: Array<{ gx: number; gz: number; x: number; y: number; z: number }>;
  dynamicMarkers?: Array<{ path: string; name: string; x: number; y: number; z: number; rotY: number }>;
  navMesh?: { vertices: number[]; indices: number[] } | null;
}

function resolveExactSceneStem(sceneDir: string, sceneFile: string): string {
  if (!sceneFile || !fs.existsSync(sceneDir)) return sceneFile;
  const targetLower = `${sceneFile.toLowerCase()}.glb`;
  const targetMetaLower = `${sceneFile.toLowerCase()}.meta.json`;
  for (const entry of fs.readdirSync(sceneDir)) {
    const lower = entry.toLowerCase();
    if (lower === targetLower) return entry.slice(0, -'.glb'.length);
    if (lower === targetMetaLower) return entry.slice(0, -'.meta.json'.length);
  }
  return sceneFile;
}

function pointInNavMesh(
  nav: { vertices: number[]; indices: number[] } | null | undefined,
  px: number,
  pz: number
): { inside: boolean; y: number; triIndex?: number } {
  if (!nav || !nav.vertices?.length || !nav.indices?.length) return { inside: true, y: 0 };
  const v = nav.vertices;
  const idx = nav.indices;
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const i0 = idx[i] * 3;
    const i1 = idx[i + 1] * 3;
    const i2 = idx[i + 2] * 3;
    if (i0 + 2 >= v.length || i1 + 2 >= v.length || i2 + 2 >= v.length) continue;
    const ax = v[i0], ay = v[i0 + 1], az = v[i0 + 2];
    const bx = v[i1], by = v[i1 + 1], bz = v[i1 + 2];
    const cx = v[i2], cy = v[i2 + 1], cz = v[i2 + 2];
    const v0x = cx - ax, v0z = cz - az;
    const v1x = bx - ax, v1z = bz - az;
    const v2x = px - ax, v2z = pz - az;
    const d00 = v0x * v0x + v0z * v0z;
    const d01 = v0x * v1x + v0z * v1z;
    const d02 = v0x * v2x + v0z * v2z;
    const d11 = v1x * v1x + v1z * v1z;
    const d12 = v1x * v2x + v1z * v2z;
    const denom = d00 * d11 - d01 * d01;
    if (Math.abs(denom) < 1e-7) continue;
    const u = (d11 * d02 - d01 * d12) / denom;
    const w = (d00 * d12 - d01 * d02) / denom;
    if (u >= 0 && w >= 0 && u + w <= 1) {
      return { inside: true, y: Number((ay + u * (cy - ay) + w * (by - ay)).toFixed(3)), triIndex: i / 3 };
    }
  }
  return { inside: false, y: 0 };
}

function computeInwardRotY(
  meta: ExportedMetaJson | null | undefined,
  sp: { x: number; y: number; z: number; rotY: number }
): number {
  if (Math.abs(sp.rotY) > 0.01) return Number(sp.rotY.toFixed(4));
  if (!meta) return 0;
  const interiorEvents = (meta.events ?? []).filter(
    (ev) => Math.hypot(ev.x - sp.x, ev.z - sp.z) > 2.5
  );
  const cx =
    interiorEvents.length > 0
      ? interiorEvents.reduce((sum, e) => sum + e.x, 0) / interiorEvents.length
      : (meta.bounds.min.x + meta.bounds.max.x) * 0.5;
  const cz =
    interiorEvents.length > 0
      ? interiorEvents.reduce((sum, e) => sum + e.z, 0) / interiorEvents.length
      : (meta.bounds.min.z + meta.bounds.max.z) * 0.5;
  if (Math.hypot(cx - sp.x, cz - sp.z) < 0.25) return 0;
  return Number(Math.atan2(cx - sp.x, cz - sp.z).toFixed(4));
}

function navConnectedTris(
  nav: { vertices: number[]; indices: number[] },
  startTri: number
): Set<number> {
  const idx = nav.indices;
  const edgeMap = new Map<string, number[]>();
  const triCount = Math.floor(idx.length / 3);
  for (let t = 0; t < triCount; t++) {
    const a = idx[t * 3];
    const b = idx[t * 3 + 1];
    const c = idx[t * 3 + 2];
    for (const [u, w] of [[a, b], [b, c], [c, a]]) {
      const key = u < w ? `${u}_${w}` : `${w}_${u}`;
      let list = edgeMap.get(key);
      if (!list) {
        list = [];
        edgeMap.set(key, list);
      }
      list.push(t);
    }
  }
  const visited = new Set<number>([startTri]);
  const queue = [startTri];
  while (queue.length > 0) {
    const cur = queue.pop()!;
    const a = idx[cur * 3];
    const b = idx[cur * 3 + 1];
    const c = idx[cur * 3 + 2];
    for (const [u, w] of [[a, b], [b, c], [c, a]]) {
      const key = u < w ? `${u}_${w}` : `${w}_${u}`;
      const neighbors = edgeMap.get(key);
      if (!neighbors) continue;
      for (const n of neighbors) {
        if (!visited.has(n)) {
          visited.add(n);
          queue.push(n);
        }
      }
    }
  }
  return visited;
}

function snapWorldSpawnToDryLand(
  nav: { vertices: number[]; indices: number[] } | null | undefined,
  anchorX: number,
  anchorY: number,
  anchorZ: number
): { x: number; y: number; z: number } {
  const anchorHit = nav?.vertices?.length && nav?.indices?.length ? pointInNavMesh(nav, anchorX, anchorZ) : null;
  const reachable =
    nav && anchorHit?.inside && anchorHit.triIndex !== undefined
      ? navConnectedTris(nav, anchorHit.triIndex)
      : null;
  // Search inland west/north offsets around 小虾米居 so protagonist lands on dry green grass (y >= 5.10), never the coastal shallows (y ~ 5.05)
  const dirs = [
    [-2.4, 1.2],
    [-2.8, 2.0],
    [-3.2, 0.0],
    [-1.8, 2.4],
    [0.0, 2.8],
    [-2.0, -1.6],
    [1.6, 2.2],
    [2.0, 1.4],
  ];
  let bestFallback: { x: number; y: number; z: number } | null = null;
  let bestAnyFallback: { x: number; y: number; z: number } | null = null;
  for (const scale of [1.4, 2.2, 3.0, 4.2]) {
    for (const [dx, dz] of dirs) {
      const tx = Number((anchorX + dx * scale).toFixed(2));
      const tz = Number((anchorZ + dz * scale).toFixed(2));
      const hit = pointInNavMesh(nav, tx, tz);
      if (hit.inside) {
        const pt = { x: tx, y: hit.y || anchorY, z: tz };
        const sameComp = !reachable || hit.triIndex === undefined || reachable.has(hit.triIndex);
        if (sameComp) {
          if (hit.y >= 5.1) return pt;
          if (!bestFallback) bestFallback = pt;
        } else if (!bestAnyFallback) {
          bestAnyFallback = pt;
        }
      }
    }
  }
  return bestFallback ?? bestAnyFallback ?? { x: anchorX - 4.0, y: anchorY, z: anchorZ + 2.5 };
}

function loadModelManifest(): Record<string, string> {
  const manifestPath = path.join(PUBLIC_3D_ASSETS, 'models', 'manifest.json');
  if (!fs.existsSync(manifestPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Record<string, string>;
  } catch {
    return {};
  }
}

/**
 * NPCs whose reused JYX2 prefab node name is another character's (the label would otherwise come
 * from the Unity node). Keyed `modFolder:mapId:eventIndex`.
 */
const SAMPLE_NPC_NAME_FIXES: Record<string, string> = {
  // 渡城 fruit stall: the 秃笔翁 prefab plays 张老板 (character 111).
  'SAMPLE:11:0': '张老板',
};

function resolveCharacterGltfUrl(
  manifest: Record<string, string>,
  modFolder: 'JYX2' | 'SAMPLE' | 'xiastart_roguelike',
  idNum: number,
  name: string,
  modelFileKey?: unknown
): string | undefined {
  const candidates: string[] = [];
  if (modFolder === 'SAMPLE') {
    candidates.push(`sample:${name}`);
  }
  if (typeof modelFileKey === 'string' && modelFileKey.trim()) {
    candidates.push(modelFileKey.trim());
  }
  candidates.push(name);
  // Strip trailing numerals like "华山弟子1" -> "华山弟子"
  const stripped = name.replace(/[\d\s]+$/g, '');
  if (stripped && stripped !== name) candidates.push(stripped);
  if (idNum === 0 && (modFolder === 'JYX2' || modFolder === 'xiastart_roguelike')) {
    candidates.unshift('Zhujue', '小虾米');
  }
  for (const key of candidates) {
    if (manifest[key]) return manifest[key];
  }
  return undefined;
}

function copyDirSync(src: string, dst: string, filterFn?: (file: string) => boolean): number {
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(dst, { recursive: true });
  let count = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      count += copyDirSync(srcPath, dstPath, filterFn);
    } else {
      if (entry.name.endsWith('.meta')) continue;
      if (filterFn && !filterFn(entry.name)) continue;
      const needCopy =
        !fs.existsSync(dstPath) ||
        fs.statSync(srcPath).size !== fs.statSync(dstPath).size;
      if (needCopy) {
        fs.copyFileSync(srcPath, dstPath);
      }
      count += 1;
    }
  }
  return count;
}

function syncJyx2Media(): void {
  const bs = path.join(JYX2_ROOT, 'Assets', 'BuildSource');
  const headCount = copyDirSync(path.join(bs, 'head'), path.join(PUBLIC_ASSETS, 'head'));
  const sampleHeadCount = copyDirSync(
    path.join(JYX2_ROOT, 'Assets', 'Mods', 'SAMPLE', 'BuildSource', 'head'),
    path.join(PUBLIC_ASSETS, 'sample-head')
  );
  const itemCount = copyDirSync(path.join(bs, 'Items'), path.join(PUBLIC_ASSETS, 'items'));
  const musicCount = copyDirSync(path.join(bs, 'Musics'), path.join(PUBLIC_ASSETS, 'musics'));
  const sampleMusicCount = copyDirSync(
    path.join(JYX2_ROOT, 'Assets', 'Mods', 'SAMPLE', 'BuildSource', 'Musics'),
    path.join(PUBLIC_ASSETS, 'sample-musics')
  );
  const soundCount = copyDirSync(path.join(bs, 'sound'), path.join(PUBLIC_ASSETS, 'sfx'));
  const sfxCount = copyDirSync(path.join(bs, 'SoundEffect'), path.join(PUBLIC_ASSETS, 'sfx'));
  const uiCount = copyDirSync(path.join(bs, 'UI'), path.join(PUBLIC_ASSETS, 'ui'));
  const jyx2UiDir = path.join(JYX2_ROOT, 'Assets', 'Jyx2UI');
  const jyx2UiDst = path.join(PUBLIC_ASSETS, 'ui', 'Jyx2UI');
  fs.mkdirSync(jyx2UiDst, { recursive: true });
  for (const fName of ['icons.png', 'mainmenu.png', 'gameoverImage.png', 'theend.png']) {
    const src = path.join(jyx2UiDir, fName);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(jyx2UiDst, fName));
  }
  for (const blk of ['block_blue.png', 'block_green.png', 'block_red.png']) {
    const src = path.join(jyx2UiDir, 'Res', 'Textures', blk);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(jyx2UiDst, blk));
  }

  // Copy authentic jyx2 primary UI font (font.ttf = LXGW WenKai, used across all Jyx2UI prefabs) + lishu.ttf (TheEnd/GameOver)
  for (const [srcName, dstName] of [
    ['font.ttf', 'font.ttf'],
    ['隶书.ttf', 'lishu.ttf'],
  ] as const) {
    const fontSrc = path.join(JYX2_ROOT, 'Assets', 'Resources', 'Font', srcName);
    const fontDst = path.join(PUBLIC_ASSETS, 'fonts', dstName);
    if (fs.existsSync(fontSrc)) {
      fs.mkdirSync(path.dirname(fontDst), { recursive: true });
      if (!fs.existsSync(fontDst) || fs.statSync(fontSrc).size !== fs.statSync(fontDst).size) {
        fs.copyFileSync(fontSrc, fontDst);
      }
    }
  }

  // Prefer git-tracked JYX3 custom banners under jyx3/assets/banners/, falling back to read-only jyx2/
  const customBannerDir = path.join(JYX3_ROOT, 'assets', 'banners');
  const bannerPairs: Array<{ customFile: string; fallbackSrc?: string; dstFile: string }> = [
    {
      customFile: 'jyx2-bg.png',
      dstFile: 'jyx2-bg.png',
    },
    {
      customFile: 'jyx2-banner.png',
      dstFile: 'jyx2-banner.png',
    },
    {
      customFile: 'jyx2-logo.png',
      dstFile: 'jyx2-logo.png',
    },
    {
      customFile: 'sample-bg.png',
      fallbackSrc: path.join(JYX2_ROOT, 'Assets', 'Mods', 'SAMPLE', 'bg.png'),
      dstFile: 'sample-bg.png',
    },
    {
      customFile: 'sample-banner.png',
      dstFile: 'sample-banner.png',
    },
    {
      customFile: 'roguelike-bg.png',
      fallbackSrc: path.join(JYX2_ROOT, 'Assets', 'Mods', 'xiastart_roguelike', 'ModAssets', 'coverbg.png'),
      dstFile: 'roguelike-bg.png',
    },
    {
      customFile: 'roguelike-banner.png',
      dstFile: 'roguelike-banner.png',
    },
  ];
  for (const bp of bannerPairs) {
    const customSrc = path.join(customBannerDir, bp.customFile);
    const resolvedSrc = fs.existsSync(customSrc) ? customSrc : bp.fallbackSrc;
    if (resolvedSrc && fs.existsSync(resolvedSrc)) {
      const dst = path.join(PUBLIC_ASSETS, 'ui', bp.dstFile);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(resolvedSrc, dst);
    }
  }

  // Sync Roguelike MOD assets (portraits, music) strictly read-only
  const rogueDir = path.join(JYX2_ROOT, 'Assets', 'Mods', 'xiastart_roguelike');
  copyDirSync(
    path.join(rogueDir, 'BuildSource', 'head'),
    path.join(PUBLIC_ASSETS, 'roguelike-head')
  );
  const rogueMusicCount = copyDirSync(
    path.join(rogueDir, 'BuildSource', 'Musics'),
    path.join(PUBLIC_ASSETS, 'roguelike-musics')
  );

  console.log(
    `[Sync Media] head=${headCount}, sampleHead=${sampleHeadCount}, items=${itemCount}, musics=${musicCount}, sampleMusics=${sampleMusicCount}, roguelikeMusics=${rogueMusicCount}, sfx=${soundCount + sfxCount}, ui=${uiCount}`
  );
}

async function loadLuaTables(configDir: string): Promise<Record<string, unknown[]>> {
  const factory = new LuaFactory();
  const lua = await factory.createEngine();
  try {
    const tables: Record<string, unknown[]> = {};
    lua.global.set('__registerTable', (name: string, data: unknown[]) => {
      tables[name] = data;
    });
    await lua.doString(`
      local SCHEMA = {
        Character = {
          "Id","Pic","HpInc","Name","Sexual","Level","Exp","MaxHp","Weapon","Armor",
          "MpType","MaxMp","Attack","Qinggong","Defence","Heal","UsePoison","DePoison",
          "AntiPoison","Quanzhang","Yujian","Shuadao","Qimen","Anqi","Wuxuechangshi",
          "Pinde","AttackPoison","Zuoyouhubo","IQ","Skills","Items","LeaveStoryId","ModelFileKey"
        },
        Skill = { "Id","Name","DamageType","SkillCoverType","MpCost","Poison","Levels","DisplayFileName" },
        Item = {
          "Id","Name","Desc","Skill","EquipmentType","ItemType","AddHp","AddMaxHp","ChangePoisonLevel",
          "AddTili","ChangeMPType","AddMp","AddMaxMp","Attack","Qinggong","Defence","Heal",
          "UsePoison","DePoison","AntiPoison","Quanzhang","Yujian","Shuadao","Qimen","Anqi",
          "Wuxuechangshi","AddPinde","Zuoyouhubo","AttackPoison","OnlySuitableRole","NeedMPType",
          "ConditionMp","ConditionAttack","ConditionQinggong","ConditionPoison","ConditionHeal",
          "ConditionDePoison","ConditionQuanzhang","ConditionYujian","ConditionShuadao",
          "ConditionQimen","ConditionAnqi","ConditionIQ","NeedExp","NeedCastration",
          "GenerateItemNeedExp","GenerateItemNeedCost","GenerateItems"
        },
        Map = { "Id","Name","MapScene","TransportToMap","InMusic","OutMusic","EnterCondition","Tags" },
        Battle = { "Id","Name","MapScene","Exp","Music","TeamMates","AutoTeamMates","Enemies" },
        Shop = { "Id","ShopItems","Trigger" },
        Settings = { "Id","Name","Value" },
      }

      jy_utils = { prequire = function() return {} end }
      local configMgr = {}
      function configMgr:AddConfigTable(name, data)
        local keys = SCHEMA[name]
        if not keys then
          __registerTable(name, data)
          return
        end
        local out = {}
        for _, row in pairs(data) do
          local item = {}
          for _, k in ipairs(keys) do
            local val = row[k]
            if k == "Levels" and type(val) == "table" then
              local lvs = {}
              for _, lv in ipairs(val) do
                table.insert(lvs, {
                  Attack = lv.Attack or lv[1] or 0,
                  SelectRange = lv.SelectRange or lv[2] or 1,
                  AttackRange = lv.AttackRange or lv[3] or 0,
                  AddMp = lv.AddMp or lv[4] or 0,
                  KillMp = lv.KillMp or lv[5] or 0,
                })
              end
              item[k] = lvs
            elseif k == "ShopItems" and type(val) == "table" then
              local sis = {}
              for _, si in ipairs(val) do
                table.insert(sis, {
                  Id = si.Id or si[1],
                  Count = si.Count or si[2],
                  Price = si.Price or si[3],
                })
              end
              item[k] = sis
            else
              item[k] = val
            end
          end
          table.insert(out, item)
        end
        __registerTable(name, out)
      end
      Jyx2 = {
        GetModule = function() return configMgr end
      }
    `);

    const files = fs
      .readdirSync(configDir)
      .filter((f) => f.endsWith('.lua'))
      .sort();
    for (const file of files) {
      const code = fs
        .readFileSync(path.join(configDir, file), 'utf-8')
        .replace(/^\uFEFF/, '');
      await lua.doString(code);
    }
    return tables;
  } finally {
    lua.global.close();
  }
}

function decodeUnityUnicode(raw: string): string {
  return raw.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16))
  );
}

function readGlbHiddenPaths(glbPath: string): Set<string> {
  const hidden = new Set<string>();
  if (!fs.existsSync(glbPath)) return hidden;
  try {
    const buf = fs.readFileSync(glbPath);
    if (buf.length < 20) return hidden;
    const jsonLen = buf.readUInt32LE(12);
    const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
      nodes?: Array<{
        name?: string;
        children?: number[];
        extras?: { hiddenByDefault?: boolean };
      }>;
    };
    const nodes = json.nodes ?? [];
    const parents = new Map<number, number>();
    for (let i = 0; i < nodes.length; i++) {
      for (const c of nodes[i].children ?? []) {
        parents.set(c, i);
      }
    }
    const getPath = (idx: number): string => {
      const parts: string[] = [];
      let cur: number | undefined = idx;
      let guard = 0;
      while (cur !== undefined && guard++ < 64) {
        const nm = nodes[cur]?.name;
        if (nm) parts.unshift(nm);
        cur = parents.get(cur);
      }
      return parts.join('/');
    };
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i]?.extras?.hiddenByDefault === true) {
        const full = getPath(i);
        if (full) {
          hidden.add(full);
          hidden.add(full.replace(/^Level\//, ''));
        }
      }
    }
  } catch {
    // Ignore malformed GLB files
  }
  return hidden;
}

interface ParsedUnityScene {
  events: Array<{
    eventIndex: number;
    name: string;
    interactiveEventId: string;
    useItemEventId: string;
    enterEventId: string;
    x: number;
    y: number;
    z: number;
  }>;
  teleportors: Array<{
    name: string;
    buttonText: string;
    transportTriggerName: string;
    x: number;
    y: number;
    z: number;
    isActive: boolean;
    nodePath: string;
  }>;
  shadowOnlyNodePaths: string[];
}

function parseUnitySceneFile(filePath: string): ParsedUnityScene {
  if (!fs.existsSync(filePath)) return { events: [], teleportors: [], shadowOnlyNodePaths: [] };
  const text = fs.readFileSync(filePath, 'utf-8');
  const docs = text.split(/^--- !u!/m);

  const gameObjects = new Map<string, string>();
  const gameObjectActive = new Map<string, boolean>();
  const transforms = new Map<
    string,
    {
      goId: string;
      fatherId: string;
      pos: { x: number; y: number; z: number };
    }
  >();
  const goToTransform = new Map<string, string>();
  const behaviours: Array<{
    goId: string;
    guid: string;
    body: string;
  }> = [];
  const shadowOnlyRendererGoIds: string[] = [];
  const shadowOnlyPrefabs: Array<{ parentTfId: string; name: string }> = [];

  for (const doc of docs) {
    const headerMatch = /^(\d+) &(-?\d+)/.exec(doc);
    if (!headerMatch) continue;
    const typeId = headerMatch[1];
    const fileId = headerMatch[2];

    if (typeId === '1') {
      const nameMatch = /\n\s*m_Name:\s*(.+)/.exec(doc);
      let name = (nameMatch?.[1] ?? '').trim();
      if (name.startsWith('"') && name.endsWith('"')) {
        name = decodeUnityUnicode(name.slice(1, -1));
      }
      gameObjects.set(fileId, name);
      const activeMatch = /\n\s*m_IsActive:\s*(\d+)/.exec(doc);
      gameObjectActive.set(fileId, activeMatch ? activeMatch[1] !== '0' : true);
    } else if (typeId === '4') {
      const goMatch = /m_GameObject:\s*\{fileID:\s*(-?\d+)/.exec(doc);
      const posMatch =
        /m_LocalPosition:\s*\{x:\s*([^,]+),\s*y:\s*([^,]+),\s*z:\s*([^}]+)\}/.exec(doc);
      const fatherMatch = /m_Father:\s*\{fileID:\s*(-?\d+)/.exec(doc);
      const goId = goMatch?.[1] ?? '';
      const fatherId = fatherMatch?.[1] ?? '0';
      const pos = posMatch
        ? {
            x: Number(posMatch[1]) || 0,
            y: Number(posMatch[2]) || 0,
            z: Number(posMatch[3]) || 0,
          }
        : { x: 0, y: 0, z: 0 };
      transforms.set(fileId, { goId, fatherId, pos });
      if (goId) goToTransform.set(goId, fileId);
    } else if (typeId === '23') {
      if (/\n\s*m_CastShadows:\s*3\b/.test(doc) && !/\n\s*m_Enabled:\s*0\b/.test(doc)) {
        const goMatch = /m_GameObject:\s*\{fileID:\s*(-?\d+)/.exec(doc);
        if (goMatch) shadowOnlyRendererGoIds.push(goMatch[1]);
      }
    } else if (typeId === '1001') {
      if (/propertyPath:\s*m_CastShadows\r?\n\s*value:\s*3\b/.test(doc)) {
        const parentMatch = /m_TransformParent:\s*\{fileID:\s*(-?\d+)/.exec(doc);
        const nameMatch = /propertyPath:\s*m_Name\r?\n\s*value:\s*([^\r\n]+)/.exec(doc);
        let name = (nameMatch?.[1] ?? '').trim();
        if (name.startsWith('"') && name.endsWith('"')) {
          name = decodeUnityUnicode(name.slice(1, -1));
        }
        if (name) {
          shadowOnlyPrefabs.push({ parentTfId: parentMatch?.[1] ?? '0', name });
        }
      }
    } else if (typeId === '114') {
      const guidMatch = /m_Script:\s*\{fileID:\s*\d+,\s*guid:\s*([a-f0-9]+)/.exec(doc);
      if (!guidMatch) continue;
      const guid = guidMatch[1];
      if (
        guid !== '28456c42ed689d9458276be4c9851804' &&
        guid !== '77ff8b67996ae6c419a86e052dfcd6e2'
      ) {
        continue;
      }
      const goMatch = /m_GameObject:\s*\{fileID:\s*(-?\d+)/.exec(doc);
      if (goMatch) {
        behaviours.push({ goId: goMatch[1], guid, body: doc });
      }
    }
  }

  const worldPosCache = new Map<string, { x: number; y: number; z: number }>();
  const getWorldPos = (
    tfId: string,
    depth = 0
  ): { x: number; y: number; z: number } => {
    if (depth > 32 || !tfId || tfId === '0') return { x: 0, y: 0, z: 0 };
    const cached = worldPosCache.get(tfId);
    if (cached) return cached;
    const tf = transforms.get(tfId);
    if (!tf) return { x: 0, y: 0, z: 0 };
    const parent = getWorldPos(tf.fatherId, depth + 1);
    const res = {
      x: parent.x + tf.pos.x,
      y: parent.y + tf.pos.y,
      z: parent.z + tf.pos.z,
    };
    worldPosCache.set(tfId, res);
    return res;
  };

  const getNodePath = (tfId: string | undefined): string => {
    const parts: string[] = [];
    let cur = tfId;
    let depth = 0;
    while (cur && cur !== '0' && depth++ < 32) {
      const tf = transforms.get(cur);
      if (!tf) break;
      const nm = gameObjects.get(tf.goId);
      if (nm) parts.unshift(nm);
      cur = tf.fatherId;
    }
    return parts.join('/');
  };

  const isActiveInHierarchy = (goId: string): boolean => {
    let curGoId: string | undefined = goId;
    let depth = 0;
    while (curGoId && depth++ < 32) {
      if (gameObjectActive.get(curGoId) === false) return false;
      const tfId = goToTransform.get(curGoId);
      if (!tfId) break;
      const tf = transforms.get(tfId);
      if (!tf || !tf.fatherId || tf.fatherId === '0') break;
      const parentTf = transforms.get(tf.fatherId);
      curGoId = parentTf?.goId;
    }
    return true;
  };

  const events: ParsedUnityScene['events'] = [];
  const teleportors: ParsedUnityScene['teleportors'] = [];

  for (const b of behaviours) {
    const tfId = goToTransform.get(b.goId);
    const pos = tfId ? getWorldPos(tfId) : { x: 0, y: 0, z: 0 };
    const goName = gameObjects.get(b.goId) ?? '';

    if (b.guid === '28456c42ed689d9458276be4c9851804') {
      const mInt = /m_InteractiveEventId:\s*([^\r\n]+)/.exec(b.body)?.[1]?.trim() ?? '-1';
      const mUse = /m_UseItemEventId:\s*([^\r\n]+)/.exec(b.body)?.[1]?.trim() ?? '-1';
      const mEnt = /m_EnterEventId:\s*([^\r\n]+)/.exec(b.body)?.[1]?.trim() ?? '-1';
      const cleanStr = (s: string) => s.replace(/^"|"$/g, '').trim();
      events.push({
        eventIndex: /^\d+$/.test(goName) ? Number(goName) : -1,
        name: goName || `event_${events.length}`,
        interactiveEventId: cleanStr(mInt),
        useItemEventId: cleanStr(mUse),
        enterEventId: cleanStr(mEnt),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
        z: Number(pos.z.toFixed(2)),
      });
    } else if (b.guid === '77ff8b67996ae6c419a86e052dfcd6e2') {
      const rawBtn = /ButtonText:\s*([^\r\n]*)/.exec(b.body)?.[1]?.trim() ?? '';
      const rawTrig = /TransportTriggerName:\s*([^\r\n]*)/.exec(b.body)?.[1]?.trim() ?? '';
      const cleanYaml = (s: string) => {
        const unq = s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1) : s;
        return decodeUnityUnicode(unq).trim();
      };
      teleportors.push({
        name: goName,
        buttonText: cleanYaml(rawBtn) || '离开',
        transportTriggerName: cleanYaml(rawTrig),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
        z: Number(pos.z.toFixed(2)),
        isActive: isActiveInHierarchy(b.goId),
        nodePath: tfId ? getNodePath(tfId) : goName,
      });
    }
  }

  const shadowOnlySet = new Set<string>();
  for (const goId of shadowOnlyRendererGoIds) {
    if (!isActiveInHierarchy(goId)) continue;
    const p = getNodePath(goToTransform.get(goId));
    if (p) shadowOnlySet.add(p);
  }
  for (const pf of shadowOnlyPrefabs) {
    const parentPath = getNodePath(pf.parentTfId);
    const fullPath = parentPath ? `${parentPath}/${pf.name}` : pf.name;
    if (fullPath) shadowOnlySet.add(fullPath);
  }

  return { events, teleportors, shadowOnlyNodePaths: Array.from(shadowOnlySet) };
}

function inferTheme(name: string, sceneFile: string, isWorld: boolean): SceneTheme {
  if (isWorld) return 'world';
  const s = `${name} ${sceneFile}`.toLowerCase();
  if (s.includes('雪') || s.includes('lingxiao') || s.includes('binghuo') || s.includes('hufeiju')) {
    return 'snow';
  }
  if (s.includes('客栈') || s.includes('kezhan') || s.includes('地牢') || s.includes('山洞') || s.includes('shandong') || s.includes('古墓')) {
    return 'night_inn';
  }
  if (s.includes('竹') || s.includes('百花') || s.includes('蝴蝶') || s.includes('黑龙') || s.includes('谷') || s.includes('林')) {
    return 'bamboo';
  }
  if (s.includes('教') || s.includes('黑木崖') || s.includes('魔') || s.includes('星宿') || s.includes('五毒')) {
    return 'altar';
  }
  if (s.includes('派') || s.includes('寺') || s.includes('山庄') || s.includes('宫') || s.includes('岛') || s.includes('府')) {
    return 'manor';
  }
  return 'village';
}

function buildSceneProps(theme: SceneTheme, isWorld: boolean, mapName: string): SceneProp[] {
  if (isWorld) {
    return [
      { id: 'wm_sea_n', name: '东海碧波', kind: 'water', position: { x: 46, y: 0, z: 22 }, rotation: { x: 0, y: 0.2, z: 0 }, scale: { x: 10, y: 1, z: 18 } },
      { id: 'wm_sea_s', name: '南海海域', kind: 'water', position: { x: 35, y: 0, z: -48 }, rotation: { x: 0, y: -0.1, z: 0 }, scale: { x: 14, y: 1, z: 10 } },
      { id: 'wm_river', name: '黄河天堑', kind: 'water', position: { x: -4, y: 0, z: 4 }, rotation: { x: 0, y: 0.15, z: 0 }, scale: { x: 16, y: 1, z: 1.5 } },
      { id: 'wm_bridge', name: '中原石桥', kind: 'bridge', position: { x: -2, y: 0, z: 4 }, rotation: { x: 0, y: 0.15, z: 0 }, scale: { x: 1.4, y: 1.2, z: 1.6 } },
      { id: 'wm_pagoda', name: '嵩山古塔', kind: 'pagoda', position: { x: 0, y: 0, z: -4 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1.5, y: 1.5, z: 1.5 } },
      { id: 'wm_rock_1', name: '昆仑雪峰', kind: 'rock', position: { x: -45, y: 0, z: 18 }, rotation: { x: 0, y: 0.5, z: 0 }, scale: { x: 4, y: 5, z: 3.5 } },
      { id: 'wm_rock_2', name: '华山险峰', kind: 'rock', position: { x: -18, y: 0, z: -18 }, rotation: { x: 0, y: 1.2, z: 0 }, scale: { x: 3.2, y: 4.4, z: 3 } },
      { id: 'wm_pine_1', name: '长白林海', kind: 'pine', position: { x: 24, y: 0, z: 36 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 2, y: 2, z: 2 } },
      { id: 'wm_pine_2', name: '江南竹松', kind: 'pine', position: { x: 18, y: 0, z: -22 }, rotation: { x: 0, y: 0.7, z: 0 }, scale: { x: 1.8, y: 1.8, z: 1.8 } },
    ];
  }

  const props: SceneProp[] = [
    {
      id: 'sc_main_hall',
      name: `${mapName}正厅`,
      kind: theme === 'manor' || theme === 'altar' ? 'pagoda' : 'house',
      position: { x: 0, y: 0, z: -12 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1.25, y: 1.25, z: 1.25 },
    },
    {
      id: 'sc_gate',
      name: '山门牌楼',
      kind: 'gate',
      position: { x: 0, y: 0, z: 14 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1.15, y: 1.15, z: 1.15 },
    },
    {
      id: 'sc_lantern_l',
      name: '石灯左',
      kind: 'lantern',
      position: { x: -4, y: 0, z: 9 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    },
    {
      id: 'sc_lantern_r',
      name: '石灯右',
      kind: 'lantern',
      position: { x: 4, y: 0, z: 9 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    },
  ];

  if (theme === 'bamboo') {
    props.push(
      { id: 'sc_bm_1', name: '翠竹', kind: 'bamboo', position: { x: -11, y: 0, z: -6 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1.3, y: 1.4, z: 1.3 } },
      { id: 'sc_bm_2', name: '翠竹', kind: 'bamboo', position: { x: 11, y: 0, z: -6 }, rotation: { x: 0, y: 1, z: 0 }, scale: { x: 1.3, y: 1.4, z: 1.3 } },
      { id: 'sc_pav', name: '竹亭', kind: 'pavilion', position: { x: -12, y: 0, z: 4 }, rotation: { x: 0, y: 0.4, z: 0 }, scale: { x: 1, y: 1, z: 1 } }
    );
  } else if (theme === 'altar') {
    props.push(
      { id: 'sc_altar', name: '坛台', kind: 'altar', position: { x: 0, y: 0, z: -5 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1.2, y: 1.2, z: 1.2 } },
      { id: 'sc_bn_1', name: '旗帜', kind: 'banner', position: { x: -6, y: 0, z: -4 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1.2, y: 1.2, z: 1.2 } },
      { id: 'sc_bn_2', name: '旗帜', kind: 'banner', position: { x: 6, y: 0, z: -4 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1.2, y: 1.2, z: 1.2 } }
    );
  } else {
    props.push(
      { id: 'sc_tree_l', name: '古松', kind: theme === 'village' ? 'blossom_tree' : 'pine', position: { x: -11, y: 0, z: -2 }, rotation: { x: 0, y: 0.2, z: 0 }, scale: { x: 1.2, y: 1.2, z: 1.2 } },
      { id: 'sc_tree_r', name: '古松', kind: 'pine', position: { x: 11, y: 0, z: -2 }, rotation: { x: 0, y: -0.3, z: 0 }, scale: { x: 1.2, y: 1.2, z: 1.2 } }
    );
  }
  return props;
}

function defaultBattleGrid(): BattleGridConfig {
  return {
    cols: 12,
    rows: 10,
    cellSize: 2.2,
    originX: -13,
    originZ: -11,
    cells: {
      '2,4': 'player_spawn',
      '2,5': 'player_spawn',
      '1,3': 'player_spawn',
      '1,6': 'player_spawn',
      '1,2': 'player_spawn',
      '1,7': 'player_spawn',
      '9,4': 'enemy_spawn',
      '9,5': 'enemy_spawn',
      '10,3': 'enemy_spawn',
      '10,6': 'enemy_spawn',
      '10,2': 'enemy_spawn',
      '10,7': 'enemy_spawn',
    },
  };
}

function inferEntityFromLua(
  luaCode: string | undefined,
  charSet: Set<string>
): { kind: 'npc' | 'chest' | 'bed' | 'object'; characterId: string } {
  if (!luaCode) return { kind: 'object', characterId: '0' };
  const talkMatch = /Talk\s*\(\s*(\d+)/.exec(luaCode);
  if (talkMatch) {
    const cid = talkMatch[1];
    if (cid !== '0' && charSet.has(cid)) {
      return { kind: 'npc', characterId: cid };
    }
    const talk2 = [...luaCode.matchAll(/Talk\s*\(\s*(\d+)/g)]
      .map((m) => m[1])
      .find((id) => id !== '0' && charSet.has(id));
    if (talk2) return { kind: 'npc', characterId: talk2 };
  }
  if (/AskRest|Rest\s*\(/.test(luaCode)) return { kind: 'bed', characterId: '0' };
  if (/AddItem/.test(luaCode)) return { kind: 'chest', characterId: '0' };
  if (/AskSoftStar/.test(luaCode)) return { kind: 'npc', characterId: '0' };
  return { kind: 'object', characterId: '0' };
}

function mapSkillCover(idx: number): SkillCoverType {
  const arr: SkillCoverType[] = ['POINT', 'LINE', 'CROSS', 'RECT', 'RHOMBUS'];
  return arr[idx] ?? 'POINT';
}

function mapModelStyle(sex: number, idNum: number): ModelStyle {
  if (sex === 1) return 'swordswoman';
  if (idNum === 0) return 'hero';
  if (idNum >= 100) return 'bandit';
  if ([5, 30, 57, 64, 65, 69, 70, 73, 74].includes(idNum)) return 'elder';
  if ([18, 22, 26, 27, 46, 60].includes(idNum)) return 'villain';
  return 'scholar';
}

function mapSkillVfxStyle(sk: Record<string, unknown>, category: SkillCategory, idNum: number): SkillDef['vfxStyle'] {
  if (category === 'heal') return 'golden_heal';
  if (category === 'poison') return 'poison_mist';
  const name = String(sk.Name ?? '');
  if (/寒|冰|雪|霜|玄冥|玉女/.test(name)) return 'frost';
  if (/火|炎|阳|阳春|烈焰|融雪|九阳|火焰|乾坤/.test(name)) return 'flame';
  if (/指|光线|玄铁|一阳|六脉|激光|神光/.test(name)) return 'beam';
  if (category === 'yujian') return 'sword_rain';
  if (category === 'shuadao') return 'slash';
  if (category === 'qimen' || category === 'anqi') return 'slash';
  if (idNum % 4 === 1 && category === 'neigong') return 'beam';
  return 'palm';
}

interface ParsedSkillDisplay {
  audio?: string;
  audioDelay?: number;
  audio2?: string;
  audioDelay2?: number;
  behitDelay?: number;
  animationDelay?: number;
  duration?: number;
  weaponCode?: number;
  isGhostShadowOn?: boolean;
  ghostShadowColor?: string;
  castVfx?: SkillVfxLayer;
  blockVfx?: SkillVfxLayer;
  blockVfxAdd?: SkillVfxLayer;
}

function loadVfxGuidToIdMap(): Record<string, string> {
  const catalogPath = path.join(PUBLIC_3D_ASSETS, 'vfx', 'vfx-catalog.json');
  if (!fs.existsSync(catalogPath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(catalogPath, 'utf-8')) as {
      guidToId?: Record<string, string>;
    };
    return parsed.guidToId ?? {};
  } catch {
    return {};
  }
}

function buildAudioGuidMap(): Map<string, string> {
  const guidToRel = new Map<string, string>();
  const sfxRoot = path.join(PUBLIC_ASSETS, 'sfx');
  const walkMeta = (dir: string, stripPrefix: string) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walkMeta(full, stripPrefix);
      } else if (ent.name.endsWith('.meta')) {
        const assetPath = full.slice(0, -5);
        if (!fs.existsSync(assetPath)) continue;
        const metaTxt = fs.readFileSync(full, 'utf-8');
        const gm = /^guid:\s*([0-9a-f]+)/im.exec(metaTxt);
        if (!gm) continue;
        const rel = path.relative(stripPrefix, assetPath).replace(/\\/g, '/');
        if (fs.existsSync(path.join(sfxRoot, rel))) {
          guidToRel.set(gm[1].toLowerCase(), rel);
        } else {
          const flat = path.basename(assetPath);
          if (fs.existsSync(path.join(sfxRoot, flat))) {
            guidToRel.set(gm[1].toLowerCase(), flat);
          }
        }
      }
    }
  };
  walkMeta(path.join(JYX2_ROOT, 'Assets', 'BuildSource', 'SoundEffect'), path.join(JYX2_ROOT, 'Assets', 'BuildSource', 'SoundEffect'));
  walkMeta(path.join(JYX2_ROOT, 'Assets', 'BuildSource', 'sound'), path.join(JYX2_ROOT, 'Assets', 'BuildSource', 'sound'));
  return guidToRel;
}

function loadSkillDisplayAssets(
  modDir: string,
  guidToAudio: Map<string, string>,
  vfxGuidToId: Record<string, string>
): Map<string, ParsedSkillDisplay> {
  const map = new Map<string, ParsedSkillDisplay>();
  const skillsDir = path.join(modDir, 'Skills');
  if (!fs.existsSync(skillsDir)) return map;
  for (const file of fs.readdirSync(skillsDir)) {
    if (!file.endsWith('.asset')) continue;
    const stem = file.replace(/\.asset$/i, '');
    const txt = fs.readFileSync(path.join(skillsDir, file), 'utf-8');
    const getNum = (key: string): number | undefined => {
      const m = new RegExp(`^\\s*${key}:\\s*([-\\d.eE+]+)`, 'm').exec(txt);
      return m ? Number(m[1]) : undefined;
    };
    const getVec3 = (key: string): { x: number; y: number; z: number } => {
      const m = new RegExp(
        `^\\s*${key}:\\s*\\{x:\\s*([-\\d.eE+]+),\\s*y:\\s*([-\\d.eE+]+),\\s*z:\\s*([-\\d.eE+]+)\\}`,
        'm'
      ).exec(txt);
      return m ? { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) } : { x: 0, y: 0, z: 0 };
    };
    const getAudio = (key: string): string | undefined => {
      const m = new RegExp(`^\\s*${key}:\\s*\\{fileID:\\s*\\d+,\\s*guid:\\s*([0-9a-f]+)`, 'im').exec(txt);
      return m ? guidToAudio.get(m[1].toLowerCase()) : undefined;
    };
    const getVfxPrefabId = (key: string): string | undefined => {
      const m = new RegExp(`^\\s*${key}:\\s*\\{[^}]*guid:\\s*([0-9a-f]{32})`, 'im').exec(txt);
      return m ? vfxGuidToId[m[1].toLowerCase()] : undefined;
    };
    const buildLayer = (
      prefabKey: string,
      delayKey: string,
      offsetKey: string,
      scaleKey: string,
      durationKey?: string
    ): SkillVfxLayer | undefined => {
      const prefabId = getVfxPrefabId(prefabKey);
      if (!prefabId) return undefined;
      const delay = Math.max(0, Number((getNum(delayKey) ?? 0).toFixed(3)));
      const rawScale = getNum(scaleKey);
      const scale =
        rawScale !== undefined && rawScale > 0.01
          ? Math.min(30, Math.max(0.05, Number(rawScale.toFixed(3))))
          : 1;
      const offset = getVec3(offsetKey);
      const rawDur = durationKey ? getNum(durationKey) : undefined;
      return {
        prefabId,
        delay,
        offset,
        scale,
        ...(rawDur !== undefined && rawDur > 0 ? { duration: Number(rawDur.toFixed(3)) } : {}),
      };
    };
    const ghostColorMatch = /ghostShadowColor:\s*\{r:\s*([\d.]+),\s*g:\s*([\d.]+),\s*b:\s*([\d.]+)/.exec(txt);
    const ghostShadowColor = ghostColorMatch
      ? `#${[ghostColorMatch[1], ghostColorMatch[2], ghostColorMatch[3]]
          .map((c) => Math.max(0, Math.min(255, Math.round(Number(c) * 255))).toString(16).padStart(2, '0'))
          .join('')}`
      : undefined;
    const disp: ParsedSkillDisplay = {
      audio: getAudio('audio'),
      audioDelay: getNum('audioDelay'),
      audio2: getAudio('audio2'),
      audioDelay2: getNum('audioDelay2'),
      behitDelay: getNum('behitDelay'),
      animationDelay: getNum('animationDelay'),
      duration: getNum('duration'),
      weaponCode: getNum('weaponCode'),
      isGhostShadowOn: getNum('isGhostShadowOn') === 1,
      ghostShadowColor,
      castVfx: buildLayer('partilePrefab', 'particleDelay', 'partileOffset', 'particleScale'),
      blockVfx: buildLayer(
        'blockPartilePrefab',
        'blockParticleDelay',
        'blockPartileOffset',
        'blockParticleScale'
      ),
      blockVfxAdd: buildLayer(
        'blockPartilePrefabAdd',
        'blockParticleDelayAdd',
        'blockPartileOffsetAdd',
        'blockParticleScaleAdd',
        'bloackParticleAddDuration'
      ),
    };
    map.set(stem, disp);
    const nameMatch = /^\s*m_Name:\s*(.+)/m.exec(txt);
    if (nameMatch) {
      map.set(nameMatch[1].trim().replace(/^"|"$/g, ''), disp);
    }
  }
  return map;
}

function mapSkillCategory(sk: Record<string, unknown>, idNum: number): SkillCategory {
  const dmgType = Number(sk.DamageType ?? 0);
  if (dmgType === 4 || idNum === 95) return 'heal';
  if (dmgType === 2 || dmgType === 3 || Number(sk.Poison ?? 0) > 0 || idNum === 93 || idNum === 94) {
    return 'poison';
  }
  const name = String(sk.Name ?? '');
  if (name.includes('剑')) return 'yujian';
  if (name.includes('刀')) return 'shuadao';
  if (name.includes('镖') || name.includes('弹') || name.includes('暗器') || idNum === 97) return 'anqi';
  if (name.includes('神功') || name.includes('心法') || name.includes('大法')) return 'neigong';
  return 'quanzhang';
}

function parseStoryIdNameFixes(modDir: string): Record<string, string> {
  const assetPath = path.join(modDir, 'ModSetting.asset');
  if (!fs.existsSync(assetPath)) return {};
  const text = fs.readFileSync(assetPath, 'utf-8');
  const idx = text.indexOf('StoryIdNameFixes:');
  if (idx < 0) return {};
  const rest = text.slice(idx);
  const fixes: Record<string, string> = {};
  const matches = rest.matchAll(/-\s*Id:\s*(-?\d+)\s*\r?\n\s*Name:\s*(.+)/g);
  for (const m of matches) {
    let rawName = m[2].trim();
    if (rawName.startsWith('"') && rawName.endsWith('"')) {
      rawName = decodeUnityUnicode(rawName.slice(1, -1));
    }
    if (rawName) fixes[m[1]] = rawName;
  }
  return fixes;
}

interface BuildModOptions {
  modFolder: 'JYX2' | 'SAMPLE' | 'xiastart_roguelike';
  modId: string;
  modName: string;
  modAuthor: string;
  modDesc: string;
  tags?: string[];
  assetHeadPrefix: string;
  assetMusicPrefix: string;
  titleLogoUrl?: string;
  titleBgUrl: string;
  defaultRoleName: string;
  useJyx2Roller: boolean;
  autoBattleOnly?: boolean;
  battleTimeScale?: number;
  /**
   * Read the generated `Configs/Lua` tables from this folder instead of the archived MOD's own
   * `Configs/Lua`. Lets a V1.x Steam Workshop build of the same MOD (whose bundle ships these
   * generated tables) reuse this pipeline while scenes and maps still come from `modFolder`.
   */
  configDirOverride?: string;
  /** Engine limits of the MOD (V1.x Workshop builds raise attribute / skill level caps). */
  rules?: ModRules;
  /**
   * A V1.x Workshop MOD unpacked from its AssetBundles (not one of the archived `jyx2/` MODs):
   * story Lua, scene exports and URLs come from here instead of `jyx2/Assets/Mods/<modFolder>`.
   */
  external?: {
    /** Folder holding the MOD's story scripts (`ka<eventId>.lua`). */
    luaDir: string;
    /** Only Lua files whose name matches are story events (helper modules are skipped). */
    luaFilePattern?: RegExp;
    /** Prefix stripped from story Lua filenames (default `'ka'`; e.g. `'plus'` for `plus<id>.lua`). */
    luaEventPrefix?: string;
    /** Folder holding the MOD's exported `<scene>.glb` + `<scene>.meta.json`. */
    sceneDir: string;
    /** URL prefix the MOD serves those files under (e.g. `assets/scenes/`). */
    sceneUrlPrefix: string;
    /** Story scripts are supplied separately (compiled from the MOD's structured Lua). */
    skipScriptTranspile?: boolean;
  };
}

export async function buildJyxModPackage(opts: BuildModOptions): Promise<ModPackage> {
  const modDir = path.join(JYX2_ROOT, 'Assets', 'Mods', opts.modFolder);
  const configDir = opts.configDirOverride ?? path.join(modDir, 'Configs', 'Lua');
  const luaDir = opts.external?.luaDir ?? path.join(modDir, 'Lua');
  // External MODs have no `.unity` sources: point at their export folder so no archived scene leaks in.
  const mapsDir = opts.external?.sceneDir ?? path.join(modDir, 'Maps', 'GameMaps');

  const tables = await loadLuaTables(configDir);
  const toArr = (v: unknown): Array<Record<string, unknown>> =>
    Array.isArray(v) ? (v as Array<Record<string, unknown>>) : [];
  const rawChars = toArr(tables['Character']);
  const rawSkills = toArr(tables['Skill']);
  const rawItems = toArr(tables['Item']);
  const rawMaps = toArr(tables['Map']);
  const rawBattles = toArr(tables['Battle']);
  const rawShops = toArr(tables['Shop']);
  const rawSettings = toArr(tables['Settings']);

  const settingsMap = new Map<string, string>();
  for (const s of rawSettings) {
    settingsMap.set(String(s.Name ?? ''), String(s.Value ?? ''));
  }
  const storyIdNameFixes = parseStoryIdNameFixes(modDir);

  // Load Lua scripts
  const luaScripts: Record<string, string> = {};
  if (fs.existsSync(luaDir)) {
    for (const file of fs.readdirSync(luaDir)) {
      if (!file.endsWith('.lua')) continue;
      if (opts.external?.luaFilePattern && !opts.external.luaFilePattern.test(file)) continue;
      const stem = file.replace(/\.lua$/i, '');
      const prefix = (opts.external?.luaEventPrefix ?? 'ka').toLowerCase();
      const key = stem.toLowerCase().startsWith(prefix) ? stem.slice(prefix.length) : stem;
      const code = fs
        .readFileSync(path.join(luaDir, file), 'utf-8')
        .replace(/^\uFEFF/, '');
      luaScripts[key] = code;
    }
  }

  // Skills (enriched with real Jyx2SkillDisplayAsset SFX, timing, 3-layer VFX prefabs, weaponCode & GhostShadow)
  const audioGuidMap = buildAudioGuidMap();
  const vfxGuidToId = loadVfxGuidToIdMap();
  const skillDisplayMap = loadSkillDisplayAssets(modDir, audioGuidMap, vfxGuidToId);
  const skills: SkillDef[] = rawSkills.map((sk) => {
    const idNum = Number(sk.Id ?? 0);
    const dmgType = Number(sk.DamageType ?? 0);
    const rawLevels = Array.isArray(sk.Levels)
      ? (sk.Levels as Array<Record<string, unknown>>)
      : [];
    const levels = rawLevels.map((lv) => ({
      power: Math.max(0, Number(lv.Attack ?? 0)),
      castRange: Math.max(1, Number(lv.SelectRange ?? 1)),
      coverSize: Math.max(1, Number(lv.AttackRange ?? 0) + 1),
      addMp: Number(lv.AddMp ?? 0),
      killMp: Number(lv.KillMp ?? 0),
    }));
    const lv0 = levels[0] ?? { power: 50, castRange: 1, coverSize: 1 };
    const lv9 = levels[9] ?? lv0;
    const category = mapSkillCategory(sk, idNum);
    const dispRaw = String(sk.DisplayFileName ?? '').trim();
    const dispStem = path.basename(dispRaw).replace(/\.(asset|prefab)$/i, '');
    const disp = skillDisplayMap.get(dispStem) ?? skillDisplayMap.get(String(sk.Name ?? '')) ?? undefined;
    return {
      id: String(idNum),
      name: String(sk.Name ?? `武学${idNum}`),
      category,
      coverType: mapSkillCover(Number(sk.SkillCoverType ?? 0)),
      castRange: Math.min(15, lv0.castRange),
      coverSize: Math.min(8, lv0.coverSize),
      mpCost: Math.max(0, Number(sk.MpCost ?? 0)),
      tiliCost: dmgType === 2 || dmgType === 3 ? 2 : dmgType === 4 ? 4 : 3,
      basePower: Math.max(0, lv0.power),
      levelBonus: Math.max(5, Math.round((lv9.power - lv0.power) / 9)),
      poisonPower: Math.max(0, Number(sk.Poison ?? 0)),
      healPower: dmgType === 4 || idNum === 95 ? Math.max(60, lv0.power) : 0,
      detoxPower: dmgType === 3 || idNum === 94 ? Math.max(40, lv0.power) : 0,
      vfxStyle: mapSkillVfxStyle(sk, category, idNum),
      ...(disp?.animationDelay !== undefined ? { animationDelay: disp.animationDelay } : {}),
      ...(disp?.castVfx ? { castVfx: disp.castVfx } : {}),
      ...(disp?.blockVfx ? { blockVfx: disp.blockVfx } : {}),
      ...(disp?.blockVfxAdd ? { blockVfxAdd: disp.blockVfxAdd } : {}),
      description: `${String(sk.Name ?? '')}（${mapSkillCover(Number(sk.SkillCoverType ?? 0))}）`,
      damageType: dmgType,
      levels,
      audio: disp?.audio,
      audioDelay: disp?.audioDelay,
      audio2: disp?.audio2,
      audioDelay2: disp?.audioDelay2,
      behitDelay: disp?.behitDelay,
      duration: disp?.duration,
      weaponCode: disp?.weaponCode,
      isGhostShadowOn: disp?.isGhostShadowOn,
      ghostShadowColor: disp?.ghostShadowColor,
    };
  });
  const skillSet = new Set(skills.map((s) => s.id));

  // Items
  const items: ItemDef[] = rawItems.map((it) => {
    const idNum = Number(it.Id ?? 0);
    const jyx2Type = Number(it.ItemType ?? 0);
    const eqType = Number(it.EquipmentType ?? -1);
    let type: ItemType = 'quest';
    if (jyx2Type === 1) type = eqType === 1 ? 'armor' : 'weapon';
    else if (jyx2Type === 2) type = 'manual';
    else if (jyx2Type === 3) type = 'consumable';
    else if (jyx2Type === 4) type = 'hidden_weapon';

    const skillIdRaw = Number(it.Skill ?? -1);
    const teachesSkillId =
      skillIdRaw >= 0 && skillSet.has(String(skillIdRaw))
        ? String(skillIdRaw)
        : undefined;

    const conds: Record<string, number> = {};
    const condMap: Array<[string, string]> = [
      ['maxMp', 'ConditionMp'],
      ['attack', 'ConditionAttack'],
      ['qinggong', 'ConditionQinggong'],
      ['usePoison', 'ConditionPoison'],
      ['heal', 'ConditionHeal'],
      ['dePoison', 'ConditionDePoison'],
      ['quanzhang', 'ConditionQuanzhang'],
      ['yujian', 'ConditionYujian'],
      ['shuadao', 'ConditionShuadao'],
      ['qimen', 'ConditionQimen'],
      ['anqi', 'ConditionAnqi'],
      ['iq', 'ConditionIQ'],
    ];
    for (const [k, rawK] of condMap) {
      const val = Number(it[rawK] ?? 0);
      if (val !== 0) conds[k] = val;
    }

    // GenerateItems is a string in the original table: "id,count|id,count" (RoleInstance.cs Split).
    const rawGen: unknown[][] = Array.isArray(it.GenerateItems)
      ? (it.GenerateItems as unknown[][])
      : String(it.GenerateItems ?? '')
          .split('|')
          .map((part) => part.split(',').map((x) => x.trim()))
          .filter((p) => p.length === 2 && p[0] !== '');
    const makeItems = rawGen
      .filter((p) => Array.isArray(p) && Number(p[0]) >= 0)
      .map((p) => ({ itemId: String(p[0]), count: Math.max(1, Number(p[1] ?? 1)) }));

    const needMpRaw = Number(it.NeedMPType ?? 2);
    const needMpType = needMpRaw === 0 ? 'yin' : needMpRaw === 1 ? 'yang' : undefined;
    const onlyRoleRaw = Number(it.OnlySuitableRole ?? -1);

    return {
      id: String(idNum),
      name: String(it.Name ?? `物品${idNum}`),
      iconId: String(idNum),
      type,
      price: 50,
      description: String(it.Desc ?? ''),
      attack: Number(it.Attack ?? 0),
      defence: Number(it.Defence ?? 0),
      qinggong: Number(it.Qinggong ?? 0),
      maxHp: Number(it.AddMaxHp ?? 0),
      maxMp: Number(it.AddMaxMp ?? 0),
      hpRestore: type === 'hidden_weapon' ? Number(it.AddHp ?? 0) : Math.max(0, Number(it.AddHp ?? 0)),
      mpRestore: Math.max(0, Number(it.AddMp ?? 0)),
      tiliRestore: Math.max(0, Number(it.AddTili ?? 0)),
      hurtRestore: Math.max(0, Math.round(Number(it.AddHp ?? 0) / 8)),
      poisonRestore: Math.max(0, -Number(it.ChangePoisonLevel ?? 0)),
      poisonAttack:
        type === 'hidden_weapon'
          ? Math.max(0, Number(it.ChangePoisonLevel ?? 0), Number(it.AttackPoison ?? 0))
          : Math.max(0, Number(it.AttackPoison ?? 0)),
      healGain: Number(it.Heal ?? 0),
      usePoisonGain: Number(it.UsePoison ?? 0),
      dePoisonGain: Number(it.DePoison ?? 0),
      antiPoisonGain: Number(it.AntiPoison ?? 0),
      quanzhangGain: Number(it.Quanzhang ?? 0),
      yujianGain: Number(it.Yujian ?? 0),
      shuadaoGain: Number(it.Shuadao ?? 0),
      qimenGain: Number(it.Qimen ?? 0),
      anqiGain: Number(it.Anqi ?? 0),
      wuxueGain: Number(it.Wuxuechangshi ?? 0),
      pindeGain: Number(it.AddPinde ?? 0),
      grantsZuoyouhubo: Number(it.Zuoyouhubo ?? 0) > 0,
      // jyx2 RoleInstance.UseItem: ChangeMPType 2 harmonises the inner force.
      ...(Number(it.ChangeMPType ?? -1) === 2 ? { setsMpType: 'harmony' as const } : {}),
      teachesSkillId,
      onlySuitableRoleId: onlyRoleRaw >= 0 ? String(onlyRoleRaw) : undefined,
      needCastration: Number(it.NeedCastration ?? 0) === 1 || undefined,
      needMpType,
      conditions: Object.keys(conds).length > 0 ? conds : undefined,
      makeItems: makeItems.length > 0 ? makeItems : undefined,
      needMaterialId: Number(it.GenerateItemNeedCost ?? -1) >= 0 ? String(it.GenerateItemNeedCost) : undefined,
      expForMakeItem: Number(it.GenerateItemNeedExp ?? 0) > 0 ? Number(it.GenerateItemNeedExp) : undefined,
      expNeeded: Math.max(1, Number(it.NeedExp ?? 120)),
      consumable: type === 'consumable' || type === 'hidden_weapon',
      jyx2ItemType: jyx2Type,
    };
  });
  const itemSet = new Set(items.map((i) => i.id));

  // Characters
  const modelManifest = loadModelManifest();
  const importCaps = resolveModRules(opts.rules);
  const characters: CharacterDef[] = rawChars.map((ch) => {
    const idNum = Number(ch.Id ?? 0);
    const sexNum = Number(ch.Sexual ?? 0);
    const charName = String(ch.Name ?? `侠客${idNum}`);
    const gltfUrl = resolveCharacterGltfUrl(
      modelManifest,
      opts.modFolder,
      idNum,
      charName,
      ch.ModelFileKey
    );
    const rawSkills = Array.isArray(ch.Skills) ? (ch.Skills as unknown[][]) : [];
    const charSkills = rawSkills
      .filter((pair) => Array.isArray(pair) && Number(pair[0]) >= 0 && skillSet.has(String(pair[0])))
      .map((pair) => ({
        skillId: String(pair[0]),
        level: Math.max(1, Math.min(importCaps.maxSkillLevel, Math.floor(Number(pair[1] ?? 0) / 100) + 1)),
      }));
    const rawItems = Array.isArray(ch.Items) ? (ch.Items as unknown[][]) : [];
    const charItems = rawItems
      .filter((pair) => Array.isArray(pair) && Number(pair[0]) >= 0 && itemSet.has(String(pair[0])))
      .map((pair) => ({
        itemId: String(pair[0]),
        count: Math.max(1, Number(pair[1] ?? 1)),
      }));

    const weaponId =
      Number(ch.Weapon ?? -1) >= 0 && itemSet.has(String(ch.Weapon))
        ? String(ch.Weapon)
        : undefined;
    const armorId =
      Number(ch.Armor ?? -1) >= 0 && itemSet.has(String(ch.Armor))
        ? String(ch.Armor)
        : undefined;

    return {
      id: String(idNum),
      name: charName,
      title: idNum === 0 ? '江湖初出' : '武林中人',
      portraitId: String(ch.Pic ?? idNum),
      modelStyle: mapModelStyle(sexNum, idNum),
      gltfUrl,
      sex: Math.max(0, Math.trunc(sexNum)),
      level: Math.max(1, Math.min(opts.rules?.defaultMaxLevel ?? 60, Number(ch.Level ?? 1))),
      exp: Math.max(0, Number(ch.Exp ?? 0)),
      maxHp: Math.max(10, Number(ch.MaxHp ?? 100)),
      maxMp: Math.max(0, Number(ch.MaxMp ?? 50)),
      mpType:
        Number(ch.MpType ?? 2) === 0
          ? 'yin'
          : Number(ch.MpType ?? 2) === 1
            ? 'yang'
            : 'harmony',
      attack: Math.max(1, Number(ch.Attack ?? 20)),
      defence: Math.max(0, Number(ch.Defence ?? 15)),
      qinggong: Math.max(1, Number(ch.Qinggong ?? 20)),
      iq: Math.max(1, Math.min(importCaps.attrCaps.iq, Number(ch.IQ ?? 50))),
      heal: Math.max(0, Math.min(importCaps.attrCaps.heal, Number(ch.Heal ?? 0))),
      usePoison: Math.max(0, Math.min(importCaps.attrCaps.usePoison, Number(ch.UsePoison ?? 0))),
      dePoison: Math.max(0, Math.min(importCaps.attrCaps.dePoison, Number(ch.DePoison ?? 0))),
      antiPoison: Math.max(0, Math.min(importCaps.attrCaps.antiPoison, Number(ch.AntiPoison ?? 0))),
      quanzhang: Math.max(0, Math.min(importCaps.attrCaps.quanzhang, Number(ch.Quanzhang ?? 0))),
      yujian: Math.max(0, Math.min(importCaps.attrCaps.yujian, Number(ch.Yujian ?? 0))),
      shuadao: Math.max(0, Math.min(importCaps.attrCaps.shuadao, Number(ch.Shuadao ?? 0))),
      qimen: Math.max(0, Math.min(importCaps.attrCaps.qimen, Number(ch.Qimen ?? 0))),
      anqi: Math.max(0, Math.min(importCaps.attrCaps.anqi, Number(ch.Anqi ?? 0))),
      wuxuechangshi: Math.max(0, Math.min(importCaps.attrCaps.wuxuechangshi, Number(ch.Wuxuechangshi ?? 0))),
      pinde: Math.max(0, Math.min(importCaps.attrCaps.pinde, Number(ch.Pinde ?? 50))),
      shengwang: Math.max(0, Math.min(importCaps.attrCaps.shengwang, Number(ch.Shengwang ?? 0))),
      attackPoison: Math.max(0, Math.min(importCaps.attrCaps.attackPoison, Number(ch.AttackPoison ?? 0))),
      zuoyouhubo: Number(ch.Zuoyouhubo ?? 0) > 0,
      hpInc: Math.max(1, Number(ch.HpInc ?? 18)),
      skills: charSkills.length > 0 ? charSkills : [{ skillId: skills[0].id, level: 1 }],
      weaponId,
      armorId,
      items: charItems,
      leaveEventId:
        ch.LeaveStoryId !== undefined && ch.LeaveStoryId !== null
          ? String(ch.LeaveStoryId)
          : undefined,
      bio: '',
    };
  });
  const charSet = new Set(characters.map((c) => c.id));

  // Build map lookups
  const mapById = new Map<string, Record<string, unknown>>();
  const mapByName = new Map<string, string>();
  for (const m of rawMaps) {
    const mid = String(m.Id ?? '');
    mapById.set(mid, m);
    mapByName.set(String(m.Name ?? ''), mid);
  }

  let startSceneId = String(rawMaps[0]?.Id ?? '0');
  let worldMapSceneId = '1000';
  for (const m of rawMaps) {
    const tags = String(m.Tags ?? '');
    if (tags.includes('START')) startSceneId = String(m.Id);
    if (tags.includes('WORLDMAP')) worldMapSceneId = String(m.Id);
  }

  // Pass 1: Preload all exported .meta.json files so portal resolution can cross-reference target spawns & BigMap dry land
  const modKey = opts.modFolder.toLowerCase();
  const modSceneDir = opts.external?.sceneDir ?? path.join(PUBLIC_3D_ASSETS, 'scenes', modKey);
  const sceneUrl = (file: string): string =>
    opts.external ? `${opts.external.sceneUrlPrefix}${file}` : `/assets/jyx2-3d/scenes/${modKey}/${file}`;
  const exactStemByMapId = new Map<string, string>();
  const metaByMapId = new Map<string, ExportedMetaJson>();
  for (const m of rawMaps) {
    const mapId = String(m.Id ?? '');
    const rawSceneFile = String(m.MapScene ?? '');
    const exactStem = resolveExactSceneStem(modSceneDir, rawSceneFile);
    exactStemByMapId.set(mapId, exactStem);
    const glbDiskPath = path.join(modSceneDir, `${exactStem}.glb`);
    const metaDiskPath = path.join(modSceneDir, `${exactStem}.meta.json`);
    if (fs.existsSync(glbDiskPath) && fs.existsSync(metaDiskPath)) {
      metaByMapId.set(mapId, JSON.parse(fs.readFileSync(metaDiskPath, 'utf-8')) as ExportedMetaJson);
    }
  }
  const worldMeta = metaByMapId.get(worldMapSceneId) ?? null;

  // Parse scenes (1:1 from Unity-exported .glb + .meta.json when available)
  let real3dScenesCount = 0;
  const scenes: SceneDef[] = [];
  for (const m of rawMaps) {
    const mapId = String(m.Id ?? '');
    const mapName = String(m.Name ?? `场景${mapId}`);
    const sceneFile = exactStemByMapId.get(mapId) ?? String(m.MapScene ?? '');
    const tags = String(m.Tags ?? '');
    const isWorld = tags.includes('WORLDMAP');

    const exportedMeta: ExportedMetaJson | null = metaByMapId.get(mapId) ?? null;
    const hasReal3d = Boolean(exportedMeta);

    if (hasReal3d) real3dScenesCount += 1;

    const unityPath = path.join(mapsDir, `${sceneFile}.unity`);
    const glbDiskPath = path.join(modSceneDir, `${sceneFile}.glb`);
    const glbHiddenPaths = readGlbHiddenPaths(glbDiskPath);
    const isTargetHiddenInGlb = (paths?: string[]): boolean => {
      if (!paths || paths.length === 0 || glbHiddenPaths.size === 0) return false;
      return paths.every((p) => {
        const cleanP = p.replace(/^Level\//, '');
        return glbHiddenPaths.has(p) || glbHiddenPaths.has(cleanP) || glbHiddenPaths.has(`Level/${cleanP}`);
      });
    };
    const unityParsedForPortals = fs.existsSync(unityPath) ? parseUnitySceneFile(unityPath) : null;
    const parsed = exportedMeta
      ? {
          events: exportedMeta.events.map((ev) => ({
            eventIndex: ev.eventIndex,
            name: ev.name,
            interactiveEventId: ev.interactiveEventId,
            useItemEventId: ev.useItemEventId,
            enterEventId: ev.enterEventId,
            x: ev.x,
            y: ev.y,
            z: ev.z,
            radius: ev.radius,
            halfExtents: ev.halfExtents,
            targetNodePaths: ev.targetNodePaths ?? [],
            nodePath: ev.nodePath,
          })),
          teleportors: exportedMeta.portals.map((tp) => {
            let matchedUnityTp: ParsedUnityScene['teleportors'][number] | undefined;
            if (unityParsedForPortals?.teleportors.length) {
              const sameName = unityParsedForPortals.teleportors.filter((utp) => utp.name === tp.name);
              if (sameName.length === 1) {
                matchedUnityTp = sameName[0];
              } else {
                let bestD = Infinity;
                for (const utp of sameName) {
                  const d = Math.min(
                    Math.hypot(utp.x - tp.x, utp.z - tp.z),
                    Math.hypot(-utp.x - tp.x, utp.z - tp.z)
                  );
                  if (d < 2.5 && d < bestD) {
                    bestD = d;
                    matchedUnityTp = utp;
                  }
                }
              }
            }
            return {
              name: tp.name,
              buttonText: tp.label || '离开',
              transportTriggerName: tp.transportTriggerName || '',
              extraCommand: tp.extraCommand || '',
              x: tp.x,
              y: tp.y,
              z: tp.z,
              radius: tp.radius,
              targetNodePaths: tp.targetNodePaths ?? [],
              isActive: matchedUnityTp ? matchedUnityTp.isActive : tp.isActive ?? true,
              nodePath: matchedUnityTp?.nodePath || tp.nodePath || undefined,
            };
          }),
        }
      : unityParsedForPortals &&
          (unityParsedForPortals.events.length > 0 || unityParsedForPortals.teleportors.length > 0)
        ? {
            events: unityParsedForPortals.events.map((ev) => ({
              ...ev,
              radius: 2.8,
              halfExtents: undefined as { x: number; z: number } | undefined,
              targetNodePaths: [] as string[],
              nodePath: undefined as string | undefined,
            })),
            teleportors: unityParsedForPortals.teleportors.map((tp) => ({
              ...tp,
              radius: 2.6,
              extraCommand: '',
              targetNodePaths: [] as string[],
            })),
          }
        : { events: [], teleportors: [] };

    // Fallback coordinate normalization only used when .meta.json wasn't exported
    let cx = 0;
    let cz = 0;
    let scale = 1;
    if (!exportedMeta) {
      const allPts = [
        ...parsed.events.map((e) => ({ x: e.x, z: e.z })),
        ...parsed.teleportors.map((t) => ({ x: t.x, z: t.z })),
      ];
      if (allPts.length > 0) {
        const minX = Math.min(...allPts.map((p) => p.x));
        const maxX = Math.max(...allPts.map((p) => p.x));
        const minZ = Math.min(...allPts.map((p) => p.z));
        const maxZ = Math.max(...allPts.map((p) => p.z));
        cx = (minX + maxX) / 2;
        cz = (minZ + maxZ) / 2;
        const span = Math.max(maxX - minX, maxZ - minZ, 1);
        if (isWorld) {
          scale = Math.min(1, 136 / span);
        } else if (span > 44) {
          scale = 40 / span;
        }
      }
    }

    const toLocal = (x: number, y: number, z: number) =>
      exportedMeta
        ? { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)), z: Number(z.toFixed(3)) }
        : {
            x: Number(((x - cx) * scale).toFixed(2)),
            y: 0,
            z: Number(((z - cz) * scale).toFixed(2)),
          };

    const npcs: SceneNpc[] = [];
    const chests: SceneChest[] = [];
    const triggers: SceneTrigger[] = [];

    for (const ev of parsed.events) {
      // V1 LevelMaster.cs only activates event triggers under Level/Triggers/.
      // Stray event components on Level/NPC/* or Level/Dynamic/* markers with eventIndex < 0
      // (such as 89_lichunyuan in_point / out_point) must not be imported as live interactive NPCs.
      if (ev.eventIndex < 0 && ev.nodePath && !ev.nodePath.startsWith('Level/Triggers/')) {
        continue;
      }
      const pos = toLocal(ev.x, ev.y, ev.z);
      const isValidEv = (v: string | undefined): boolean => {
        if (!v || v === '-1' || v === '-2') return false;
        const n = Number(v);
        return Number.isNaN(n) || n >= 0;
      };
      const hasInteractive = isValidEv(ev.interactiveEventId);
      const hasUseItem = isValidEv(ev.useItemEventId);
      const hasEnter = isValidEv(ev.enterEventId);
      if (!hasInteractive && !hasUseItem && !hasEnter && ev.eventIndex < 0) continue;

      if (hasEnter && !hasInteractive && !hasUseItem) {
        const enterLua = luaScripts[ev.enterEventId] ?? '';
        const selfModifying = ev.eventIndex >= 0 && /ModifyEvent/.test(enterLua);
        triggers.push({
          id: `trig_${mapId}_${ev.eventIndex}_${triggers.length}`,
          name: `触发${ev.name}`,
          position: pos,
          radius: ev.radius || 3.2,
          ...(ev.halfExtents ? { halfExtents: ev.halfExtents } : {}),
          eventId: `lua:${ev.enterEventId}`,
          eventIndex: ev.eventIndex >= 0 ? ev.eventIndex : undefined,
          once: !selfModifying,
          autoTrigger: true,
          ...(ev.targetNodePaths?.length ? { targetNodePaths: ev.targetNodePaths } : {}),
        });
        continue;
      }

      const luaCode =
        (hasInteractive ? luaScripts[ev.interactiveEventId] : undefined) ??
        (hasUseItem ? luaScripts[ev.useItemEventId] : undefined);
      const info = inferEntityFromLua(luaCode, charSet);
      const charDef = characters.find((c) => c.id === info.characterId);

      // Match real Unity MapChest metadata (by targetNodePaths + closest XZ coordinate)
      const metaChests = exportedMeta?.chests ?? [];
      let matchedChest: NonNullable<ExportedMetaJson['chests']>[number] | undefined;
      if (metaChests.length > 0 && ev.targetNodePaths?.length) {
        let bestD = Infinity;
        for (const mc of metaChests) {
          if (ev.targetNodePaths.some((p) => p === mc.nodePath || p.endsWith('/' + mc.nodePath))) {
            const d = Math.hypot(mc.x - pos.x, mc.z - pos.z);
            if (d < bestD) {
              bestD = d;
              matchedChest = mc;
            }
          }
        }
      }

      const inferDisplayName = (): string | undefined => {
        const rawPath = ev.targetNodePaths?.[0] ?? '';
        const leaf = rawPath.split('/').pop() ?? '';
        const cleanLeaf = leaf.replace(/\s*\(\d+\)\s*$/, '').replace(/\d+$/, '').trim();
        if (rawPath.includes('/NPC/') || rawPath.includes('/Dynamic/')) {
          if (cleanLeaf) return cleanLeaf;
        }
        if (/^Doll/i.test(cleanLeaf)) return '木桩';
        if (/^Bed/i.test(cleanLeaf) || info.kind === 'bed') return '床榻休息';
        if (/^Shipai/i.test(cleanLeaf)) return '告示牌';
        if (/^Sark/i.test(cleanLeaf)) return '柜橱';
        if (info.kind === 'npc') return charDef?.name;
        return `机关(${ev.name})`;
      };

      const isRealChest = Boolean(matchedChest) || (!exportedMeta && info.kind === 'chest');
      if (isRealChest) {
        chests.push({
          id: `chest_${mapId}_${ev.eventIndex}_${chests.length}`,
          name: '宝箱',
          position: pos,
          rotY: 0,
          items: [],
          silver: 0,
          eventId: hasInteractive ? `lua:${ev.interactiveEventId}` : undefined,
          useItemEventId: hasUseItem ? `lua:${ev.useItemEventId}` : undefined,
          enterEventId: hasEnter ? `lua:${ev.enterEventId}` : undefined,
          eventIndex: ev.eventIndex >= 0 ? ev.eventIndex : undefined,
          embeddedInScene: hasReal3d,
          targetNodePaths: ev.targetNodePaths,
          chestId: matchedChest?.id || undefined,
          displayType: matchedChest?.displayType,
          prefabKey: matchedChest?.prefabKey || undefined,
          isLocked: ev.useItemEventId !== '-1' && ev.useItemEventId !== undefined,
        });
      } else {
        npcs.push({
          id: `npc_${mapId}_${ev.eventIndex}_${npcs.length}`,
          characterId: info.characterId,
          displayName:
            SAMPLE_NPC_NAME_FIXES[`${opts.modFolder}:${mapId}:${ev.eventIndex}`] ?? inferDisplayName(),
          position: pos,
          rotY: 0,
          eventId: hasInteractive ? `lua:${ev.interactiveEventId}` : undefined,
          useItemEventId: hasUseItem ? `lua:${ev.useItemEventId}` : undefined,
          enterEventId: hasEnter ? `lua:${ev.enterEventId}` : undefined,
          eventIndex: ev.eventIndex >= 0 ? ev.eventIndex : undefined,
          entityKind: info.kind,
          interactRadius: ev.radius || 2.8,
          ...(ev.halfExtents ? { halfExtents: ev.halfExtents } : {}),
          hiddenByDefault: isTargetHiddenInGlb(ev.targetNodePaths),
          embeddedInScene: hasReal3d,
          targetNodePaths: ev.targetNodePaths,
        });
      }
    }

    // Parse TransportToMap string (e.g. "Leave:1000,Leave2:13")
    const transportMap = new Map<string, string>();
    const rawTransport = String(m.TransportToMap ?? '');
    for (const part of rawTransport.split(',')) {
      const [k, v] = part.split(':').map((s) => s.trim());
      if (k && v && mapById.has(v)) {
        transportMap.set(k, v);
      }
    }

    const portals: ScenePortal[] = [];
    for (const tp of parsed.teleportors) {
      let targetSceneId = '';
      if (isWorld) {
        targetSceneId = mapByName.get(tp.name) ?? '';
        if (!targetSceneId) {
          for (const [mName, mId] of mapByName.entries()) {
            if (tp.name.includes(mName)) {
              targetSceneId = mId;
              break;
            }
          }
        }
      } else {
        targetSceneId = transportMap.get(tp.name) ?? transportMap.get('Leave') ?? worldMapSceneId;
      }
      if (!targetSceneId || !mapById.has(targetSceneId)) continue;
      const destMap = mapById.get(targetSceneId);
      const pos = toLocal(tp.x, tp.y, tp.z);

      let targetSpawn: { x: number; y: number; z: number; rotY: number } | undefined;
      const targetMeta = metaByMapId.get(targetSceneId) ?? null;
      if (tp.transportTriggerName && targetMeta?.spawns?.length) {
        const namedSpawn = targetMeta.spawns.find((s) => s.name === tp.transportTriggerName);
        if (namedSpawn) {
          targetSpawn = {
            x: Number(namedSpawn.x.toFixed(3)),
            y: Number(namedSpawn.y.toFixed(3)),
            z: Number(namedSpawn.z.toFixed(3)),
            rotY: computeInwardRotY(targetMeta, namedSpawn),
          };
        }
      } else if (isWorld && targetMeta?.spawns?.length) {
        const leaveSpawn =
          targetMeta.spawns.find((s) => s.name === 'Leave') ?? targetMeta.spawns[0];
        if (leaveSpawn) {
          targetSpawn = {
            x: Number(leaveSpawn.x.toFixed(3)),
            y: Number(leaveSpawn.y.toFixed(3)),
            z: Number(leaveSpawn.z.toFixed(3)),
            rotY: computeInwardRotY(targetMeta, leaveSpawn),
          };
        }
      } else if (!isWorld && targetSceneId === worldMapSceneId && worldMeta?.portals?.length) {
        const originPortal = worldMeta.portals.find((wp) => {
          const matchedId = mapByName.get(wp.name);
          if (matchedId === mapId) return true;
          return Boolean(mapName && wp.name.includes(mapName));
        });
        if (originPortal) {
          const dry = snapWorldSpawnToDryLand(
            worldMeta.navMesh,
            originPortal.x,
            originPortal.y,
            originPortal.z
          );
          targetSpawn = {
            x: dry.x,
            y: dry.y,
            z: dry.z,
            rotY: 0.785,
          };
        }
      }

      portals.push({
        id: `portal_${mapId}_${portals.length}`,
        label: isWorld
          ? `${String(destMap?.Name ?? tp.name)}`
          : `${tp.buttonText || '离开'} · ${String(destMap?.Name ?? '大地图')}`,
        position: pos,
        radius: tp.radius || 2.6,
        targetSceneId,
        targetSpawn,
        enterCondition: Number(destMap?.EnterCondition ?? 0),
        extraCommand: tp.extraCommand || undefined,
        targetNodePaths: tp.targetNodePaths?.length ? tp.targetNodePaths : undefined,
        hiddenByDefault: tp.isActive === false ? true : undefined,
        nodePath: tp.nodePath || undefined,
      });
    }

    // Fallback portals & roguelike NPC bindings
    if (opts.modFolder === 'xiastart_roguelike' && mapId === '0') {
      // Remove stale Unity editor placeholder trigger pointing to non-existent talk_NanXian
      // and empty placeholder GameEvent objects (all -1 event IDs, e.g. Level/Triggers/0)
      for (let i = npcs.length - 1; i >= 0; i--) {
        if (
          npcs[i].eventId === 'lua:wumingshangu.talk_NanXian' ||
          (!npcs[i].eventId && !npcs[i].useItemEventId && !npcs[i].enterEventId)
        ) {
          npcs.splice(i, 1);
        }
      }
      const nanxianMarker = exportedMeta?.dynamicMarkers?.find(
        (mk) => mk.path === 'Level/NPC/Nanxian' || mk.name === 'Nanxian'
      );
      const beichouMarker = exportedMeta?.dynamicMarkers?.find(
        (mk) => mk.path === 'Level/NPC/Beichou' || mk.name === 'Beichou'
      );
      if (!npcs.some((n) => n.id === 'npc_nanxian')) {
        npcs.push({
          id: 'npc_nanxian',
          characterId: charSet.has('73') ? '73' : characters[0].id,
          displayName: '南贤',
          position: nanxianMarker
            ? { x: nanxianMarker.x, y: nanxianMarker.y, z: nanxianMarker.z }
            : { x: -12, y: 0, z: -3 },
          rotY: nanxianMarker ? nanxianMarker.rotY : -1.3928,
          eventId: 'lua:wumingshangu:TalkNanXian',
          interactRadius: 3.0,
          hiddenByDefault: false,
          embeddedInScene: hasReal3d,
          targetNodePaths: ['Level/NPC/Nanxian'],
        });
      }
      if (!npcs.some((n) => n.id === 'npc_beichou')) {
        npcs.push({
          id: 'npc_beichou',
          characterId: charSet.has('74') ? '74' : characters[0].id,
          displayName: '北丑',
          position: beichouMarker
            ? { x: beichouMarker.x, y: beichouMarker.y, z: beichouMarker.z }
            : { x: -12.27, y: 0, z: 2.05 },
          rotY: beichouMarker ? beichouMarker.rotY : -2.363,
          eventId: 'lua:wumingshangu:TalkBeichou',
          interactRadius: 3.0,
          hiddenByDefault: true,
          embeddedInScene: hasReal3d,
          targetNodePaths: ['Level/NPC/Beichou'],
        });
      }
      if (!triggers.some((t) => t.id === 'trig_wumingshangu_intro')) {
        triggers.push({
          id: 'trig_wumingshangu_intro',
          name: '初入无名山谷',
          position: { x: 0, y: 0, z: 6.5 },
          radius: 14,
          eventId: 'lua:wumingshangu:Start',
          once: true,
          autoTrigger: true,
        });
      }
    } else if (isWorld && !exportedMeta) {
      const linked = new Set(portals.map((p) => p.targetSceneId));
      let fallbackIdx = 0;
      for (const other of rawMaps) {
        const oid = String(other.Id ?? '');
        if (oid === mapId || linked.has(oid)) continue;
        const angle = (fallbackIdx * 0.618) * Math.PI * 2;
        const rad = 22 + (fallbackIdx % 5) * 10;
        portals.push({
          id: `portal_auto_${oid}`,
          label: String(other.Name ?? oid),
          position: {
            x: Number((Math.cos(angle) * rad).toFixed(1)),
            y: 0,
            z: Number((Math.sin(angle) * rad).toFixed(1)),
          },
          radius: 2.6,
          targetSceneId: oid,
          enterCondition: Number(other.EnterCondition ?? 0),
        });
        fallbackIdx += 1;
      }
    } else if (portals.length === 0 && mapId !== worldMapSceneId && opts.modFolder !== 'xiastart_roguelike') {
      portals.push({
        id: `portal_${mapId}_exit`,
        label: '离开 · 返回大地图',
        position: { x: 0, y: 0, z: 14 },
        radius: 2.6,
        targetSceneId: worldMapSceneId,
      });
    }

    const theme = inferTheme(mapName, sceneFile, isWorld);
    const firstPortal = portals[0];
    let spawnPoint: { x: number; y: number; z: number; rotY: number };

    if (exportedMeta && exportedMeta.spawns.length > 0) {
      const sp0 =
        exportedMeta.spawns.find((s) => s.name === '0') ??
        exportedMeta.spawns.find((s) => s.name === 'Leave') ??
        exportedMeta.spawns[0];
      const spLeave =
        exportedMeta.spawns.find((s) => s.name === 'Leave') ??
        exportedMeta.spawns[0];

      if (isWorld) {
        const homePortal = portals.find((p) => p.targetSceneId === startSceneId);
        if (homePortal) {
          const snapped = snapWorldSpawnToDryLand(
            exportedMeta.navMesh,
            homePortal.position.x,
            homePortal.position.y,
            homePortal.position.z
          );
          spawnPoint = {
            x: snapped.x,
            y: snapped.y,
            z: snapped.z,
            rotY: Math.PI * 0.25,
          };
        } else {
          spawnPoint = { x: spLeave.x, y: spLeave.y, z: spLeave.z, rotY: spLeave.rotY };
        }
      } else if (mapId === startSceneId) {
        spawnPoint = { x: sp0.x, y: sp0.y, z: sp0.z, rotY: sp0.rotY };
      } else {
        spawnPoint = { x: spLeave.x, y: spLeave.y, z: spLeave.z, rotY: spLeave.rotY };
      }
    } else {
      spawnPoint = isWorld
        ? {
            x: portals.find((p) => p.targetSceneId === startSceneId)?.position.x ?? 0,
            y: 0,
            z: (portals.find((p) => p.targetSceneId === startSceneId)?.position.z ?? 0) + 4,
            rotY: 0,
          }
        : opts.modFolder === 'xiastart_roguelike'
          ? { x: 0, y: 0, z: 6.5, rotY: Math.PI }
          : {
              x: firstPortal ? Number((firstPortal.position.x * 0.6).toFixed(2)) : 0,
              y: 0,
              z: firstPortal ? Number((firstPortal.position.z * 0.6 + 2).toFixed(2)) : 8,
              rotY: Math.PI,
            };
    }

    if (opts.modFolder === 'xiastart_roguelike' && mapId === '0') {
      const introTrig = triggers.find((t) => t.id === 'trig_wumingshangu_intro');
      if (introTrig) {
        introTrig.position = { x: spawnPoint.x, y: spawnPoint.y, z: spawnPoint.z };
      }
    }

    const spanGround = exportedMeta
      ? Math.max(
          48,
          Math.ceil(
            Math.max(
              exportedMeta.bounds.max.x - exportedMeta.bounds.min.x,
              exportedMeta.bounds.max.z - exportedMeta.bounds.min.z
            )
          )
        )
      : isWorld
        ? 168
        : 54;

    scenes.push({
      id: mapId,
      name: mapName,
      subtitle: isWorld ? '纵横武林 · 四海豪杰聚中原' : sceneFile,
      unitySceneName: sceneFile || undefined,
      sceneGltfUrl: hasReal3d ? sceneUrl(`${sceneFile}.glb`) : undefined,
      sceneMetaUrl: hasReal3d ? sceneUrl(`${sceneFile}.meta.json`) : undefined,
      isWorldMap: isWorld,
      hasPointLight: tags.includes('POINTLIGHT') || undefined,
      noNavAgent: tags.includes('NONAVAGENT') || undefined,
      shadowOnlyNodePaths: unityParsedForPortals?.shadowOnlyNodePaths?.length
        ? unityParsedForPortals.shadowOnlyNodePaths
        : exportedMeta?.shadowOnlyNodePaths?.length
          ? exportedMeta.shadowOnlyNodePaths
          : undefined,
      theme,
      groundSize: Math.min(320, spanGround),
      bgmId:
        Number(m.InMusic ?? -1) >= 0
          ? String(m.InMusic)
          : isWorld
            ? '0'
            : '-1',
      outMusicId:
        Number(m.OutMusic ?? -1) >= 0 ? String(m.OutMusic) : undefined,
      ambientColor: exportedMeta?.ambient.sky || '#d9cbb8',
      fogColor:
        exportedMeta?.fog.color ||
        (theme === 'snow' ? '#586e7d' : theme === 'altar' ? '#170f21' : '#1b2622'),
      spawnPoint,
      // ZERO procedural props when backed by real 1:1 Unity-exported .glb scene!
      props: hasReal3d ? [] : buildSceneProps(theme, isWorld, mapName),
      npcs,
      chests,
      portals,
      triggers,
      battleGrid: defaultBattleGrid(),
    });
  }

  // Battles
  let battles: BattleDef[] = rawBattles.map((b) => {
    const idNum = Number(b.Id ?? 0);
    const rawBattleMapName = String(b.MapScene ?? '');
    const battleMapName = resolveExactSceneStem(modSceneDir, rawBattleMapName);
    const battleGlbPath = path.join(modSceneDir, `${battleMapName}.glb`);
    const battleMetaPath = path.join(modSceneDir, `${battleMapName}.meta.json`);
    const hasBattle3d =
      Boolean(battleMapName) && fs.existsSync(battleGlbPath) && fs.existsSync(battleMetaPath);

    const rawTeamMates = Array.isArray(b.TeamMates) ? (b.TeamMates as number[]) : [];
    const teamMates = rawTeamMates
      .filter((id) => id >= 0 && charSet.has(String(id)))
      .map((id) => String(id));
    const rawAuto = Array.isArray(b.AutoTeamMates) ? (b.AutoTeamMates as number[]) : [];
    const autoTeamMates = rawAuto
      .filter((id) => id >= 0 && charSet.has(String(id)))
      .map((id) => String(id));
    const rawEnemies = Array.isArray(b.Enemies) ? (b.Enemies as number[]) : [];
    const enemies = rawEnemies
      .filter((id) => id >= 0 && charSet.has(String(id)))
      .map((id) => ({ characterId: String(id) }));

    const battleUnityCandidates = battleMapName && !opts.external
      ? [
          path.join(modDir, 'Maps', 'BattlesMaps', `${battleMapName}.unity`),
          path.join(mapsDir, `${battleMapName}.unity`),
          path.join(modDir, 'Maps', `${battleMapName}.unity`),
        ]
      : [];
    const battleUnityPath = battleUnityCandidates.find((p) => fs.existsSync(p));
    const battleShadowOnly = battleUnityPath
      ? parseUnitySceneFile(battleUnityPath).shadowOnlyNodePaths
      : hasBattle3d
        ? ((JSON.parse(fs.readFileSync(battleMetaPath, 'utf-8')) as ExportedMetaJson)
            .shadowOnlyNodePaths ?? [])
        : [];

    return {
      id: String(idNum),
      name: String(b.Name ?? `战斗${idNum}`),
      sceneId: startSceneId,
      battleSceneGltfUrl: hasBattle3d ? sceneUrl(`${battleMapName}.glb`) : undefined,
      battleSceneMetaUrl: hasBattle3d ? sceneUrl(`${battleMapName}.meta.json`) : undefined,
      shadowOnlyNodePaths: battleShadowOnly.length > 0 ? battleShadowOnly : undefined,
      bgmId: String(b.Music ?? 5),
      canRetreat: true,
      maxPartySize: 6,
      teamMates: teamMates.length > 0 ? teamMates : undefined,
      autoTeamMates,
      enemies: enemies.length > 0 ? enemies : [{ characterId: characters[1]?.id ?? '0' }],
      rewardExp: Math.max(0, Number(b.Exp ?? 100)),
      rewardSilver: 0,
      rewardItems: [],
    };
  });

  if (opts.modFolder === 'xiastart_roguelike' && battles.length === 0) {
    battles = Array.from({ length: 26 }, (_, idx) => {
      const battleMapName = `Jyx2Battle_${idx}`;
      const sharedGlbPath = path.join(PUBLIC_3D_ASSETS, 'scenes', 'jyx2', `${battleMapName}.glb`);
      const rogueMetaPath = path.join(
        PUBLIC_3D_ASSETS,
        'scenes',
        'xiastart_roguelike',
        `${battleMapName}.meta.json`
      );
      const sharedMetaPath = path.join(
        PUBLIC_3D_ASSETS,
        'scenes',
        'jyx2',
        `${battleMapName}.meta.json`
      );
      const hasSharedGlb = fs.existsSync(sharedGlbPath);
      const hasRogueMeta = fs.existsSync(rogueMetaPath);
      const hasSharedMeta = fs.existsSync(sharedMetaPath);
      return {
        id: `roguelike_arena_${idx}`,
        name: `无名谷试炼 · 战境 ${idx + 1}`,
        sceneId: startSceneId,
        battleSceneGltfUrl: hasSharedGlb
          ? `/assets/jyx2-3d/scenes/jyx2/${battleMapName}.glb`
          : undefined,
        battleSceneMetaUrl: hasRogueMeta
          ? `/assets/jyx2-3d/scenes/xiastart_roguelike/${battleMapName}.meta.json`
          : hasSharedMeta
            ? `/assets/jyx2-3d/scenes/jyx2/${battleMapName}.meta.json`
            : undefined,
        bgmId: '22',
        canRetreat: false,
        maxPartySize: 6,
        enemies: [{ characterId: characters[1]?.id ?? '1' }],
        rewardExp: 400,
        rewardSilver: 0,
        rewardItems: [],
      };
    });
  }
  console.log(
    `[Import ${opts.modFolder}] 1:1 3D scenes linked: ${real3dScenesCount}/${scenes.length}, 3D characters linked: ${characters.filter((c) => Boolean(c.gltfUrl)).length}/${characters.length}`
  );

  // Shops (keyed by mapId/shopId just like Jyx2LuaBridge.WeiShop)
  const shops: ShopDef[] = rawShops.map((sh) => {
    const sid = String(sh.Id ?? '1');
    const mapName = String(mapById.get(sid)?.Name ?? `客栈${sid}`);
    const rawEntries = Array.isArray(sh.ShopItems)
      ? (sh.ShopItems as Array<Record<string, unknown>>)
      : [];
    return {
      id: sid,
      name: `${mapName} · 行商`,
      keeperName: '掌柜',
      triggerEventId: sh.Trigger !== undefined ? String(sh.Trigger) : undefined,
      items: rawEntries
        .filter((e) => itemSet.has(String(e.Id ?? -1)))
        .map((e) => ({
          itemId: String(e.Id),
          price: Math.max(0, Number(e.Price ?? 50)),
          stock: Math.max(-1, Number(e.Count ?? -1)),
        })),
    };
  });

  // Data the original runtime tolerated but JYX3 reads more strictly (see jyx2ImportFixups.ts).
  const chestIdsRenamed = dedupeChestIds(scenes);
  const triggersMadeRepeatable = makeSlotTriggersRepeatable(scenes);
  const roamingShopEvents = assignRoamingShopEvents(scenes, shops, luaScripts);
  const shadowedSlotsDeferred = deferShadowingSlotEvents(scenes, luaScripts);
  console.log(
    `[Import ${opts.modFolder}] fixups: ${chestIdsRenamed} duplicate chest ids, ${triggersMadeRepeatable} once-triggers, ${roamingShopEvents} roaming shop events, ${shadowedSlotsDeferred} shadowed slots deferred`
  );

  const moneyId = settingsMap.get('MONEY_ID') ?? '174';
  const titleMusicId = settingsMap.get('GAME_START_MUSIC_ID') ?? '16';
  const protChar = characters.find((c) => c.id === '0') ?? characters[0];

  const baseMod: ModPackage = {
    schemaVersion: '1.0.0',
    // Original JYX2 growth: battle EXP split among survivors, jyx2 level-up formulas.
    rules: { battleExpSplit: true, levelUpFormula: 'jyx2', ...(opts.rules ?? {}) },
    meta: {
      id: opts.modId,
      name: opts.modName,
      version: '1.0.0',
      author: opts.modAuthor,
      description: opts.modDesc,
      tags: opts.tags ?? ['jyx2', 'wuxia', '3d-remake'],
    },
    jyx2Meta: {
      assetHeadPrefix: opts.assetHeadPrefix,
      assetMusicPrefix: opts.assetMusicPrefix,
      titleLogoUrl: opts.titleLogoUrl,
      titleBgUrl: opts.titleBgUrl,
      moneyItemId: moneyId,
      worldMapSceneId,
      titleMusicId,
      defaultRoleName: opts.defaultRoleName,
      useJyx2Roller: opts.useJyx2Roller,
      autoBattleOnly: opts.autoBattleOnly,
      battleTimeScale: opts.battleTimeScale,
      storyIdNameFixes:
        Object.keys(storyIdNameFixes).length > 0 ? storyIdNameFixes : undefined,
    },
    startSceneId,
    protagonistId: protChar.id,
    startingPartyIds: [],
    startingSilver: 0,
    startingItems: [],
    characters,
    skills,
    items,
    scenes,
    battles,
    shops,
    events: [],
    preset: 'classic-wuxia',
    scripts: opts.modFolder === 'xiastart_roguelike' || opts.external?.skipScriptTranspile ? {} : Object.fromEntries(
      Object.entries(luaScripts).map(([k, luaCode]) => {
        const tsKey = k.includes('/') ? k : `events/${k}`;
        return [tsKey, transpileLuaEventToTs(luaCode, k).code];
      })
    ),
  };

  if (opts.modFolder === 'JYX2' && baseMod.scripts) {
    const jyx2Fixes = applyJyx2GameplayFixups(baseMod.scenes, baseMod.scripts);
    console.log(`[Import JYX2] gameplay fixes applied: ${jyx2Fixes}`);
  }

  // Validate the actual shipped scripts. The roguelike event loop is authored
  // in TypeScript and deliberately replaces the archived Lua events.
  const modPkg = opts.modFolder === 'xiastart_roguelike' ? applyRoguelikeTsScripts(baseMod) : baseMod;
  // External MODs get their scripts attached by the caller, which validates the finished package.
  if (opts.external?.skipScriptTranspile) return modPkg;
  const report = validateMod(modPkg);
  if (!report.valid) {
    console.error(`[Import ${opts.modFolder}] Validation Errors:`, report.errors.slice(0, 10));
    throw new Error(`Validation failed for ${opts.modFolder}`);
  }
  console.log(
    `[Import ${opts.modFolder}] ✓ ${scenes.length} scenes, ${characters.length} chars, ${skills.length} skills, ${items.length} items, ${battles.length} battles, ${Object.keys(modPkg.scripts ?? {}).length} TS scripts`
  );
  return modPkg;
}

async function main(): Promise<void> {
  syncJyx2Media();
  fs.mkdirSync(PUBLIC_MODS, { recursive: true });

  const jyx2Mod = await buildJyxModPackage({
    modFolder: 'JYX2',
    modId: 'jyx2-remake',
    modName: '金庸群侠传3D复刻版',
    modAuthor: '原作者：河洛工作室 · jynew 开源社区',
    modDesc: '原作：河洛工作室《金庸群侠传》。1:1 完整复刻原版剧情、角色立绘、音乐音效、84个经典江湖场景、战棋战斗与 14 本天书主线。',
    assetHeadPrefix: 'head',
    assetMusicPrefix: 'musics',
    titleLogoUrl: '/assets/jyx2/ui/jyx2-logo.png',
    titleBgUrl: '/assets/jyx2/ui/jyx2-bg.png',
    defaultRoleName: '小虾米',
    useJyx2Roller: true,
  });
  fs.writeFileSync(
    path.join(PUBLIC_MODS, 'jyx2.json'),
    JSON.stringify(jyx2Mod),
    'utf-8'
  );

  const sampleMod = await buildJyxModPackage({
    modFolder: 'SAMPLE',
    modId: 'jyx2-sample-ducheng',
    modName: '渡城残魂传 (样例MOD)',
    modAuthor: 'qige2016 / jynew 社区',
    modDesc: '《群侠传，启动！》官方原版样例 MOD，扮演借尸还魂的小乞丐莫穿林，七日之内查明死亡真相。',
    tags: ['jyx2', 'wuxia', 'official-default'],
    assetHeadPrefix: 'sample-head',
    assetMusicPrefix: 'sample-musics',
    titleBgUrl: '/assets/jyx2/ui/sample-bg.png',
    defaultRoleName: '莫穿林',
    useJyx2Roller: false,
  });
  fs.writeFileSync(
    path.join(PUBLIC_MODS, 'sample.json'),
    JSON.stringify(sampleMod),
    'utf-8'
  );

  const roguelikeMod = await buildJyxModPackage({
    modFolder: 'xiastart_roguelike',
    modId: 'xiastart-roguelike',
    modName: '无限肉鸽武侠 DEMO',
    modAuthor: '知大虾',
    modDesc: '在无名山谷逐层挑战随机武林强敌，赢取神兵、秘笈与江湖队友，纯自动战斗 Build 构筑与无 S/L 挑战！内置「秘境气运阁」自定义 UI 面板与核心扩展样例。',
    tags: ['roguelike', 'wuxia', 'auto-battle'],
    assetHeadPrefix: 'head',
    assetMusicPrefix: 'roguelike-musics',
    titleBgUrl: '/assets/jyx2/ui/roguelike-bg.png',
    defaultRoleName: '陶六一',
    useJyx2Roller: false,
    autoBattleOnly: true,
    battleTimeScale: 2,
  });
  fs.writeFileSync(
    path.join(PUBLIC_MODS, 'roguelike.json'),
    JSON.stringify(roguelikeMod),
    'utf-8'
  );
}

const isDirectRun =
  Boolean(process.argv[1]) && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
