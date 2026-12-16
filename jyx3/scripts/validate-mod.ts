import fs from 'node:fs';
import path from 'node:path';
import { deserializeProjectFilesToMod } from '../src/core/mod/modProjectFormat';
import { validateMod } from '../src/core/mod/validateMod';
import { readProjectFromDisk } from './localWorkspaceServer';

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
console.log(`[JYX3 MOD Validator] Target: ${abs}`);
console.log(`Errors: ${report.errors.length}, Warnings: ${report.warnings.length}`);

for (const w of report.warnings) {
  console.warn(`  [WARN] (${w.path}) ${w.message}`);
}
for (const e of report.errors) {
  console.error(`  [ERR]  (${e.path}) ${e.message}`);
}

if (!report.valid) {
  process.exit(1);
}
console.log('✓ MOD validation passed.');
