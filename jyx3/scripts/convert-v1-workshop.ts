/**
 * Convert a V1.x (Unity/xLua) Steam Workshop MOD into a 2.0 local MOD project.
 *
 * Unlike `convert-roguelike-workshop.ts` (whose scenes are the archived built-in ones), this takes
 * everything from the MOD's own AssetBundles, unpacked and converted beforehand:
 *   --src <dir>       unpacked `Assets/Mods/<id>` (lua/ka*.lua, configs/lua/*.lua, modsetting.json)
 *   --scenes <dir>    the MOD's scenes exported as `<scene>.glb` + `<scene>.meta.json` (+ textures)
 *   --scripts <dir>   the MOD's TypeScript `scripts/` tree (compiled story events, rules, panels)
 *   --assets <dir>    MOD media to ship under `assets/` (portraits, icons, models, audio, video, ui)
 *   --models <file>   models_report.json: { characters: { id: { gltfUrl } }, modelProfiles }
 *   --displays <file> skill-displays.json keyed by skill id (battle presentation per skill)
 *   --media <file>    media_report.json: { heads: { id: path }, items: { id: path }, titleBg? }
 *
 * Every V1 config table is also kept whole as a custom table `v1cfg_<table>` (all original
 * columns, row id = Id) for the MOD's compatibility layer.
 *
 * Usage (from jyx3/):
 *   pnpm exec tsx scripts/convert-v1-workshop.ts --src <dir> --scenes <dir> --scripts <dir>
 *     --assets <dir> --out local-mods/<id> [--id <mod id>] [--name <name>] [--author <author>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { serializeModToProjectFiles } from '../src/core/mod/modProjectFormat';
import { validateMod } from '../src/core/mod/validateMod';
import type { CustomFieldDef, CustomTableDef, ModPackage, ModRules, SkillDef } from '../src/core/schema/modSchema';
import { buildJyxModPackage } from './import-jyx2';
import { writeProjectToDisk } from './localWorkspaceServer';
import { loadV1ConfigTablesRaw, type V1ConfigTable } from './v1ConfigTables';

const DISPLAY_FIELDS = [
  'animationDelay', 'duration', 'behitDelay', 'weaponCode', 'isGhostShadowOn', 'ghostShadowColor',
  'audio', 'audioDelay', 'audio2', 'audioDelay2', 'castVfx', 'blockVfx', 'blockVfxAdd',
] as const;

function flag(args: string[], name: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === name && i + 1 < args.length) return args[i + 1];
    if (args[i].startsWith(`${name}=`)) return args[i].slice(name.length + 1);
  }
  return undefined;
}

function readJson<T>(file: string | undefined): T | null {
  if (!file || !fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf-8').replace(/^﻿/, '')) as T;
}

function walkFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) out.push(full);
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out;
}

function inferFieldType(values: unknown[]): CustomFieldDef['type'] {
  const present = values.filter((v) => v !== null && v !== undefined && v !== '');
  if (present.length === 0) return 'string';
  if (present.every((v) => typeof v === 'number')) return 'number';
  if (present.every((v) => typeof v === 'boolean')) return 'boolean';
  if (present.every((v) => typeof v === 'string')) return 'string';
  return 'json';
}

/** Every V1 config table, all columns, as `v1cfg_<table>` (row id = Id, deduplicated). */
function buildFullConfigTables(tables: V1ConfigTable[]): CustomTableDef[] {
  return tables.map((table) => {
    const fields: CustomFieldDef[] = table.fields.map((key) => ({
      key,
      label: key,
      type: inferFieldType(table.rows.map((r) => r[key])),
    }));
    const seen = new Map<string, number>();
    const rows = table.rows.map((r) => {
      const base = String(r.Id ?? '');
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      const row: Record<string, unknown> = { id: n === 0 ? base : `${base}#${n}` };
      for (const f of fields) row[f.key] = r[f.key] ?? null;
      return row as CustomTableDef['rows'][number];
    });
    return {
      id: `v1cfg_${table.name.toLowerCase()}`,
      name: `V1 ${table.name}`,
      description: `V1.x 配置表 ${table.name} 原样保留（全部列，行 id = Id），供 MOD 兼容层读取。`,
      fields,
      rows: rows.filter((r) => r.id !== ''),
    };
  });
}

interface ModSettingDump {
  ModId?: string;
  ModName?: string;
  Author?: string;
  Desc?: string;
  Version?: string;
  PlayerName?: string;
  AutoBattleOnly?: number;
  BattleTimeScale?: number;
  StoryIdNameFixes?: Array<{ Id: number; Name: string }>;
}

interface ModelsReport {
  characters?: Record<string, { gltfUrl?: string }>;
  modelProfiles?: NonNullable<ModPackage['modelProfiles']>;
  /** MOD-only weapons and where each model holds them (glTF transform under the hand bone). */
  modWeapons?: Array<{
    url?: string | null;
    builtinWeaponId?: string;
    uses?: Array<{
      characters?: number[];
      partId?: number;
      attach?: { bone?: string; position?: number[]; quaternion?: number[]; scale?: number[] };
    }>;
  }>;
}

interface MediaReport {
  heads?: Record<string, string>;
  items?: Record<string, string>;
  titleBg?: string;
  titleLogo?: string;
  musics?: Record<string, string>;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const jyx3Root = process.cwd();
  const srcArg = flag(args, '--src');
  const outArg = flag(args, '--out');
  if (!srcArg || !outArg) {
    throw new Error('用法: convert-v1-workshop --src <解包目录> --out local-mods/<id> [--scenes <dir>] [--scripts <dir>] [--assets <dir>]');
  }
  const srcDir = path.resolve(srcArg);
  const outDir = path.resolve(jyx3Root, outArg);
  const sceneDir = flag(args, '--scenes') ? path.resolve(flag(args, '--scenes')!) : '';
  const scriptsDir = flag(args, '--scripts') ? path.resolve(flag(args, '--scripts')!) : '';
  const assetsDir = flag(args, '--assets') ? path.resolve(flag(args, '--assets')!) : '';
  const configDir = path.join(srcDir, 'configs', 'lua');
  if (!fs.existsSync(configDir)) throw new Error(`缺少配置表目录: ${configDir}`);

  const setting = readJson<ModSettingDump>(path.join(srcDir, 'modsetting.json')) ?? {};
  const modId = flag(args, '--id') ?? path.basename(outDir);
  // V1 lets hooks raise caps far past the classic 999 / 100 limits; the MOD's own
  // `rpg.limitAttrs` rule enforces its real caps, so the engine defaults stay out of the way.
  const rules: ModRules = {
    maxSkillLevel: 10,
    maxTeamSize: 30,
    maxBattlePartySize: 30,
    defaultMaxLevel: 999,
    attrCaps: {
      maxHp: 999999, maxMp: 999999, attack: 99999, defence: 99999, qinggong: 99999, iq: 9999,
      heal: 9999, usePoison: 9999, dePoison: 9999, antiPoison: 9999, quanzhang: 9999,
      yujian: 9999, shuadao: 9999, qimen: 9999, anqi: 9999, wuxuechangshi: 9999, pinde: 9999,
      shengwang: 9999, attackPoison: 9999,
    },
  };

  const pkg = await buildJyxModPackage({
    modFolder: 'JYX2',
    modId,
    modName: flag(args, '--name') ?? setting.ModName ?? modId,
    modAuthor: flag(args, '--author') ?? setting.Author ?? '',
    modDesc: flag(args, '--desc') ?? setting.Desc ?? '',
    tags: ['wuxia', 'jyx2', 'v1-workshop'],
    assetHeadPrefix: 'head',
    assetMusicPrefix: 'musics',
    titleBgUrl: '/assets/jyx2/ui/jyx2-bg.png',
    defaultRoleName: setting.PlayerName?.trim() || '小虾米',
    useJyx2Roller: true,
    autoBattleOnly: setting.AutoBattleOnly ? true : undefined,
    battleTimeScale: setting.BattleTimeScale ?? undefined,
    configDirOverride: configDir,
    rules,
    external: {
      luaDir: path.join(srcDir, 'lua'),
      luaFilePattern: /^ka\d+\.lua$/i,
      sceneDir: sceneDir || path.join(outDir, '__no_scenes__'),
      sceneUrlPrefix: 'assets/scenes/',
      skipScriptTranspile: true,
    },
  });
  pkg.meta.version = setting.Version ? `${setting.Version.replace(/^V/i, '')}-v2` : pkg.meta.version;
  if (pkg.jyx2Meta && setting.StoryIdNameFixes?.length) {
    pkg.jyx2Meta.storyIdNameFixes = Object.fromEntries(
      setting.StoryIdNameFixes.map((f) => [String(f.Id), f.Name])
    );
  }

  // Every V1 config table, all columns (compat layer), replacing same-named partial tables.
  const full = buildFullConfigTables(await loadV1ConfigTablesRaw(configDir));
  const fullIds = new Set(full.map((t) => t.id));
  pkg.customTables = [...(pkg.customTables ?? []).filter((t) => !fullIds.has(t.id)), ...full];
  const extraTables = readJson<CustomTableDef[]>(flag(args, '--tables'));
  if (extraTables) {
    const ids = new Set(extraTables.map((t) => t.id));
    pkg.customTables = [...pkg.customTables.filter((t) => !ids.has(t.id)), ...extraTables];
  }

  // Models: MOD-own GLBs, re-skins of built-in ones, and per-role bindings.
  const models = readJson<ModelsReport>(flag(args, '--models'));
  if (models) {
    for (const ch of pkg.characters) {
      const m = models.characters?.[ch.id];
      if (m?.gltfUrl) ch.gltfUrl = m.gltfUrl;
    }
    if (models.modelProfiles && Object.keys(models.modelProfiles).length > 0) {
      pkg.modelProfiles = { ...(pkg.modelProfiles ?? {}), ...models.modelProfiles };
    }
    // MOD-only weapons → weapon catalog overlay. Entries wrapping a built-in weapon
    // (builtinWeaponId) are already mounted by the built-in catalog's byModel/byRoleName.
    const weapons: Record<string, { url: string }> = {};
    const byCharacterId: Record<string, Record<string, Record<string, unknown>>> = {};
    const charIds = new Set(pkg.characters.map((c) => c.id));
    for (const w of models.modWeapons ?? []) {
      if (!w.url || w.builtinWeaponId) continue;
      const weaponId = path.basename(w.url).replace(/\.[^.]+$/, '');
      weapons[weaponId] = { url: w.url };
      for (const use of w.uses ?? []) {
        const a = use.attach;
        if (!a) continue;
        for (const cid of use.characters ?? []) {
          const id = String(cid);
          if (!charIds.has(id)) continue;
          (byCharacterId[id] ??= {})[String(use.partId ?? 1)] = {
            weaponId,
            ...(a.bone ? { bindBone: a.bone } : {}),
            ...(a.position ? { position: a.position } : {}),
            ...(a.quaternion ? { quaternion: a.quaternion } : {}),
            ...(a.scale ? { scale: a.scale } : {}),
          };
        }
      }
    }
    if (Object.keys(weapons).length > 0) {
      pkg.weaponCatalog = { version: 1, weapons, byCharacterId } as NonNullable<ModPackage['weaponCatalog']>;
      console.log(`  MOD weapons: ${Object.keys(weapons).length}, characters mounted: ${Object.keys(byCharacterId).length}`);
    }
  }

  // Battle presentation the MOD tuned per skill (its own Jyx2SkillDisplayAssets).
  type Display = Partial<Pick<SkillDef, (typeof DISPLAY_FIELDS)[number]>> & {
    motion?: Record<string, number>;
  };
  const displays = readJson<Record<string, Display>>(flag(args, '--displays'));
  let displayCount = 0;
  if (displays) {
    for (const sk of pkg.skills) {
      const d = displays[sk.id];
      if (!d) continue;
      for (const key of DISPLAY_FIELDS) {
        if (d[key] !== undefined) (sk as Record<string, unknown>)[key] = d[key];
      }
      if (d.motion) {
        const { idle, attack, move, hurt, stun } = d.motion;
        sk.motion = { idle, attack, move, hurt, stun };
      }
      displayCount++;
    }
  }

  // Media the built-in banks lack or the MOD repainted.
  const media = readJson<MediaReport>(flag(args, '--media'));
  if (media) {
    for (const ch of pkg.characters) {
      const p = media.heads?.[String(ch.portraitId ?? '')];
      if (p) ch.portraitId = p;
    }
    for (const it of pkg.items) {
      const p = media.items?.[String(it.iconId ?? '')];
      if (p) it.iconId = p;
    }
    if (pkg.jyx2Meta && media.titleBg) pkg.jyx2Meta.titleBgUrl = media.titleBg;
    if (pkg.jyx2Meta && media.titleLogo) pkg.jyx2Meta.titleLogoUrl = media.titleLogo;
    const music = (id: string | undefined) => (id && media.musics?.[id]) || id;
    for (const sc of pkg.scenes) {
      sc.bgmId = music(sc.bgmId) ?? sc.bgmId;
      if (sc.outMusicId) sc.outMusicId = music(sc.outMusicId);
    }
    for (const b of pkg.battles ?? []) b.bgmId = music(b.bgmId) ?? b.bgmId;
  }

  // V1 ItemType 99: used straight from the bag with no target (MainUIPanel.OnUseItem).
  // The MOD's `rpg.onUseItemNoTarget` hook runs the item's afterScrpit.
  let bagUsable = 0;
  for (const it of pkg.items) {
    if (Number(it.jyx2ItemType) === 99) {
      it.usableFromBag = true;
      bagUsable++;
    }
  }
  if (bagUsable) console.log(`  usableFromBag items (V1 ItemType 99): ${bagUsable}`);

  // The MOD's TypeScript (compiled story events + rules + panels).
  const scripts: Record<string, string> = {};
  for (const file of walkFiles(scriptsDir)) {
    if (!file.endsWith('.ts')) continue;
    const key = path.relative(scriptsDir, file).replace(/\\/g, '/').replace(/\.ts$/, '');
    scripts[key] = fs.readFileSync(file, 'utf-8');
  }
  pkg.scripts = scripts;
  if (scripts['index']) pkg.entryScript = 'index';

  const report = validateMod(pkg as ModPackage);
  if (!report.valid) {
    const msg = report.errors
      .slice(0, 12)
      .map((e) => `${e.path}: ${e.message}`)
      .join('\n');
    throw new Error(`转换后的 MOD 校验失败:\n${msg}`);
  }

  if (fs.existsSync(outDir)) {
    const isEarlier = fs.existsSync(path.join(outDir, 'mod.manifest.json'));
    const isEmpty = fs.readdirSync(outDir).length === 0;
    if (!isEarlier && !isEmpty) {
      throw new Error(`输出目录已存在且不是之前转换的工程，为避免误删已中止: ${outDir}`);
    }
  }
  fs.rmSync(outDir, { recursive: true, force: true });
  const written = writeProjectToDisk(outDir, serializeModToProjectFiles(pkg as ModPackage), true);

  let copied = 0;
  const copyTree = (from: string, toRel: string) => {
    for (const file of walkFiles(from)) {
      const rel = path.relative(from, file);
      if (/report\.json$/i.test(rel)) continue;
      const to = path.join(outDir, toRel, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(file, to);
      copied++;
    }
  };
  if (sceneDir) copyTree(sceneDir, path.join('assets', 'scenes'));
  if (assetsDir) copyTree(assetsDir, 'assets');

  const real3d = pkg.scenes.filter((s) => s.sceneGltfUrl).length;
  const battle3d = (pkg.battles ?? []).filter((b) => b.battleSceneGltfUrl).length;
  console.log(`[V1 Workshop Convert] ${pkg.meta.name} -> ${outDir}`);
  console.log(
    `  characters=${pkg.characters.length} skills=${pkg.skills.length} items=${pkg.items.length} battles=${(pkg.battles ?? []).length} (3D ${battle3d}) scenes=${pkg.scenes.length} (3D ${real3d})`
  );
  console.log(
    `  scripts=${Object.keys(scripts).length} customTables=${pkg.customTables.length} skill displays=${displayCount} project files=${written.writtenCount} copied assets=${copied}`
  );
  if (report.warnings?.length) console.log(`  warnings=${report.warnings.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
