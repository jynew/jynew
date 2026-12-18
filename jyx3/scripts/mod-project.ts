import fs from 'node:fs';
import path from 'node:path';
import { applyAiModPatch, extractJsonPayload } from '../src/core/mod/aiModPatch';
import {
  buildAiContextSnapshot,
  deserializeProjectFilesToMod,
  serializeModToProjectFiles,
} from '../src/core/mod/modProjectFormat';
import {
  collectModAssetPaths,
  encodeAssetDataUrl,
  formatByteSize,
  splitBundledAssets,
} from '../src/core/mod/modBundle';
import { validateMod } from '../src/core/mod/validateMod';
import type { ModPackage } from '../src/core/schema/modSchema';
import { createBlankMod } from '../src/data/blankMod';
import { readProjectFromDisk, writeProjectToDisk } from './localWorkspaceServer';

const cliArgs = process.argv.slice(2);
const flags = new Set(cliArgs.filter((a) => a.startsWith('--')));
const [cmd, arg1, arg2] = cliArgs.filter((a) => !a.startsWith('--'));

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  svg: 'image/svg+xml', glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4',
};

/** Embeds every referenced `assets/...` file of a project directory into `bundledAssets`. */
function bundleProjectAssets(mod: ModPackage, projectDir: string): ModPackage {
  const bundled: Record<string, string> = {};
  let total = 0;
  const missing: string[] = [];
  const queue = collectModAssetPaths(mod);
  const seen = new Set(queue);
  while (queue.length > 0) {
    const rel = queue.shift()!;
    const abs = path.join(projectDir, ...rel.split('/'));
    if (!fs.existsSync(abs)) {
      missing.push(rel);
      continue;
    }
    const bytes = fs.readFileSync(abs);
    total += bytes.length;
    const ext = rel.split('.').pop()?.toLowerCase() ?? '';
    bundled[rel] = encodeAssetDataUrl(new Uint8Array(bytes), MIME_BY_EXT[ext] ?? 'application/octet-stream');
    if (ext === 'gltf') {
      // .gltf keeps buffers / textures in sibling files: bundle them too.
      const doc = JSON.parse(bytes.toString('utf-8')) as { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
      const dir = rel.slice(0, rel.lastIndexOf('/') + 1);
      for (const ref of [...(doc.buffers ?? []), ...(doc.images ?? [])]) {
        if (!ref.uri || /^[a-z]+:/i.test(ref.uri)) continue;
        const dep = path.posix.normalize(dir + decodeURIComponent(ref.uri));
        if (dep.startsWith('assets/') && !seen.has(dep)) {
          seen.add(dep);
          queue.push(dep);
        }
      }
    }
  }
  for (const m of missing) console.warn(`  ! 引用的资源文件不存在，已跳过: ${m}`);
  console.log(`  · 已内嵌 ${Object.keys(bundled).length} 个资源文件 (${formatByteSize(total)})`);
  return Object.keys(bundled).length > 0 ? { ...mod, bundledAssets: bundled } : mod;
}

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
    const split = splitBundledAssets(loadModFromTarget(arg1));
    const mod = split.mod;
    const outDir = path.resolve(process.cwd(), arg2);
    const files = serializeModToProjectFiles(mod);
    const res = writeProjectToDisk(outDir, files, true);
    for (const file of split.files) {
      const abs = path.join(res.projectPath, ...file.path.split('/'));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, file.bytes);
    }
    for (const bad of split.rejected) console.warn(`  ! 跳过不安全的内嵌资源路径: ${bad}`);
    console.log(
      `✓ Unpacked "${mod.meta.name}" into ${res.projectPath} (${res.writtenCount} files, ${split.files.length} bundled assets)`
    );
    break;
  }
  case 'pack': {
    if (!arg1 || !arg2) {
      console.error('Usage: tsx scripts/mod-project.ts pack <projectDir> <output.jyx3mod.json> [--bundle-assets]');
      process.exit(1);
    }
    const srcAbs = path.resolve(process.cwd(), arg1);
    let mod = loadModFromTarget(arg1);
    if (flags.has('--bundle-assets')) {
      if (!fs.statSync(srcAbs).isDirectory()) {
        console.error('--bundle-assets needs a project directory (the single file has no assets/ folder).');
        process.exit(1);
      }
      mod = bundleProjectAssets(mod, srcAbs);
    }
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
        '  pack <dir> <out.jyx3mod.json> [--bundle-assets]   (--bundle-assets embeds assets/ files)',
        '  context <dir|mod.json>',
        '  validate <dir|mod.json>',
        '  apply-patch <dir> <patch.json>',
      ].join('\n')
    );
    break;
}
