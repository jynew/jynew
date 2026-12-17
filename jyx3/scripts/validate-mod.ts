import fs from 'node:fs';
import path from 'node:path';
import { validateModLuaWorkspace } from '../src/core/extensions/luaValidator';
import { deserializeProjectFilesToMod } from '../src/core/mod/modProjectFormat';
import { validateMod } from '../src/core/mod/validateMod';
import type { ModPackage } from '../src/core/schema/modSchema';
import { readProjectFromDisk } from './localWorkspaceServer';

async function main() {
  const targetArg = process.argv[2] ?? 'public/mods/sample.json';
  const abs = path.resolve(process.cwd(), targetArg);

  let rawMod: unknown;
  if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
    const diskProj = readProjectFromDisk(abs);
    const res = deserializeProjectFilesToMod(diskProj.files);
    if (!res.ok) {
      console.error(`[JYX3 MOD Validator] Failed to assemble project at ${abs}: ${res.error}`);
      process.exit(1);
    }
    rawMod = res.mod;
  } else {
    rawMod = JSON.parse(fs.readFileSync(abs, 'utf-8'));
  }

  const report = validateMod(rawMod);
  let luaSyntaxErrorCount = 0;

  if (report.valid) {
    const mod = rawMod as ModPackage;
    const luaReport = await validateModLuaWorkspace(mod, { dryRunCore: true });
    for (const d of luaReport.diagnostics) {
      if (d.source === 'lua-syntax' || d.source === 'jyx3-runtime') {
        const entry = {
          level: d.severity === 'error' ? ('error' as const) : ('warning' as const),
          path: `luaScripts.${d.scriptKey}:${d.line}`,
          message: `[${d.code}] ${d.message}`,
        };
        if (d.severity === 'error') {
          report.errors.push(entry);
          luaSyntaxErrorCount++;
        } else if (d.severity === 'warning') {
          report.warnings.push(entry);
        }
      }
    }
    if (luaReport.bootScriptKeys.length > 0) {
      console.log(
        `[JYX3 Core Extensions] Booted ${luaReport.bootScriptKeys.length} core script(s): ` +
          `${luaReport.hooks.length} hook(s), ${luaReport.customApis.length} custom API(s), ` +
          `${luaReport.consoleCommands.length} console command(s)`
      );
    }
  }

  const valid = report.valid && luaSyntaxErrorCount === 0;
  console.log(`[JYX3 MOD Validator] Target: ${abs}`);
  console.log(`Errors: ${report.errors.length}, Warnings: ${report.warnings.length}`);

  for (const w of report.warnings) {
    console.warn(`  [WARN] (${w.path}) ${w.message}`);
  }
  for (const e of report.errors) {
    console.error(`  [ERR]  (${e.path}) ${e.message}`);
  }

  if (!valid) {
    process.exit(1);
  }
  console.log('✓ MOD validation passed.');
}

void main();
