// Verify a staged Windows build before submitting it to Steam. No client or network required.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { selectSteamMods, steamWebFiles } from '../releaseMods';

const root = path.resolve(process.argv[2] || 'release/JYX3-Local-Steam');
const web = path.join(root, 'www');
const keys = selectSteamMods();
const { assets, buildId } = steamWebFiles(web, keys, { verifyHashes: true });
assert.ok(!fs.existsSync(path.join(root, 'steam_appid.txt')), 'Never upload a testing AppID file');
assert.ok(fs.readFileSync(path.join(root, 'wuxia_launch.exe')).includes('steam_lobby_request'));
assert.ok(fs.readFileSync(path.join(root, 'steam_api64.dll')).includes('SteamAPI_ISteamUser_GetAuthSessionTicket'));
console.log(JSON.stringify({ builtins: keys, files: assets, buildId }));
