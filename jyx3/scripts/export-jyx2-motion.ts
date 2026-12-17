import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { timelineBindings } from './jyx2TimelineBindings';

// Open only the isolated sampler project with Unity. The archive is a source of
// data files, never a Unity project to import, upgrade or generate files in.
const root = process.cwd();
const source = path.resolve(root, '../jyx2/Assets');
const project = path.resolve(root, '.cache/battle-poses');
const models = path.join(root, 'public/assets/jyx2-3d/models');
const unity = process.env.UNITY_EXE ?? 'C:/Program Files/Unity/Hub/Editor/2022.3.62f3c1/Editor/Unity.exe';
const text = (file: string) => fs.readFileSync(file, 'utf8');
const guidOf = (src: string, field: string) =>
  new RegExp('^\\s*' + field + ':\\s*\\{[^}]*guid:\\s*([0-9a-f]{32})', 'mi').exec(src)?.[1];
const paths = new Map<string, string>();
const prefabs = new Map<string, string>();

function collect(dir: string) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) collect(file);
    else if (/\.(anim|fbx|avatar|prefab|controller|playable)\.meta$/i.test(e.name)) {
      const match = /^guid:\s*([0-9a-f]{32})/im.exec(text(file));
      if (!match) continue;
      const asset = file.slice(0, -5);
      paths.set(match[1], asset);
      if (/\.prefab$/i.test(asset) && !asset.includes('StoryNpc') && /[\\/](ModelCharacters|SAMPLE[\\/]Prefabs)[\\/]/i.test(asset)) {
        prefabs.set(path.basename(asset, '.prefab').toLowerCase().replaceAll(' ', '_'), asset);
      }
    }
  }
}

function stage(asset: string) {
  const rel = 'Assets/Input/' + path.relative(source, asset).replaceAll('\\', '/');
  const dst = path.join(project, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  for (const suffix of ['', '.meta']) {
    if (!fs.existsSync(dst + suffix) || fs.statSync(asset + suffix).mtimeMs > fs.statSync(dst + suffix).mtimeMs)
      fs.copyFileSync(asset + suffix, dst + suffix);
  }
  return rel;
}

function prepare() {
  for (const folder of ['3D', 'BuildSource', 'Mods', 'Prefabs']) collect(path.join(source, folder));
  // A single FBX can contain many subclips. Local file IDs can be signed Int64,
  // so they must never pass through a JS number.
  const clips: { id: number; path: string; fileId: string; fps: number }[] = [];
  function clip(src: string, field: string, fps = 24): number {
    const ref = new RegExp('^\\s*' + field + ':\\s*\\{fileID: ([-\\d]+), guid: ([0-9a-f]{32})', 'mi').exec(src);
    if (!ref) return -1;
    const [, fileId, guid] = ref;
    const file = paths.get(guid);
    if (!file) {
      // Deleted sub-assets deserialize to null in Unity. Use its global defaults.
      console.warn('Unresolved reference', guid, field);
      return -1;
    }
    const rel = stage(file);
    const existing = clips.find(c => c.path === rel && c.fileId === fileId);
    if (existing) {
      existing.fps = Math.max(existing.fps, fps);
      return existing.id;
    }
    const id = clips.length;
    clips.push({ id, path: rel, fileId, fps });
    return id;
  }
  const globals = text(path.join(source, 'Resources/GlobalAssetConfig.asset'));
  const player = text(path.join(source, 'Prefabs/Player.prefab'));
  function group(field: string) {
    return globals.split(field + ':')[1].split(/\r?\n/).slice(1, 3)
      .map(s => clip(s.replace('  - ', 'clip: '), 'clip'));
  }
  const defaults = {
    idle: clip(player, '_Idle', 16), walk: clip(player, '_Move'),
    battle_idle: clip(globals, 'defaultIdleClip', 16), move: clip(globals, 'defaultMoveClip'),
    hurt: clip(globals, 'defaultBeHitClip'), stun: clip(globals, 'defaultStunClip', 16),
    anqi: clip(globals, 'anqiClip'), use_item: clip(globals, 'useItemClip'),
    die: group('defaultDieClips'), worldIdle: group('bigMapIdleClips'),
  };
  const skills: Record<string, Record<string, unknown>> = {};
  for (const [mod, id] of Object.entries({
    JYX2: 'jyx2-remake', SAMPLE: 'jyx2-sample-ducheng', xiastart_roguelike: 'xiastart-roguelike',
  })) {
    const dir = path.join(source, 'Mods', mod);
    const cfg = text(path.join(dir, 'Configs/Lua/SkillConfig.lua'));
    const table = skills[id] = {} as Record<string, unknown>;
    for (const row of cfg.split(/\r?\n/)) {
      const skill = /^\s*\{(\d+),\[\[(.*?)\]\]/.exec(row);
      if (!skill) continue;
      const display = /,\[\[([^\]]+)\]\]\},?\s*$/.exec(row)?.[1] || skill[2];
      const file = path.join(dir, 'Skills', display + '.asset');
      if (!fs.existsSync(file)) {
        console.warn('Missing display:', mod, display);
        continue;
      }
      const raw = text(file);
      table[skill[1]] = {
        name: skill[2], idle: clip(raw, 'idleClip', 16), attack: clip(raw, 'attackClip', 30),
        move: clip(raw, 'moveClip'), hurt: clip(raw, 'behitClip'), stun: clip(raw, 'stunClip', 16),
      };
    }
  }

  const controllers: Record<string, number> = {};
  const timelines: { path: string; key: string; guid: string }[] = [];
  for (const [guid, file] of paths) {
    if (file.endsWith('.controller') && file.includes('AnimationControllers')) {
      const raw = text(file);
      const state = /m_DefaultState: \{fileID: ([-\d]+)/.exec(raw)?.[1];
      if (!state) continue;
      const block = raw.split('--- !u!1102 &' + state).at(1)?.split('---')[0];
      if (!block) continue;
      const id = clip(block, 'm_Motion', 20);
      if (id >= 0) controllers[path.basename(file, '.controller').toLowerCase()] = id;
    }
    if (file.endsWith('.playable') && path.basename(file).startsWith('[Timeline]')) {
      const rel = stage(file);
      const raw = text(file);
      // The archived 金蛇山洞 Timeline references the old 拔剑 subclip ID.
      // The FBX importer now exposes the same take as pullSword. Repair the
      // isolated copy exclusively, retaining every authored blend and offset.
      const resolved = raw.replaceAll('fileID: -627340545102013050, guid: 8fb8ce4e25d0bd94eaa8d8d8e71e5ce7',
        'fileID: 4391837982492944569, guid: 8fb8ce4e25d0bd94eaa8d8d8e71e5ce7');
      if (resolved !== raw) fs.writeFileSync(path.join(project, rel), resolved);
      timelines.push({ path: rel, key: path.basename(file, '.playable'), guid });
      for (const match of raw.matchAll(/m_(?:Infinite)?Clip: \{fileID: [-\d]+, guid: (\w+)/g)) {
        const asset = paths.get(match[1]);
        if (asset && /\.(anim|fbx)$/i.test(asset)) stage(asset);
      }
    }
  }
  console.log('Skill displays:', Object.values(skills).map(map => Object.keys(map).length),
    'controllers:', Object.keys(controllers).length, 'timelines:', timelines.length);

  controllers['跪拜controller'] ??= controllers.kneelcontroller;
  const rawBindings = timelineBindings(source, paths, timelines);
  const avatars: { model: string; path: string }[] = [];
  for (const file of fs.readdirSync(models).filter(f => f.endsWith('.glb')).sort()) {
    const model = path.basename(file, '.glb');
    const prefab = prefabs.get(model.toLowerCase());
    if (!prefab) {
      console.warn('No prefab:', model);
      continue;
    }
    const raw = text(prefab);
    const avatar = paths.get(guidOf(raw, 'm_Avatar') ?? guidOf(raw, 'm_SourcePrefab') ?? '');
    if (!avatar) {
      console.warn('No avatar:', model);
      continue;
    }
    stage(avatar);
    avatars.push({ model, path: stage(prefab) });
  }
  const extras: { model: string; path: string }[] = [
    { model: 'Doll_1', path: stage(path.join(source, '3DScene/Model/Common/Moedl_05/Mesh/Doll_1.FBX')) },
    { model: 'Eagle', path: stage(path.join(source, '3D/juese2/敌人/大雕/Eagle_01.fbx')) },
  ];
  for (const model of ['Mochuanlin', 'Sulan', 'Xiaoyaozi']) {
    const prefab = prefabs.get(model.toLowerCase())!;
    stage(paths.get(guidOf(text(prefab), 'm_Avatar')!)!);
    extras.push({ model, path: stage(prefab) });
  }
  const bindings = rawBindings.flatMap((binding, i) => {
    if (binding.actor === 'Text') return [];
    let model = binding.actor;
    if (model === 'PreviewRole') model = 'Zhujue';
    if (model === 'dynamic') {
      model = binding.name.includes('软体娃娃') ? 'Doll_1'
        : binding.name.includes('令狐冲') ? 'Linghuchong' : 'Zhujue';
    }
    const asset = [...avatars, ...extras].find(a => a.model.toLowerCase() === model.toLowerCase());
    if (!asset && !model.startsWith('effect_')) throw Error('No model for ' + model);
    const { actor, ...data } = binding;
    return [{ ...data, id: 1000 + i, model: asset?.model ?? model, path: asset?.path, dynamic: actor === 'dynamic' }];
  });
  fs.mkdirSync(path.join(project, 'Assets/Editor'), { recursive: true });
  fs.mkdirSync(path.join(project, 'ProjectSettings'), { recursive: true });
  fs.mkdirSync(path.join(project, 'Packages'), { recursive: true });
  fs.mkdirSync(path.join(project, 'Raw'), { recursive: true });
  fs.writeFileSync(path.join(project, 'input.json'), JSON.stringify({ clips, avatars, extras, defaults, skills, controllers, timelines, bindings }, null, 2));
  fs.writeFileSync(path.join(project, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 2022.3.62f3c1\n');
  const timeline = path.join(project, 'Packages/com.unity.timeline');
  const installed = path.join(source, '../Library/PackageCache/com.unity.timeline@1.7.7');
  if (!fs.existsSync(timeline) && fs.existsSync(installed))
    fs.cpSync(installed, timeline, { recursive: true });
  fs.writeFileSync(path.join(project, 'Packages/manifest.json'), JSON.stringify({ dependencies: {
    'com.unity.timeline': '1.7.7', 'com.unity.modules.animation': '1.0.0', 'com.unity.modules.director': '1.0.0',
  } }));
  console.log(`Prepared ${avatars.length} avatars and ${clips.length} distinct clips`);
}

function sample() {
  const log = path.join(project, 'sample.log');
  fs.copyFileSync(path.join(root, 'tools/unity-exporter/Jyx3MotionSampler.cs'),
    path.join(project, 'Assets/Editor/Jyx3MotionSampler.cs'));
  const res = spawnSync(unity, ['-batchmode', '-disableAudio', '-nographics', '-quit', '-projectPath', project,
    '-executeMethod', process.argv.includes('--timelines-only')
      ? 'Jyx3MotionSampler.ExportTimelines' : 'Jyx3MotionSampler.Export', '-logFile', log],
    { cwd: root, stdio: 'inherit', windowsHide: true });
  if (res.error) throw res.error;
  if (res.status !== 0) throw Error('Unity sampling failed. See ' + log);
}

if (!process.argv.includes('--pack-only')) {
  prepare();
  if (!process.argv.includes('--stage-only')) sample();
}
if (!process.argv.includes('--stage-only')) {
  const packed = spawnSync(process.env.PYTHON ?? 'python', ['scripts/pack-jyx2-motion.py',
    project, 'public/assets/jyx2-3d/motion.bin'], { cwd: root, stdio: 'inherit', windowsHide: true });
  if (packed.error) throw packed.error;
  if (packed.status !== 0) throw Error('Motion packing failed.');
}
