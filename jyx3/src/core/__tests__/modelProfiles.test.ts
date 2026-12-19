import { afterEach, describe, expect, it } from 'vitest';
import { getModelProfile, setModelProfileSource, stripModelVariant } from '../../assets/modelProfiles';
import { deserializeProjectFilesToMod, serializeModToProjectFiles } from '../mod/modProjectFormat';
import type { ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

describe('MOD model profiles', () => {
  afterEach(() => setModelProfileSource(() => undefined));

  it('fetches the base GLB for a #variant URL but keeps scene node fragments', () => {
    expect(stripModelVariant('/assets/jyx2-3d/models/ShaolinDizi.glb#elite')).toBe(
      '/assets/jyx2-3d/models/ShaolinDizi.glb'
    );
    expect(stripModelVariant('assets/models/Sulan.glb')).toBe('assets/models/Sulan.glb');
    expect(stripModelVariant('/scenes/a.glb#node=NPC%2FHuoLang')).toBe('/scenes/a.glb#node=NPC%2FHuoLang');
  });

  it('looks profiles up by the exact model URL of the active MOD', () => {
    const profiles = {
      '/assets/jyx2-3d/models/ShaolinDizi.glb#elite': { materialTextures: { '*': 'assets/textures/slin.png' } },
      'assets/models/Sulan.glb': { motionRig: 'Heyunduo' },
    };
    setModelProfileSource(() => profiles);
    expect(getModelProfile('assets/models/Sulan.glb')?.motionRig).toBe('Heyunduo');
    expect(getModelProfile('/assets/jyx2-3d/models/ShaolinDizi.glb#elite')?.materialTextures?.['*']).toBe(
      'assets/textures/slin.png'
    );
    expect(getModelProfile('/assets/jyx2-3d/models/ShaolinDizi.glb')).toBeUndefined();
    expect(getModelProfile(undefined)).toBeUndefined();
  });

  it('round-trips through data/model-profiles.json in a project folder', () => {
    const mod: ModPackage = {
      ...structuredClone(TEST_MOD),
      modelProfiles: { 'assets/models/Sulan.glb': { motionRig: 'Heyunduo' } },
    };
    const files = serializeModToProjectFiles(mod);
    expect(JSON.parse(files['data/model-profiles.json'])).toEqual(mod.modelProfiles);
    const back = deserializeProjectFilesToMod(files);
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.mod.modelProfiles).toEqual(mod.modelProfiles);

    const plain = serializeModToProjectFiles(structuredClone(TEST_MOD));
    expect(plain['data/model-profiles.json']).toBeUndefined();
  });

  it('rejects a malformed profile file', () => {
    const files = serializeModToProjectFiles(structuredClone(TEST_MOD));
    files['data/model-profiles.json'] = JSON.stringify({ 'a.glb': { motionRig: '' } });
    expect(deserializeProjectFilesToMod(files).ok).toBe(false);
  });
});
