import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import {
  getEngineTrust,
  isEngineTrusted,
  readAllowOnlineEngineMods,
  rememberEngineTrust,
  resolveModTrustSource,
  revokeEngineTrust,
  writeAllowOnlineEngineMods,
} from '../../platform/engineModTrust';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  };
}

beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()));
afterEach(() => vi.unstubAllGlobals());

describe('engine permission grants', () => {
  it('match only while scripts and permissions stay the same', () => {
    const mod = createBlankMod();
    mod.meta.permissions = ['engine'];
    mod.scripts = { index: 'export default () => {};' };
    expect(isEngineTrusted(mod)).toBe(false);
    rememberEngineTrust(mod);
    expect(isEngineTrusted(mod)).toBe(true);
    expect(getEngineTrust(mod.meta.id)?.permissions).toEqual(['engine']);

    mod.scripts = { index: 'export default () => { /* changed */ };' };
    expect(isEngineTrusted(mod)).toBe(false);
    rememberEngineTrust(mod);
    mod.meta.permissions = [];
    expect(isEngineTrusted(mod)).toBe(false);
  });

  it('can be revoked', () => {
    const mod = createBlankMod();
    mod.meta.permissions = ['engine'];
    rememberEngineTrust(mod);
    expect(revokeEngineTrust(mod.meta.id)).toBe(true);
    expect(isEngineTrusted(mod)).toBe(false);
    expect(revokeEngineTrust(mod.meta.id)).toBe(false);
  });

  it('keeps the online engine MOD setting off by default', () => {
    expect(readAllowOnlineEngineMods()).toBe(false);
    writeAllowOnlineEngineMods(true);
    expect(readAllowOnlineEngineMods()).toBe(true);
    writeAllowOnlineEngineMods(false);
    expect(readAllowOnlineEngineMods()).toBe(false);
  });

  it('classifies MOD origins for the permission policy', () => {
    expect(resolveModTrustSource(null)).toBe('external');
    expect(resolveModTrustSource({ sourceKind: 'builtin' })).toBe('builtin');
    expect(resolveModTrustSource({ sourceKind: 'local' })).toBe('local');
    expect(resolveModTrustSource({ sourceKind: 'local', binding: { clonedFrom: { sourceId: 'x' } } })).toBe('local-cloned');
    for (const kind of ['remote', 'inline-json', 'local-dir', 'steam-workshop']) {
      expect(resolveModTrustSource({ sourceKind: kind })).toBe('external');
    }
  });
});
