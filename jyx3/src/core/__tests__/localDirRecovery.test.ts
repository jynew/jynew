import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveLocalDirectoryByName } from '../../../scripts/localWorkspaceServer';

describe('Local directory source auto-recovery (resolveLocalDirectoryByName)', () => {
  const tempRoots: string[] = [];

  afterEach(() => {
    for (const r of tempRoots.splice(0)) {
      fs.rmSync(r, { recursive: true, force: true });
    }
  });

  it('resolves a missing handle directory under project parent/workspace and rejects unsafe names', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jyx3-resolve-dir-'));
    tempRoots.push(tmp);
    const fakeProjectRoot = path.join(tmp, 'workspace', 'jyx3');
    const localModsDir = path.join(fakeProjectRoot, 'local-mods');
    const targetDir = path.join(tmp, 'workspace', 'my_custom_mods');
    fs.mkdirSync(localModsDir, { recursive: true });
    fs.mkdirSync(targetDir, { recursive: true });

    const res = resolveLocalDirectoryByName('my_custom_mods', fakeProjectRoot);
    expect(res.ok).toBe(true);
    expect(res.dirPath).toBe(path.resolve(targetDir));

    // Reject path traversal / illegal names
    expect(resolveLocalDirectoryByName('../etc', fakeProjectRoot).ok).toBe(false);
    expect(resolveLocalDirectoryByName('a/b', fakeProjectRoot).ok).toBe(false);
    expect(resolveLocalDirectoryByName('C:\\Windows', fakeProjectRoot).ok).toBe(false);
  });

  it('matches childHints accurately and prefers directories containing MOD markers', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jyx3-resolve-hints-'));
    tempRoots.push(tmp);
    const fakeProjectRoot = path.join(tmp, 'proj');
    const dirA = path.join(fakeProjectRoot, 'local-mods', 'shared_mods');
    const dirB = path.join(tmp, 'shared_mods');
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });
    fs.writeFileSync(path.join(dirB, 'mod.manifest.json'), '{}', 'utf-8');
    fs.writeFileSync(path.join(dirB, 'marker.txt'), 'ok', 'utf-8');

    // Without hints: prefers dirB because it has mod.manifest.json
    const autoRes = resolveLocalDirectoryByName('shared_mods', fakeProjectRoot);
    expect(autoRes.ok).toBe(true);
    expect(autoRes.dirPath).toBe(path.resolve(dirB));

    // With hints matching empty dirA: selects dirA cleanly
    const hintEmpty = resolveLocalDirectoryByName('shared_mods', fakeProjectRoot, {
      childHints: [],
    });
    expect(hintEmpty.ok).toBe(true);
    expect(hintEmpty.dirPath).toBe(path.resolve(dirA));

    // With hints matching dirB: selects dirB cleanly
    const hintMod = resolveLocalDirectoryByName('shared_mods', fakeProjectRoot, {
      childHints: ['mod.manifest.json', 'marker.txt'],
    });
    expect(hintMod.ok).toBe(true);
    expect(hintMod.dirPath).toBe(path.resolve(dirB));
  });
});
