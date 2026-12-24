import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isPointInsideTrigger } from '../../engine/WuxiaEngine';
import type { ModPackage } from '../schema/modSchema';

describe('Row 162: JYX2 Heilongtan (scene 21) stone road & rectangular enter triggers', () => {
  it('patches 21_heilongtan.glb with hiddenByDefault Level/Bake/Static/stone (233 children)', () => {
    const glbPath = path.resolve(process.cwd(), 'public/assets/jyx2-3d/scenes/jyx2/21_heilongtan.glb');
    if (!fs.existsSync(glbPath)) return;
    const buf = fs.readFileSync(glbPath);
    expect(buf.readUInt32LE(0)).toBe(0x46546c67);
    expect(buf.readUInt32LE(8)).toBe(buf.length);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
    const referenced = new Set<number>();
    for (const n of gltf.nodes) for (const c of n.children ?? []) referenced.add(c);
    let candidates = gltf.nodes.map((_: unknown, i: number) => i).filter((i: number) => !referenced.has(i));
    let stoneIdx = -1;
    for (const seg of ['Level', 'Bake', 'Static', 'stone']) {
      stoneIdx = candidates.find((i: number) => gltf.nodes[i]?.name === seg) ?? -1;
      expect(stoneIdx).toBeGreaterThanOrEqual(0);
      candidates = gltf.nodes[stoneIdx].children ?? [];
    }
    const stone = gltf.nodes[stoneIdx];
    expect(stone.extras?.hiddenByDefault).toBe(true);
    expect(stone.children).toHaveLength(233);
    const firstChild = gltf.nodes[stone.children[0]];
    expect(typeof firstChild.mesh).toBe('number');
    const prim = gltf.meshes[firstChild.mesh]?.primitives?.[0];
    expect(prim).toBeTruthy();

    // Verify vertex/index buffer integrity (Row 221-2: must not contain stripped/corrupted meshopt bytes).
    const posAcc = gltf.accessors[prim.attributes.POSITION];
    const posBv = gltf.bufferViews[posAcc.bufferView];
    expect(posBv).toBeTruthy();
    const posExt = posBv.extensions?.EXT_meshopt_compression;
    if (posExt) {
      const extBuf = gltf.buffers[posExt.buffer];
      expect(typeof extBuf?.uri).toBe('string');
      const absExt = path.resolve(path.dirname(glbPath), extBuf.uri);
      expect(fs.existsSync(absExt)).toBe(true);
      const extStat = fs.statSync(absExt);
      expect((posExt.byteOffset ?? 0) + posExt.byteLength).toBeLessThanOrEqual(extStat.size);
      expect(gltf.extensionsUsed).toContain('EXT_meshopt_compression');
    } else {
      const binStart = 20 + jsonLen + 8;
      const idxAcc = gltf.accessors[prim.indices];
      const idxBv = gltf.bufferViews[idxAcc.bufferView];
      const start = binStart + (idxBv.byteOffset ?? 0) + (idxAcc.byteOffset ?? 0);
      for (let i = 0; i < idxAcc.count; i++) {
        expect(buf.readUInt16LE(start + i * 2)).toBeLessThan(posAcc.count);
      }
    }
  });

  it('uses non-overlapping rectangular halfExtents so event 416 does not immediately trigger 434', () => {
    const modPath = path.resolve(process.cwd(), 'public/mods/jyx2.json');
    if (!fs.existsSync(modPath)) return;
    const mod = JSON.parse(fs.readFileSync(modPath, 'utf8')) as ModPackage;
    const sc21 = mod.scenes.find((s) => s.id === '21')!;
    const trig0 = sc21.triggers.find((t) => t.eventIndex === 0)!;
    const npc3 = sc21.npcs.find((n) => n.eventIndex === 3)!;
    const npc5 = sc21.npcs.find((n) => n.eventIndex === 5)!;
    expect(trig0.halfExtents).toEqual({ x: 7.5, z: 0.5 });
    expect(npc3.halfExtents).toEqual({ x: 10, z: 0.5 });
    expect(npc5.halfExtents).toEqual({ x: 10, z: 0.5 });

    // Walking near the entrance (4.7, 40.4) must NOT trigger 416 early
    expect(isPointInsideTrigger(4.7, 40.4, trig0, 0)).toBe(false);
    // Walking onto trigger 0 (4.7, 32.53) triggers 416 and does NOT overlap npc 5 (434)
    expect(isPointInsideTrigger(4.7, 32.53, trig0, 0)).toBe(true);
    expect(
      isPointInsideTrigger(4.7, 32.53, { position: npc5.position, radius: npc5.interactRadius, halfExtents: npc5.halfExtents }, 0)
    ).toBe(false);
    // Walking back to the exit bar (4.7, 40.38) triggers 434 cleanly
    expect(
      isPointInsideTrigger(4.7, 40.38, { position: npc5.position, radius: npc5.interactRadius, halfExtents: npc5.halfExtents }, 0)
    ).toBe(true);
  });
});
