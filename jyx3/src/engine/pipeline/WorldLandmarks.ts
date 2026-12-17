import * as THREE from 'three';
import type { SceneDef } from '../../core/schema/modSchema';
import type { Jyx2SceneMeta } from '../core/types';
import { tileWorldTerrain } from './WorldTerrain';
import { caveMaterial, excavateCave, prepareRearCave } from './WorldCave';

// On the locked map camera a hidden player can stand behind a whole mountain.
// Move only their colour pass toward the camera in depth, keeping the screen
// position, self-occlusion, contact shadow and the landscape itself intact.
export function revealMapPlayer(group: THREE.Group, weight: THREE.IUniform<number>) {
  const materials = new Set<THREE.Material>();
  group.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (mat.depthWrite && !mat.userData._sharedCachedMaterial) materials.add(mat);
    }
  });
  for (const material of materials) {
    const compile = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + ':mapHero';
    material.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      shader.uniforms.uMapReveal = weight;
      shader.vertexShader = 'uniform float uMapReveal;\n' + shader.vertexShader.replace(
        '#include <logdepthbuf_vertex>',
        'gl_Position.z -= .085 * uMapReveal * gl_Position.w;\n#include <logdepthbuf_vertex>'
      );
    };
    material.needsUpdate = true;
  }
}

// The exported snow homestead has a driveway but no cabin. Reuse a snow
// cottage from the same world, including its original roof and materials.
function snowCabin(places: THREE.Object3D, home: THREE.Object3D, root: THREE.Group, protectedSet: Set<THREE.Object3D>) {
  const path = home.children[0];
  const source = places.getObjectByName('03_有间客栈')?.getObjectByName('BigMap_House_6');
  if (!source || home.children.length !== 1 || path.name !== 'road' ||
      protectedSet.has(path) || protectedSet.has(source)) return;
  const box = new THREE.Box3().setFromObject(source, true);
  if (box.isEmpty()) return;
  const base = box.getCenter(new THREE.Vector3());
  base.y = box.min.y;
  const cabin = new THREE.Group();
  cabin.name = 'SnowCabin';
  cabin.position.copy(path.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(.72, -.045, 0));
  cabin.scale.setScalar(1.55);
  source.traverseVisible(obj => {
    if (!(obj instanceof THREE.Mesh) || obj.userData.isJyx2Outline) return;
    const part = new THREE.Mesh(obj.geometry, obj.material);
    part.applyMatrix4(obj.matrixWorld);
    part.position.sub(base);
    part.castShadow = part.receiveShadow = true;
    part.userData.isLandscapeDetail = true;
    part.raycast = () => {};
    cabin.add(part);
  });
  root.add(cabin);
}

// Both islands originally used the same rock entrance as the mainland caves.
const isCave = (name: string) => /山洞$/.test(name) || ['冰火岛', '侠客岛', '无名窟'].includes(name);

interface Cave {
  center: THREE.Vector3;
  entrance: THREE.Vector3;
}

const caveTargets = new WeakMap<THREE.Object3D, Cave[]>();

/** A mouth above the trail still leads to the original walkable entrance. */
export function worldCaveTarget(hit: THREE.Intersection) {
  const cave = caveTargets.get(hit.object)?.find(c => c.center.distanceToSquared(hit.point) < .49);
  return cave?.entrance.clone();
}

export function worldPlaces(glb: THREE.Object3D, meta: Jyx2SceneMeta) {
  if (meta.sceneName !== '1000_daditu') return null;
  const sample = glb.getObjectByName('Buildings');
  const places = sample ?? glb.getObjectByName('Static');
  const marker = sample ? '00_莫穿林居' : '64_南贤居';
  return places?.children.some(c => c.name === marker) ? places : null;
}

export function addWorldLandmarks(
  scene: SceneDef, meta: Jyx2SceneMeta, places: THREE.Object3D, root: THREE.Group,
  terrain: THREE.Mesh, protectedSet: Set<THREE.Object3D>, detailed: THREE.BufferGeometry | null = null,
) {
  const labelHeights = new Map<string, number>();
  const sample = places.name === 'Buildings';
  const { x, y, z } = meta.camera.offset;
  const forward = new THREE.Vector2(x, z).normalize();
  const pitch = y / Math.hypot(x, z);
  const camera = new THREE.Vector3(x, y, z);
  const right = new THREE.Vector3(z, 0, -x).normalize();
  const landmarks = [];
  for (const portal of scene.portals) {
    const p = portal.position;
    const original = meta.portals.find(m => Math.hypot(m.x - p.x, m.z - p.z) < 0.05);
    if (!original) continue;
    const name = original.name;
    const place = places.children.find(c => c.name.endsWith('_' + name) ||
      (sample && c.name.startsWith(portal.targetSceneId.padStart(2, '0') + '_')));
    let edited = false;
    place?.traverse(node => { if (protectedSet.has(node)) edited = true; });
    if (edited) continue;
    const rear = !sample && detailed && meta.sceneName === '1000_daditu' && isCave(name)
      ? prepareRearCave(detailed, name, new THREE.Vector3(p.x, p.y, p.z), right) : undefined;
    landmarks.push({ portal, name, place, rear });
  }
  const takePatch = tileWorldTerrain(terrain, detailed);
  const ray = new THREE.Raycaster();
  const hits: THREE.Intersection[] = [];
  const groundY = (at: THREE.Vector3) => {
    ray.ray.origin.set(at.x, 66, at.z);
    ray.ray.direction.set(0, -1, 0);
    hits.length = 0;
    return ray.intersectObject(terrain, false, hits)[0]?.point.y;
  };
  // Tree pivots were baked against the original high-resolution heights.
  // Old GLB-only installs need them re-seated before billboard batching.
  if (terrain.geometry.userData.recoveredLedges) {
    const trees = terrain.parent?.getObjectByName('TerrainTrees');
    if (trees && trees.matrixWorld.equals(new THREE.Matrix4())) {
      for (const tree of trees.children) {
        if (protectedSet.has(tree)) continue;
        const y = groundY(tree.position);
        if (y !== undefined) tree.position.y = y;
      }
    }
  }
  const surface = (target: THREE.Vector3) => {
    ray.ray.origin.copy(target).add(camera);
    ray.ray.direction.copy(camera).normalize().negate();
    // Choose the rock closest to the trigger along the ray, even if a
    // different mountain intersects this sightline closer to the camera.
    let nearest: THREE.Vector3 | undefined;
    for (const hit of ray.intersectObject(terrain, false)) {
      if (!nearest || hit.point.distanceToSquared(target) < nearest.distanceToSquared(target)) nearest = hit.point;
    }
    return nearest;
  };
  places.updateWorldMatrix(true, true);
  const box = new THREE.Box3(), center = new THREE.Vector3();
  const caves: Cave[] = [];
  for (const { portal, name, place, rear } of landmarks) {
    const p = portal.position;
    if (!isCave(name)) {
      if (!place) continue;
      if (name === '胡斐居') snowCabin(places, place, root, protectedSet);
      if (name === '滨湖茅庐') {
        // This plane is the invisible walking surface over the wooden planks.
        // Keep it in the raycaster, out of the colour and shadow passes.
        const deck = place.getObjectByName('Bridge_03')?.getObjectByName('Plane');
        if (deck instanceof THREE.Mesh && deck.material.name === 'TouMing' && !protectedSet.has(deck)) {
          deck.material.visible = false;
          deck.castShadow = false;
          protectedSet.add(deck);
        }
      }
      // A label anchored at the foot of the hill can cover the entire roof.
      box.setFromObject(place, sample);
      if (box.isEmpty()) continue;
      box.getCenter(center);
      // The sample map uses standalone platforms. Seat a raised plinth as
      // one piece, leaving bridges, terraced compounds and authored edits alone.
      if (sample && terrain.userData.isWorldRelief && place.children.length === 1) {
        const y = groundY(center);
        const gap = y === undefined ? 0 : box.min.y - y;
        if (gap > .05 && gap < .35) {
          place.position.y -= gap;
          place.updateMatrixWorld(true);
          box.max.y -= gap;
        }
      }
      // A label already beside its building can stay at its original height.
      // Raising it would collide with a neighbouring summit (华山派 / 思过崖).
      const lateral = Math.abs((p.x - center.x) * right.x + (p.z - center.z) * right.z);
      const halfRoof = (Math.abs(right.x) * (box.max.x - box.min.x) +
        Math.abs(right.z) * (box.max.z - box.min.z)) / 2;
      // The 512px map label spans 6.2 m with 52px glyphs and a dark stroke.
      const halfLabel = (portal.label.length * 52 + 16) * 6.2 / (512 * 2);
      if (lateral > halfRoof + halfLabel) continue;
      const behind = (p.x - center.x) * forward.x + (p.z - center.z) * forward.y;
      const top = box.max.y + THREE.MathUtils.clamp(behind * pitch * .85, 0, sample ? 5.5 : 2)
        + (sample ? 1.45 : .8);
      if (top > p.y + 3.1) labelHeights.set(portal.id, top);
      continue;
    }
    const plane = place?.children.find(c => c.name.startsWith('ShandongRukou'));
    if (!takePatch || !(terrain.material instanceof THREE.MeshLambertMaterial) || !terrain.userData.isWorldRelief) continue;
    let point: THREE.Vector3 | undefined;
    if (rear) {
      const height = groundY(rear);
      if (height !== undefined) point = rear.setY(height);
    } else {
      point = surface(new THREE.Vector3(p.x, p.y + (sample ? 1.35 : .2), p.z));
    }
    if (!point) continue;
    if (plane) plane.visible = false;
    caves.push({ center: point, entrance: new THREE.Vector3(p.x, p.y, p.z) });
    if (sample) labelHeights.set(portal.id, p.y + 4.3);
  }
  if (caves.length && takePatch && terrain.material instanceof THREE.MeshLambertMaterial) {
    caveTargets.set(terrain, caves);
    const material = caveMaterial(terrain.material);
    for (const { center } of caves) {
      const geometry = excavateCave(terrain.geometry, takePatch, center, camera, sample ? .58 : .295);
      const cavity = new THREE.Mesh(geometry, material);
      cavity.name = 'WorldCave';
      cavity.position.copy(center);
      cavity.receiveShadow = terrain.receiveShadow;
      cavity.userData.isLandscapeDetail = true;
      cavity.raycast = () => {};
      root.add(cavity);
    }
  }
  return labelHeights;
}
