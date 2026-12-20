import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TEST_MOD } from './fixtures/testModFixture';
import { useGameStore } from '../../store/gameStore';
import type { ModPackage } from '../schema/modSchema';

const JYX2_JSON_PATH = path.resolve(process.cwd(), 'public', 'mods', 'jyx2.json');
const hasJyx2Json = fs.existsSync(JYX2_JSON_PATH);

function loadJyx2Mod(): ModPackage {
  return JSON.parse(fs.readFileSync(JYX2_JSON_PATH, 'utf-8')) as ModPackage;
}

describe('Portal re-entry & world return spawns', () => {
  it('spawns at courtyard Leave gate on re-entry to startSceneId and preserves lastWorldPos on exit', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
    const templateScene = mod.scenes[0];
    mod.startSceneId = '70';
    mod.scenes = [
      {
        ...structuredClone(templateScene),
        id: '70',
        name: '小虾米居',
        isWorldMap: false,
        spawnPoint: { x: 5.22, y: 0.07, z: -2.78, rotY: -1.57 },
        portals: [
          {
            id: 'portal_70_leave',
            label: '离开 · 大地图',
            position: { x: -1.06, y: 0.5, z: 15.38 },
            radius: 2.2,
            targetSceneId: '1000',
            targetSpawn: { x: -238.66, y: 5.11, z: 357.98, rotY: 0.785 },
          },
        ],
        triggers: [],
      },
      {
        ...structuredClone(templateScene),
        id: '1000',
        name: '大地图',
        isWorldMap: true,
        spawnPoint: { x: -241, y: 5.12, z: 358, rotY: 0.785 },
        portals: [
          {
            id: 'portal_1000_home',
            label: '小虾米居',
            position: { x: -235.3, y: 5.5, z: 356.3 },
            radius: 1.5,
            targetSceneId: '70',
            targetSpawn: { x: -1.06, y: 0.5, z: 15.38, rotY: 2.8212 },
          },
        ],
        triggers: [],
      },
    ];

    const store = useGameStore.getState();
    store.setActiveMod(mod);
    store.startNewGame();

    expect(useGameStore.getState().runtime?.sceneId).toBe('70');
    expect(useGameStore.getState().runtime?.playerPos.z).toBeCloseTo(-2.78, 2);

    // Leave 小虾米居 -> BigMap
    await useGameStore.getState().interactWithTarget({ kind: 'portal', id: 'portal_70_leave' });
    expect(useGameStore.getState().runtime?.sceneId).toBe('1000');

    // Walk near BigMap 小虾米居 portal and re-enter 70
    const worldStandingPos = { x: -236.2, y: 5.15, z: 356.9, rotY: 0.42 };
    useGameStore.getState().updatePlayerPos(worldStandingPos);
    await useGameStore.getState().interactWithTarget({ kind: 'portal', id: 'portal_1000_home' });

    const reenterState = useGameStore.getState().runtime;
    expect(reenterState?.sceneId).toBe('70');
    expect(reenterState?.playerPos.x).toBeCloseTo(-1.06, 2);
    expect(reenterState?.playerPos.z).toBeCloseTo(15.38, 2);
    expect(reenterState?.playerPos.rotY).toBeCloseTo(2.8212, 3);
    expect(reenterState?.lastWorldPos).toEqual(worldStandingPos);

    // Exit back to BigMap -> restores lastWorldPos
    await useGameStore.getState().interactWithTarget({ kind: 'portal', id: 'portal_70_leave' });
    const returned = useGameStore.getState().runtime;
    expect(returned?.sceneId).toBe('1000');
    expect(returned?.playerPos).toEqual(worldStandingPos);

    // teleportToScene('70') from BigMap also resolves to courtyard Leave gate, not bedroom
    useGameStore.getState().teleportToScene('70');
    const tpHome = useGameStore.getState().runtime;
    expect(tpHome?.sceneId).toBe('70');
    expect(tpHome?.playerPos.z).toBeCloseTo(15.38, 2);

    store.exitToTitle();
  });

  it('ignores a saved world position taken at a neighbouring entrance when leaving a sub scene', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
    const templateScene = mod.scenes[0];
    mod.startSceneId = '70';
    const homeExit = { x: -238.66, y: 5.11, z: 357.98, rotY: 0.785 };
    mod.scenes = [
      {
        ...structuredClone(templateScene),
        id: '70',
        name: '小虾米居',
        isWorldMap: false,
        spawnPoint: { x: 5.22, y: 0.07, z: -2.78, rotY: -1.57 },
        portals: [
          { id: 'portal_70_leave', label: '离开', position: { x: -1.06, y: 0.5, z: 15.38 }, radius: 2.2, targetSceneId: '1000', targetSpawn: homeExit },
        ],
        triggers: [],
      },
      {
        ...structuredClone(templateScene),
        id: '1',
        name: '河洛客栈',
        isWorldMap: false,
        spawnPoint: { x: 0, y: 0, z: 0, rotY: 0 },
        portals: [
          { id: 'portal_1_leave', label: '离开', position: { x: 0, y: 0, z: 10 }, radius: 2.2, targetSceneId: '1000', targetSpawn: { x: -228, y: 5.1, z: 361, rotY: 0 } },
        ],
        triggers: [],
      },
      {
        ...structuredClone(templateScene),
        id: '1000',
        name: '大地图',
        isWorldMap: true,
        spawnPoint: { x: -241, y: 5.12, z: 358, rotY: 0.785 },
        portals: [
          { id: 'portal_1000_home', label: '小虾米居', position: { x: -235.3, y: 5.5, z: 356.3 }, radius: 1.5, targetSceneId: '70', targetSpawn: { x: -1.06, y: 0.5, z: 15.38, rotY: 2.8212 } },
          { id: 'portal_1000_inn', label: '河洛客栈', position: { x: -229.4, y: 5.5, z: 359.2 }, radius: 1.5, targetSceneId: '1', targetSpawn: { x: 0, y: 0, z: 9, rotY: 0 } },
        ],
        triggers: [],
      },
    ];
    const store = useGameStore.getState();
    store.setActiveMod(mod);
    store.startNewGame();
    await useGameStore.getState().interactWithTarget({ kind: 'portal', id: 'portal_70_leave' });
    // Enter the inn from the world map: lastWorldPos is saved at the inn entrance (6.9 units from home).
    useGameStore.getState().updatePlayerPos({ x: -229.6, y: 5.1, z: 359.4, rotY: 0 });
    await useGameStore.getState().interactWithTarget({ kind: 'portal', id: 'portal_1000_inn' });
    expect(useGameStore.getState().runtime?.sceneId).toBe('1');
    // A story warp takes the player home; leaving home must not come out at the inn.
    useGameStore.getState().teleportToScene('70');
    expect(useGameStore.getState().runtime?.sceneId).toBe('70');
    await useGameStore.getState().interactWithTarget({ kind: 'portal', id: 'portal_70_leave' });
    const back = useGameStore.getState().runtime;
    expect(back?.sceneId).toBe('1000');
    expect(back?.playerPos.x).toBeCloseTo(homeExit.x, 2);
    expect(back?.playerPos.z).toBeCloseTo(homeExit.z, 2);
    store.exitToTitle();
  });

  it.skipIf(!hasJyx2Json)(
    'routes BigMap portal for 小虾米居 (70) to the courtyard Leave gate facing inward',
    () => {
      const mod = loadJyx2Mod();
      const world = mod.scenes.find((s) => s.id === '1000');
      const home = mod.scenes.find((s) => s.id === '70');
      expect(world).toBeDefined();
      expect(home).toBeDefined();

      const toHome = world?.portals.find((p) => p.targetSceneId === '70');
      expect(toHome?.targetSpawn).toBeDefined();
      expect(toHome!.targetSpawn!.z).toBeGreaterThan(12);
      expect(Math.abs(toHome!.targetSpawn!.x - -1.06)).toBeLessThan(0.5);
      expect(Math.abs(toHome!.targetSpawn!.rotY - Math.PI)).toBeLessThan(0.5);
    }
  );

  it.skipIf(!hasJyx2Json)(
    'assigns explicit targetSpawn to every sub-scene portal and re-enterable conditional triggers',
    () => {
      const mod = loadJyx2Mod();
      const subPortals = mod.scenes
        .filter((s) => !s.isWorldMap)
        .flatMap((s) => s.portals);
      expect(subPortals.length).toBeGreaterThan(70);
      for (const p of subPortals) {
        expect(p.targetSpawn).toBeDefined();
      }

      const home = mod.scenes.find((s) => s.id === '70');
      const trig12 = home?.triggers.find((t) => t.eventId === 'lua:1018');
      expect(trig12).toBeDefined();
      expect(trig12?.eventIndex).toBe(12);
      expect(trig12?.once).toBe(false);
    }
  );
});
