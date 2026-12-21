import fs from 'node:fs';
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
console.log('Server staged at', outDir);
