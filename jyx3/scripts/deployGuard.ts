import { spawnSync } from 'node:child_process';
import { parseSelectedModKeys } from '../src/core/store/builtinModsMeta';

export const OFFICIAL_REPO = 'jynew/jynew';
export const AUTHORIZED_DEPLOYERS: readonly string[] = ['chenggongchina'];

export function assertValidRepoSlug(raw: string): string {
  const repo = raw.trim();
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repo) || repo.includes('..')) {
    throw new Error(`非法仓库标识 (--repo): "${raw}"`);
  }
  return repo;
}

export function assertValidGitBranch(raw: string): string {
  const branch = raw.trim();
  if (
    !branch ||
    branch.startsWith('-') ||
    branch.startsWith('/') ||
    branch.endsWith('/') ||
    branch.endsWith('.lock') ||
    branch.includes('..') ||
    branch.includes('//') ||
    !/^[A-Za-z0-9._/-]+$/.test(branch)
  ) {
    throw new Error(`非法分支名称 (--branch): "${raw}"`);
  }
  return branch;
}

export function assertValidReleaseTag(raw: string): string {
  const tag = raw.trim();
  if (!tag || tag.startsWith('-') || tag.includes('..') || !/^[A-Za-z0-9._-]+$/.test(tag)) {
    throw new Error(`非法 Release Tag (--tag): "${raw}"`);
  }
  return tag;
}

export function normalizeAndValidateMods(raw: string): string {
  const keys = parseSelectedModKeys(raw);
  return keys.join(',');
}

export function extractGitHubRepoFromRemoteUrl(remoteUrl: string): string | null {
  const trimmed = remoteUrl.trim();
  // HTTPS: https://github.com/owner/repo(.git)
  const httpsMatch = /^https?:\/\/(?:[^@/\s]+@)?github\.com\/([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/i.exec(
    trimmed
  );
  if (httpsMatch) return httpsMatch[1];
  // SSH: git@github.com:owner/repo(.git) or ssh://git@github.com/owner/repo(.git)
  const sshMatch = /^(?:ssh:\/\/)?git@github\.com[:/]([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/i.exec(
    trimmed
  );
  if (sshMatch) return sshMatch[1];
  return null;
}

export function isAuthorizedDeployerForRepo(login: string, repo: string): boolean {
  const normLogin = login.trim().toLowerCase();
  if (!normLogin) return false;
  if (repo.trim().toLowerCase() === OFFICIAL_REPO.toLowerCase()) {
    return AUTHORIZED_DEPLOYERS.some((allowed) => allowed.toLowerCase() === normLogin);
  }
  // For external forks, allow the fork owner themselves
  const owner = repo.trim().split('/')[0]?.toLowerCase() ?? '';
  return Boolean(owner) && normLogin === owner;
}

export function verifyAuthorizedDeployer(repo: string): string {
  const userRes = spawnSync('gh', ['api', 'user', '--jq', '.login'], {
    encoding: 'utf8',
  });
  if (userRes.error) {
    throw new Error(`无法调用 GitHub CLI (gh): ${userRes.error.message}`);
  }
  if (userRes.status !== 0) {
    throw new Error(
      `GitHub CLI 未登录或鉴权失败，请先执行 "gh auth login"。\n${(userRes.stderr || '').trim()}`
    );
  }
  const login = (userRes.stdout || '').trim();
  if (!isAuthorizedDeployerForRepo(login, repo)) {
    throw new Error(
      `[权限拒绝] 当前 GitHub 账号 "${login}" 无权向 "${repo}" 执行发布/部署。仅授权账号 [${AUTHORIZED_DEPLOYERS.join(', ')}] 可发布官方仓库。`
    );
  }

  if (repo.toLowerCase() === OFFICIAL_REPO.toLowerCase()) {
    const permRes = spawnSync('gh', ['api', `repos/${repo}`, '--jq', '.permissions.admin'], {
      encoding: 'utf8',
    });
    if (permRes.status !== 0 || (permRes.stdout || '').trim() !== 'true') {
      throw new Error(
        `[权限拒绝] 当前账号 "${login}" 不具备 "${repo}" 的 Admin 权限，拒绝执行官方发布。`
      );
    }
  }

  return login;
}

export function verifyGitRemoteMatchesRepo(repoRoot: string, targetRepo: string): string {
  const remoteRes = spawnSync('git', ['remote', 'get-url', 'origin'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  const originUrl = (remoteRes.stdout || '').trim();
  if (remoteRes.status !== 0 || !originUrl) {
    throw new Error(`无法读取 git origin 远端地址，拒绝执行强制推送。`);
  }
  const parsedOriginRepo = extractGitHubRepoFromRemoteUrl(originUrl);
  if (!parsedOriginRepo) {
    throw new Error(`无法识别 GitHub origin 地址 "${originUrl}"，拒绝执行推送。`);
  }
  if (parsedOriginRepo.toLowerCase() !== targetRepo.toLowerCase()) {
    throw new Error(
      `[安全阻断] 本地 git origin (${parsedOriginRepo}) 与 --repo (${targetRepo}) 不一致，拒绝推送以防误操作目标仓库。`
    );
  }
  return originUrl;
}

export function assertCleanWorktree(repoRoot: string, allowDirty: boolean): void {
  if (allowDirty) return;
  const st = spawnSync('git', ['status', '--porcelain', '--', 'jyx3/src', 'jyx3/scripts', 'jyx3/vite.config.ts', 'jyx3/package.json'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  const dirty = (st.stdout || '').trim();
  if (st.status === 0 && dirty.length > 0) {
    throw new Error(
      `[安全阻断] 检测到 jyx3 源码存在未提交改动，为防止将临时改动发布到线上已中止。请先提交代码，或显式传入 --allow-dirty 确认：\n${dirty}`
    );
  }
}
