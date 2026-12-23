import { describe, expect, it } from 'vitest';
import {
  isProtectedModEnvelope,
  packProtectedModEnvelope,
  unpackProtectedModEnvelope,
  verifyProtectedModPassword,
} from '../mod/modProtection';
import { deserializeProjectFilesToMod } from '../mod/modProjectFormat';
import { parseJsonConfigBundle } from '../editor/configTableBundle';
import { canEditStoreMod, parseModSourcePayload } from '../store/modSourceSchema';
import { TEST_MOD } from './fixtures/testModFixture';

describe('protected MOD envelopes (Row 107)', () => {
  it('round-trips a protected MOD while keeping meta/permissions in plaintext', () => {
    const mod = {
      ...structuredClone(TEST_MOD),
      meta: {
        ...TEST_MOD.meta,
        permissions: ['engine'] as Array<'engine'>,
        engineApi: '^1',
      },
    };
    const env = packProtectedModEnvelope(mod);
    expect(isProtectedModEnvelope(env)).toBe(true);
    expect(env.protected).toBe(true);
    expect(env.meta.permissions).toEqual(['engine']);
    expect(env.meta.engineApi).toBe('^1');
    expect(env.hasEditPassword).toBeUndefined();
    expect(env.payload).not.toContain(mod.characters[0].name);

    const play = unpackProtectedModEnvelope(env, { forEdit: false });
    expect(play.ok).toBe(true);
    if (!play.ok) return;
    expect(play.mod.protected).toBe(true);
    expect(play.mod.meta.id).toBe(mod.meta.id);
    expect(play.mod.characters.length).toBe(mod.characters.length);

    const edit = unpackProtectedModEnvelope(env, { forEdit: true });
    expect(edit.ok).toBe(false);
    if (!edit.ok) expect(edit.code).toBe('EDIT_FORBIDDEN');
  });

  it('detects tampered payload or checksum', () => {
    const env = packProtectedModEnvelope(TEST_MOD);
    const bad = { ...env, checksum: '0'.repeat(64) };
    const res = unpackProtectedModEnvelope(bad, { forEdit: false });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('CORRUPTED');
  });

  it('gates editing behind an optional author password', () => {
    const env = packProtectedModEnvelope(TEST_MOD, { editPassword: 'secret-pass' });
    expect(env.hasEditPassword).toBe(true);
    expect(verifyProtectedModPassword(env, 'wrong')).toBe(false);
    expect(verifyProtectedModPassword(env, 'secret-pass')).toBe(true);

    const noPwd = unpackProtectedModEnvelope(env, { forEdit: true });
    expect(noPwd.ok).toBe(false);
    if (!noPwd.ok) expect(noPwd.code).toBe('PASSWORD_REQUIRED');

    const badPwd = unpackProtectedModEnvelope(env, { forEdit: true, editPassword: 'nope' });
    expect(badPwd.ok).toBe(false);
    if (!badPwd.ok) expect(badPwd.code).toBe('WRONG_PASSWORD');

    const okEdit = unpackProtectedModEnvelope(env, { forEdit: true, editPassword: 'secret-pass' });
    expect(okEdit.ok).toBe(true);
    if (okEdit.ok) expect(okEdit.mod.protected).toBeUndefined();
  });

  it('blocks editor, clone, project open, and table extraction on protected envelopes', () => {
    const env = packProtectedModEnvelope(TEST_MOD);

    const src = parseModSourcePayload(env);
    expect(src.ok).toBe(true);
    if (src.ok) {
      const entry = src.catalog.mods[0];
      expect(entry.protected).toBe(true);
      expect(entry.writable).toBe(false);
      expect(canEditStoreMod({ sourceKind: 'local', entry })).toBe(false);
    }

    const proj = deserializeProjectFilesToMod({ 'demo.jyx3mod.json': JSON.stringify(env) });
    expect(proj.ok).toBe(false);

    const tables = parseJsonConfigBundle('demo.jyx3mod.json', JSON.stringify(env), TEST_MOD);
    expect(tables.items).toHaveLength(0);
    expect(tables.globalErrors.length).toBeGreaterThan(0);

    const tablesPlainMarked = parseJsonConfigBundle(
      'demo.jyx3mod.json',
      JSON.stringify({ ...TEST_MOD, protected: true }),
      TEST_MOD
    );
    expect(tablesPlainMarked.items).toHaveLength(0);
    expect(tablesPlainMarked.globalErrors.length).toBeGreaterThan(0);
  });

  it('does not mutate the source MOD object when packing a protected envelope (Row 164)', () => {
    const mod = structuredClone(TEST_MOD);
    const snapshot = JSON.stringify(mod);
    const env = packProtectedModEnvelope(mod, { editPassword: 'pw' });
    expect(env.protected).toBe(true);
    expect(JSON.stringify(mod)).toBe(snapshot);
  });
});
