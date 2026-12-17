import fs from 'node:fs';
import path from 'node:path';
import { applyAiModPatch, extractJsonPayload } from '../src/core/mod/aiModPatch';
import {
  buildAiContextSnapshot,
  deserializeProjectFilesToMod,
  serializeModToProjectFiles,
} from '../src/core/mod/modProjectFormat';
import { validateMod } from '../src/core/mod/validateMod';
import type { ModPackage } from '../src/core/schema/modSchema';
import { createBlankMod } from '../src/data/blankMod';
import { readProjectFromDisk, writeProjectToDisk } from './localWorkspaceServer';

const [cmd, arg1, arg2] = process.argv.slice(2);

function loadModFromTarget(targetPath: string): ModPackage {
  const abs = path.resolve(process.cwd(), targetPath);
  if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
    const read = readProjectFromDisk(abs);
    const res = deserializeProjectFilesToMod(read.files);
    if (!res.ok) {
      throw new Error(res.error);
    }
    return res.mod;
  }
  const raw = JSON.parse(fs.readFileSync(abs, 'utf-8')) as unknown;
  const rep = validateMod(raw);
  if (!rep.valid) {
    throw new Error(rep.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
  }
  return raw as ModPackage;
}

switch (cmd) {
  case 'init': {
    const outDir = path.resolve(process.cwd(), arg1 || 'local-mods/my-wuxia-mod');
    const mod = createBlankMod();
    mod.meta.id = path.basename(outDir).toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'custom-mod';
    mod.meta.name = arg2 || '新建本地武侠 MOD';
    const files = serializeModToProjectFiles(mod);
    const res = writeProjectToDisk(outDir, files, true);
    console.log(`✓ Initialized AI-friendly MOD project at ${res.projectPath} (${res.writtenCount} files)`);
    break;
  }
  case 'unpack': {
    if (!arg1 || !arg2) {
      console.error('Usage: tsx scripts/mod-project.ts unpack <mod.jyx3mod.json> <outputDir>');
      process.exit(1);
    }
    const mod = loadModFromTarget(arg1);
    const outDir = path.resolve(process.cwd(), arg2);
    const files = serializeModToProjectFiles(mod);
    const res = writeProjectToDisk(outDir, files, true);
    console.log(`✓ Unpacked "${mod.meta.name}" into ${res.projectPath} (${res.writtenCount} files)`);
    break;
  }
  case 'pack': {
    if (!arg1 || !arg2) {
      console.error('Usage: tsx scripts/mod-project.ts pack <projectDir> <output.jyx3mod.json>');
      process.exit(1);
    }
    const mod = loadModFromTarget(arg1);
    const outFile = path.resolve(process.cwd(), arg2);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(mod, null, 2), 'utf-8');
    console.log(`✓ Packed "${mod.meta.name}" to ${outFile}`);
    break;
  }
  case 'context': {
    if (!arg1) {
      console.error('Usage: tsx scripts/mod-project.ts context <projectDir|mod.json>');
      process.exit(1);
    }
    const mod = loadModFromTarget(arg1);
    console.log(JSON.stringify(buildAiContextSnapshot(mod), null, 2));
    break;
  }
  case 'validate': {
    const target = arg1 || 'public/mods/sample.json';
    const mod = loadModFromTarget(target);
    const rep = validateMod(mod);
    console.log(`✓ Validated "${mod.meta.name}": ${rep.errors.length} errors, ${rep.warnings.length} warnings.`);
    if (!rep.valid) process.exit(1);
    break;
  }
  case 'apply-patch': {
    if (!arg1 || !arg2) {
      console.error('Usage: tsx scripts/mod-project.ts apply-patch <projectDir> <patch.json>');
      process.exit(1);
    }
    const absDir = path.resolve(process.cwd(), arg1);
    const mod = loadModFromTarget(absDir);
    const rawPatch = fs.readFileSync(path.resolve(process.cwd(), arg2), 'utf-8');
    const extracted = extractJsonPayload(rawPatch);
    if (!extracted.ok) {
      console.error(extracted.error);
      process.exit(1);
    }
    const applied = applyAiModPatch(mod, extracted.data);
    if (!applied.ok) {
      console.error(applied.error);
      process.exit(1);
    }
    const files = serializeModToProjectFiles(applied.mod);
    writeProjectToDisk(absDir, files, true);
    console.log(`✓ Applied ${applied.operationsApplied} operations:\n  - ${applied.summary.join('\n  - ')}`);
    break;
  }
  default:
    console.log(
      [
        'JYX3 AI-Friendly MOD Project CLI',
        'Commands:',
        '  init <dir> [name]',
        '  unpack <mod.json> <dir>',
        '  pack <dir> <out.jyx3mod.json>',
        '  context <dir|mod.json>',
        '  validate <dir|mod.json>',
        '  apply-patch <dir> <patch.json>',
      ].join('\n')
    );
    break;
}
