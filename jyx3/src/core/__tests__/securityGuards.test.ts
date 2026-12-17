import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  assertValidGitBranch,
  assertValidReleaseTag,
  assertValidRepoSlug,
  extractGitHubRepoFromRemoteUrl,
  isAuthorizedDeployerForRepo,
  normalizeAndValidateMods,
} from '../../../scripts/deployGuard';
import {
  assertSafeProjectTargetDir,
  openLocalProjectDirInExplorer,
  validateBridgeRequestSecurity,
} from '../../../scripts/localWorkspaceServer';

function makeMockReq(
  overrides: {
    method?: string;
    remoteAddress?: string;
    headers?: Record<string, string>;
  } = {}
): Pick<IncomingMessage, 'method' | 'headers' | 'socket'> {
  return {
    method: overrides.method ?? 'POST',
    headers: {
      host: 'localhost:1420',
      ...(overrides.headers ?? {}),
    },
    socket: {
      remoteAddress: overrides.remoteAddress ?? '127.0.0.1',
    } as IncomingMessage['socket'],
  };
}

describe('deployGuard security validations', () => {
  it('allows only chenggongchina for official jynew/jynew repo', () => {
    expect(isAuthorizedDeployerForRepo('chenggongchina', 'jynew/jynew')).toBe(true);
    expect(isAuthorizedDeployerForRepo('ChengGongChina', 'JYNEW/JYNEW')).toBe(true);
    expect(isAuthorizedDeployerForRepo('qige2016', 'jynew/jynew')).toBe(false);
    expect(isAuthorizedDeployerForRepo('cherubinxxx', 'jynew/jynew')).toBe(false);
    expect(isAuthorizedDeployerForRepo('', 'jynew/jynew')).toBe(false);
    // Fork owner can deploy to their own fork
    expect(isAuthorizedDeployerForRepo('alice', 'alice/jynew')).toBe(true);
    expect(isAuthorizedDeployerForRepo('bob', 'alice/jynew')).toBe(false);
  });

  it('validates repo slugs, git branches, release tags, and MOD keys against injection', () => {
    expect(assertValidRepoSlug('jynew/jynew')).toBe('jynew/jynew');
    expect(() => assertValidRepoSlug('jynew/jynew; rm -rf /')).toThrow();
    expect(() => assertValidRepoSlug('../evil/repo')).toThrow();

    expect(assertValidGitBranch('gh-pages')).toBe('gh-pages');
    expect(() => assertValidGitBranch('gh-pages && calc')).toThrow();
    expect(() => assertValidGitBranch('--force')).toThrow();
    expect(() => assertValidGitBranch('a..b')).toThrow();

    expect(assertValidReleaseTag('jyx3-web-assets')).toBe('jyx3-web-assets');
    expect(() => assertValidReleaseTag('$(whoami)')).toThrow();
    expect(() => assertValidReleaseTag('-bad')).toThrow();

    expect(normalizeAndValidateMods('sample,roguelike,jyx2')).toBe('sample,roguelike,jyx2');
    expect(() => normalizeAndValidateMods('sample & calc')).toThrow();
    expect(() => normalizeAndValidateMods('sample$(id)')).toThrow();
  });

  it('extracts GitHub repo slugs from HTTPS and SSH remote URLs', () => {
    expect(extractGitHubRepoFromRemoteUrl('https://github.com/jynew/jynew.git')).toBe('jynew/jynew');
    expect(extractGitHubRepoFromRemoteUrl('https://github.com/jynew/jynew')).toBe('jynew/jynew');
    expect(extractGitHubRepoFromRemoteUrl('git@github.com:jynew/jynew.git')).toBe('jynew/jynew');
    expect(extractGitHubRepoFromRemoteUrl('https://evil.example.com/jynew/jynew.git')).toBeNull();
  });
});

describe('localWorkspaceServer CSRF & target path guards', () => {
  it('blocks non-loopback, cross-origin, preflight, and simple-POST CSRF requests', () => {
    // Non-loopback client
    expect(
      validateBridgeRequestSecurity(
        makeMockReq({ remoteAddress: '192.168.1.50', headers: { 'x-jyx3-bridge': '1' } })
      ).ok
    ).toBe(false);

    // DNS rebinding / non-loopback Host
    expect(
      validateBridgeRequestSecurity(
        makeMockReq({ headers: { host: 'evil.local:1420', 'x-jyx3-bridge': '1' } })
      ).ok
    ).toBe(false);

    // Preflight OPTIONS always denied
    expect(validateBridgeRequestSecurity(makeMockReq({ method: 'OPTIONS' })).ok).toBe(false);

    // Cross-site Sec-Fetch-Site
    expect(
      validateBridgeRequestSecurity(
        makeMockReq({
          headers: {
            'sec-fetch-site': 'cross-site',
            'content-type': 'application/json',
          },
        })
      ).ok
    ).toBe(false);

    // Cross-origin Origin header
    expect(
      validateBridgeRequestSecurity(
        makeMockReq({
          headers: {
            origin: 'https://evil.example.com',
            'content-type': 'application/json',
          },
        })
      ).ok
    ).toBe(false);

    // Simple text/plain POST CSRF without Origin or custom header
    expect(
      validateBridgeRequestSecurity(
        makeMockReq({
          method: 'POST',
          headers: {
            'content-type': 'text/plain',
          },
        })
      ).ok
    ).toBe(false);
  });

  it('allows legitimate same-origin loopback JSON, bridge-header, asset-upload, and GET requests', () => {
    expect(
      validateBridgeRequestSecurity(
        makeMockReq({
          method: 'POST',
          headers: {
            origin: 'http://localhost:1420',
            'sec-fetch-site': 'same-origin',
            'content-type': 'application/json',
            'x-jyx3-bridge': '1',
          },
        })
      ).ok
    ).toBe(true);

    expect(
      validateBridgeRequestSecurity(
        makeMockReq({
          method: 'POST',
          headers: {
            origin: 'http://localhost:1420',
            'x-jyx3-project-path': encodeURIComponent('d:/jynew/jyx3/local-mods/test'),
            'x-jyx3-asset-path': encodeURIComponent('assets/models/a.glb'),
          },
        })
      ).ok
    ).toBe(true);

    expect(
      validateBridgeRequestSecurity(
        makeMockReq({
          method: 'GET',
          headers: {
            'sec-fetch-site': 'same-origin',
          },
        })
      ).ok
    ).toBe(true);
  });

  it('blocks writing/deleting OS roots, user home dir, or archived read-only jyx2 dir', () => {
    const fakeJyx2 = path.resolve(os.tmpdir(), 'fake-repo', 'jyx2');
    expect(() => assertSafeProjectTargetDir(os.homedir(), fakeJyx2)).toThrow();
    expect(() => assertSafeProjectTargetDir(fakeJyx2, fakeJyx2)).toThrow();
    expect(() =>
      assertSafeProjectTargetDir(path.join(fakeJyx2, 'Assets', 'Mods'), fakeJyx2)
    ).toThrow();
    const safeModDir = path.resolve(os.tmpdir(), 'fake-repo', 'jyx3', 'local-mods', 'my-mod');
    expect(assertSafeProjectTargetDir(safeModDir, fakeJyx2)).toBe(safeModDir);
    // Opening non-existent or unsafe paths throws before spawning OS explorer
    expect(() =>
      openLocalProjectDirInExplorer(path.join(os.tmpdir(), 'definitely-missing-jyx3-dir-999999'))
    ).toThrow();
    expect(() => openLocalProjectDirInExplorer(os.homedir(), fakeJyx2)).toThrow();
  });
});
