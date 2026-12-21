import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_MOD_DESCRIPTORS, STEAM_BUILD_MOD_KEYS, parseSelectedModKeys, type BuiltinModKey,
} from '../src/core/store/builtinModsMeta';
import type { ModSourceCatalog } from '../src/core/store/modSourceSchema';
import type { ModAssetManifestFile } from './modBundleUtils';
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
    if (key === 'autochess') {
      const mod = readBuiltinProject(key);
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
