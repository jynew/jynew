import { describe, expect, it } from 'vitest';
import { resolveDynamicBattleArena } from '../mod/dynamicBattleArena';
import type { ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

function modWithArena(): ModPackage {
  const mod: ModPackage = structuredClone(TEST_MOD);
  mod.battles[0] = {
    ...mod.battles[0],
    name: 'Yard',
    bgmId: '7',
    battleSceneGltfUrl: '/assets/jyx2-3d/scenes/xiastart_roguelike/Jyx2Battle_3.glb',
    battleSceneMetaUrl: '/assets/jyx2-3d/scenes/xiastart_roguelike/Jyx2Battle_3.meta.json',
  };
  return mod;
}

describe('resolveDynamicBattleArena', () => {
  it('uses a GLB path as the arena, with its meta beside it and no fallback battle', () => {
    const arena = resolveDynamicBattleArena(modWithArena(), 'assets/scenes/Jyx2Battle_40.glb', 'here');
    expect(arena).toMatchObject({
      name: '',
      sceneId: 'here',
      battleSceneGltfUrl: 'assets/scenes/Jyx2Battle_40.glb',
      battleSceneMetaUrl: 'assets/scenes/Jyx2Battle_40.meta.json',
    });
    expect(arena.bgmId).toBeUndefined();
  });

  it('matches a bare map name against the battles, and falls back to the first battle', () => {
    const mod = modWithArena();
    expect(resolveDynamicBattleArena(mod, 'Jyx2Battle_3', 'here')).toMatchObject({
      name: 'Yard',
      bgmId: '7',
      battleSceneGltfUrl: '/assets/jyx2-3d/scenes/xiastart_roguelike/Jyx2Battle_3.glb',
    });
    // A GLB path naming a map a battle already uses still takes that battle's name and music.
    expect(resolveDynamicBattleArena(mod, 'assets/scenes/Jyx2Battle_3.glb', 'here')).toMatchObject({
      name: 'Yard',
      battleSceneGltfUrl: 'assets/scenes/Jyx2Battle_3.glb',
    });
    expect(resolveDynamicBattleArena(mod, 'Nowhere', 'here').name).toBe('Yard');
  });
});
