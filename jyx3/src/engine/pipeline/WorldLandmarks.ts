import * as THREE from 'three';
import type { SceneDef } from '../../core/schema/modSchema';
import type { Jyx2SceneMeta } from '../core/types';
import { tileWorldTerrain } from './WorldTerrain';
import { caveMaterial, excavateCave, prepareRearCave } from './WorldCave';

// On the locked map camera a player can pass behind a whole mountain ridge.
// Keep the hero at their true 3D depth (so foreground trees/houses dissolve
// naturally instead of the hero popping forward like a sticker), and draw a
// subtle GreaterDepth silhouette only for pixels genuinely occluded by terrain.
export function revealMapPlayer(
  modelRoot: THREE.Object3D,
  weight: THREE.IUniform<number>
): (visible: boolean) => void {
  const existing = modelRoot.userData._mapRevealSilhouettes as THREE.Mesh[] | undefined;
  if (existing) {
    return (visible: boolean) => {
      for (const m of existing) m.visible = visible;
    };
  }
  const silhouettes: THREE.Mesh[] = [];
  const targets: THREE.Mesh[] = [];
  modelRoot.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (
      obj.userData?.isJyx2Outline ||
      obj.userData?.isJyx2GhostDepth ||
      obj.userData?.isJyx2Ghost ||
      obj.userData?.isMapRevealSilhouette ||
      obj.userData?.isShadowsOnly
    ) {
      return;
    }
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    if (!mats.some(m => m && m.depthWrite && !m.transparent)) return;
    targets.push(obj);
  });

  const sharedMat = new THREE.ShaderMaterial({
    name: 'MapRevealSilhouette',
    transparent: true,
    depthTest: true,
    depthFunc: THREE.GreaterDepth,
    depthWrite: false,
    fog: false,
    side: THREE.FrontSide,
    uniforms: {
      uReveal: weight,
      uColor: { value: new THREE.Color('#f4e2bc') },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <morphtarget_pars_vertex>
      #include <skinning_pars_vertex>
      varying vec3 vSilNormal;
      varying vec3 vSilViewDir;
      void main() {
        #include <beginnormal_vertex>
        #include <morphnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <morphtarget_vertex>
        #include <skinning_vertex>
        #include <project_vertex>
        vSilNormal = normalize(transformedNormal + vec3(0.0, 0.0, 0.0001));
        vSilViewDir = normalize(-mvPosition.xyz + vec3(0.0, 0.0, 0.0001));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uReveal;
      uniform vec3 uColor;
      varying vec3 vSilNormal;
      varying vec3 vSilViewDir;
      void main() {
        if (uReveal <= 0.004) discard;
        vec3 n = normalize(vSilNormal);
        vec3 v = normalize(vSilViewDir);
        float rim = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 1.65);
        float alpha = (0.24 + 0.56 * rim) * uReveal;
        vec3 col = mix(uColor * 0.72, uColor * 1.15, rim);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
      }
    `,
  });

  const startVisible = weight.value > 0.005;
  for (const obj of targets) {
    const skinned = obj as THREE.SkinnedMesh;
    const isSkinned = Boolean(skinned.isSkinnedMesh && skinned.skeleton);
    if (isSkinned && !obj.parent) continue;
    const sil = isSkinned
      ? new THREE.SkinnedMesh(obj.geometry, sharedMat)
      : new THREE.Mesh(obj.geometry, sharedMat);
    if (isSkinned && sil instanceof THREE.SkinnedMesh) {
      sil.bind(skinned.skeleton, skinned.bindMatrix);
      sil.position.copy(obj.position);
      sil.rotation.copy(obj.rotation);
      sil.scale.copy(obj.scale);
      obj.parent!.add(sil);
    } else {
      obj.add(sil);
    }
    sil.name = `${obj.name || 'Hero'}_MapReveal`;
    sil.castShadow = false;
    sil.receiveShadow = false;
    sil.renderOrder = 3;
    sil.frustumCulled = obj.frustumCulled;
    sil.visible = startVisible;
    sil.raycast = () => {};
    sil.userData = { isMapRevealSilhouette: true };
    silhouettes.push(sil);
  }
  modelRoot.userData._mapRevealSilhouettes = silhouettes;
  return (visible: boolean) => {
    for (const m of silhouettes) m.visible = visible;
  };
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
  if (!meta.isWorldMap && !/^1000_daditu/i.test(meta.sceneName ?? '')) return null;
  const candidates: THREE.Object3D[] = [];
  const tryPush = (obj: THREE.Object3D | null | undefined) => {
    if (obj && !candidates.includes(obj)) candidates.push(obj);
  };
  const level = glb.getObjectByName('Level');
  const bake = level?.getObjectByName('Bake');
  tryPush(bake?.getObjectByName('Buildings'));
  tryPush(bake?.getObjectByName('Static'));
  tryPush(glb.getObjectByName('Buildings'));
  tryPush(glb.getObjectByName('Static'));
  for (const c of candidates) {
    if (c.children.some((ch) => ch.name === '00_莫穿林居' || ch.name === '64_南贤居')) {
      return c;
    }
  }
  return null;
}

export async function addWorldLandmarks(
  scene: SceneDef, meta: Jyx2SceneMeta, places: THREE.Object3D, root: THREE.Group,
  terrain: THREE.Mesh, protectedSet: Set<THREE.Object3D>, detailed: THREE.BufferGeometry | null = null,
  pause?: () => Promise<boolean>,
) {
  const labelHeights = new Map<string, number>();
  const sample = places.children.some((c) => c.name === '00_莫穿林居');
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
    const rear = !sample && detailed && isCave(name)
      ? prepareRearCave(detailed, name, new THREE.Vector3(p.x, p.y, p.z), right) : undefined;
    landmarks.push({ portal, name, place, rear });
  }
  // Cave edits must precede the spatial index, and the index is needed by
  // the entrance raycasts. Give each its own slice during a portal preload.
  if (pause && await pause()) return null;
  const takePatch = tileWorldTerrain(terrain, detailed);
  if (pause && await pause()) return null;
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
