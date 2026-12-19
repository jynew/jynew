/**
 * Convert a V1.x (Unity) Steam Workshop build of the roguelike demo into a 2.0 local MOD project.
 *
 * The V1.x Workshop bundle ships the generated `Configs/Lua` tables plus its BuildSource media,
 * but its scenes are the same as the archived `xiastart_roguelike` MOD. So this reuses the
 * built-in roguelike pipeline (`buildJyxModPackage`: scenes, battle maps, TS game loop) with the
 * Workshop's own data tables, and copies only the portraits, item icons and music the built-in
 * asset banks lack into the project's `assets/` folder.
 *
 * The bundle must be unpacked first (e.g. with UnityPy) into a folder laid out like the Unity MOD:
 *   <src>/configs/lua/*.lua
 *   <src>/buildsource/{head,items,musics,ui}/...
 *
 * V1.x xLua hotfix scripts and C# changes are NOT converted (see handbook chapter 0).
 *
 * Usage (from jyx3/):
 *   pnpm run convert:roguelike-workshop -- --src <unpacked dir> --out local-mods/<id>
 *     [--id <mod id>] [--name <name>] [--author <author>] [--desc <description>] [--hero <name>]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { serializeModToProjectFiles } from '../src/core/mod/modProjectFormat';
import { validateMod } from '../src/core/mod/validateMod';
import type { ModPackage, SkillDef } from '../src/core/schema/modSchema';
import { buildJyxModPackage } from './import-jyx2';
import { writeProjectToDisk } from './localWorkspaceServer';
import { buildV1ExtensionTables, loadV1ConfigTablesRaw } from './v1ConfigTables';

/**
 * The Workshop build's GameConst (common_utils.lua) at its hardest difficulty, so imported data is
 * never clamped. The MOD scripts narrow these per difficulty with `sdk.state.setRules`.
 */
const WORKSHOP_RULES: NonNullable<ModPackage['rules']> = {
  maxSkillLevel: 15,
  maxTeamSize: 15,
  maxBattlePartySize: 10,
  defaultMaxLevel: 999,
  attrCaps: {
    maxHp: 9999, maxMp: 9999, tili: 300, hurt: 300, poison: 999, attack: 999, defence: 999,
    qinggong: 999, iq: 100, heal: 999, usePoison: 999, dePoison: 999, antiPoison: 999,
    quanzhang: 999, yujian: 999, shuadao: 999, qimen: 999, anqi: 999, wuxuechangshi: 999,
    pinde: 100, shengwang: 200, attackPoison: 999,
  },
};

const DISPLAY_FIELDS = [
  'animationDelay', 'duration', 'behitDelay', 'weaponCode', 'isGhostShadowOn', 'ghostShadowColor',
  'audio', 'audioDelay', 'audio2', 'audioDelay2', 'castVfx', 'blockVfx', 'blockVfxAdd',
] as const;

const MOD_OWNED_MARKER = '// @mod-owned';

/** `scripts/<key>.ts` files of an earlier export whose first line is the mod-owned marker. */
function readModOwnedScripts(scriptsDir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(abs);
      else if (ent.name.endsWith('.ts')) {
        const code = fs.readFileSync(abs, 'utf-8');
        if (code.replace(/^\uFEFF/, '').startsWith(MOD_OWNED_MARKER)) {
          const key = path.relative(scriptsDir, abs).replace(/\\/g, '/').replace(/\.ts$/, '');
          out.set(key, code);
        }
      }
    }
  };
  walk(scriptsDir);
  return out;
}

function flag(args: string[], name: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === name && i + 1 < args.length) return args[i + 1];
    if (args[i].startsWith(`${name}=`)) return args[i].slice(name.length + 1);
  }
  return undefined;
}

function findFfmpeg(): string | null {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return 'ffmpeg';
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const jyx3Root = process.cwd();
  const srcArg = flag(args, '--src');
  const outArg = flag(args, '--out');
  if (!srcArg || !outArg) {
    throw new Error('用法: convert-roguelike-workshop --src <解包目录> --out local-mods/<id>');
  }
  const srcDir = path.resolve(srcArg);
  const outDir = path.resolve(jyx3Root, outArg);
  const configDir = path.join(srcDir, 'configs', 'lua');
  const mediaDir = path.join(srcDir, 'buildsource');
  if (!fs.existsSync(configDir)) throw new Error(`缺少配置表目录: ${configDir}`);

  const modId = flag(args, '--id') ?? path.basename(outDir);
  const pkg = await buildJyxModPackage({
    modFolder: 'xiastart_roguelike',
    modId,
    modName: flag(args, '--name') ?? modId,
    modAuthor: flag(args, '--author') ?? '',
    modDesc: flag(args, '--desc') ?? '',
    tags: ['roguelike', 'wuxia', 'auto-battle'],
    assetHeadPrefix: 'head',
    assetMusicPrefix: 'roguelike-musics',
    titleBgUrl: '/assets/jyx2/ui/roguelike-bg.png',
    defaultRoleName: flag(args, '--hero') ?? '小虾米',
    useJyx2Roller: false,
    autoBattleOnly: true,
    battleTimeScale: 2,
    configDirOverride: configDir,
    rules: WORKSHOP_RULES,
  });

  // V1.x columns 2.0 does not map stay with the MOD as custom tables (v1_item, v1_character...).
  const v1Tables = buildV1ExtensionTables(await loadV1ConfigTablesRaw(configDir));
  const v1Ids = new Set(v1Tables.map((t) => t.id));
  pkg.customTables = [...(pkg.customTables ?? []).filter((t) => !v1Ids.has(t.id)), ...v1Tables];

  // Media the built-in banks lack: copy into the project and point the data at the local copy.
  const publicJyx2 = path.join(jyx3Root, 'public', 'assets', 'jyx2');
  const copies: Array<{ from: string; to: string }> = [];
  const musicJobs: Array<{ from: string; to: string; speech?: boolean }> = [];
  const localAsset = (kind: 'head' | 'items', id: string): string | null => {
    if (!/^\d+$/.test(id)) return null;
    if (fs.existsSync(path.join(publicJyx2, kind, `${id}.png`))) return null;
    const from = path.join(mediaDir, kind, `${id}.png`);
    if (!fs.existsSync(from)) return null;
    const rel = `assets/${kind}/${id}.png`;
    copies.push({ from, to: path.join(outDir, rel) });
    return rel;
  };
  for (const ch of pkg.characters) {
    const rel = localAsset('head', String(ch.portraitId ?? ''));
    if (rel) ch.portraitId = rel;
  }
  for (const it of pkg.items) {
    const rel = localAsset('items', String(it.iconId ?? ''));
    if (rel) it.iconId = rel;
  }

  // Models exported from the bundle (see --models report.json): re-skins of built-in GLBs become
  // `#variant` model profiles, MOD-own meshes ship under assets/models and borrow a motion rig.
  const modelsArg = flag(args, '--models');
  const modelProfiles: NonNullable<ModPackage['modelProfiles']> = { ...(pkg.modelProfiles ?? {}) };
  let modelCount = 0;
  if (modelsArg) {
    const modelsDir = path.resolve(modelsArg);
    const report = JSON.parse(fs.readFileSync(path.join(modelsDir, 'report.json'), 'utf-8')) as {
      variants: Array<{
        modelAssetName: string;
        prefab: string;
        baseGlb: string | null;
        fullGlb: string | null;
        materialNames: string[];
        texture: string | null;
      }>;
      glbs: Array<{ file: string; suggestedMotionRig?: string | null; clips?: unknown[] }>;
      huolangScene?: { gltf: { position: number[]; rotationYDeg: number; scale: number[] } };
    };
    const shipFile = (rel: string, to: string) => {
      const from = path.join(modelsDir, rel);
      if (fs.existsSync(from)) copies.push({ from, to: path.join(outDir, to) });
      return fs.existsSync(from);
    };
    for (const g of report.glbs) {
      if (!g.file.endsWith('.glb') || g.file === 'ChanZhan.glb') continue;
      if (!shipFile(g.file, `assets/models/${g.file}`)) continue;
      modelCount++;
      // A MOD mesh whose rig matches a built-in one borrows its motions; HuoLang keeps its own clips.
      if (g.suggestedMotionRig && !(g.clips && g.clips.length > 0)) {
        modelProfiles[`assets/models/${g.file}`] = { motionRig: g.suggestedMotionRig };
      }
    }
    const urlByRole = new Map<string, string>();
    for (const v of report.variants) {
      if (v.fullGlb) {
        urlByRole.set(v.modelAssetName, `assets/models/${v.fullGlb}`);
      } else if (v.baseGlb && v.texture) {
        const texRel = `assets/textures/${path.basename(v.texture)}`;
        if (!shipFile(v.texture, texRel)) continue;
        const url = `/assets/jyx2-3d/models/${v.baseGlb}#${v.prefab}`;
        modelProfiles[url] = {
          materialTextures: Object.fromEntries(
            (v.materialNames.length > 0 ? v.materialNames : ['*']).map((m) => [m, texRel])
          ),
        };
        urlByRole.set(v.modelAssetName, url);
      }
    }
    // V1.x picks a role's model by name (ModelAsset), so match the same way.
    for (const ch of pkg.characters) {
      const url = urlByRole.get(ch.name) ?? urlByRole.get(ch.name.replace(/[\d\s]+$/, ''));
      if (url) ch.gltfUrl = url;
      if (ch.name === '莫穿林') ch.gltfUrl = '/assets/jyx2-3d/models/Taoliuyi.glb';
    }

    // The peddler NPC (role 800, portrait head/800.png) the Workshop scene adds to 无名山谷.
    const huolang = report.huolangScene?.gltf;
    if (huolang && fs.existsSync(path.join(modelsDir, 'HuoLang_01.glb'))) {
      if (!pkg.characters.some((c) => c.id === '800')) {
        const template = pkg.characters.find((c) => c.id === '0') ?? pkg.characters[0];
        pkg.characters.push({
          ...structuredClone(template),
          id: '800',
          name: '货郎',
          title: '货郎',
          portraitId: localAsset('head', '800') ?? '800',
          gltfUrl: 'assets/models/HuoLang_01.glb',
          skills: [],
          items: [],
          bio: '',
        });
      }
      const startScene = pkg.scenes.find((s) => s.id === pkg.startSceneId) ?? pkg.scenes[0];
      if (startScene && !startScene.npcs.some((n) => n.id === 'npc_huolang')) {
        const [x, y, z] = huolang.position;
        const [sx, sy, sz] = huolang.scale;
        startScene.npcs.push({
          id: 'npc_huolang',
          characterId: '800',
          displayName: '货郎',
          position: { x, y, z },
          rotY: (huolang.rotationYDeg * Math.PI) / 180,
          scale: { x: sx, y: sy, z: sz },
          eventId: 'lua:wumingshangu:TalkHuoLang',
          interactRadius: 3,
          // Hidden until the valley script shows him (RefresHuoLang targets this node path).
          hiddenByDefault: true,
          targetNodePaths: ['Level/NPC/HuoLang'],
        });
      }
    }
  }
  if (Object.keys(modelProfiles).length > 0) pkg.modelProfiles = modelProfiles;

  // Battle presentation the Workshop author tuned per skill (Jyx2SkillDisplayAsset, resolved from
  // the bundle by --displays skill-displays.json): timing, sounds, VFX and the exact motion clips.
  const displaysArg = flag(args, '--displays');
  let displayCount = 0;
  if (displaysArg) {
    type Display = Partial<Pick<SkillDef, (typeof DISPLAY_FIELDS)[number]>> & {
      motion?: Record<string, number>;
    };
    const displays = JSON.parse(fs.readFileSync(path.resolve(displaysArg), 'utf-8')) as Record<string, Display>;
    // The bundle's own sounds were converted to assets/sound/<stem>.mp3 above.
    const localSound = (a: string | undefined) =>
      a?.replace(/^assets\/sfx\/([^/]+)\.\w+$/, 'assets/sound/$1.mp3');
    for (const sk of pkg.skills) {
      const d = displays[sk.id];
      if (!d) continue;
      for (const key of DISPLAY_FIELDS) {
        if (d[key] !== undefined) (sk as Record<string, unknown>)[key] = d[key];
      }
      sk.audio = localSound(sk.audio);
      sk.audio2 = localSound(sk.audio2);
      if (d.motion) {
        const { idle, attack, move, hurt, stun } = d.motion;
        sk.motion = { idle, attack, move, hurt, stun };
      }
      displayCount++;
    }
  }
  const ffmpeg = findFfmpeg();
  const localMusic = (id: string | undefined): string | undefined => {
    if (!id || !/^\d+$/.test(id)) return id;
    if (fs.existsSync(path.join(publicJyx2, 'roguelike-musics', `${id}.mp3`))) return id;
    if (fs.existsSync(path.join(publicJyx2, 'musics', `${id}.mp3`))) return id;
    const wav = path.join(mediaDir, 'musics', `${id}.wav`);
    const mp3 = path.join(mediaDir, 'musics', `${id}.mp3`);
    const from = fs.existsSync(mp3) ? mp3 : fs.existsSync(wav) ? wav : null;
    if (!from || (from === wav && !ffmpeg)) return id;
    const rel = `assets/musics/${id}.mp3`;
    if (!musicJobs.some((j) => j.to.endsWith(`${id}.mp3`))) {
      musicJobs.push({ from, to: path.join(outDir, rel) });
    }
    return rel;
  };
  for (const sc of pkg.scenes) {
    sc.bgmId = localMusic(sc.bgmId) ?? sc.bgmId;
    if ('outMusicId' in sc) sc.outMusicId = localMusic(sc.outMusicId as string | undefined);
  }
  for (const b of pkg.battles ?? []) b.bgmId = localMusic(b.bgmId) ?? b.bgmId;

  // Scripts hand-written for this MOD (first line `// @mod-owned`) survive a re-conversion: the
  // ported V1.x gameplay lives there, while everything generated is rebuilt from the bundle.
  const owned = readModOwnedScripts(path.join(outDir, 'scripts'));
  if (owned.size > 0) {
    pkg.scripts = { ...(pkg.scripts ?? {}), ...Object.fromEntries(owned) };
  }

  // Scenes the Workshop author rebuilt or added (exported by --scenes <dir>: <name>.glb +
  // .meta.json + splats + terrain-tiles/, URLs already MOD-relative). They ship in assets/scenes/;
  // the valley switches to the MOD's own copy, and battle scripts pass
  // `mapScene: 'assets/scenes/Jyx2Battle_<n>.glb'`.
  const scenesArg = flag(args, '--scenes');
  const sceneFiles: Array<{ from: string; to: string }> = [];
  if (scenesArg) {
    const scenesDir = path.resolve(scenesArg);
    const walk = (dir: string) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(full);
        else if (!ent.name.startsWith('_') && ent.name !== 'report.md') {
          sceneFiles.push({ from: full, to: path.join(outDir, 'assets', 'scenes', path.relative(scenesDir, full)) });
        }
      }
    };
    walk(scenesDir);
    for (const sc of pkg.scenes) {
      const stem = sc.sceneGltfUrl?.match(/\/([^/]+)\.glb$/)?.[1];
      if (stem && fs.existsSync(path.join(scenesDir, `${stem}.glb`))) {
        sc.sceneGltfUrl = `assets/scenes/${stem}.glb`;
        sc.sceneMetaUrl = `assets/scenes/${stem}.meta.json`;
        // The exporter bakes scene NPCs as static, untextured skinned meshes: show each one with
        // its character model (animated, real materials) and hide the baked node instead.
        for (const npc of sc.npcs) {
          const url = pkg.characters.find((c) => c.id === npc.characterId)?.gltfUrl;
          if (url && npc.targetNodePaths?.length && !npc.gltfUrl) {
            npc.gltfUrl = url;
            npc.embeddedInScene = false;
          }
        }
      }
    }
  }

  const report = validateMod(pkg as ModPackage);
  if (!report.valid) {
    const msg = report.errors
      .slice(0, 8)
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

  for (const c of copies) {
    fs.mkdirSync(path.dirname(c.to), { recursive: true });
    fs.copyFileSync(c.from, c.to);
  }
  // Every bundled voice line, ambience/music track and sound effect the MOD scripts play by
  // path (assets/voice/<id>.mp3, assets/musics/<id>.mp3, assets/sound/<name>.mp3). Music
  // tracks the built-in bank already holds are not duplicated.
  const audioDirs: Array<{ dir: string; skipBuiltinMusic: boolean }> = [
    { dir: 'voice', skipBuiltinMusic: false },
    { dir: 'musics', skipBuiltinMusic: true },
    { dir: 'sound', skipBuiltinMusic: false },
  ];
  for (const { dir, skipBuiltinMusic } of audioDirs) {
    const srcAudio = path.join(mediaDir, dir);
    if (!fs.existsSync(srcAudio)) continue;
    for (const file of fs.readdirSync(srcAudio)) {
      const ext = path.extname(file).toLowerCase();
      if (!['.wav', '.mp3', '.ogg'].includes(ext)) continue;
      const stem = path.basename(file, path.extname(file));
      if (
        skipBuiltinMusic &&
        (fs.existsSync(path.join(publicJyx2, 'musics', `${stem}.mp3`)) ||
          fs.existsSync(path.join(publicJyx2, 'roguelike-musics', `${stem}.mp3`)))
      ) {
        continue;
      }
      const to = path.join(outDir, 'assets', dir, `${stem}.mp3`);
      if (musicJobs.some((j) => path.resolve(j.to) === path.resolve(to))) continue;
      if (ext !== '.mp3' && !ffmpeg) continue;
      musicJobs.push({ from: path.join(srcAudio, file), to, speech: dir === 'voice' });
    }
  }
  for (const f of sceneFiles) {
    fs.mkdirSync(path.dirname(f.to), { recursive: true });
    fs.copyFileSync(f.from, f.to);
  }
  // Workshop-only particle prefabs (weather…), exported by --vfx <dir> (vfx-catalog.json +
  // textures/): shipped as the MOD's own catalog assets/vfx/vfx-catalog.json, textures alongside.
  const vfxArg = flag(args, '--vfx');
  let vfxCount = 0;
  if (vfxArg) {
    const vfxDir = path.resolve(vfxArg);
    const catalog = JSON.parse(fs.readFileSync(path.join(vfxDir, 'vfx-catalog.json'), 'utf-8')) as { prefabs?: unknown[] };
    const builtinTex = path.join(jyx3Root, 'public', 'assets', 'jyx2-3d', 'vfx', 'textures');
    const text = JSON.stringify(catalog, null, 2).replace(
      /"\/assets\/jyx2-3d\/vfx\/textures\/([^"/]+)"/g,
      (whole, file: string) => {
        if (fs.existsSync(path.join(builtinTex, file))) return whole;
        const from = path.join(vfxDir, 'textures', file);
        if (!fs.existsSync(from)) return whole;
        const to = path.join(outDir, 'assets', 'vfx', 'textures', file);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(from, to);
        return `"assets/vfx/textures/${file}"`;
      }
    );
    fs.mkdirSync(path.join(outDir, 'assets', 'vfx'), { recursive: true });
    fs.writeFileSync(path.join(outDir, 'assets', 'vfx', 'vfx-catalog.json'), text);
    vfxCount = catalog.prefabs?.length ?? 0;
  }
  for (const j of musicJobs) {
    fs.mkdirSync(path.dirname(j.to), { recursive: true });
    if (j.from.endsWith('.mp3')) fs.copyFileSync(j.from, j.to);
    else {
      // Narration is speech: mono 48 kbps keeps it clear at a fraction of the size.
      const quality = j.speech ? ['-ac', '1', '-b:a', '48k'] : ['-b:a', '160k'];
      execFileSync(ffmpeg!, ['-y', '-loglevel', 'error', '-i', j.from, ...quality, j.to]);
    }
  }

  console.log(`[Workshop Convert] ${pkg.meta.name} -> ${outDir}`);
  console.log(`  v1 tables: ${v1Tables.map((t) => `${t.id}(${t.fields.length} cols, ${t.rows.length} rows)`).join(', ')}`);
  console.log(
    `  characters=${pkg.characters.length} skills=${pkg.skills.length} items=${pkg.items.length} battles=${(pkg.battles ?? []).length} scenes=${pkg.scenes.length}`
  );
  console.log(
    `  project files=${written.writtenCount}, mod-owned scripts kept=${owned.size}, local images=${copies.length}, local audio=${musicJobs.length}, models=${modelCount}, model profiles=${Object.keys(modelProfiles).length}, skill displays=${displayCount}, vfx prefabs=${vfxCount}, scene files=${sceneFiles.length}${ffmpeg ? '' : ' (ffmpeg 不可用，.wav 曲目已跳过)'}`
  );
  if (report.warnings?.length) console.log(`  warnings=${report.warnings.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
