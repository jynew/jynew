import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { build } from 'vite';
import { readBuiltinProject } from '../builtinModProjects';

const mod = readBuiltinProject('autochess');
const outDir = path.resolve('release/auto-chess-server');
await build({
  configFile: false, publicDir: false, logLevel: 'warn',
  build: {
    target: 'node22', outDir, emptyOutDir: false, minify: false,
    lib: { entry: 'scripts/auto-chess/tactics.ts', formats: ['es'], fileName: () => 'tactics.mjs' },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
const { startSceneId, protagonistId, startingPartyIds, rules, skills, items, characters, buffs, scenes, meta } = mod;
fs.writeFileSync(path.join(outDir, 'rules.json'), JSON.stringify({
  startSceneId, protagonistId, startingPartyIds, rules, skills, items, characters, buffs, scenes, meta,
}));
for (const name of ['rooms.mjs', 'steam.mjs', 'ledger.mjs', 'steam-auth.py']) {
  fs.copyFileSync(path.join('scripts/auto-chess', name), path.join(outDir, name));
}
fs.copyFileSync('scripts/jianghu-auto-chess-server.mjs', path.join(outDir, 'server.mjs'));
const files = ['server.mjs', 'rules.json', 'rooms.mjs', 'steam.mjs', 'ledger.mjs', 'tactics.mjs', 'steam-auth.py'];
const sums = files.map(name => {
  const file = path.join(outDir, name);
  const bytes = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  fs.writeFileSync(file, bytes);
  return createHash('sha256').update(bytes).digest('hex') + '  ' + name + '\n';
}).join('');
fs.writeFileSync(path.join(outDir, 'SHA256SUMS.txt'), sums);
console.log('Server manifest SHA-256:', createHash('sha256').update(sums).digest('hex'));
console.log('Server staged at', outDir);
