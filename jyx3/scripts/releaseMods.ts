import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  BUILTIN_MOD_DESCRIPTORS, STEAM_BUILD_MOD_KEYS, parseSelectedModKeys, type BuiltinModKey,
} from '../src/core/store/builtinModsMeta';
import type { ModSourceCatalog } from '../src/core/store/modSourceSchema';
import { isPrunedPath, pruneRulesFor, type ModAssetManifestFile } from './modBundleUtils';
import { readBuiltinProject } from './builtinModProjects';

export function selectSteamMods(raw?: string): BuiltinModKey[] {
  const keys = parseSelectedModKeys(raw, STEAM_BUILD_MOD_KEYS);
  if (keys.some((key) => !STEAM_BUILD_MOD_KEYS.includes(key))) {
    throw new Error(`Steam 包不得包含金庸群侠传复刻版 (jyx2)，可选 MOD 为 ${STEAM_BUILD_MOD_KEYS.join(',')}`);
  }
  return keys;
}

/** Check what will actually ship, including when reusing a dist from a different target. */
export function assertReleaseMods(dist: string, keys: readonly BuiltinModKey[], base = '/'): void {
  const dir = path.join(dist, 'mods');
  const read = (file: string) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const catalog = read('catalog.json') as ModSourceCatalog;
  const expected = ['catalog.json', 'core.assets.json'];
  assert.equal(catalog.mods.length, keys.length, 'Unexpected built-in MOD count');
  for (const [i, key] of keys.entries()) {
    const desc = BUILTIN_MOD_DESCRIPTORS[key];
    const entry = catalog.mods[i];
    assert.ok(desc.jsonFile);
    expected.push(desc.jsonFile, `${key}.assets.json`);
    assert.equal(entry.id, desc.id);
    assert.equal(entry.slug, key);
    assert.equal(entry.packageUrl, `${base}mods/${desc.jsonFile}`);
    const packaged = read(desc.jsonFile);
    assert.equal(packaged.meta.id, entry.id);
    if (key === 'sample' && Array.isArray(packaged.scenes)) {
      const startScene = packaged.scenes.find((s: { id?: string }) => s.id === '0');
      if (startScene) {
        const openingTrig = (startScene.triggers ?? []).find(
          (t: { id?: string; eventIndex?: number }) => t.id === 'trig_0_0_0' || t.eventIndex === 0
        );
        const corpse = (startScene.npcs ?? []).find((n: { id?: string }) => n.id === 'npc_0_1_0');
        const shadowedBed = (startScene.npcs ?? []).find((n: { id?: string }) => n.id === 'npc_0_3_1');
        assert.ok(openingTrig?.eventId, 'Sample scene 0 opening trigger must keep its opening event');
        assert.ok(corpse, 'Sample scene 0 corpse npc_0_1_0 must exist');
        assert.equal(
          shadowedBed?.eventId,
          undefined,
          'Sample scene 0 npc_0_3_1 must not shadow npc_0_1_0 with an initial eventId'
        );
      }
    }
    if (key === 'autochess') {
      const mod = readBuiltinProject(key, fileURLToPath(new URL('../', import.meta.url)));
      assert.ok(JSON.stringify(packaged) === JSON.stringify(mod), 'Stale built-in autochess package');
      assert.equal(entry.coverUrl, base + desc.coverUrl!.slice(1));
      const manifest = read(`${key}.assets.json`) as ModAssetManifestFile;
      const files = new Set(manifest.files.map(([file]) => file));
      const requireAsset = (url?: string) => {
        const rel = url?.split(/[?#]/, 1)[0].replace(/^\//, '');
        assert.ok(rel && files.has(rel) && fs.statSync(path.join(dist, rel)).isFile(), `Missing asset: ${url}`);
        return path.join(dist, rel);
      };
      const requireMap = (glb?: string, meta?: string) => {
        requireAsset(glb);
        const data = JSON.parse(fs.readFileSync(requireAsset(meta), 'utf8'));
        for (const url of data.terrainSplat?.splatUrls ?? []) requireAsset(url);
        for (const layer of data.terrainSplat?.layers ?? []) requireAsset(layer.url);
      };
      requireAsset(entry.packageUrl.slice(base.length));
      requireAsset(desc.coverUrl);
      for (const character of mod.characters) {
        requireAsset(character.gltfUrl);
        requireAsset(`assets/jyx2/head/${character.portraitId}.png`);
      }
      for (const scene of mod.scenes) {
        requireMap(scene.sceneGltfUrl, scene.sceneMetaUrl);
        for (const part of [...scene.props, ...scene.npcs]) if (part.gltfUrl) requireAsset(part.gltfUrl);
      }
      for (const battle of mod.battles) {
        if (battle.battleSceneGltfUrl || battle.battleSceneMetaUrl) {
          requireMap(battle.battleSceneGltfUrl, battle.battleSceneMetaUrl);
        }
      }
    }
  }
  assert.deepEqual(fs.readdirSync(dir).sort(), expected.sort(), 'Unexpected files in dist/mods');
}

// A workshop build may keep other MODs' source assets in dist. The Steam depot
// always receives exactly the union of the selected manifests and never those extras.
export function steamWebFiles(
  root: string, keys: readonly BuiltinModKey[], opts: { allowPrunedSources?: boolean; allowPagesFiles?: boolean; verifyHashes?: boolean } = {}
) {
  assert.ok(keys.every(k => STEAM_BUILD_MOD_KEYS.includes(k)), 'Unexpected Steam MOD');
  assertReleaseMods(root, keys);
  const manifests = ['core', ...keys].map(key => `mods/${key}.assets.json`);
  const seen = new Map<string, [number, string]>();
  const builds = new Set<string>();
  const excluded = pruneRulesFor(keys);
  for (const file of manifests) {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')) as ModAssetManifestFile;
    assert.equal(file, `mods/${manifest.key}.assets.json`);
    assert.ok(manifest.buildId);
    builds.add(manifest.buildId);
    let total = 0;
    const rules = pruneRulesFor(manifest.key === 'core' ? [] : [manifest.key as BuiltinModKey]);
    for (const [rel, bytes, digest] of manifest.files) {
      assert.ok(!isPrunedPath(rel, rules) && !isPrunedPath(rel, excluded), `Excluded Steam asset: ${rel}`);
      assert.ok(!rel.includes('\\') && !rel.split('/').some(x => !x || x === '..' || x === '.'), rel);
      const prior = seen.get(rel);
      if (prior) assert.deepEqual(prior, [bytes, digest], rel);
      else seen.set(rel, [bytes, digest]);
      total += bytes;
    }
    assert.equal(total, manifest.totalBytes);
  }
  assert.equal(builds.size, 1, 'Mixed build IDs');
  const found = new Set<string>();
  const visit = (dir: string, parent = '') => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = parent + item.name;
      const disk = path.join(dir, item.name);
      if (item.isDirectory()) { visit(disk, rel + '/'); continue; }
      assert.ok(item.isFile(), `Unexpected link in Steam package: ${rel}`);
      if (manifests.includes(rel)) continue;
      if (opts.allowPrunedSources && isPrunedPath(rel, excluded)) continue;
      if (opts.allowPagesFiles && (rel === '404.html' || rel === '.nojekyll')) continue;
      const info = seen.get(rel);
      assert.ok(info, `Unlisted Steam asset: ${rel}`);
      assert.equal(fs.statSync(disk).size, info[0], rel);
      if (opts.verifyHashes) {
        assert.equal(createHash('sha1').update(fs.readFileSync(disk)).digest('hex').slice(0, 16), info[1], rel);
      }
      found.add(rel);
    }
  };
  visit(root);
  assert.equal(found.size, seen.size, 'Missing assets in Steam package');
  return { files: [...found, ...manifests], assets: seen.size, buildId: [...builds][0] };
}
