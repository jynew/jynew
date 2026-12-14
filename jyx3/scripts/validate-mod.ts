import fs from 'node:fs';
import path from 'node:path';
import { validateMod } from '../src/core/mod/validateMod';
import { SAMPLE_MOD } from '../src/data/sampleMod';

const targetArg = process.argv[2];
let rawMod: unknown = SAMPLE_MOD;
let label = 'Built-in SAMPLE_MOD';

if (targetArg) {
  const abs = path.resolve(process.cwd(), targetArg);
  rawMod = JSON.parse(fs.readFileSync(abs, 'utf-8'));
  label = abs;
}

const report = validateMod(rawMod);
console.log(`[JYX3 MOD Validator] Target: ${label}`);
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
