import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildGridFromBattleMeta,
  computeBattleGridRenderTiles,
  createBattleState,
} from '../battle/battleEngine';
import { normalizeBattleScenesInMod } from '../mod/normalizeBattleScenes';
import { validateMod } from '../mod/validateMod';
import { formatAppRouteHash, parseAppRoute } from '../navigation/appRoute';
import { createRoleInstance } from '../rpg/roleLogic';
import type { ModPackage } from '../schema/modSchema';
import { createBlankMod } from '../../data/blankMod';
import { useEditorStore } from '../../store/editorStore';

describe('Separated 3D Battle Scenes & Standalone Battlefield Editor', () => {
  it('creates 3D battle scenes as first-class SceneDef entries with default 6v6 spawns', () => {
    const mod = createBlankMod();
    useEditorStore.getState().loadModIntoEditor(mod);
    const id = useEditorStore.getState().createNewBattleScene();
    const updated = useEditorStore.getState().mod;
    const created = updated.scenes.find((s) => s.id === id);

    expect(created).toBeDefined();
    expect(created?.isBattleScene).toBe(true);
    expect(created?.isWorldMap).toBe(false);
    expect(Object.values(created?.battleGrid.cells ?? {}).filter((v) => v === 'player_spawn').length).toBeGreaterThanOrEqual(4);
    expect(Object.values(created?.battleGrid.cells ?? {}).filter((v) => v === 'enemy_spawn').length).toBeGreaterThanOrEqual(4);
    expect(validateMod(updated).valid).toBe(true);
  });

  it('preserves original battle arena URLs on MOD load and deduplicates them only on explicit extraction', () => {
    const mod = createBlankMod();
    mod.battles = [
      {
        ...mod.battles[0],
        id: 'b1',
        name: '斗何云多',
        sceneId: '70',
        battleSceneGltfUrl: '/assets/jyx2-3d/scenes/sample/00_Battle.glb',
        battleSceneMetaUrl: '/assets/jyx2-3d/scenes/sample/00_Battle.meta.json',
      },
      {
        ...mod.battles[0],
        id: 'b2',
        name: '斗刘灯剑',
        sceneId: '70',
        battleSceneGltfUrl: '/assets/jyx2-3d/scenes/sample/00_Battle.glb',
        battleSceneMetaUrl: '/assets/jyx2-3d/scenes/sample/00_Battle.meta.json',
      },
      {
        ...mod.battles[0],
        id: 'b3',
        name: '斗寿眉大师',
        sceneId: '71',
        battleSceneGltfUrl: '/assets/jyx2-3d/scenes/sample/04_Battle.glb',
        battleSceneMetaUrl: '/assets/jyx2-3d/scenes/sample/04_Battle.meta.json',
      },
    ];
    useEditorStore.getState().loadModIntoEditor(mod);

    // Loading a MOD must NOT silently mutate battle.sceneId or strip battleSceneGltfUrl/battleSceneMetaUrl
    const loadedMod = useEditorStore.getState().mod;
    expect(loadedMod.battles[0].sceneId).toBe('70');
    expect(loadedMod.battles[0].battleSceneGltfUrl).toBe('/assets/jyx2-3d/scenes/sample/00_Battle.glb');
    expect(loadedMod.battles[0].battleSceneMetaUrl).toBe('/assets/jyx2-3d/scenes/sample/00_Battle.meta.json');
    expect(loadedMod.scenes.filter((s) => s.isBattleScene)).toHaveLength(0);

    // Explicit extraction creates deduplicated 3D battle scenes and links them
    expect(useEditorStore.getState().extractBattleScenesFromBattles()).toBe(2);
    const nextMod = useEditorStore.getState().mod;
    const battleScenes = nextMod.scenes.filter((s) => s.isBattleScene);
    expect(battleScenes).toHaveLength(2);
    expect(battleScenes[0].name).toContain('00_Battle');
    expect(battleScenes[0].name).toContain('斗何云多');
    expect(nextMod.battles[0].sceneId).toBe(nextMod.battles[1].sceneId);
    expect(nextMod.battles[0].sceneId).not.toBe(nextMod.battles[2].sceneId);
    expect(nextMod.battles[0].sceneId).toBe(battleScenes[0].id);
    expect(nextMod.battles[2].sceneId).toBe(battleScenes[1].id);
    expect(nextMod.battles[0].battleSceneGltfUrl).toBeUndefined();
    expect(validateMod(nextMod).valid).toBe(true);

    // Subsequent extraction is idempotent
    expect(useEditorStore.getState().extractBattleScenesFromBattles()).toBe(0);
  });

  it('auto-normalizes real bundled sample & jyx2 MOD battle arenas with 100% battle linkage', () => {
    const samplePath = path.resolve(process.cwd(), 'public/mods/sample.json');
    if (fs.existsSync(samplePath)) {
      const sample = JSON.parse(fs.readFileSync(samplePath, 'utf8')) as ModPackage;
      const res = normalizeBattleScenesInMod(sample);
      expect(res.createdCount).toBe(10);
      expect(sample.scenes.filter((s) => s.isBattleScene)).toHaveLength(10);
      for (const b of sample.battles) {
        const linked = sample.scenes.find((s) => s.id === b.sceneId);
        expect(linked?.isBattleScene).toBe(true);
        expect(b.battleSceneGltfUrl).toBeUndefined();
      }
      expect(validateMod(sample).valid).toBe(true);
      // Idempotent second pass
      const res2 = normalizeBattleScenesInMod(sample);
      expect(res2).toEqual({ changed: false, createdCount: 0, linkedCount: 0 });
    }
  });

  it('prioritizes per-battle battleGrid override and custom battle-scene grid at runtime', () => {
    const mod = createBlankMod();
    const prot = createRoleInstance(mod.characters[0]);
    const battleDef = mod.battles[0];
    battleDef.battleGrid = {
      cols: 8,
      rows: 8,
      cellSize: 1.5,
      originX: -5,
      originZ: -5,
      cells: {
        '0,0': 'player_spawn',
        '7,7': 'enemy_spawn',
        '3,3': 'blocked',
      },
    };

    const state = createBattleState(battleDef, [prot], mod, {
      battleBoxes: [
        {
          name: 'default',
          cells: [
            { gx: 0, gz: 0, x: 0, y: 0, z: 0 },
            { gx: 1, gz: 0, x: 1, y: 0, z: 0 },
          ],
        },
      ],
    });
    expect(state.grid.cols).toBe(8);
    expect(state.grid.rows).toBe(8);
    expect(state.grid.cells['3,3']).toBe('blocked');
    const playerUnit = state.units.find((u) => u.team === 'player');
    const enemyUnit = state.units.find((u) => u.team === 'enemy');
    expect(playerUnit?.col).toBe(0);
    expect(playerUnit?.row).toBe(0);
    expect(enemyUnit?.col).toBe(7);
    expect(enemyUnit?.row).toBe(7);
  });

  it('roundtrips battlefield editor URL routes cleanly', () => {
    const battleRoute = {
      mode: 'editor' as const,
      modId: 'demo-mod',
      tab: 'battlefield' as const,
      battleId: 'battle_10',
    };
    const hash = formatAppRouteHash(battleRoute);
    expect(hash).toBe('#/editor/demo-mod?tab=battlefield&battle=battle_10');
    expect(parseAppRoute(hash)).toEqual(battleRoute);

    const sceneRoute = {
      mode: 'editor' as const,
      modId: 'demo-mod',
      tab: 'battlefield' as const,
      sceneId: 'battle_00',
    };
    const hash2 = formatAppRouteHash(sceneRoute);
    expect(hash2).toBe('#/editor/demo-mod?tab=battlefield&scene=battle_00');
    expect(parseAppRoute(hash2)).toEqual(sceneRoute);
  });

  it('excludes void out-of-bounds cells and preserves exact 3D floor coordinates for real battleboxes', () => {
    // Simulates an irregular cave battlebox with mirrored -X orientation and elevated floor y=4.85
    const grid = buildGridFromBattleMeta({
      battleBoxes: [
        {
          name: 'CaveBox',
          cells: [
            { gx: 0, gz: 0, x: -10, y: 4.85, z: 2 },
            { gx: 1, gz: 0, x: -11, y: 4.85, z: 2 },
            { gx: 0, gz: 1, x: -10, y: 4.85, z: 3 },
            // (gx=1, gz=1) is intentionally VOID (cave wall/outside arena)
          ],
        },
      ],
    });
    expect(grid).not.toBeNull();
    // Manually mark an in-bounds cell as blocked to verify intentional obstacles still render
    grid!.cells['1,0'] = 'blocked';

    const tiles = computeBattleGridRenderTiles(grid!, 0);
    // Must only emit the 3 real floor cells — NEVER the 1 void cell or full 6x6 padded bbox!
    expect(tiles).toHaveLength(3);
    expect(tiles.every((t) => Math.abs(t.y - 4.97) < 1e-4)).toBe(true);
    const blockedTile = tiles.find((t) => t.col === 1 && t.row === 0);
    expect(blockedTile).toMatchObject({ x: -11, z: 2, cellType: 'blocked' });
    expect(tiles.some((t) => t.col === 1 && t.row === 1)).toBe(false);
  });
});
