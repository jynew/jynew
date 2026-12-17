import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { describe, expect, it } from 'vitest';
import { SceneDefSchema, type SceneDef } from '../../core/schema/modSchema';
import { CharacterController, isWalkableSurfaceMesh } from '../character/CharacterController';
import { NavMeshPathfinder } from '../character/NavMeshPathfinder';

function makeDummySceneDef(
  spawn: { x: number; y: number; z: number },
  sceneGltfUrl?: string
): SceneDef {
  return SceneDefSchema.parse({
    id: 'test-bridge',
    name: 'Bridge Test',
    theme: 'village',
    groundSize: 120,
    sceneGltfUrl,
    spawnPoint: { ...spawn, rotY: 0 },
  });
}

describe('Walkable 3D surface snapping on arched bridges and indoor roofs', () => {
  it('excludes foliage, water, grass, outlines, and NPCs while allowing solid floors and bridges', () => {
    const root = new THREE.Group();

    const solidMat = new THREE.MeshLambertMaterial({ name: 'Bridge_02' });
    solidMat.userData = { jyx2Converted: 'static' };
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(2, 0.2, 6), solidMat);
    root.add(bridge);

    const leafBridgeMat = new THREE.MeshLambertMaterial({ name: 'Bridge_03' });
    leafBridgeMat.userData = { jyx2Converted: 'leaf' };
    const leafBridge = new THREE.Mesh(new THREE.BoxGeometry(2, 0.2, 6), leafBridgeMat);
    root.add(leafBridge);

    const treeLeafMat = new THREE.MeshLambertMaterial({ name: 'Tree_09_2' });
    treeLeafMat.userData = { jyx2Converted: 'leaf' };
    const tree = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2), treeLeafMat);
    root.add(tree);

    const waterMat = new THREE.MeshBasicMaterial({ name: 'Water' });
    waterMat.userData = { jyx2Converted: 'water' };
    const water = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), waterMat);
    root.add(water);

    const npcGroup = new THREE.Group();
    npcGroup.name = 'NPC';
    const npcMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), solidMat);
    npcGroup.add(npcMesh);
    root.add(npcGroup);

    const outlineMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), solidMat);
    outlineMesh.userData = { isJyx2Outline: true };
    root.add(outlineMesh);

    expect(isWalkableSurfaceMesh(bridge, root)).toBe(true);
    expect(isWalkableSurfaceMesh(leafBridge, root)).toBe(true);
    expect(isWalkableSurfaceMesh(tree, root)).toBe(false);
    expect(isWalkableSurfaceMesh(water, root)).toBe(false);
    expect(isWalkableSurfaceMesh(npcMesh, root)).toBe(false);
    expect(isWalkableSurfaceMesh(outlineMesh, root)).toBe(false);
  });

  it('stays on the ground floor beneath an indoor roof and beneath an overhead bridge', () => {
    const worldGroup = new THREE.Group();
    const sceneRoot = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: 0x888888 });
    mat.userData = { jyx2Converted: 'static' };

    // Ground floor at y = 0, indoor roof overhead at y = 2.8
    const floor = new THREE.Mesh(new THREE.BoxGeometry(20, 0.2, 20), mat);
    floor.position.set(0, -0.1, 0);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(20, 0.2, 20), mat);
    roof.position.set(0, 2.9, 0);
    sceneRoot.add(floor, roof);
    worldGroup.add(sceneRoot);

    const nav = new NavMeshPathfinder({
      vertices: [-10, 0, -10, 10, 0, -10, 10, 0, 10, -10, 0, 10],
      indices: [0, 1, 2, 0, 2, 3],
    });

    const controller = new CharacterController(worldGroup);
    const sceneDef = makeDummySceneDef({ x: 0, y: 0, z: 0 });
    void controller.initPlayer(sceneDef, 'hero', undefined, {
      visible: false,
      isCancelled: () => false,
    });
    controller.setNavMesh(nav);
    controller.setFloorTarget(sceneRoot);

    controller.navigateTo(new THREE.Vector3(0, 0, 6), false);
    for (let i = 0; i < 80; i++) {
      controller.update(0.02, i * 0.02, sceneDef, 0, true);
    }
    expect(controller.pos.z).toBeGreaterThan(4.5);
    expect(Math.abs(controller.pos.y)).toBeLessThan(0.15);
  });

  it('walks flush over the real 01_moqiaoshanzhuang Bridge_02 arch instead of sinking into the coarse NavMesh chord', async () => {
    const glbPath = path.resolve(
      __dirname,
      '../../../public/assets/jyx2-3d/scenes/sample/01_moqiaoshanzhuang.glb'
    );
    const metaPath = path.resolve(
      __dirname,
      '../../../public/assets/jyx2-3d/scenes/sample/01_moqiaoshanzhuang.meta.json'
    );
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const buf = fs.readFileSync(glbPath);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    const binOff = 20 + jsonLen + 8;
    const bin = binOff <= buf.length ? buf.subarray(binOff) : Buffer.alloc(0);

    const readBufferViewData = async (bvIdx: number): Promise<Buffer> => {
      const bv = gltf.bufferViews[bvIdx];
      const ext = bv.extensions?.EXT_meshopt_compression;
      if (ext) {
        await MeshoptDecoder.ready;
        const extBuf = gltf.buffers[ext.buffer];
        const srcBuf = extBuf.uri
          ? fs.readFileSync(path.resolve(path.dirname(glbPath), extBuf.uri))
          : bin;
        const slice = new Uint8Array(
          srcBuf.buffer,
          srcBuf.byteOffset + (ext.byteOffset || 0),
          ext.byteLength
        );
        const decoded = await MeshoptDecoder.decodeGltfBufferAsync!(
          ext.count,
          ext.byteStride,
          slice,
          ext.mode,
          ext.filter || 'NONE'
        );
        return Buffer.from(decoded.buffer, decoded.byteOffset, decoded.byteLength);
      }
      const bufDef = gltf.buffers[bv.buffer];
      const srcBuf = bufDef?.uri
        ? fs.readFileSync(path.resolve(path.dirname(glbPath), bufDef.uri))
        : bin;
      const start = bv.byteOffset || 0;
      return srcBuf.subarray(start, start + bv.byteLength);
    };

    const parentOf = new Map<number, number>();
    for (const [i, n] of (gltf.nodes as Array<{ children?: number[] }>).entries()) {
      for (const c of n.children ?? []) parentOf.set(c, i);
    }
    const getWorldMat = (idx: number) => {
      const chain: number[] = [];
      let cur: number | undefined = idx;
      while (cur !== undefined) {
        chain.push(cur);
        cur = parentOf.get(cur);
      }
      chain.reverse();
      const m = new THREE.Matrix4();
      for (const id of chain) {
        const n = gltf.nodes[id];
        const lm = new THREE.Matrix4();
        lm.compose(
          n.translation ? new THREE.Vector3(...n.translation) : new THREE.Vector3(),
          n.rotation ? new THREE.Quaternion(...n.rotation) : new THREE.Quaternion(),
          n.scale ? new THREE.Vector3(...n.scale) : new THREE.Vector3(1, 1, 1)
        );
        m.multiply(lm);
      }
      return m;
    };

    const bIdx = gltf.nodes.findIndex((n: { name?: string }) => n.name === 'Bridge_02');
    expect(bIdx).toBeGreaterThanOrEqual(0);
    const worldMat = getWorldMat(bIdx);
    const prim = gltf.meshes[gltf.nodes[bIdx].mesh].primitives[0];
    const posAcc = gltf.accessors[prim.attributes.POSITION];
    const posBvData = await readBufferViewData(posAcc.bufferView);
    const posOff = posAcc.byteOffset || 0;
    const posArr = new Float32Array(posAcc.count * 3);
    for (let i = 0; i < posAcc.count * 3; i++) posArr[i] = posBvData.readFloatLE(posOff + i * 4);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    if (prim.indices !== undefined) {
      const iAcc = gltf.accessors[prim.indices];
      const iBvData = await readBufferViewData(iAcc.bufferView);
      const iOff = iAcc.byteOffset || 0;
      const idxArr =
        iAcc.componentType === 5123 ? new Uint16Array(iAcc.count) : new Uint32Array(iAcc.count);
      for (let i = 0; i < iAcc.count; i++) {
        idxArr[i] =
          iAcc.componentType === 5123
            ? iBvData.readUInt16LE(iOff + i * 2)
            : iBvData.readUInt32LE(iOff + i * 4);
      }
      geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
    }

    const bridgeMat = new THREE.MeshLambertMaterial({ name: 'Bridge_02' });
    bridgeMat.userData = { jyx2Converted: 'static' };
    const bridgeMesh = new THREE.Mesh(geo, bridgeMat);
    bridgeMesh.name = 'Bridge_02';
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    worldMat.decompose(pos, quat, scl);
    bridgeMesh.position.copy(pos);
    bridgeMesh.quaternion.copy(quat);
    bridgeMesh.scale.copy(scl);

    const sceneRoot = new THREE.Group();
    sceneRoot.add(bridgeMesh);
    const worldGroup = new THREE.Group();
    worldGroup.add(sceneRoot);

    const nav = new NavMeshPathfinder(meta.navMesh, 8, meta.navObstacles);
    const controller = new CharacterController(worldGroup);
    const sceneDef = makeDummySceneDef(
      { x: -26.72, y: 0.25, z: 44.5 },
      '/assets/jyx2-3d/scenes/sample/01_moqiaoshanzhuang.glb'
    );
    void controller.initPlayer(sceneDef, 'hero', undefined, {
      visible: false,
      isCancelled: () => false,
    });
    controller.setNavMesh(nav);
    controller.setFloorTarget(sceneRoot);

    // Walk across the entire bridge from z=44.5 over the crown (z=51.5, y=3.22) to z=58.5
    controller.navigateTo(new THREE.Vector3(-26.72, 0.2, 58.5), false);
    let maxBridgeY = 0;
    let midBridgeY = 0;
    for (let i = 0; i < 200; i++) {
      controller.update(0.02, i * 0.02, sceneDef, 0, true);
      if (controller.pos.y > maxBridgeY) maxBridgeY = controller.pos.y;
      if (Math.abs(controller.pos.z - 51.5) < 0.35) {
        midBridgeY = Math.max(midBridgeY, controller.pos.y);
      }
    }

    // Coarse navMesh was only 1.47 at the bridge crown; real deck is 3.22!
    expect(midBridgeY).toBeGreaterThan(3.05);
    expect(maxBridgeY).toBeGreaterThan(3.1);
    expect(maxBridgeY).toBeLessThan(3.35);
    // And after crossing to the far side (z ~ 58.5), player descends cleanly back to ground level
    expect(controller.pos.z).toBeGreaterThan(57.5);
    expect(controller.pos.y).toBeLessThan(0.7);
  });
});
