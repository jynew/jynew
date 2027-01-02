import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SceneDefSchema } from '../../core/schema/modSchema';
import type { Jyx2SceneMeta } from '../core/types';
import { packWorldTerrain, unpackWorldTerrain } from '../pipeline/WorldHeightField';
import { addWorldLandmarks, revealMapPlayer, worldCaveTarget, worldPlaces } from '../pipeline/WorldLandmarks';
import { decodeWorldTerrain, detailedWorldTerrain, tileWorldTerrain } from '../pipeline/WorldTerrain';
import {
  applyNativeWuxiaMaterials,
  checkActorOccludedFromCamera,
  checkActorOcclusion,
  patchStylizedWuxiaLambert,
} from '../pipeline/NativeMaterialSystem';
import { upgradeTerrainMaterial } from '../pipeline/NativeTerrainSystem';

function heights(n: number) {
  const samples = new Uint16Array((n + 1) ** 2).fill(5000);
  for (let z = 1; z < n; z++) {
    for (let x = 1; x < n; x++) {
      if (Math.abs(z - n / 2) + Math.abs(x - n / 2) < n / 3) {
        samples[z * (n + 1) + x] += (x * 7 + z * 3) % 4 * 250;
      }
    }
  }
  return samples;
}

const down = (x: number, z: number) =>
  new THREE.Raycaster(new THREE.Vector3(x, 25, z), new THREE.Vector3(0, -1, 0));

describe('adaptive world surface', () => {
  it('preserves transferred buffers, bounds and post-edit normals of the full surface', () => {
    const packed = packWorldTerrain(heights(64), 64, 256);
    const decoded = unpackWorldTerrain(packed, 256)!;
    const { positions, uvs, indices } = decoded;
    const transferred = structuredClone(decoded, { transfer: [positions.buffer, uvs.buffer, indices.buffer] });
    const geo = decodeWorldTerrain(transferred, 256)!;
    expect(decodeWorldTerrain(transferred, 480)).toBeNull();
    expect(geo.getAttribute('position').array).toBe(transferred.positions);
    expect(geo.getAttribute('uv').array).toBe(transferred.uvs);
    expect(geo.index!.array).toBe(transferred.indices);
    const original = decodeWorldTerrain(packed, 256)!;
    expect(geo.index!.array).toEqual(original.index!.array);
    // Match a landmark changing the ridge before normals and bounds are built.
    for (const g of [original, geo]) g.getAttribute('position').setY(5, 9.327);
    original.computeVertexNormals();
    original.computeBoundingBox();
    const terrain = new THREE.Mesh();
    tileWorldTerrain(terrain, geo);
    expect(geo.getAttribute('normal').array).toEqual(original.getAttribute('normal').array);
    expect(geo.boundingBox).toEqual(original.boundingBox);
    expect(down(-120, 116).intersectObject(terrain)[0].point)
      .toEqual(down(-120, 116).intersectObject(new THREE.Mesh(original))[0].point);
  });

  it('preserves small ledges, the GLB UV orientation and shared edges across levels of detail', () => {
    const n = 32;
    const h = heights(n);
    h[3 * (n + 1) + 5] = 5080;
    const packed = packWorldTerrain(h, n, n, [{ x: -5, z: 3 }]);
    const geo = decodeWorldTerrain(packed, n)!;
    const pos = geo.getAttribute('position'), uv = geo.getAttribute('uv');
    const indices = geo.index!.array;
    expect(pos.count).toBeLessThan(h.length);
    expect(down(-5, 3).intersectObject(new THREE.Mesh(geo))[0].point.y).toBeCloseTo(5.08);
    for (let i = 0; i < pos.count; ++i) {
      expect(Math.abs(uv.getX(i) + pos.getX(i) / n)).toBeLessThan(1e-6);
      expect(uv.getY(i)).toBeCloseTo(1 - pos.getZ(i) / n);
    }
    const edges = new Map<number, number>();
    let area = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const twiceArea = (pos.getZ(b) - pos.getZ(a)) * (pos.getX(c) - pos.getX(a))
        - (pos.getX(b) - pos.getX(a)) * (pos.getZ(c) - pos.getZ(a));
      expect(twiceArea).toBeGreaterThan(0);
      area += twiceArea / 2;
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        const key = Math.min(u, v) * pos.count + Math.max(u, v);
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    expect(area).toBe(n * n);
    for (const [edge, count] of edges) {
      const a = Math.floor(edge / pos.count), b = edge % pos.count;
      const boundary = [0, -n].some(x => pos.getX(a) === x && pos.getX(b) === x) ||
        [0, n].some(z => pos.getZ(a) === z && pos.getZ(b) === z);
      expect(count).toBe(boundary ? 1 : 2);
    }
  });

  it('rejects corrupt trees, invalid dimensions and companions for a different map', () => {
    const data = packWorldTerrain(heights(16), 16, 16);
    expect(decodeWorldTerrain(data.subarray(0, data.length - 2), 16)).toBeNull();
    expect(decodeWorldTerrain(data, 480)).toBeNull();
    expect(decodeWorldTerrain(new Uint16Array([8, 16, 0, 0, 0, 0, 0, 0]), 16)).toBeNull();
    expect(() => packWorldTerrain(heights(15), 15, 16)).toThrow(RangeError);
    expect(() => packWorldTerrain(heights(8), 16, 16)).toThrow(RangeError);
    expect(() => packWorldTerrain(heights(16).fill(65535), 16, 16)).toThrow(RangeError);
  });

  it('culls a single draw without losing offscreen ground hits or uploading a stationary view again', () => {
    const geo = decodeWorldTerrain(packWorldTerrain(heights(128), 128, 128), 128)!;
    const full = new THREE.Mesh(geo.clone());
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial());
    tileWorldTerrain(mesh, geo);
    const camera = new THREE.OrthographicCamera(-3, 3, 3, -3, .1, 50);
    const render = (x: number) => {
      camera.position.set(x, 25, 62);
      camera.rotation.x = -Math.PI * .5;
      camera.updateMatrixWorld();
      mesh.onBeforeRender({} as never, new THREE.Scene(), camera, geo, mesh.material, null as never);
    };
    render(52);
    expect(geo.drawRange.count).toBe(0);
    render(-65);
    const viewIndices = () => geo.index!.array.slice(
      geo.drawRange.start, geo.drawRange.start + geo.drawRange.count,
    );
    const left = viewIndices();
    const buffer = geo.index!;
    const version = buffer.version;
    expect(geo.drawRange.count).toBeGreaterThan(0);
    expect(geo.drawRange.count).toBeLessThan(geo.index!.count / 2);
    render(-65);
    expect(geo.index!.version).toBe(version);
    render(-15);
    expect(geo.index!.version).toBeGreaterThan(version);
    expect(geo.drawRange.start).toBe(left.length);
    const right = viewIndices();
    let wraps = 0;
    for (let i = 0; i < 100; ++i) {
      const oldEnd = geo.drawRange.start + geo.drawRange.count;
      render(i % 2 ? -15 : -65);
      const expected = i % 2 ? right : left;
      const { start, count } = geo.drawRange;
      if (start === 0) wraps++;
      expect(geo.index).toBe(buffer);
      expect(start).toBe(oldEnd + count <= buffer.count ? oldEnd : 0);
      expect(buffer.updateRanges).toEqual([{ start, count }]);
      expect(count).toBe(expected.length);
      expect(viewIndices().every((v, j) => v === expected[j])).toBe(true);
    }
    expect(wraps).toBeGreaterThan(0);
    for (const x of [-15.32, -43.74, -59.97, -88.12, -127.71]) {
      const cast = down(x, 62.36);
      const hit = cast.intersectObject(mesh)[0];
      const expected = cast.intersectObject(full)[0];
      expect(hit.object).toBe(mesh);
      expect(hit.point.distanceTo(expected.point)).toBeLessThan(1e-6);
      expect(hit.face?.normal.y).toBeCloseTo(expected.face!.normal.y);
      expect(hit.uv!.distanceTo(expected.uv!)).toBeLessThan(1e-6);
      cast.far = 2;
      expect(cast.intersectObject(mesh)).toHaveLength(0);
    }
  });
});

function compile(material: THREE.Material) {
  const shader = { ...THREE.ShaderLib.lambert, uniforms: {} as Record<string, THREE.IUniform> };
  material.onBeforeCompile(shader as never, {} as never);
  return shader;
}

afterEach(() => vi.restoreAllMocks());

describe('world landmarks', () => {
  it.each([1, 2])('stops on cancellation at terrain checkpoint %i', async stop => {
    const scene = SceneDefSchema.parse({ id: '1000', name: '大地图', isWorldMap: true });
    const meta = { camera: { offset: { x: 0, y: 10, z: 10 } }, portals: [] } as unknown as Jyx2SceneMeta;
    const terrain = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshLambertMaterial());
    const detailed = new THREE.PlaneGeometry(10, 10, 4, 4);
    let stages = 0;
    const result = await addWorldLandmarks(scene, meta, new THREE.Group(), new THREE.Group(),
      terrain, new Set(), detailed, async () => ++stages === stop);
    expect(result).toBeNull();
    expect(stages).toBe(stop);
    expect(terrain.geometry === detailed).toBe(stop === 2);
  });

  it('only shifts a label if its roof lies under the text and has no edited parts', async () => {
    const position = { x: -3, y: 5, z: 9 };
    const scene = SceneDefSchema.parse({
      id: '1000', name: '大地图', isWorldMap: true,
      portals: [{ id: 'p', label: '南贤居', position, targetSceneId: '64' }],
    });
    const meta = {
      camera: { offset: { x: 0, y: 10, z: 10 } },
      portals: [{ name: '南贤居', ...position }],
    } as Jyx2SceneMeta;
    const places = new THREE.Group(), place = new THREE.Group();
    place.name = '64_南贤居';
    const house = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    house.position.set(-3, 9, 9);
    place.add(house);
    places.add(place);
    const height = async (protectedSet = new Set<THREE.Object3D>()) =>
      (await addWorldLandmarks(scene, meta, places, new THREE.Group(), new THREE.Mesh(), protectedSet))?.get('p');
    expect(await height()).toBeGreaterThan(9.5);
    expect(await height(new Set([house]))).toBeUndefined();
    house.position.x -= 2.5;
    expect(await height()).toBeUndefined();
  });

  it('rebuilds ledges from the unmodified building footprint if a companion is absent', async () => {
    const terrain = new THREE.Mesh(new THREE.PlaneGeometry(480, 480, 12, 12));
    const pos = terrain.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; ++i) pos.setXYZ(i, -40 * (i % 13), 5, 40 * Math.floor(i / 13));
    const group = new THREE.Group(), places = new THREE.Group();
    group.name = '64_南贤居';
    const house = new THREE.Mesh(new THREE.BoxGeometry(1, .5, 1));
    house.position.set(-322, 8.25, 387);
    group.add(house);
    places.add(group);
    const portals = [{ x: -324, z: 388 }];
    expect(detailedWorldTerrain(terrain, null, places, new Set(), portals)).toBeNull();
    terrain.userData.jyx2Terrain = true;
    const fallback = detailedWorldTerrain(terrain, null, places, new Set(), portals);
    expect(fallback).not.toBeNull();
    const root = new THREE.Group(), trees = new THREE.Group();
    trees.name = 'TerrainTrees';
    const tree = new THREE.Object3D(), edited = new THREE.Object3D();
    tree.position.set(-325, 5.6, 387);
    edited.position.copy(tree.position);
    trees.add(tree, edited);
    root.add(terrain, places, trees);
    await addWorldLandmarks(SceneDefSchema.parse({ id: '1000', name: '大地图' }), {
      camera: { offset: { x: 0, y: 10, z: 10 } },
    } as Jyx2SceneMeta, places, root, terrain, new Set([edited]), fallback);
    expect(tree.position.y).toBeCloseTo(5);
    expect(edited.position.y).toBe(5.6);
    for (const x of [-322.4, -322, -321.6]) {
      const y = down(x, 387.2).intersectObject(terrain)[0].point.y;
      expect(y).toBeCloseTo(8.025, 1);
    }
    expect(house.position.y).toBe(8.25);
    expect(down(-325, 387).intersectObject(terrain)[0].point.y).toBeCloseTo(5);
  });

  it.each([
    ['唐诗山洞', '65', .3], ['闯王山洞', '5', -2], ['神秘山洞', '41', .05],
    ['金蛇山洞', '46', -.3], ['冰蚕山洞', '66', -.1],
  ] as const)('keeps %s on its own mountain when a second ridge blocks the camera', async (name, id, slope) => {
    const position = { x: -8, y: 5.5, z: 8 };
    const scene = SceneDefSchema.parse({
      id: '1000', name: '大地图', isWorldMap: true,
      portals: [{ id: 'p', label: name, targetSceneId: id, position }],
    });
    const meta = {
      sceneName: '1000_daditu', camera: { offset: { x: 0, y: 9.56, z: 10.63 } },
      portals: [{ name, ...position }],
    } as Jyx2SceneMeta;
    const n = 128, heights = new Uint16Array((n + 1) ** 2);
    for (let z = 0; z <= n; z++) {
      const v = z * 16 / n - position.z;
      const back = Math.min(2.8, (id === '5' ? 1 : 1.8) - (v - slope) * 2);
      const front = 3.65 * (1 - Math.abs(v - 3));
      heights.fill(Math.round(5000 + 1000 * Math.max(0, back, front)), z * (n + 1), (z + 1) * (n + 1));
    }
    const geo = decodeWorldTerrain(packWorldTerrain(heights, n, 16, [position]), 16)!;
    const unmodified = new THREE.Mesh(geo.clone());
    const terrain = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial());
    const root = new THREE.Group(), places = new THREE.Group();
    places.name = 'Static';
    await addWorldLandmarks(scene, meta, places, root, terrain, new Set(), geo);
    const center = root.getObjectByName('WorldCave')!.position;
    expect(center.z - position.z).toBeCloseTo(slope, 1);
    expect(Math.abs(center.x - position.x)).toBeLessThan(.65);
    const eye = new THREE.Vector3(-8, 14.6, 8 + 10.63 + 7.6);
    const ray = new THREE.Raycaster(eye, center.clone().sub(eye).normalize());
    expect(ray.intersectObject(unmodified)[0].point.z).toBeGreaterThan(position.z + 2);
    const hit = ray.intersectObject(terrain)[0];
    expect(hit.point.distanceTo(center)).toBeLessThan(.001);
    expect(worldCaveTarget(hit)?.toArray()).toEqual([-8, 5.5, 8]);
    const firstRidge = down(center.x, position.z + 3).intersectObject(terrain)[0];
    expect(firstRidge.point.y).toBeGreaterThan(6.8);
    expect(worldCaveTarget(firstRidge)).toBeUndefined();
  });

  it('excavates a real recess in the slope, preserving the rim, walking surface and trigger', async () => {
    const position = { x: -8, y: 5.5, z: 8 };
    const scene = SceneDefSchema.parse({
      id: '1000', name: '大地图', isWorldMap: true,
      portals: [{ id: 'p', label: '神雕山洞', targetSceneId: '7', position }],
    });
    const meta = {
      sceneName: '1000_daditu', camera: { offset: { x: 0, y: 10, z: 10 } },
      portals: [{ name: '神雕山洞', ...position }],
    } as Jyx2SceneMeta;
    const root = new THREE.Group(), places = new THREE.Group();
    places.name = 'Static';
    root.add(places);
    expect(worldPlaces(root, meta)).toBeNull();
    const marker = new THREE.Group();
    marker.name = '64_南贤居';
    places.add(marker);
    expect(worldPlaces(root, meta)).toBe(places);
    const n = 64, h = new Uint16Array((n + 1) ** 2).fill(5000);
    // A cliff just behind flat walkable terrain.
    h.fill(6900, 0, 32 * (n + 1));
    const geo = decodeWorldTerrain(packWorldTerrain(h, n, 16), 16)!;
    const terrain = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial());
    terrain.material.userData.terrainTiles = [];
    const before = geo.getAttribute('position').array.slice();
    await addWorldLandmarks(scene, meta, places, root, terrain, new Set(), geo);
    const cavity = root.getObjectByName('WorldCave') as THREE.Mesh;
    expect(cavity).toBeInstanceOf(THREE.Mesh);
    const surface = cavity.geometry.getAttribute('position');
    const light = cavity.geometry.getAttribute('exposure');
    const axis = new THREE.Vector3(0, 1, 1).normalize(), point = new THREE.Vector3();
    let depth = 0, rim = 0;
    for (let i = 0; i < surface.count; i++) {
      point.fromBufferAttribute(surface, i);
      if (light.getX(i) < .1) depth = Math.max(depth, -point.dot(axis));
      if (light.getX(i) === 1) rim++;
    }
    expect(depth).toBeGreaterThan(.35);
    expect(rim).toBeGreaterThan(0);
    // Every exposed edge of the excavation must match an edge still drawn
    // by the mountain. This catches cracks, T-junctions and an uncut lid.
    const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, .1, 50);
    camera.position.set(-8, 25, 8);
    camera.rotation.x = -Math.PI * .5;
    camera.updateMatrixWorld();
    terrain.onBeforeRender({} as never, new THREE.Scene(), camera, geo, terrain.material, null as never);
    expect(geo.drawRange.count).toBeLessThan(geo.index!.count);
    const edges = new Map<string, number>();
    for (const mesh of [terrain, cavity]) {
      const g = mesh.geometry, indices = g.index!.array;
      const vertices = g.getAttribute('position');
      const keys = Array.from({ length: vertices.count }, (_, i) =>
        point.fromBufferAttribute(vertices, i).add(mesh.position).toArray().map(v => Math.round(v * 1e5)).join(','));
      const end = Math.min(indices.length, g.drawRange.start + g.drawRange.count);
      for (let i = g.drawRange.start; i < end; i++) {
        const a = keys[indices[i]], b = keys[indices[i % 3 === 2 ? i - 2 : i + 1]];
        const key = a < b ? a + ':' + b : b + ':' + a;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    for (const [edge, count] of edges) {
      if (count === 2) continue;
      const [a, b] = edge.split(':').map(key => key.split(',').map(Number));
      expect(count).toBe(1);
      expect((a[0] === b[0] && [0, -1600000].includes(a[0])) ||
        (a[2] === b[2] && [0, 1600000].includes(a[2]))).toBe(true);
    }
    expect(compile(cavity.material as THREE.Material).fragmentShader).toContain('vExposure');
    expect(geo.getAttribute('position').array).toEqual(before);
    expect(scene.portals[0].position).toEqual(position);
    const eye = cavity.position.clone().addScaledVector(axis, 5);
    const hit = new THREE.Raycaster(eye, axis.negate()).intersectObject(terrain)[0];
    expect(worldCaveTarget(hit)?.toArray()).toEqual([-8, 5.5, 8]);
    expect(worldCaveTarget(down(-2, 12).intersectObject(terrain)[0])).toBeUndefined();
  });

  it('uses the authored road texture on the terrain and respects custom node overrides', () => {
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((_url, done) => {
      const tex = new THREE.Texture();
      done?.(tex);
      return tex;
    });
    const scene = new THREE.Group(), map = new THREE.Texture();
    const road = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshLambertMaterial({ name: 'Sprite_road', map }));
    road.name = '道路';
    scene.add(road);
    const splat = {
      splatUrls: ['world-mask.png'],
      layers: ['grass', 'snow', 'sand', 'SGT_Mud_2_ground'].map(url => ({ url, repeatX: 12, repeatY: 12 })),
    };
    const material = (world: boolean, protectedSet?: Set<THREE.Object3D>) => {
      const field = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshLambertMaterial());
      upgradeTerrainMaterial(field, splat, world, scene, protectedSet);
      return compile(field.material);
    };
    expect(material(false).uniforms.uRoad).toBeUndefined();
    expect(material(true, new Set([road])).uniforms.uRoad).toBeUndefined();
    expect(road.visible).toBe(true);
    const painted = material(true);
    expect(painted.uniforms.uRoad.value).toBe(map);
    expect(painted.fragmentShader).toContain('1. - vMapUv');
    expect(road.visible).toBe(false);
  });

  it('skips hidden batch sources before raycasting and respects visibility changes', () => {
    const root = new THREE.Group(), mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 1));
    mesh.name = 'Terrain';
    mesh.position.set(0, 1.5, 2);
    root.add(mesh);
    root.updateMatrixWorld();
    const cast = vi.spyOn(mesh, 'raycast');
    const blocked = () => checkActorOccludedFromCamera(new THREE.Vector3(0, 2, 4), new THREE.Vector3(), root);
    expect(blocked()).toBe(false);
    mesh.userData.isWorldRelief = true;
    mesh.visible = false;
    expect(blocked()).toBe(false);
    expect(cast).not.toHaveBeenCalled();
    mesh.visible = true;
    expect(blocked()).toBe(true);
  });

  it('distinguishes world-relief terrain occlusion from scene props and scales ray heights by actorScale', () => {
    const root = new THREE.Group();
    const hill = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 1));
    hill.position.set(0, 1.5, 2);
    hill.userData.isWorldRelief = true;
    root.add(hill);

    const overheadBeam = new THREE.Mesh(new THREE.BoxGeometry(3, 0.25, 0.3));
    overheadBeam.position.set(0, 1.55, 0.5);
    root.add(overheadBeam);

    const invisibleDeck = new THREE.Mesh(
      new THREE.BoxGeometry(4, 3, 0.2),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    invisibleDeck.position.set(0, 1.5, 3);
    root.add(invisibleDeck);
    root.updateMatrixWorld(true);

    // Terrain occlusion is tracked separately from scene occlusion
    const camPos = new THREE.Vector3(0, 2, 5);
    const actorPos = new THREE.Vector3(0, 0, 0);
    expect(checkActorOcclusion(camPos, actorPos, root, { actorScale: 1 })).toEqual({
      occluded: true,
      byScene: true,
      byTerrain: true,
    });

    // At 0.7x scale the overhead beam at y=1.55 (z=0.5) lies above the 0.7x sightline (~1.18m)
    // and the invisible deck is ignored
    hill.visible = false;
    expect(checkActorOcclusion(camPos, actorPos, root, { actorScale: 0.7 })).toEqual({
      occluded: false,
      byScene: false,
      byTerrain: false,
    });

    // At 2.0x scale a high canopy around y=2.9 still occludes the hero's head (target 3.1)
    overheadBeam.position.set(0, 2.9, 2.0);
    overheadBeam.scale.set(1, 2, 1);
    root.updateMatrixWorld(true);
    expect(checkActorOcclusion(new THREE.Vector3(0, 3.1, 5), actorPos, root, { actorScale: 1 }).byScene).toBe(false);
    expect(checkActorOcclusion(new THREE.Vector3(0, 3.1, 5), actorPos, root, { actorScale: 2 }).byScene).toBe(true);
  });

  it('detects camera-facing rotated billboard tree instances during occlusion checks', () => {
    const root = new THREE.Group();
    const quad = new THREE.PlaneGeometry(2, 2);
    quad.translate(0, 1, 0);
    const mat = new THREE.MeshLambertMaterial();
    mat.userData.jyx2Converted = 'billboard';
    const inst = new THREE.InstancedMesh(quad, mat, 1);
    // Rotate the raw quad 90deg so it would be edge-on along Z without cylindrical billboard math
    inst.setMatrixAt(0, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 0, 2));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    root.add(inst);
    root.updateMatrixWorld(true);

    const occ = checkActorOcclusion(new THREE.Vector3(0, 1.5, 6), new THREE.Vector3(0, 0, 0), root, {
      actorScale: 0.7,
    });
    expect(occ.byScene).toBe(true);
    expect(occ.byTerrain).toBe(false);
  });

  it('uses an idempotent GreaterDepth silhouette for map reveal instead of pushing hero depth forward', () => {
    const root = new THREE.Group();
    const bodyMat = new THREE.MeshLambertMaterial();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), bodyMat);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.5, 8),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })
    );
    const outline = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial());
    outline.userData.isJyx2Outline = true;
    root.add(body, ring, outline);

    const weight = { value: 0 };
    const setVisible = revealMapPlayer(root, weight);
    // Original body shader must not be mutated with a clip-space z offset
    const compiled = compile(bodyMat);
    expect(compiled.vertexShader).not.toContain('uMapReveal');
    expect(compiled.vertexShader).not.toContain('gl_Position.z -=');

    const silhouettes: THREE.Mesh[] = [];
    root.traverse(o => {
      if (o instanceof THREE.Mesh && o.userData.isMapRevealSilhouette) silhouettes.push(o);
    });
    expect(silhouettes).toHaveLength(1);
    const silMat = silhouettes[0].material as THREE.ShaderMaterial;
    expect(silMat.depthFunc).toBe(THREE.GreaterDepth);
    expect(silMat.depthWrite).toBe(false);
    expect(silhouettes[0].visible).toBe(false);

    // Calling again is idempotent
    revealMapPlayer(root, weight);
    const afterSecond: THREE.Mesh[] = [];
    root.traverse(o => {
      if (o instanceof THREE.Mesh && o.userData.isMapRevealSilhouette) afterSecond.push(o);
    });
    expect(afterSecond).toHaveLength(1);

    setVisible(true);
    expect(silhouettes[0].visible).toBe(true);
  });

  it('keeps dissolve varying valid with billboard/wind shaders and avoids double-dissolve under protectActorView', () => {
    const bbMat = new THREE.MeshLambertMaterial();
    patchStylizedWuxiaLambert(bbMat, { cylindricalBillboard: true, windSway: true, dissolve: true, dissolveRatio: 0 });
    const bbShader = compile(bbMat);
    expect(bbShader.vertexShader).toContain('varying vec3 vJyxDissolveWorldPos;');
    expect(bbShader.vertexShader).toContain('vJyxDissolveWorldPos = mvPosition.xyz * mat3(viewMatrix) + cameraPosition;');
    expect(bbShader.fragmentShader).toContain('varying vec3 vJyxDissolveWorldPos;');
    expect(bbShader.uniforms.uDissolveRatio.value).toBe(0);

    const makeGroup = () => {
      const g = new THREE.Group();
      const srcMat = new THREE.MeshStandardMaterial({ name: 'Tree_13_2' });
      srcMat.userData = { jyx2Shader: 'leaf', jyx2Dissolve: true, dissolveRatio: 0, workDistance: 10 };
      g.add(new THREE.Mesh(new THREE.BoxGeometry(), srcMat));
      return g;
    };

    // Standalone (no viewTarget): reads GLB workDistance and enables dissolve once
    const standaloneGroup = makeGroup();
    let standaloneDissolveCount = 0;
    applyNativeWuxiaMaterials(standaloneGroup, {
      onShaderCreated: (_m, refs) => {
        if (refs.uPlayerPos) standaloneDissolveCount++;
      },
    });
    const standaloneMesh = standaloneGroup.children[0] as THREE.Mesh;
    const standaloneShader = compile(standaloneMesh.material as THREE.Material);
    expect(standaloneDissolveCount).toBe(1);
    expect(standaloneShader.uniforms.uDissolveWorkDist.value).toBe(10);
    expect(standaloneShader.uniforms.uDissolveRatio.value).toBe(0);

    // With viewTarget (protectActorView active): scales cutout via uActorScale and skips duplicate dissolve
    const protectedGroup = makeGroup();
    let protectedDissolveCount = 0;
    const scaleRef = { value: 2 };
    applyNativeWuxiaMaterials(protectedGroup, {
      viewTarget: new THREE.Vector3(0, -999, 0),
      cutoutWeight: { value: 1 },
      actorScale: scaleRef,
      onShaderCreated: (_m, refs) => {
        if (refs.uPlayerPos) protectedDissolveCount++;
      },
    });
    const protectedMesh = protectedGroup.children[0] as THREE.Mesh;
    const compiled = compile(protectedMesh.material as THREE.Material);
    expect(protectedDissolveCount).toBe(0);
    expect(compiled.fragmentShader).toContain('uActorScale');
    expect(compiled.uniforms.uActorScale).toBe(scaleRef);
  });
});
