import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseSelectedModKeys } from '../src/core/store/builtinModsMeta';
import { assertReleaseMods } from './releaseMods';
import { normalizeBasePath } from '../src/platform/basePath';
import {
  assertCleanWorktree,
  assertValidGitBranch,
  assertValidRepoSlug,
  normalizeAndValidateMods,
  OFFICIAL_REPO,
  verifyAuthorizedDeployer,
  verifyGitRemoteMatchesRepo,
} from './deployGuard';

interface DeployOptions {
  repo: string;
  branch: string;
  basePath: string;
  mods: string;
  skipBuild: boolean;
  allowDirty: boolean;
}

function parseFlag(args: string[], prefix: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === prefix && i + 1 < args.length) return args[i + 1];
    if (a.startsWith(`${prefix}=`)) return a.slice(prefix.length + 1);
  }
  return undefined;
}

function parseOptions(args: string[]): DeployOptions {
  const repo = assertValidRepoSlug(parseFlag(args, '--repo')?.trim() || OFFICIAL_REPO);
  const branch = assertValidGitBranch(parseFlag(args, '--branch')?.trim() || 'gh-pages');
  const defaultSubpath = `/${repo.split('/')[1] || 'jynew'}/`;
  const basePath = normalizeBasePath(parseFlag(args, '--base-path') ?? defaultSubpath);
  const mods = normalizeAndValidateMods(parseFlag(args, '--mods')?.trim() || 'all');
  const skipBuild = args.includes('--skip-build');
  const allowDirty = args.includes('--allow-dirty');
  return { repo, branch, basePath, mods, skipBuild, allowDirty };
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
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

function runCapture(
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {}
): { status: number; stdout: string; stderr: string } {
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd ?? process.cwd(),
    env: opts.env ?? process.env,
    encoding: 'utf8',
  });
  return {
    status: res.status ?? 1,
    stdout: (res.stdout ?? '').trim(),
    stderr: (res.stderr ?? '').trim(),
  };
}

function measureAndCheckDist(distDir: string): { files: number; totalBytes: number; maxFile: { rel: string; bytes: number } } {
  const required = [
    path.join(distDir, 'index.html'),
    path.join(distDir, '404.html'),
    path.join(distDir, '.nojekyll'),
    path.join(distDir, 'mods', 'catalog.json'),
    path.join(distDir, 'assets', 'jyx2-3d', 'shared', 'mesh'),
    path.join(distDir, 'assets', 'jyx2-3d', 'shared', 'tex'),
  ];
  for (const p of required) {
    if (!fs.existsSync(p)) {
      throw new Error(`dist 校验失败，缺少必要路径: ${p}`);
    }
  }

  let files = 0;
  let totalBytes = 0;
  let maxFile = { rel: '', bytes: 0 };
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        const sz = fs.statSync(full).size;
        files++;
        totalBytes += sz;
        if (sz > maxFile.bytes) {
          maxFile = {
            rel: path.relative(distDir, full).split(path.sep).join('/'),
            bytes: sz,
          };
        }
      }
    }
  };
  walk(distDir);

  const maxLimitBytes = 95 * 1024 * 1024;
  if (maxFile.bytes > maxLimitBytes) {
    throw new Error(
      `单文件超过 GitHub 限制 (95 MB): ${maxFile.rel} (${(maxFile.bytes / 1048576).toFixed(2)} MB)`
    );
  }
  return { files, totalBytes, maxFile };
}

function ensurePagesEnabled(repo: string, branch: string): string {
  const check = runCapture('gh', ['api', `repos/${repo}/pages`]);
  if (check.status === 0) {
    const info = JSON.parse(check.stdout) as {
      html_url?: string;
      source?: { branch?: string; path?: string };
      build_type?: string;
    };
    if (info.source?.branch !== branch || info.source?.path !== '/' || info.build_type !== 'legacy') {
      console.log(`[JYX3 Pages] Updating GitHub Pages source -> ${branch}:/ (legacy)...`);
      runOrThrow('gh', [
        'api',
        '-X',
        'PUT',
        `repos/${repo}/pages`,
        '-f',
        'build_type=legacy',
        '-f',
        `source[branch]=${branch}`,
        '-f',
        'source[path]=/',
      ]);
    }
    return info.html_url || '';
  }

  console.log(`[JYX3 Pages] Enabling GitHub Pages on ${repo} (${branch}:/)...`);
  const postRes = runCapture('gh', [
    'api',
    '-X',
    'POST',
    `repos/${repo}/pages`,
    '-f',
    'build_type=legacy',
    '-f',
    `source[branch]=${branch}`,
    '-f',
    'source[path]=/',
  ]);
  if (postRes.status !== 0) {
    // Fallback without explicit build_type if API rejects it on POST
    runOrThrow('gh', [
      'api',
      '-X',
      'POST',
      `repos/${repo}/pages`,
      '-f',
      `source[branch]=${branch}`,
      '-f',
      'source[path]=/',
    ]);
  }
  const after = runCapture('gh', ['api', `repos/${repo}/pages`]);
  if (after.status === 0) {
    const info = JSON.parse(after.stdout) as { html_url?: string };
    return info.html_url || '';
  }
  return '';
}

async function main(): Promise<void> {
  const jyx3Root = process.cwd();
  const repoRoot = path.resolve(jyx3Root, '..');
  const distDir = path.resolve(jyx3Root, 'dist');
  const tmpGitDir = path.resolve(jyx3Root, '.cache', 'gh-pages.git');
  const opts = parseOptions(process.argv.slice(2));

  console.log(`[JYX3 Pages] Target: repo=${opts.repo}, branch=${opts.branch}, basePath=${opts.basePath}`);

  // Security gate BEFORE build or force-push
  const deployer = verifyAuthorizedDeployer(opts.repo);
  const remoteUrl = verifyGitRemoteMatchesRepo(repoRoot, opts.repo);
  assertCleanWorktree(repoRoot, opts.allowDirty);
  console.log(`[JYX3 Pages] Deployer authorized: ${deployer} (origin=${opts.repo})`);

  if (!opts.skipBuild) {
    const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
    runOrThrow(pnpmCmd, ['run', 'build:web'], {
      cwd: jyx3Root,
      shell: process.platform === 'win32',
      env: {
        ...process.env,
        JYX3_MODS: opts.mods,
        JYX3_BASE_PATH: opts.basePath,
      },
    });
  } else {
    console.log('[JYX3 Pages] Skipping build (--skip-build), reusing existing dist/...');
  }

  assertReleaseMods(distDir, parseSelectedModKeys(opts.mods), opts.basePath);
  const stats = measureAndCheckDist(distDir);
  console.log(
    `[JYX3 Pages] Dist verified: ${stats.files} files, ${(stats.totalBytes / 1048576).toFixed(2)} MB (largest: ${stats.maxFile.rel} ${(stats.maxFile.bytes / 1048576).toFixed(2)} MB)`
  );

  const shaRes = runCapture('git', ['rev-parse', '--short', 'HEAD'], { cwd: repoRoot });
  const shortSha = shaRes.status === 0 && shaRes.stdout ? shaRes.stdout : 'local';

  const nameRes = runCapture('git', ['config', 'user.name'], { cwd: repoRoot });
  const emailRes = runCapture('git', ['config', 'user.email'], { cwd: repoRoot });
  const gitUser = nameRes.stdout || 'jyx3-deployer';
  const gitEmail = emailRes.stdout || 'jyx3-deployer@users.noreply.github.com';

  fs.rmSync(tmpGitDir, { recursive: true, force: true });
  fs.mkdirSync(tmpGitDir, { recursive: true });

  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_DIR: tmpGitDir,
    GIT_WORK_TREE: distDir,
  };

  try {
    runOrThrow('git', ['init', '-b', 'main'], { cwd: distDir, env: gitEnv });
    runOrThrow('git', ['config', 'user.name', gitUser], { cwd: distDir, env: gitEnv });
    runOrThrow('git', ['config', 'user.email', gitEmail], { cwd: distDir, env: gitEnv });
    runOrThrow('git', ['add', '-A'], { cwd: distDir, env: gitEnv });
    runOrThrow('git', ['commit', '-m', `deploy(jyx3): publish web bundle (${shortSha})`], {
      cwd: distDir,
      env: gitEnv,
    });
    const deployedShaRes = runCapture('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: distDir,
      env: gitEnv,
    });
    console.log(
      `[JYX3 Pages] Force-pushing orphan commit (${deployedShaRes.stdout}) -> ${opts.branch}...`
    );
    runOrThrow(
      'git',
      ['-c', 'http.postBuffer=524288000', 'push', '--force', remoteUrl, `HEAD:refs/heads/${opts.branch}`],
      { cwd: distDir, env: gitEnv }
    );
  } finally {
    fs.rmSync(tmpGitDir, { recursive: true, force: true });
  }

  const pageUrl = ensurePagesEnabled(opts.repo, opts.branch);
  const [owner, repoName] = opts.repo.split('/');
  const fallbackUrl =
    opts.basePath === '/'
      ? `https://${owner}.github.io/`
      : `https://${owner}.github.io/${repoName}/`;

  console.log(`[JYX3 Pages] Deployment pushed! Live URL: ${pageUrl || fallbackUrl}`);
}

main().catch((err) => {
  console.error('[JYX3 Pages] 失败:', err instanceof Error ? err.message : err);
  process.exit(1);
});
