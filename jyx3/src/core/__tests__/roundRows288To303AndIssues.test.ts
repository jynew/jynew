import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  applyFoliageBrushStroke,
  makeCustomFoliageSpeciesId,
} from '../editor/foliageBrush';
import {
  applyTerrainBrushStroke,
  createDefaultTerrainEdits,
  evaluateTerrainBrushProfile,
  TERRAIN_BRUSH_PRESETS,
  type TerrainHeightmapMask,
} from '../editor/terrainBrush';
import {
  applyWaterBrushStroke,
  createDefaultWaterConfig,
  isPointInPaintedWater,
  samplePaintedWaterHeight,
} from '../editor/waterBrush';
import { findAssetReferences } from '../mod/assetUsage';
import { extractPunctualLightsFromObject } from '../../engine/core/glbLights';
import {
  NAV_AREA_NORMAL,
  NAV_AREA_WATER,
  NavMeshPathfinder,
} from '../../engine/character/NavMeshPathfinder';
import { applyAiModPatch } from '../mod/aiModPatch';
import {
  prepareAiHistoryForRequest,
  runAiEditorTurn,
  type AiEditorAgentHost,
} from '../ai/aiEditorAgent';
import type { AiChatMessage, AiProviderSettings, FetchLike } from '../ai/aiChatProvider';
import { getRemainingMovePoints, type BattleUnit } from '../battle/battleEngine';
import { createBlankMod } from '../../data/blankMod';
import { deferShadowingSlotEvents } from '../../../scripts/jyx2ImportFixups';
import { readZipCentralDirectory } from '../../platform/modArchiveImport';

/** Builds a minimal valid uncompressed (STORE) ZIP file in memory for testing `readZipCentralDirectory`. */
function buildTestZip(files: Array<{ name: string; content: string }>): File {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const dataBytes = enc.encode(f.content);
    const lh = new Uint8Array(30 + nameBytes.length);
    const lhv = new DataView(lh.buffer);
    lhv.setUint32(0, 0x04034b50, true);
    lhv.setUint16(4, 20, true);
    lhv.setUint16(6, 0x0800, true);
    lhv.setUint16(8, 0, true); // STORE
    lhv.setUint32(18, dataBytes.length, true);
    lhv.setUint32(22, dataBytes.length, true);
    lhv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, dataBytes);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(cd.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint32(20, dataBytes.length, true);
    cdv.setUint32(24, dataBytes.length, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    cdParts.push(cd);

    offset += lh.length + dataBytes.length;
  }

  const cdStart = offset;
  let cdSize = 0;
  for (const p of cdParts) cdSize += p.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdStart, true);

  const totalLen = cdStart + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const p of [...localParts, ...cdParts, eocd]) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return new File([out], 'test-mod.zip', { type: 'application/zip' });
}

describe('Round Rows 288-303 & GitHub Issues #1548-#1556 Regressions', () => {
  it('#1548 extracts KHR_lights_punctual lights from GLB root and supports AI upsertLight/deleteLight', () => {
    const root = new THREE.Group();
    const lamp = new THREE.PointLight('#ffaa55', 6, 18, 2);
    lamp.name = 'LanternPoint';
    lamp.position.set(3, 4, -2);
    const spot = new THREE.SpotLight('#ffffff', 8, 25, Math.PI / 5, 0.4, 1.5);
    spot.name = 'StageSpot';
    spot.position.set(0, 6, 0);
    root.add(lamp, spot);

    const extracted = extractPunctualLightsFromObject(root, {
      sourceGltfUrl: 'assets/scenes/demo.glb',
      strip: true,
    });
    expect(extracted.length).toBe(2);
    expect(extracted[0].type).toBe('point');
    expect(extracted[0].position.x).toBeCloseTo(3, 2);
    expect(extracted[1].type).toBe('spot');
    expect(extracted[1].angleDeg).toBeGreaterThan(25);
    // Original lights stripped from scene so EnvironmentRig manages budgeted light instances
    expect(root.children.filter((c) => (c as THREE.Light).isLight).length).toBe(0);

    const mod = createBlankMod();
    const sceneId = mod.scenes[0].id;
    const upsertRes = applyAiModPatch(mod, {
      summary: 'add custom lantern light',
      operations: [
        {
          op: 'upsertLight',
          sceneId,
          light: {
            id: 'light_lantern_1',
            name: '客栈灯笼',
            type: 'point',
            position: { x: 1, y: 3, z: 2 },
            color: '#ffcc88',
            intensity: 4,
            distance: 14,
          },
        },
      ],
    });
    expect(upsertRes.ok).toBe(true);
    if (!upsertRes.ok) return;
    expect(upsertRes.mod.scenes[0].lights?.some((l) => l.id === 'light_lantern_1')).toBe(true);

    const delRes = applyAiModPatch(upsertRes.mod, {
      summary: 'delete custom light',
      operations: [{ op: 'deleteLight', sceneId, lightId: 'light_lantern_1' }],
    });
    expect(delRes.ok).toBe(true);
    if (!delRes.ok) return;
    expect(delRes.mod.scenes[0].lights?.length ?? 0).toBe(0);
  });

  it('#1549 scatters custom 3D model foliage layers and tracks asset references', () => {
    const modelPath = 'assets/models/pine_tree.glb';
    const speciesId = makeCustomFoliageSpeciesId(modelPath);
    const foliage = {
      layers: [] as Array<{
        speciesId: string;
        gltfUrl?: string;
        instances: [number, number, number, number, number][];
      }>,
    };

    const res = applyFoliageBrushStroke(foliage, {
      mode: 'scatter',
      worldX: 0,
      worldZ: 0,
      radius: 5,
      density: 6,
      scaleMin: 0.8,
      scaleMax: 1.2,
      speciesIds: [speciesId],
      customGltfUrls: { [speciesId]: modelPath },
      sampleY: () => 0,
      seed: 42,
    });
    expect(res.changed).toBe(true);
    expect(res.added).toBeGreaterThan(0);
    expect(foliage.layers[0].gltfUrl).toBe(modelPath);

    const mod = createBlankMod();
    mod.scenes[0].foliage = foliage;
    const refs = findAssetReferences(mod, { path: modelPath });
    expect(refs.length).toBe(1);
    expect(refs[0].entityId).toBe(mod.scenes[0].id);
  });

  it('#1550 paints water, auto-carves riverbed, paints sandy banks, and blocks NavMesh unless bridge/boat', () => {
    const bounds = { minX: -32, maxX: 32, minZ: -32, maxZ: 32 };
    const water = createDefaultWaterConfig(bounds, 64);
    const edits = createDefaultTerrainEdits(bounds, 64);

    const res = applyWaterBrushStroke(water, edits, {
      mode: 'paint',
      worldX: 0,
      worldZ: 0,
      radius: 4,
      waterLevelY: 0,
      autoCarve: true,
      carveDepth: 1.6,
      paintBankSand: true,
      sampleBaseTerrainY: () => 0.1,
    });
    expect(res.changed).toBe(true);
    expect(res.waterChanged).toBe(true);
    expect(res.terrainHeightChanged).toBe(true);
    expect(res.terrainSplatChanged).toBe(true);
    expect(samplePaintedWaterHeight(water, 0, 0)).toBeCloseTo(0, 2);
    expect(isPointInPaintedWater(water, 0, 0)).toBe(true);
    expect(edits.heightDeltas['32,32']).toBeLessThan(-1.0);

    const nav = new NavMeshPathfinder(null);
    nav.setBaseGroundBounds({ halfSize: 32, defaultY: 0 });
    nav.setPaintedWater(water);

    expect(nav.sampleAt(0, 0, 0, NAV_AREA_NORMAL).inside).toBe(false);
    expect(nav.sampleAt(0, 0, 0, NAV_AREA_WATER).inside).toBe(true);
    expect(nav.sampleAt(10, 10, 0, NAV_AREA_NORMAL).inside).toBe(true);

    // Painting a manual walkable bridge cell over (0, 0) lets land actors cross
    nav.setWalkableOverrides({
      cellSize: 1,
      cells: { '0,0': 'walkable' },
      autoUpdateFromObstacles: true,
    });
    expect(nav.sampleAt(0.2, 0.2, 0, NAV_AREA_NORMAL).inside).toBe(true);

    // Erasing water lifts carved riverbed back up
    const eraseRes = applyWaterBrushStroke(water, edits, {
      mode: 'erase',
      worldX: 0,
      worldZ: 0,
      radius: 5,
      waterLevelY: 0,
      restoreTerrainOnErase: true,
    });
    expect(eraseRes.waterChanged).toBe(true);
    expect(isPointInPaintedWater(water, 0, 0)).toBe(false);
  });

  it('#1551 evaluates mountain brush shapes, rotation, elongation, and custom grayscale heightmap masks', () => {
    expect(TERRAIN_BRUSH_PRESETS.length).toBeGreaterThanOrEqual(6);

    expect(evaluateTerrainBrushProfile(0, 0, { shape: 'plateau', plateauTopRatio: 0.6 })).toBeCloseTo(1, 3);
    expect(evaluateTerrainBrushProfile(0.4, 0, { shape: 'plateau', plateauTopRatio: 0.6 })).toBeCloseTo(1, 3);
    expect(evaluateTerrainBrushProfile(1.05, 0, { shape: 'plateau', plateauTopRatio: 0.6 })).toBe(0);

    const ridgeX0 = evaluateTerrainBrushProfile(0.8, 0, { shape: 'ridge', aspect: 2.0, angleDeg: 0 });
    const ridgeZ0 = evaluateTerrainBrushProfile(0, 0.8, { shape: 'ridge', aspect: 2.0, angleDeg: 0 });
    expect(ridgeX0).toBeGreaterThan(ridgeZ0);

    const ridgeX90 = evaluateTerrainBrushProfile(0.8, 0, { shape: 'ridge', aspect: 2.0, angleDeg: 90 });
    const ridgeZ90 = evaluateTerrainBrushProfile(0, 0.8, { shape: 'ridge', aspect: 2.0, angleDeg: 90 });
    expect(ridgeZ90).toBeGreaterThan(ridgeX90);

    const customMask: TerrainHeightmapMask = {
      id: 'hm_test',
      name: 'Peak',
      size: 4,
      values: [
        0, 0, 0, 0,
        0, 1, 1, 0,
        0, 1, 1, 0,
        0, 0, 0, 0,
      ],
    };
    const centerVal = evaluateTerrainBrushProfile(0, 0, { shape: 'custom', customMask });
    const edgeVal = evaluateTerrainBrushProfile(0.95, 0.95, { shape: 'custom', customMask });
    expect(centerVal).toBeGreaterThan(0.9);
    expect(edgeVal).toBeLessThan(0.1);

    const edits = createDefaultTerrainEdits({ minX: -20, maxX: 20, minZ: -20, maxZ: 20 }, 40);
    const stampRes = applyTerrainBrushStroke(edits, {
      mode: 'raise',
      worldX: 0,
      worldZ: 0,
      radius: 6,
      strength: 0.8,
      shape: 'custom',
      customMask,
      stampMode: true,
    });
    expect(stampRes.heightChanged).toBe(true);
    expect(edits.heightDeltas['20,20']).toBeGreaterThan(0.8);
  });

  it('Row 292 computes remaining move points accurately after partial movement', () => {
    const mod = createBlankMod();
    const unit = {
      role: { qinggong: 60, hurt: 0 },
      movedSteps: 2,
    } as unknown as BattleUnit;
    const rem = getRemainingMovePoints(unit, mod);
    const full = getRemainingMovePoints({ ...unit, movedSteps: 0 } as unknown as BattleUnit, mod);
    expect(full - rem).toBe(2);
    expect(rem).toBeGreaterThanOrEqual(0);
  });

  it('Row 293 stitches collinear T-junction NavMesh edges across split doorway panels', () => {
    const nav = new NavMeshPathfinder({
      vertices: [
        -4, 0, -4,  4, 0, -4,  4, 0, 0,  -4, 0, 0,
        -1, 0, 0,   1, 0, 0,   1, 0, 4,  -1, 0, 4,
      ],
      indices: [
        0, 1, 2, 0, 2, 3,
        4, 5, 6, 4, 6, 7,
      ],
    });
    const path = nav.findPath(new THREE.Vector3(0, 0, -2.5), new THREE.Vector3(0, 0, 2.5));
    expect(path.length).toBeGreaterThan(0);
    const last = path[path.length - 1];
    expect(last.distanceTo(new THREE.Vector3(0, 0, 2.5))).toBeLessThan(0.2);
  });

  it('Row 298 parses streaming ZIP central directory cleanly', async () => {
    const zipFile = buildTestZip([
      { name: 'my-mod/mod.manifest.json', content: '{"schemaVersion":"1.0.0"}' },
      { name: 'my-mod/assets/models/hero.glb', content: 'glTF' },
    ]);
    const entries = await readZipCentralDirectory(zipFile);
    expect(entries.length).toBe(2);
    expect(entries[0].name).toBe('my-mod/mod.manifest.json');
    expect(entries[1].uncompressedSize).toBe(4);
  });

  it('Row 301 detects TS modifyEvent references when deferring shadowing slot events', () => {
    const mod = createBlankMod();
    mod.scenes[0].id = '0';
    mod.scenes[0].npcs = [
      {
        id: 'npc_0_1_0',
        characterId: mod.characters[0].id,
        position: { x: 0, y: 0, z: 0 },
        rotY: 0,
        interactRadius: 2.5,
        hiddenByDefault: false,
        eventIndex: 1,
        eventId: 'events/1',
        entityKind: 'npc',
        scale: { x: 1, y: 1, z: 1 },
        targetNodePaths: ['Level/Dynamic/1'],
      },
      {
        id: 'npc_0_3_1',
        characterId: mod.characters[0].id,
        position: { x: 0.1, y: 0, z: 0.1 },
        rotY: 0,
        interactRadius: 2.5,
        hiddenByDefault: false,
        eventIndex: 3,
        eventId: 'events/4',
        entityKind: 'npc',
        scale: { x: 1, y: 1, z: 1 },
        targetNodePaths: ['Level/Dynamic/3'],
      },
    ];
    const tsScripts = {
      'events/1': `export async function run(ctx) { ctx.modifyEvent(0, 3, -1, -1, 4); }`,
    };
    const cleared = deferShadowingSlotEvents(mod.scenes, {}, tsScripts);
    expect(cleared).toBe(1);
    expect(mod.scenes[0].npcs[0].eventId).toBe('events/1');
    expect(mod.scenes[0].npcs[1].eventId).toBeUndefined();
  });

  it('Row 302 repairs orphaned tool history and emits checkpoint summary at step limit', async () => {
    const brokenHistory: AiChatMessage[] = [
      { role: 'user', content: 'start' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'tc1', name: 'get_mod_overview', arguments: {} }],
      },
      { role: 'user', content: 'continue' },
    ];
    const repaired = prepareAiHistoryForRequest(brokenHistory);
    expect(repaired.some((m) => m.role === 'tool' && m.toolCallId === 'tc1')).toBe(true);

    const mod = createBlankMod();
    const host: AiEditorAgentHost = {
      getMod: () => mod,
      getEditorContext: () => ({ activeTab: 'scene', selectedSceneId: mod.startSceneId }),
      applyMod: () => {},
    };
    const settings: AiProviderSettings = {
      provider: 'openai',
      apiKey: 'test-key',
      baseUrl: 'https://example.invalid',
      model: 'gpt-test',
    };
    let calls = 0;
    const mockFetch: FetchLike = async () => {
      calls++;
      if (calls === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [
                    {
                      id: 'call_1',
                      type: 'function',
                      function: { name: 'get_mod_overview', arguments: '{}' },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: '已完成概览检查，可继续后续步骤。',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const result = await runAiEditorTurn({
      settings,
      host,
      history: [{ role: 'user', content: 'check overview' }],
      maxSteps: 1,
      fetchImpl: mockFetch,
    });
    expect(result.stoppedAtStepLimit).toBe(true);
    expect(result.messages[result.messages.length - 1].role).toBe('assistant');
  });
});
