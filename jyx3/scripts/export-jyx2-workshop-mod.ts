import fs from 'node:fs';
import path from 'node:path';
import { serializeModToProjectFiles } from '../src/core/mod/modProjectFormat';
import { validateMod } from '../src/core/mod/validateMod';
import type { ModPackage } from '../src/core/schema/modSchema';
import { writeProjectToDisk } from './localWorkspaceServer';

function parseCliFlag(args: string[], prefix: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === prefix && i + 1 < args.length) return args[i + 1];
    if (arg.startsWith(`${prefix}=`)) return arg.slice(prefix.length + 1);
  }
  return undefined;
}

function stripLeadingSlashIfMatches(raw: string | undefined, prefix: string): string | undefined {
  if (!raw) return raw;
  const trimmed = raw.trim();
  return trimmed.startsWith(prefix) ? trimmed.slice(1) : trimmed;
}

function measureDir(rootDir: string): { files: number; totalBytes: number } {
  let files = 0;
  let totalBytes = 0;
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) {
        files++;
        totalBytes += fs.statSync(full).size;
      }
    }
  };
  if (fs.existsSync(rootDir)) walk(rootDir);
  return { files, totalBytes };
}

function rewriteJyx2ModForWorkshop(source: ModPackage, versionOverride?: string): ModPackage {
  const cloned = structuredClone(source);
  if (versionOverride) {
    cloned.meta.version = versionOverride;
  }
  if (cloned.jyx2Meta) {
    cloned.jyx2Meta.titleBgUrl = stripLeadingSlashIfMatches(
      cloned.jyx2Meta.titleBgUrl,
      '/assets/jyx2/ui/jyx2-'
    );
    cloned.jyx2Meta.titleLogoUrl = stripLeadingSlashIfMatches(
      cloned.jyx2Meta.titleLogoUrl,
      '/assets/jyx2/ui/jyx2-'
    );
  }

  for (const scene of cloned.scenes) {
    scene.sceneGltfUrl = stripLeadingSlashIfMatches(
      scene.sceneGltfUrl,
      '/assets/jyx2-3d/scenes/jyx2/'
    );
    scene.sceneMetaUrl = stripLeadingSlashIfMatches(
      scene.sceneMetaUrl,
      '/assets/jyx2-3d/scenes/jyx2/'
    );
  }

  for (const battle of cloned.battles ?? []) {
    battle.battleSceneGltfUrl = stripLeadingSlashIfMatches(
      battle.battleSceneGltfUrl,
      '/assets/jyx2-3d/scenes/jyx2/'
    );
    battle.battleSceneMetaUrl = stripLeadingSlashIfMatches(
      battle.battleSceneMetaUrl,
      '/assets/jyx2-3d/scenes/jyx2/'
    );
  }

  return cloned;
}

function main(): void {
  const args = process.argv.slice(2);
  const jyx3Root = process.cwd();
  const outRel = parseCliFlag(args, '--out') ?? path.join('local-mods', 'jyx2-remake-workshop');
  const distRel = parseCliFlag(args, '--dist') ?? 'dist';

  const outDir = path.resolve(jyx3Root, outRel);
  const distDir = path.resolve(jyx3Root, distRel);
  const modJsonPath = path.join(jyx3Root, 'public', 'mods', 'jyx2.json');
  const distScenesDir = path.join(distDir, 'assets', 'jyx2-3d', 'scenes', 'jyx2');
  const distUiDir = path.join(distDir, 'assets', 'jyx2', 'ui');
  const requiredUiFiles = ['jyx2-bg.png', 'jyx2-logo.png', 'jyx2-banner.png'] as const;

  if (!fs.existsSync(modJsonPath)) {
    throw new Error(`缺少 ${modJsonPath}，请先运行 "pnpm run import:jyx2" 导入。`);
  }
  if (!fs.existsSync(distScenesDir)) {
    throw new Error(
      `缺少优化后的场景目录 ${distScenesDir}。请先带 --keep-all-assets 构建 dist/（例如 pnpm run build:local -- --mods=sample,roguelike --keep-all-assets）。`
    );
  }
  for (const name of requiredUiFiles) {
    const srcUi = path.join(distUiDir, name);
    if (!fs.existsSync(srcUi)) {
      throw new Error(
        `缺少优化后的 UI 图片 ${srcUi}。请先带 --keep-all-assets 构建 dist/。`
      );
    }
  }

  const pkgJsonPath = path.join(jyx3Root, 'package.json');
  const pkgVersion = fs.existsSync(pkgJsonPath)
    ? (JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8')) as { version?: string }).version
    : undefined;
  const targetVersion = parseCliFlag(args, '--version') ?? pkgVersion;
  const rawMod = JSON.parse(fs.readFileSync(modJsonPath, 'utf-8')) as ModPackage;
  const workshopMod = rewriteJyx2ModForWorkshop(rawMod, targetVersion);

  const report = validateMod(workshopMod);
  if (!report.valid) {
    const msg = report.errors
      .slice(0, 5)
      .map((e) => `${e.path}: ${e.message}`)
      .join('\n');
    throw new Error(`导出的 JYX2 工坊 MOD 校验失败:\n${msg}`);
  }

  // The output folder is wiped first. Refuse anything that is not an earlier export, so a
  // mistyped --out (".", the repo, a folder with other files) is never deleted.
  if (fs.existsSync(outDir)) {
    const isEarlierExport = fs.existsSync(path.join(outDir, 'mod.manifest.json'));
    const isEmpty = fs.statSync(outDir).isDirectory() && fs.readdirSync(outDir).length === 0;
    const rel = path.relative(outDir, process.cwd());
    const containsCwd = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    if (containsCwd || (!isEarlierExport && !isEmpty)) {
      throw new Error(
        `输出目录已存在且不是之前导出的工坊 MOD，为避免误删已中止: ${outDir}`
      );
    }
  }
  fs.rmSync(outDir, { recursive: true, force: true });
  const projectFiles = serializeModToProjectFiles(workshopMod);
  const written = writeProjectToDisk(outDir, projectFiles, true);

  // Copy ONLY Plan-A optimized scenes/jyx2 and UI images (keep shared/ in main PC bundle)
  const targetScenesDir = path.join(outDir, 'assets', 'jyx2-3d', 'scenes', 'jyx2');
  fs.mkdirSync(targetScenesDir, { recursive: true });
  fs.cpSync(distScenesDir, targetScenesDir, { recursive: true });

  // Rewrite terrainSplat.splatUrls inside scene .meta.json files to relative MOD paths
  let rewrittenMetaCount = 0;
  for (const ent of fs.readdirSync(targetScenesDir, { withFileTypes: true })) {
    if (!ent.isFile() || !ent.name.endsWith('.meta.json')) continue;
    const metaPath = path.join(targetScenesDir, ent.name);
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as {
      terrainSplat?: { splatUrls?: string[] };
    };
    if (Array.isArray(meta.terrainSplat?.splatUrls)) {
      meta.terrainSplat.splatUrls = meta.terrainSplat.splatUrls.map(
        (u) => stripLeadingSlashIfMatches(u, '/assets/jyx2-3d/scenes/jyx2/') ?? u
      );
      fs.writeFileSync(metaPath, JSON.stringify(meta), 'utf-8');
      rewrittenMetaCount++;
    }
  }

  const targetUiDir = path.join(outDir, 'assets', 'jyx2', 'ui');
  fs.mkdirSync(targetUiDir, { recursive: true });
  for (const name of requiredUiFiles) {
    fs.copyFileSync(path.join(distUiDir, name), path.join(targetUiDir, name));
  }

  // Verify Steam Workshop 1 MB preview image cap
  for (const previewName of ['jyx2-bg.png', 'jyx2-banner.png'] as const) {
    const p = path.join(targetUiDir, previewName);
    const sz = fs.statSync(p).size;
    if (sz > 1024 * 1024) {
      throw new Error(
        `预览图 ${previewName} 超过 Steam 1 MB 上限 (${(sz / 1048576).toFixed(2)} MB)`
      );
    }
  }

  const sharedDir = path.join(outDir, 'assets', 'jyx2-3d', 'shared');
  if (fs.existsSync(sharedDir)) {
    throw new Error(`工坊工程不应包含共享池目录: ${sharedDir}`);
  }

  const stats = measureDir(outDir);
  const bgSizeKb = (fs.statSync(path.join(targetUiDir, 'jyx2-bg.png')).size / 1024).toFixed(1);
  const bannerSizeKb = (fs.statSync(path.join(targetUiDir, 'jyx2-banner.png')).size / 1024).toFixed(1);

  console.log('============================================================');
  console.log(`[JYX2 Workshop Export] 导出成功: ${outDir}`);
  console.log(`  - 工程文本文件: ${written.writtenCount} 个`);
  console.log(`  - 改写场景 .meta.json: ${rewrittenMetaCount} 个`);
  console.log(`  - 未重复打包 shared/ 共享池 (直接复用主包共享池)`);
  console.log(`  - 预览图校验通过 (< 1 MB): jyx2-bg.png (${bgSizeKb} KB), jyx2-banner.png (${bannerSizeKb} KB)`);
  console.log(`  - 总文件数: ${stats.files} 个, 总大小: ${(stats.totalBytes / (1024 * 1024)).toFixed(2)} MB`);
  console.log('============================================================');
}

main();
