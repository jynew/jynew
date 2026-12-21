// Verify a staged Windows build before submitting it to Steam. No client or network required.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertReleaseMods, selectSteamMods } from '../releaseMods';
import type { ModAssetManifestFile } from '../modBundleUtils';

const root = path.resolve(process.argv[2] || 'release/JYX3-Local-Steam');
const web = path.join(root, 'www');
const keys = selectSteamMods();
assertReleaseMods(web, keys);
assert.ok(!fs.existsSync(path.join(root, 'steam_appid.txt')), 'Never upload a testing AppID file');
assert.ok(fs.readFileSync(path.join(root, 'wuxia_launch.exe')).includes('steam_lobby_request'));
assert.ok(fs.readFileSync(path.join(root, 'steam_api64.dll')).includes('SteamAPI_ISteamUser_GetAuthSessionTicket'));
const seen = new Map<string, [number, string]>();
const versions = new Set<string>();
for (const key of ['core', ...keys]) {
  const file = path.join(web, 'mods', key + '.assets.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as ModAssetManifestFile;
  assert.equal(manifest.key, key);
  versions.add(manifest.buildId);
  let total = 0;
  for (const [rel, bytes, digest] of manifest.files) {
    total += bytes;
    if (!seen.has(rel)) {
      const asset = path.resolve(web, rel);
      assert.ok(asset.startsWith(web + path.sep));
      const data = fs.readFileSync(asset);
      seen.set(rel, [data.length, createHash('sha1').update(data).digest('hex').slice(0, 16)]);
    }
    assert.deepEqual(seen.get(rel), [bytes, digest], rel);
  }
  assert.equal(total, manifest.totalBytes);
}
assert.equal(versions.size, 1);
console.log(JSON.stringify({ builtins: keys, files: seen.size, buildId: [...versions][0] }));
