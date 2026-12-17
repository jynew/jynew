import fs from 'node:fs';
import path from 'node:path';
import type { ModPackage } from '../src/core/schema/modSchema';
import { applyRoguelikeTsScripts } from '../src/data/roguelikeTsScripts';
import { DEFAULT_MOD_TSCONFIG_JSON, JYX3_SDK_DTS } from '../src/sdk/generatedSdkDts';
import { transpileLuaEventToTs } from './luaToTsTranspiler';

/**
 * Migrates a legacy Lua-based MOD JSON file or multi-file local MOD directory
 * to JYX3's unified pure TypeScript MOD layout (scripts/*.ts + tsconfig.json + .jyx3/jyx3.d.ts).
 *
 * Usage:
 *   pnpm run migrate:lua-mod public/mods/sample.json
 *   pnpm run migrate:lua-mod local-mods/jyx2-sample-ducheng-local
 */

type LegacyModPackage = ModPackage & {
  luaScripts?: Record<string, string>;
  coreScripts?: string[];
};

export function migrateModPackageLuaToTs(rawMod: LegacyModPackage): ModPackage {
  if (rawMod.meta.id === 'xiastart-roguelike' || rawMod.meta.id.startsWith('xiastart-roguelike')) {
    return applyRoguelikeTsScripts(rawMod);
  }

  const nextScripts: Record<string, string> = { ...(rawMod.scripts ?? {}) };
  const luaScripts = rawMod.luaScripts ?? {};
  for (const [rawKey, luaSrc] of Object.entries(luaScripts)) {
    const cleanKey = rawKey.replace(/\\/g, '/').replace(/^scripts\//i, '').replace(/\.lua$/i, '');
    const targetKey = cleanKey.includes('/') ? cleanKey : `events/${cleanKey}`;
    if (typeof nextScripts[targetKey] !== 'string') {
      nextScripts[targetKey] = transpileLuaEventToTs(luaSrc, cleanKey).code;
    }
  }

  const migrated: LegacyModPackage = {
    ...rawMod,
    preset: rawMod.preset ?? 'classic-wuxia',
    scripts: nextScripts,
  };
  delete migrated.luaScripts;
  delete migrated.coreScripts;
  return migrated;
}

function migrateDirectoryMod(dirPath: string): void {
  const manifestPath = path.join(dirPath, 'mod.manifest.json');
  const scriptsDir = path.join(dirPath, 'scripts');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Not a valid split MOD directory (missing mod.manifest.json): ${dirPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    meta?: { id?: string };
    entryScript?: string;
    preset?: string;
    coreScripts?: string[];
  };

  const isRoguelike = Boolean(manifest.meta?.id?.startsWith('xiastart-roguelike'));
  let migratedCount = 0;

  if (isRoguelike) {
    // Replace legacy roguelike lua scripts with the flagship TS structure
    const tempMod = applyRoguelikeTsScripts({
      schemaVersion: '1.0.0',
      meta: { id: 'xiastart-roguelike', name: '', version: '1.0.0', author: '', description: '', tags: [] },
      startSceneId: '0',
      protagonistId: '0',
      startingPartyIds: [],
      startingSilver: 0,
      startingItems: [],
      characters: [{ id: '0', name: 'x' } as ModPackage['characters'][0]],
      skills: [{ id: '0', name: 'x' } as ModPackage['skills'][0]],
      items: [],
      scenes: [{ id: '0', name: 'x' } as ModPackage['scenes'][0]],
      battles: [],
      shops: [],
      events: [],
    });
    if (fs.existsSync(scriptsDir)) {
      for (const f of fs.readdirSync(scriptsDir)) {
        if (f.endsWith('.lua')) fs.rmSync(path.join(scriptsDir, f), { force: true });
      }
    }
    for (const [k, code] of Object.entries(tempMod.scripts ?? {})) {
      const full = path.join(scriptsDir, `${k}.ts`);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, code, 'utf8');
      migratedCount++;
    }
    manifest.entryScript = 'index';
  } else if (fs.existsSync(scriptsDir)) {
    const walkLua = (dir: string, relPrefix: string) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          walkLua(full, relPrefix ? `${relPrefix}/${ent.name}` : ent.name);
        } else if (ent.isFile() && ent.name.endsWith('.lua')) {
          const stem = ent.name.slice(0, -4);
          const relKey = relPrefix ? `${relPrefix}/${stem}` : stem;
          const targetKey = relKey.includes('/') ? relKey : `events/${relKey}`;
          const luaSrc = fs.readFileSync(full, 'utf8');
          const tsCode = transpileLuaEventToTs(luaSrc, relKey).code;
          const outFile = path.join(scriptsDir, `${targetKey}.ts`);
          fs.mkdirSync(path.dirname(outFile), { recursive: true });
          fs.writeFileSync(outFile, tsCode, 'utf8');
          fs.rmSync(full, { force: true });
          migratedCount++;
        }
      }
    };
    walkLua(scriptsDir, '');
  }

  delete manifest.coreScripts;
  if (!manifest.preset) manifest.preset = 'classic-wuxia';
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  // Sync `.jyx3/jyx3.d.ts` and `tsconfig.json`
  const jyx3MetaDir = path.join(dirPath, '.jyx3');
  fs.mkdirSync(jyx3MetaDir, { recursive: true });
  fs.writeFileSync(path.join(jyx3MetaDir, 'jyx3.d.ts'), JYX3_SDK_DTS, 'utf8');
  fs.writeFileSync(path.join(dirPath, 'tsconfig.json'), DEFAULT_MOD_TSCONFIG_JSON, 'utf8');

  console.log(`Migrated directory MOD ${dirPath}: ${migratedCount} script(s) converted to TypeScript.`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Usage: pnpm run migrate:lua-mod <mod.json | mod-dir> [...]');
    process.exit(1);
  }
  for (const arg of args) {
    const abs = path.resolve(process.cwd(), arg);
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      migrateDirectoryMod(abs);
    } else {
      const raw = JSON.parse(fs.readFileSync(abs, 'utf8')) as ModPackage;
      const migrated = migrateModPackageLuaToTs(raw);
      fs.writeFileSync(abs, JSON.stringify(migrated), 'utf8');
      console.log(
        `Migrated JSON MOD ${abs}: ${Object.keys(migrated.scripts ?? {}).length} TS script(s).`
      );
    }
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename ?? '');
if (isDirectRun) {
  main();
}
