import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildModCatalog, pruneDistForSelectedMods, writeModAssetManifests } from '../../../scripts/modBundleUtils';
import { prepareBuiltinProjects, readBuiltinProject } from '../../../scripts/builtinModProjects';
import { writeProjectToDisk, readProjectFromDisk } from '../../../scripts/localWorkspaceServer';
import { serializeModToProjectFiles, deserializeProjectFilesToMod } from '../mod/modProjectFormat';
import { assertReleaseMods, selectSteamMods, steamWebFiles } from '../../../scripts/releaseMods';
import { normalizeAndValidateMods } from '../../../scripts/deployGuard';
import { ALL_BUILTIN_MOD_KEYS, BUILTIN_MOD_DESCRIPTORS, type BuiltinModKey } from '../store/builtinModsMeta';

const dirs: string[] = [];
function temp() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jyx3-publish-'));
  dirs.push(root);
  return root;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function createDist(keys: BuiltinModKey[]) {
  const dir = temp();
  const put = (file: string, data = 'x') => {
    const full = path.join(dir, file);
    fs.mkdirSync(path.dirname(full), {recursive: true});
    fs.writeFileSync(full, data);
  };
  const chess = readBuiltinProject('autochess');
  for (const key of ALL_BUILTIN_MOD_KEYS) {
    const d = BUILTIN_MOD_DESCRIPTORS[key];
    put('mods/' + d.jsonFile, JSON.stringify({ ...chess, meta: { ...chess.meta, id: d.id } }));
  }
  for (const c of chess.characters) {
    put(c.gltfUrl!);
    put('assets/jyx2/head/' + c.portraitId + '.png');
  }
  put(BUILTIN_MOD_DESCRIPTORS.autochess.coverUrl!);
  put('assets/jyx2-3d/scenes/sample/1000_daditu.glb');
  const putMap = (glb: string, meta: string) => {
    const splat = meta.replace('.meta.json', '.splat0.png');
    put(glb);
    put(splat);
    put(meta, JSON.stringify({ terrainSplat: { splatUrls: [splat] } }));
  };
  for (const scene of chess.scenes) {
    putMap(scene.sceneGltfUrl!, scene.sceneMetaUrl!);
    for (const part of [...scene.props, ...scene.npcs]) if (part.gltfUrl) put(part.gltfUrl.split('#')[0]);
  }
  for (const battle of chess.battles) putMap(battle.battleSceneGltfUrl!, battle.battleSceneMetaUrl!);
  const catalog = buildModCatalog({publicDir: dir, selectedKeys: keys});
  put('mods/catalog.json', JSON.stringify(catalog));
  pruneDistForSelectedMods(dir, keys);
  writeModAssetManifests(dir, keys);
  return {dir, put};
}

describe('release targets', () => {
  it('selects all four web packages and only the three Steam packages by default', () => {
    expect(normalizeAndValidateMods('all')).toBe('sample,roguelike,jyx2,autochess');
    expect(selectSteamMods()).toEqual(['sample', 'roguelike', 'autochess']);
    expect(selectSteamMods('sample')).toEqual(['sample']);
    expect(selectSteamMods('jianghu-auto-chess')).toEqual(['autochess']);
    for (const arg of ['jyx2', 'jyx2-remake', 'sample,jyx2', 'all']) {
      expect(() => selectSteamMods(arg)).toThrow(/Steam/);
    }
    const ci = fs.readFileSync('../.github/workflows/deploy-jyx3-web.yml', 'utf8');
    expect(ci).toContain(`default: '${ALL_BUILTIN_MOD_KEYS.join(',')}'`);
    expect(ci).toContain(`sample|roguelike|jyx2|autochess)`);
  });

  it('recovers a missing or stale archive entry from the checked-in project only', () => {
    const root = temp();
    const dir = path.join(root, 'public');
    const target = path.join(dir, 'mods/autochess.json');
    const id = BUILTIN_MOD_DESCRIPTORS.autochess.id;
    fs.cpSync('builtin-mods/' + id, path.join(root, 'builtin-mods', id), { recursive: true });
    prepareBuiltinProjects(dir, ['sample']);
    expect(fs.existsSync(target)).toBe(false);
    prepareBuiltinProjects(dir, ['autochess']);
    const read = () => JSON.parse(fs.readFileSync(target, 'utf8'));
    expect(read().scripts['shared/multiplayerSession']).toContain('createMultiplayerSession');
    fs.writeFileSync(target, '{"stale":true}');
    prepareBuiltinProjects(dir, ['autochess']);
    expect(read().meta.id).toBe(id);
    fs.renameSync(path.join(root, 'builtin-mods'), path.join(root, 'local-mods'));
    expect(() => prepareBuiltinProjects(dir, ['autochess'])).toThrow();
  });

  it('keeps the five language packs and message parameters when cloning a builtin project', () => {
    const mod = readBuiltinProject('autochess');
    const zh = mod.locales!['zh-CN'];
    expect(zh['联机大厅']).toBe('联机大厅');
    expect(Object.keys(mod.locales!).sort()).toEqual(['en', 'ja', 'ko', 'zh-CN', 'zh-TW']);
    for (const [id, table] of Object.entries(mod.locales!)) {
      expect(Object.keys(table).sort()).toEqual(Object.keys(zh).sort());
      if (id !== 'zh-CN') expect(table['联机大厅']).not.toBe(zh['联机大厅']);
      for (const [label, message] of Object.entries(table)) {
        const tokens = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
        expect(tokens(message), id + ' ' + label).toEqual(tokens(label));
      }
    }
    const clone = path.join(temp(), 'clone');
    writeProjectToDisk(clone, serializeModToProjectFiles(mod));
    const result = deserializeProjectFilesToMod(readProjectFromDisk(clone).files);
    expect(result.ok && result.mod.locales).toEqual(mod.locales);
  });

  it('omits GitHub Pages helpers from Steam staging and rejects them in the final depot', () => {
    const keys = selectSteamMods();
    const { dir, put } = createDist(keys);
    const inventory = steamWebFiles(dir, keys);
    put('404.html', '<html>');
    put('.nojekyll', '');
    expect(steamWebFiles(dir, keys, { allowPagesFiles: true })).toEqual(inventory);
    expect(() => steamWebFiles(dir, keys)).toThrow(/Unlisted/);
  });

  it('checks the entire Steam file list and leaves workshop-only sources outside the depot', () => {
    const keys = selectSteamMods();
    const { dir, put } = createDist(keys);
    const list = (all = false) => steamWebFiles(dir, keys, { allowPrunedSources: all, verifyHashes: true }).files;
    const normal = list();
    put('assets/jyx2-3d/scenes/jyx2/other.glb');
    put('assets/jyx2/ui/jyx2-logo.png');
    expect(() => list()).toThrow(/Unlisted/);
    expect(list(true)).toEqual(normal);
    put('assets/leftover.txt');
    expect(() => list(true)).toThrow(/Unlisted/);
    fs.unlinkSync(path.join(dir, 'assets/leftover.txt'));
    put('assets/jyx2/head/50.png', 'y');
    expect(() => list(true)).toThrow(/50.png/);
  });

  it('keeps the shared arena for a chess-only release and rejects missing portraits and stale packages', () => {
    const {dir, put} = createDist(['autochess']);
    expect(() => assertReleaseMods(dir, ['autochess'])).not.toThrow();
    expect(fs.existsSync(path.join(dir, 'assets/jyx2-3d/scenes/sample/1000_daditu.glb'))).toBe(false);
    expect(() => assertReleaseMods(dir, ['autochess'], '/jynew/')).toThrow();
    for (const file of ['00_Battle.glb', '00_Battle.splat0.png', '02_wanzhushuyuan.glb', '19_wujifang.glb']) {
      const rel = 'assets/jyx2-3d/scenes/sample/' + file;
      fs.unlinkSync(path.join(dir, rel));
      expect(() => assertReleaseMods(dir, ['autochess'])).toThrow();
      put(rel);
    }
    fs.unlinkSync(path.join(dir, 'assets/jyx2/head/50.png'));
    expect(() => assertReleaseMods(dir, ['autochess'])).toThrow();
    put('assets/jyx2/head/50.png');
    put('mods/autochess.json', JSON.stringify({meta: {id: 'jianghu-auto-chess'}}));
    expect(() => assertReleaseMods(dir, ['autochess'])).toThrow(/Stale/);
  });

  it('prevents --skip-web reusing a web release, old Steam list or unlisted JYX2 files', () => {
    const keys = selectSteamMods();
    const { dir, put } = createDist(keys);
    expect(() => assertReleaseMods(dir, keys)).not.toThrow();
    for (const other of [['sample', 'roguelike'], [...ALL_BUILTIN_MOD_KEYS]] as BuiltinModKey[][]) {
      const stale = createDist(other).dir;
      expect(() => assertReleaseMods(stale, keys)).toThrow();
    }
    put('mods/jyx2.json', '{}');
    expect(() => assertReleaseMods(dir, keys)).toThrow(/Unexpected files/);
  });
});
