import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { assertReleaseMods } from './releaseMods';
import { ALL_BUILTIN_MOD_KEYS, BUILTIN_MOD_DESCRIPTORS } from '../src/core/store/builtinModsMeta';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertValidReleaseTag,
  assertValidRepoSlug,
  OFFICIAL_REPO,
  verifyAuthorizedDeployer,
} from './deployGuard';

interface PublishOptions {
  tag: string;
  repo: string;
  skipBuild: boolean;
  packOnly: boolean;
}

function parseFlag(args: string[], prefix: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === prefix && i + 1 < args.length) return args[i + 1];
    if (a.startsWith(`${prefix}=`)) return a.slice(prefix.length + 1);
  }
  return undefined;
}

function parseOptions(args: string[]): PublishOptions {
  return {
    tag: assertValidReleaseTag(parseFlag(args, '--tag')?.trim() || 'jyx3-web-assets'),
    repo: assertValidRepoSlug(parseFlag(args, '--repo')?.trim() || OFFICIAL_REPO),
    skipBuild: args.includes('--skip-build'),
    packOnly: args.includes('--pack-only'),
  };
}

function runOrThrow(
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv; shell?: boolean } = {}
): void {
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd ?? process.cwd(),
    env: opts.env ?? process.env,
    stdio: 'inherit',
    shell: opts.shell ?? false,
  });
  if (res.error) {
    throw res.error;
  }
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function verifyOptimizedDistAssets(distDir: string): string[] {
  const packages = ALL_BUILTIN_MOD_KEYS.map((key) => `mods/${BUILTIN_MOD_DESCRIPTORS[key].jsonFile}`);
  const requiredPaths = [
    path.join(distDir, 'assets', 'jyx2'),
    path.join(distDir, 'assets', 'jyx2-3d', 'shared', 'tex'),
    path.join(distDir, 'assets', 'jyx2-3d', 'shared', 'mesh'),
    path.join(distDir, 'assets', 'jyx2-3d', 'scenes'),
    ...packages.map((file) => path.join(distDir, file)),
  ];
  for (const p of requiredPaths) {
    if (!fs.existsSync(p)) {
      throw new Error(`缺少打包资产路径: ${p}。请先运行完整构建 "pnpm run build:all"。`);
    }
  }

  const archiveTargets = [
    'assets/jyx2',
    'assets/jyx2-3d',
    ...(fs.existsSync(path.join(distDir, 'assets', 'jyx2-vfx')) ? ['assets/jyx2-vfx'] : []),
    ...packages,
  ];
  return archiveTargets;
}

async function main(): Promise<void> {
  const jyx3Root = process.cwd();
  const distDir = path.resolve(jyx3Root, 'dist');
  const releaseCacheDir = path.resolve(jyx3Root, '.cache', 'web-release');
  const opts = parseOptions(process.argv.slice(2));

  console.log(`[JYX3 Assets] Target repo=${opts.repo}, tag=${opts.tag}`);

  if (!opts.packOnly) {
    const deployer = verifyAuthorizedDeployer(opts.repo);
    console.log(`[JYX3 Assets] Publisher authorized: ${deployer}`);
  }

  if (!opts.skipBuild) {
    console.log('[JYX3 Assets] Running Plan-A optimized full build (JYX3_BASE_PATH=/)...');
    const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
    runOrThrow(pnpmCmd, ['run', 'build:all'], {
      cwd: jyx3Root,
      shell: process.platform === 'win32',
      env: {
        ...process.env,
        JYX3_BASE_PATH: '/',
      },
    });
  } else {
    console.log('[JYX3 Assets] Skipping build (--skip-build), reusing existing dist/...');
  }

  assertReleaseMods(distDir, ALL_BUILTIN_MOD_KEYS);
  const archiveTargets = verifyOptimizedDistAssets(distDir);
  fs.mkdirSync(releaseCacheDir, { recursive: true });

  const archiveName = 'jyx3-web-assets.tar.gz';
  const archivePath = path.join(releaseCacheDir, archiveName);
  const manifestName = 'jyx3-web-assets.manifest.json';
  const manifestPath = path.join(releaseCacheDir, manifestName);

  if (fs.existsSync(archivePath)) {
    fs.rmSync(archivePath, { force: true });
  }

  console.log(`[JYX3 Assets] Archiving ${archiveTargets.join(', ')} -> ${archivePath}`);
  runOrThrow('tar', ['-czf', archivePath, '-C', distDir, ...archiveTargets]);

  const stat = fs.statSync(archivePath);
  const sha256 = await sha256File(archivePath);
  const manifest = {
    schemaVersion: '1.0.0',
    tag: opts.tag,
    repo: opts.repo,
    createdAt: new Date().toISOString(),
    archiveName,
    archiveSizeBytes: stat.size,
    archiveSha256: sha256,
    mods: ALL_BUILTIN_MOD_KEYS,
    contents: archiveTargets,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');

  console.log(
    `[JYX3 Assets] Archive ready: ${(stat.size / 1048576).toFixed(2)} MB (sha256: ${sha256.slice(0, 12)}...)`
  );

  if (opts.packOnly) {
    console.log('[JYX3 Assets] --pack-only specified, skipping GitHub Release upload.');
    return;
  }

  const viewRes = spawnSync('gh', ['release', 'view', opts.tag, '--repo', opts.repo], {
    stdio: 'ignore',
  });
  if (viewRes.status !== 0) {
    console.log(`[JYX3 Assets] Creating prerelease "${opts.tag}" on ${opts.repo}...`);
    runOrThrow('gh', [
      'release',
      'create',
      opts.tag,
      '--repo',
      opts.repo,
      '--prerelease',
      '--title',
      'JYX3 Web Assets Pack (CI Cache)',
      '--notes',
      'Pre-optimized Plan-A static assets archive consumed automatically by .github/workflows/deploy-jyx3-web.yml.',
    ]);
  }

  console.log(`[JYX3 Assets] Uploading ${archiveName} & ${manifestName} to ${opts.tag}...`);
  runOrThrow('gh', [
    'release',
    'upload',
    opts.tag,
    archivePath,
    manifestPath,
    '--repo',
    opts.repo,
    '--clobber',
  ]);

  console.log(`[JYX3 Assets] Published successfully to https://github.com/${opts.repo}/releases/tag/${opts.tag}`);
}

main().catch((err) => {
  console.error('[JYX3 Assets] 失败:', err instanceof Error ? err.message : err);
  process.exit(1);
});
