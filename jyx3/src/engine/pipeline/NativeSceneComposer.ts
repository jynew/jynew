import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hasAnyTerrainEdits } from '../../core/editor/terrainBrush';
import type { SceneDef } from '../../core/schema/modSchema';
import {
  disposeObjectSubtree,
  fetchSceneMeta,
  loadNativeModelAsset,
  loadSceneGlb,
} from '../core/AssetCache';
import { createGlbPathMatcher, indexGlbNodePaths, matchesGlbPath } from '../core/glbNodeIndex';
import type { GraphicsQuality, Jyx2SceneMeta } from '../core/types';
import { GRAPHICS_PROFILES } from '../core/graphicsQuality';
import { getTerrainTexture } from '../wuxiaTextures';
import { locateFixtures, type SceneFixtures } from './Lanterns';
import { THEME_PRESETS } from './EnvironmentRig';
import {
  applyNativeWuxiaMaterials,
  createMaterialAnimationContext,
  patchStylizedWuxiaLambert,
} from './NativeMaterialSystem';
import {
  applyTerrainEditsToMesh,
  attachEditableTerrainOverlay,
  buildSeamlessTerrainSkirt,
  disposeEditableTerrainOverlay,
  upgradeTerrainMaterial,
} from './NativeTerrainSystem';
import {
  buildOceanExtensionGroup,
  createNativeWaterMaterial,
  findOceanSurface,
  NativeWaterSystem,
} from './NativeWaterSystem';
import { addLandscapeDetails } from './LandscapeDetails';
import { finishCaveCutaway } from './CaveCutaway';
import { addTerrainBorder } from './TerrainBorder';
import { attachShoreline } from './Shoreline';
import { detailedWorldTerrain, loadWorldTerrain } from './WorldTerrain';
import { addWorldLandmarks, worldPlaces } from './WorldLandmarks';
import { createPropMesh } from './WuxiaPrefabs';
import {
  buildSceneSurfaceHeightField,
  terrainGrid,
  type TerrainHeightField,
} from './TerrainGrid';

export interface ComposedSceneHandle {
  root: THREE.Group;
  glbRoot: THREE.Object3D | null;
  fixtures?: SceneFixtures;
  worldLabelHeights?: Map<string, number>;
  terrainMesh: THREE.Mesh | null;
  terrainMeshes?: THREE.Mesh[];
  terrainHeightField?: TerrainHeightField | null;
  sceneMixer: THREE.AnimationMixer | null;
  nodeByPath: Map<string, THREE.Object3D>;
  nodesByPath: Map<string, THREE.Object3D[]>;
  findNodesByUnityPath: (unityPath: string) => THREE.Object3D[];
  waterSystem: NativeWaterSystem;
  matAnims: ReturnType<typeof createMaterialAnimationContext>;
  meta: Jyx2SceneMeta | null;
  dispose: () => void;
}

function isVisibleInHierarchy(obj: THREE.Object3D, stopAt?: THREE.Object3D | null): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    if (cur === stopAt) break;
    cur = cur.parent;
  }
  return true;
}

function hasHiddenDefaultAncestor(obj: THREE.Object3D, stopAt?: THREE.Object3D | null): boolean {
  let cur: THREE.Object3D | null = obj.parent;
  while (cur) {
    if (cur.userData?.hiddenByDefault) return true;
    if (cur === stopAt) break;
    cur = cur.parent;
  }
  return false;
}

/** Keep repeated trees in small world-space cells so camera and shadow frusta
 * can reject distant groves without drawing the entire map. */
function spatialKey(mesh: THREE.Mesh, size: number): string {
  const e = mesh.matrixWorld.elements;
  return `${Math.floor(e[12] / size)},${Math.floor(e[14] / size)}`;
}

function batchBillboardTrees(
  glbRoot: THREE.Object3D, protectedNodes: Set<THREE.Object3D>, batchParent: THREE.Group
): void {
  glbRoot.updateMatrixWorld(true);
  const buckets = new Map<string, { geom: THREE.BufferGeometry; mat: THREE.Material; meshes: THREE.Mesh[] }>();

  glbRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (
      !mesh.isMesh ||
      protectedNodes.has(mesh) ||
      !isVisibleInHierarchy(mesh, glbRoot) ||
      mesh.userData?.isJyx2Outline ||
      mesh.userData?.isJyx2GhostDepth ||
      mesh.userData?.isShadowsOnly
    ) {
      return;
    }
    if (!mesh.geometry || Array.isArray(mesh.material)) return;
    const mat = mesh.material;
    if (!mat || mat.userData?.jyx2Converted !== 'billboard') return;
    const posAttr = mesh.geometry.getAttribute('position');
    if (!posAttr || posAttr.count > 8) return;

    const key = `${spatialKey(mesh, 48)}:${mesh.geometry.uuid}:${mat.uuid}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { geom: mesh.geometry, mat, meshes: [] };
      buckets.set(key, bucket);
    }
    bucket.meshes.push(mesh);
  });

  if (buckets.size === 0) return;

  const batchGroup = new THREE.Group();
  batchGroup.name = 'BillboardTreesBatch';
  let batchIdx = 0;

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 3) continue;
    const inst = new THREE.InstancedMesh(bucket.geom, bucket.mat, bucket.meshes.length);
    inst.name = `BatchedBillboardTrees_${batchIdx++}`;
    inst.castShadow = false;
    inst.receiveShadow = false;

    for (let i = 0; i < bucket.meshes.length; i++) {
      const src = bucket.meshes[i];
      inst.setMatrixAt(i, src.matrixWorld);
      src.visible = false;
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    if (inst.boundingSphere) inst.boundingSphere.radius += 1; // billboard rotation and wind
    batchGroup.add(inst);
  }

  if (batchGroup.children.length > 0) {
    batchParent.add(batchGroup);
  }
}

export { indexGlbNodePaths, matchesGlbPath } from '../core/glbNodeIndex';

export function pruneAncestorRedundantPaths(paths: Iterable<string>): string[] {
  const unique = Array.from(new Set(paths)).filter(Boolean);
  unique.sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
  const kept: string[] = [];
  const keptSet = new Set<string>();
  for (const p of unique) {
    let covered = false;
    let slash = p.indexOf('/');
    while (slash > 0) {
      if (keptSet.has(p.slice(0, slash))) {
        covered = true;
        break;
      }
      slash = p.indexOf('/', slash + 1);
    }
    if (!covered) {
      keptSet.add(p);
      kept.push(p);
    }
  }
  return kept;
}

export function elevateBuriedExitLights(
  glbRoot: THREE.Object3D,
  meta?: Jyx2SceneMeta | null
): number {
  const lightbeams: THREE.Mesh[] = [];
  glbRoot.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    if (
      m.userData?.isJyx2Lightbeam ||
      (m.name === 'ExitLight' &&
        (m.material as THREE.ShaderMaterial | undefined)?.uniforms?.uTopFaceOnly?.value > 0.5)
    ) {
      lightbeams.push(m);
    }
  });
  if (lightbeams.length === 0) return 0;

  const sampleNavFloorY = (x: number, z: number, refY: number): number | null => {
    const nav = meta?.navMesh;
    if (!nav?.vertices?.length || !nav?.indices?.length) return null;
    const verts = nav.vertices;
    const idx = nav.indices;
    let bestY: number | null = null;
    let bestDiff = Infinity;
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const i0 = idx[i] * 3;
      const i1 = idx[i + 1] * 3;
      const i2 = idx[i + 2] * 3;
      const ax = verts[i0], ay = verts[i0 + 1], az = verts[i0 + 2];
      const bx = verts[i1], by = verts[i1 + 1], bz = verts[i1 + 2];
      const cx = verts[i2], cy = verts[i2 + 1], cz = verts[i2 + 2];
      const v0x = cx - ax, v0z = cz - az;
      const v1x = bx - ax, v1z = bz - az;
      const v2x = x - ax, v2z = z - az;
      const dot00 = v0x * v0x + v0z * v0z;
      const dot01 = v0x * v1x + v0z * v1z;
      const dot02 = v0x * v2x + v0z * v2z;
      const dot11 = v1x * v1x + v1z * v1z;
      const dot12 = v1x * v2x + v1z * v2z;
      const denom = dot00 * dot11 - dot01 * dot01;
      if (Math.abs(denom) < 1e-8) continue;
      const inv = 1 / denom;
      const u = (dot11 * dot02 - dot01 * dot12) * inv;
      const v = (dot00 * dot12 - dot01 * dot02) * inv;
      if (u >= -1e-3 && v >= -1e-3 && u + v <= 1.001) {
        const y = ay + u * (cy - ay) + v * (by - ay);
        const diff = Math.abs(y - refY);
        if (diff <= 2.5 && diff < bestDiff) {
          bestDiff = diff;
          bestY = y;
        }
      }
    }
    return bestY;
  };

  glbRoot.updateMatrixWorld(true);
  const box = new THREE.Box3();
  let elevated = 0;
  for (const m of lightbeams) {
    box.setFromObject(m);
    if (box.isEmpty()) continue;
    const cx = (box.min.x + box.max.x) * 0.5;
    const cz = (box.min.z + box.max.z) * 0.5;
    const centerY = m.matrixWorld.elements[13];
    // Top face of ExitLight is flattened toward modelMatrix[3].y by 0.16 in NativeMaterialSystem.
    const gateTopY = centerY + (box.max.y - centerY) * 0.16;
    const floorY = sampleNavFloorY(cx, cz, centerY);
    if (floorY === null) continue;
    const minTopY = floorY + 0.04;
    if (gateTopY < minTopY - 1e-4) {
      const deltaWorldY = minTopY - gateTopY;
      if (m.parent) {
        const pScale = new THREE.Vector3();
        m.parent.getWorldScale(pScale);
        const wp = new THREE.Vector3();
        m.getWorldPosition(wp);
        wp.y += deltaWorldY;
        m.position.copy(m.parent.worldToLocal(wp));
      } else {
        m.position.y += deltaWorldY;
      }
      m.updateMatrixWorld(true);
      elevated++;
    }
  }
  return elevated;
}

/**
 * Collects all Object3D nodes (and their subtrees) that must NOT be statically batched because
 * runtime events/animations mutate them (chests, fixObjects, NPCs, portals, boat, dissolve/skinned meshes).
 */
export function collectProtectedNodes(
  glbRoot: THREE.Object3D,
  nodesByPath: Map<string, THREE.Object3D[]>,
  protectedPaths: string[],
  animations?: THREE.AnimationClip[]
): Set<THREE.Object3D> {
  const protectedSet = new Set<THREE.Object3D>();
  const protectSubtree = (root: THREE.Object3D) => {
    root.traverse((c) => {
      protectedSet.add(c);
    });
  };

  // Deduplicate ancestor prefixes first (e.g. 91_menggudaying has 32k child bone dynamicMarkers
  // under a handful of Level/NPC/* roots) so matching stays fast instead of O(N*M).
  const prunedPaths = pruneAncestorRedundantPaths(protectedPaths);
  const queries = new Set<string>();
  for (const query of prunedPaths) {
    if (!query) continue;
    const clean = query.replace(/^Level\//, '');
    queries.add(query).add(`Level/${clean}`).add(clean);
  }
  let matchPaths: ((q: string) => string[]) | null = null;
  for (const q of queries) {
    const direct = nodesByPath.get(q);
    if (direct && direct.length > 0) {
      for (const node of direct) if (!protectedSet.has(node)) protectSubtree(node);
      continue;
    }
    if (!matchPaths) matchPaths = createGlbPathMatcher(nodesByPath.keys());
    for (const actualPath of matchPaths(q)) {
      // A node already in the set came from an ancestor's traverse, so its subtree is in too.
      for (const node of nodesByPath.get(actualPath) ?? []) if (!protectedSet.has(node)) protectSubtree(node);
    }
  }

  if (animations?.length) {
    const animTargets = new Set<string>();
    for (const clip of animations) {
      for (const tr of clip.tracks) {
        const nodeName = tr.name.split('.')[0];
        if (nodeName) animTargets.add(nodeName);
      }
    }
    glbRoot.traverse((obj) => {
      if (obj.name && animTargets.has(obj.name)) {
        protectSubtree(obj);
      }
    });
  }

  glbRoot.traverse((obj) => {
    const sk = obj as THREE.SkinnedMesh;
    if (sk.isSkinnedMesh) {
      protectSubtree(sk);
    }
    if (obj.userData?.hiddenByDefault || obj.userData?._jyx2HiddenRoot || obj.userData?.isShadowsOnly) {
      protectSubtree(obj);
    }
    const name = obj.name;
    if (name === 'NPC' || name === 'Dynamic' || name === 'GasWalls') {
      const parentName = obj.parent?.name ?? '';
      if (!obj.parent || obj.parent === glbRoot || parentName === 'Level') {
        protectSubtree(obj);
      }
    }
  });

  return protectedSet;
}

export function markShadowOnlySubtrees(
  root: THREE.Object3D,
  nodesByPath: Map<string, THREE.Object3D[]>,
  shadowOnlyNodePaths?: string[]
): number {
  if (!shadowOnlyNodePaths?.length) return 0;
  let markedCount = 0;
  for (const query of shadowOnlyNodePaths) {
    if (!query) continue;
    const clean = query.replace(/^Level\//, '');
    for (const q of [query, `Level/${clean}`, clean]) {
      for (const [actualPath, list] of nodesByPath.entries()) {
        if (!matchesGlbPath(actualPath, q)) continue;
        for (const node of list) {
          node.traverse((child) => {
            if (!child.userData.isShadowsOnly) {
              child.userData.isShadowsOnly = true;
              markedCount++;
            }
          });
        }
      }
    }
  }
  void root;
  return markedCount;
}

export function markHiddenSelfSubtrees(
  root: THREE.Object3D,
  nodesByPath: Map<string, THREE.Object3D[]>,
  hiddenSelfNodePaths?: string[]
): number {
  if (!hiddenSelfNodePaths?.length) return 0;
  let markedCount = 0;
  const matchPaths = createGlbPathMatcher(nodesByPath.keys());
  const seen = new Set<THREE.Object3D>();
  for (const query of hiddenSelfNodePaths) {
    if (!query) continue;
    const clean = query.replace(/^Level\//, '');
    for (const q of new Set([query, `Level/${clean}`, clean])) {
      for (const actualPath of matchPaths(q)) {
        for (const node of nodesByPath.get(actualPath) ?? []) {
          if (seen.has(node)) continue;
          seen.add(node);
          node.visible = false;
          node.userData.hiddenByDefault = true;
          node.userData._jyx2HiddenRoot = true;
          markedCount++;
        }
      }
    }
  }
  void root;
  return markedCount;
}

/**
 * Spatially batches and instances identical static GLB meshes so Draw Calls drop sharply
 * for mobile 60fps+ performance while leaving protected/interactive/outlined nodes untouched.
 */
export function optimizeStaticSceneBatches(
  glbRoot: THREE.Object3D,
  protectedSet: Set<THREE.Object3D>,
  batchParent: THREE.Group,
  chunkSize = 42
): { batchedDrawGroups: number; instancedCount: number; mergedCount: number } {
  glbRoot.updateMatrixWorld(true);
  const candidates: THREE.Mesh[] = [];

  glbRoot.traverse((obj) => {
    if (protectedSet.has(obj)) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !isVisibleInHierarchy(mesh, glbRoot) || !mesh.geometry || Array.isArray(mesh.material)) return;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    // Never batch/hide a parent Mesh that owns visible child meshes (e.g. Wall_24 owning Cube/Window children);
    // Three.js hides the entire subtree, causing wall/window gaps when children fall into a different spatial chunk.
    if (mesh.children.length > 0) {
      let hasChildMesh = false;
      mesh.traverse((child) => {
        if (child !== mesh && (child as THREE.Mesh).isMesh && !child.userData?.isJyx2Outline && !child.userData?.isJyx2GhostDepth) {
          hasChildMesh = true;
        }
      });
      if (hasChildMesh) return;
    }
    if (mesh.matrixWorld.determinant() <= 0) return;
    if (
      mesh.userData?.isJyx2Outline ||
      mesh.userData?.isJyx2GhostDepth ||
      mesh.userData?.isJyx2Ghost ||
      mesh.userData?.isNativeWater ||
      mesh.userData?.isJyx2Lightbeam ||
      mesh.userData?.isShadowsOnly
    ) {
      return;
    }
    const lowerName = (mesh.name || '').toLowerCase();
    if (lowerName === 'terrain' || lowerName.includes('terrainmesh')) return;

    const mat = mesh.material as THREE.Material;
    const kind = (mat.userData?.jyx2Converted as string | undefined) ?? '';
    if (
      kind === 'water' ||
      kind === 'lightbeam' ||
      kind === 'ghost' ||
      kind === 'billboard' ||
      kind === 'terrain' ||
      mat.transparent ||
      mat.userData?.jyx2Dissolve
    ) {
      return;
    }
    if (!mesh.geometry.getAttribute('position')) return;
    candidates.push(mesh);
  });

  if (candidates.length < 2) {
    return { batchedDrawGroups: 0, instancedCount: 0, mergedCount: 0 };
  }

  const batchGroup = new THREE.Group();
  batchGroup.name = 'StaticBatchedScene';
  let batchedDrawGroups = 0;
  let instancedCount = 0;
  let mergedCount = 0;
  const handled = new Set<THREE.Mesh>();

  // Pass 1: InstancedMesh for repeated identical geometry + material
  const instBuckets = new Map<string, { geom: THREE.BufferGeometry; mat: THREE.Material; meshes: THREE.Mesh[] }>();
  for (const m of candidates) {
    const outline = m.userData._jyx2OutlineMesh as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | undefined;
    // Dense props in separate rooms (braziers, statues, etc.) need individual culling.
    const vertices = m.geometry.index?.count ?? m.geometry.getAttribute('position').count;
    if (outline && (!outline.visible || protectedSet.has(outline) || vertices > 1800)) continue;
    const ink = outline ? `${outline.material.color.getHex()}:${outline.material.userData._baseOutlineNDC}` : '';
    const key = `${spatialKey(m, chunkSize)}:${m.geometry.uuid}:${(m.material as THREE.Material).uuid}:${m.castShadow ? 1 : 0}:${m.receiveShadow ? 1 : 0}:${ink}`;
    let b = instBuckets.get(key);
    if (!b) {
      b = { geom: m.geometry, mat: m.material as THREE.Material, meshes: [] };
      instBuckets.set(key, b);
    }
    b.meshes.push(m);
  }

  for (const b of instBuckets.values()) {
    if (b.meshes.length < 4) continue;
    const inst = new THREE.InstancedMesh(b.geom, b.mat, b.meshes.length);
    inst.name = `StaticInst_${batchedDrawGroups++}`;
    inst.castShadow = b.meshes[0].castShadow;
    inst.receiveShadow = b.meshes[0].receiveShadow;
    const inkSource = b.meshes[0].userData._jyx2OutlineMesh as THREE.Mesh | undefined;
    let inkMesh: THREE.InstancedMesh | null = null;
    if (inkSource) {
      // The original renderers and their outlines stay available to the editor.
      // Both passes share the exact same instance transforms and frustum bounds.
      const ink = new THREE.InstancedMesh(b.geom, inkSource.material, b.meshes.length);
      ink.instanceMatrix = inst.instanceMatrix;
      ink.userData.isJyx2Outline = true;
      ink.name = inst.name + '_Outline';
      batchGroup.add(ink);
      inkMesh = ink;
      for (const mesh of b.meshes) mesh.userData._jyx2OutlineMesh.visible = false;
    }
    for (let i = 0; i < b.meshes.length; i++) {
      inst.setMatrixAt(i, b.meshes[i].matrixWorld);
      b.meshes[i].visible = false;
      handled.add(b.meshes[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    if (inkMesh && inst.boundingSphere) {
      inkMesh.boundingSphere = inst.boundingSphere.clone();
    }
    batchGroup.add(inst);
    instancedCount += b.meshes.length;
  }

  // Pass 2: Spatial-chunk mergeGeometries for remaining unique geometries sharing material & attributes
  const wp = new THREE.Vector3();
  const mergeBuckets = new Map<string, THREE.Mesh[]>();
  for (const m of candidates) {
    if (handled.has(m) || m.userData._jyx2OutlineMesh) continue;
    // Never bake world transforms into wind-swaying meshes: merging collapses each mesh's
    // local pivot to world (0,0,0), causing roots at high terrain elevations to float/drift.
    if ((m.material as THREE.Material).userData?.jyx2WindSway) continue;
    const posAttr = m.geometry.getAttribute('position');
    if (posAttr.count > 12000) continue;
    m.getWorldPosition(wp);
    const cx = Math.floor(wp.x / chunkSize);
    const cz = Math.floor(wp.z / chunkSize);
    const attrNames = Object.keys(m.geometry.attributes).sort().join(',');
    const key = `${cx},${cz}:${(m.material as THREE.Material).uuid}:${attrNames}:${m.castShadow ? 1 : 0}:${m.receiveShadow ? 1 : 0}`;
    let arr = mergeBuckets.get(key);
    if (!arr) {
      arr = [];
      mergeBuckets.set(key, arr);
    }
    arr.push(m);
  }

  for (const arr of mergeBuckets.values()) {
    if (arr.length < 2) continue;
    const geosToMerge: THREE.BufferGeometry[] = [];
    const sourceMeshes: THREE.Mesh[] = [];
    let vertAcc = 0;

    const flushBatch = () => {
      if (geosToMerge.length < 2) {
        for (const g of geosToMerge) g.dispose();
        geosToMerge.length = 0;
        sourceMeshes.length = 0;
        vertAcc = 0;
        return;
      }
      const merged = mergeGeometries(geosToMerge, false);
      for (const g of geosToMerge) g.dispose();
      if (merged) {
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, sourceMeshes[0].material);
        mesh.name = `StaticMerged_${batchedDrawGroups++}`;
        mesh.castShadow = sourceMeshes[0].castShadow;
        mesh.receiveShadow = sourceMeshes[0].receiveShadow;
        batchGroup.add(mesh);
        for (const s of sourceMeshes) s.visible = false;
        mergedCount += sourceMeshes.length;
      }
      geosToMerge.length = 0;
      sourceMeshes.length = 0;
      vertAcc = 0;
    };

    for (const s of arr) {
      const cloned = s.geometry.index ? s.geometry.toNonIndexed() : s.geometry.clone();
      cloned.applyMatrix4(s.matrixWorld);
      const count = cloned.getAttribute('position')?.count ?? 0;
      if (vertAcc > 0 && vertAcc + count > 32768) {
        flushBatch();
      }
      geosToMerge.push(cloned);
      sourceMeshes.push(s);
      vertAcc += count;
    }
    flushBatch();
  }

  if (batchGroup.children.length > 0) {
    batchParent.add(batchGroup);
  }
  return { batchedDrawGroups, instancedCount, mergedCount };
}

/**
 * Composes an entire 3D exploration or custom MOD scene onto the Three.js Native pipeline
 * (real GLB geometry OR custom WuxiaPrefabs terrain/sky/mountains/water/grass).
 */
export async function composeNativeScene(
  sceneDef: SceneDef,
  quality: GraphicsQuality,
  opts: { isCancelled: () => boolean; maxAnisotropy?: number; isEditor?: boolean }
): Promise<ComposedSceneHandle | null> {
  const root = new THREE.Group();
  root.name = `NativeScene_${sceneDef.id}`;
  const nodeByPath = new Map<string, THREE.Object3D>();
  const nodesByPath = new Map<string, THREE.Object3D[]>();
  const waterSystem = new NativeWaterSystem();
  const matAnims = createMaterialAnimationContext();
  let glbRoot: THREE.Object3D | null = null;
  let fixtures: SceneFixtures | undefined;
  let worldLabelHeights: Map<string, number> | undefined;
  let terrainMesh: THREE.Mesh | null = null;
  const terrainMeshes: THREE.Mesh[] = [];
  let terrainHeightField: TerrainHeightField | null = null;
  let baseTerrainGrid: ReturnType<typeof terrainGrid> = null;
  let sceneMixer: THREE.AnimationMixer | null = null;
  let meta: Jyx2SceneMeta | null = null;

  const preset = THEME_PRESETS[sceneDef.theme] ?? THEME_PRESETS.village;

  if (sceneDef.sceneGltfUrl) {
    const naturalWorld = sceneDef.isWorldMap && !opts.isEditor && !hasAnyTerrainEdits(sceneDef.terrainEdits);
    const [gltf, loadedMeta, heights] = await Promise.all([
      loadSceneGlb(sceneDef.sceneGltfUrl),
      sceneDef.sceneMetaUrl ? fetchSceneMeta(sceneDef.sceneMetaUrl) : Promise.resolve(null),
      naturalWorld ? loadWorldTerrain(sceneDef.sceneGltfUrl) : null,
    ]);
    if (opts.isCancelled()) {
      disposeObjectSubtree(gltf.scene);
      return null;
    }

    meta = loadedMeta;
    glbRoot = gltf.scene;

    const indexed = indexGlbNodePaths(glbRoot);
    for (const [k, v] of indexed.nodeByPath) nodeByPath.set(k, v);
    for (const [k, v] of indexed.nodesByPath) nodesByPath.set(k, v);

    glbRoot.traverse((obj) => {
      if (obj.userData?.hiddenSelf === true) {
        obj.visible = false;
        obj.userData.hiddenByDefault = true;
        obj.userData._jyx2HiddenRoot = true;
      } else if (obj.userData?.hiddenByDefault && !hasHiddenDefaultAncestor(obj, glbRoot)) {
        obj.visible = false;
        obj.userData._jyx2HiddenRoot = true;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const lower = (obj.name || '').toLowerCase();
        if (lower === 'terrain' || lower.includes('terrainmesh')) {
          terrainMesh = obj as THREE.Mesh;
          terrainMeshes.push(terrainMesh);
        }
      }
    });

    markHiddenSelfSubtrees(glbRoot, nodesByPath, sceneDef.hiddenSelfNodePaths);
    markShadowOnlySubtrees(glbRoot, nodesByPath, sceneDef.shadowOnlyNodePaths);

    applyNativeWuxiaMaterials(glbRoot, {
      defaultShader: 'static',
      viewTarget: opts.isEditor ? undefined : matAnims.viewTarget,
      cutoutWeight: opts.isEditor ? undefined : matAnims.cutoutWeight,
      actorScale: opts.isEditor ? undefined : matAnims.actorScale,
      terrainSplat: meta?.terrainSplat,
      terrainMesh,
      terrainMeshes,
      waterSystem,
      isWorldMap: sceneDef.isWorldMap,
      maxAnisotropy: opts.maxAnisotropy ?? GRAPHICS_PROFILES[quality].anisotropy,
      onShaderCreated: (_mat, refs) => {
        if (refs.uTime && refs.uWindStrength) {
          matAnims.windMaterials.push({
            uTime: refs.uTime,
            uWindStrength: refs.uWindStrength,
          });
        } else if (refs.uTime) {
          matAnims.timeMaterials.push({ uTime: refs.uTime });
        }
        if (refs.uPlayerPos) {
          matAnims.dissolveMaterials.push({
            uPlayerPos: refs.uPlayerPos,
            uDissolveWeight: refs.uDissolveWeight,
          });
        }
      },
    });

    root.add(glbRoot);
    const entry = /kezhan/i.test(meta?.sceneName ?? '') ? new THREE.Vector3().copy(sceneDef.spawnPoint) : undefined;
    if (!sceneDef.isWorldMap) fixtures = locateFixtures(glbRoot, entry);

    const protectedPaths: string[] = [];
    for (const npc of sceneDef.npcs) {
      if (npc.targetNodePaths) protectedPaths.push(...npc.targetNodePaths);
    }
    for (const ch of sceneDef.chests) {
      if (ch.targetNodePaths) protectedPaths.push(...ch.targetNodePaths);
    }
    for (const p of sceneDef.portals) {
      if (p.targetNodePaths) protectedPaths.push(...p.targetNodePaths);
    }
    if (sceneDef.hiddenSelfNodePaths) {
      protectedPaths.push(...sceneDef.hiddenSelfNodePaths);
    }
    if (sceneDef.sceneNodeOverrides) {
      for (const pathKey of Object.keys(sceneDef.sceneNodeOverrides)) {
        protectedPaths.push(pathKey);
      }
    }
    if (meta?.chests) {
      for (const ch of meta.chests) protectedPaths.push(ch.nodePath);
    }
    if (meta?.fixObjects) {
      for (const fo of meta.fixObjects) protectedPaths.push(fo.nodePath);
    }
    if (meta?.boatSpawn?.nodePath) protectedPaths.push(meta.boatSpawn.nodePath);
    if (meta?.dynamicMarkers) {
      for (const dm of meta.dynamicMarkers) protectedPaths.push(dm.path);
    }
    const protectedSet = opts.isEditor ? new Set<THREE.Object3D>()
      : collectProtectedNodes(glbRoot, nodesByPath, protectedPaths, gltf.animations);
    const useOriginalTerrain = !opts.isEditor && !hasAnyTerrainEdits(sceneDef.terrainEdits) &&
      !!terrainMesh && terrainMeshes.length === 1 && !protectedSet.has(terrainMesh);
    if (terrainMesh && terrainMeshes.length === 1) {
      // Capture regular height grid BEFORE detailedWorldTerrain replaces geometry with adaptive tiles.
      baseTerrainGrid = terrainGrid(terrainMesh);
    }
    const places = naturalWorld && useOriginalTerrain && meta ? worldPlaces(glbRoot, meta) : null;
    if (terrainMesh && terrainMeshes.length === 1 && meta?.terrainSplat) {
      upgradeTerrainMaterial(terrainMesh, meta.terrainSplat, sceneDef.isWorldMap,
        useOriginalTerrain && (!sceneDef.isWorldMap || places) ? glbRoot : undefined, protectedSet);
    }
    if (terrainMesh && sceneDef.isWorldMap) {
      const ocean = findOceanSurface(glbRoot, terrainMesh);
      const oceanY = ocean?.level ?? 4.95;
      const bounds = ocean?.bounds ?? new THREE.Box3().setFromObject(terrainMesh);
      let sharedOceanMat = ocean?.material;
      if (!sharedOceanMat) {
        sharedOceanMat = createNativeWaterMaterial({
          name: 'NativeBigMapOceanHorizon',
          isWorldMap: true,
        });
        waterSystem.register(sharedOceanMat);
      }
      if (useOriginalTerrain) {
        const detailed = places && meta
          ? detailedWorldTerrain(terrainMesh, heights, places, protectedSet, meta.portals) : null;
        // Accurate coastlines already meet the water. The coarse shoreline
        // mask still colours the water but must not cut through small islands.
        if (ocean && meta?.terrainSplat) attachShoreline(terrainMesh, sharedOceanMat, oceanY, !detailed);
        if (places && meta) {
          worldLabelHeights = addWorldLandmarks(sceneDef, meta, places, root, terrainMesh, protectedSet, detailed);
        }
      }
      root.add(buildOceanExtensionGroup(oceanY, sharedOceanMat,
        bounds.min.x, bounds.max.x, bounds.min.z, bounds.max.z));
    }

    if (!opts.isEditor) {
      elevateBuriedExitLights(glbRoot, meta);
      if (!terrainMesh) finishCaveCutaway(glbRoot);
      for (const tm of terrainMeshes) protectedSet.add(tm);
      if (sceneDef.isWorldMap) {
        batchBillboardTrees(glbRoot, protectedSet, root);
      } else {
        const originalTerrain =
          hasAnyTerrainEdits(sceneDef.terrainEdits) || terrainMeshes.length !== 1 ? null : terrainMesh;
        if (originalTerrain) addTerrainBorder(glbRoot, originalTerrain, root);
        addLandscapeDetails(glbRoot, root, protectedSet, originalTerrain, matAnims);
      }
      optimizeStaticSceneBatches(glbRoot, protectedSet, root, sceneDef.isWorldMap ? 22 : 24);
    }

    // Play embedded animated NPCs with staggered phases. Nodes a MOD marks `animate: false` in
    // `sceneNodeOverrides` (statues exported with an idle clip) hold their clip's first frame instead
    // of looping — stopping them outright would show the rig's bind (T) pose.
    if (gltf.animations && gltf.animations.length > 0) {
      const frozenNames = new Set<string>();
      const matchFrozen = createGlbPathMatcher(nodesByPath.keys());
      for (const [path, ov] of Object.entries(sceneDef.sceneNodeOverrides ?? {})) {
        if (ov?.animate !== false) continue;
        const clean = path.replace(/^Level\//, '');
        for (const q of new Set([path, `Level/${clean}`, clean])) {
          for (const actual of matchFrozen(q)) {
            for (const node of nodesByPath.get(actual) ?? []) node.traverse((c) => c.name && frozenNames.add(c.name));
          }
        }
      }
      sceneMixer = new THREE.AnimationMixer(glbRoot);
      gltf.animations.forEach((clip, idx) => {
        const isFrozen = (t: THREE.KeyframeTrack) => frozenNames.has(t.name.split('.')[0]);
        const frozenTracks = frozenNames.size ? clip.tracks.filter(isFrozen) : [];
        const liveClip = frozenTracks.length
          ? new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.filter((t) => !isFrozen(t)))
          : clip;
        if (liveClip.tracks.length) {
          const action = sceneMixer!.clipAction(liveClip);
          action.setLoop(THREE.LoopRepeat, Infinity);
          action.time = (idx * 0.43) % Math.max(0.1, clip.duration);
          action.play();
        }
        if (frozenTracks.length) {
          const hold = sceneMixer!.clipAction(new THREE.AnimationClip(`${clip.name}#still`, clip.duration, frozenTracks));
          hold.play();
          hold.paused = true;
        }
      });
    }
  } else {
    // Custom MOD scene without an exported Unity GLB: full Three.js Native terrain + skirt + prefabs
    const size = sceneDef.groundSize || 64;
    const groundGeo = new THREE.PlaneGeometry(size, size, 64, 64);
    const groundMat = new THREE.MeshLambertMaterial({
      map: getTerrainTexture(sceneDef.theme),
    });
    patchStylizedWuxiaLambert(groundMat, { mode: 'lambert', surface: 'terrain', worldScale: sceneDef.isWorldMap, wrap: 0.1, brightness: 0.96 });
    terrainMesh = new THREE.Mesh(groundGeo, groundMat);
    terrainMesh.name = 'CustomSceneTerrain';
    terrainMesh.rotation.x = -Math.PI / 2;
    terrainMesh.receiveShadow = true;
    root.add(terrainMesh);
    terrainMeshes.push(terrainMesh);

    if (sceneDef.isWorldMap) {
      const oceanMat = createNativeWaterMaterial({
        isWorldMap: true,
        deepColor: '#0e288c',
        shallowColor: '#2974e8',
      });
      waterSystem.register(oceanMat);
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(size * 6, size * 6), oceanMat);
      sea.rotation.x = -Math.PI / 2;
      sea.position.y = -0.25;
      root.add(sea);
    } else {
      root.add(buildSeamlessTerrainSkirt(terrainMesh, preset.skirtGroundColor));
    }
  }

  if (terrainMesh && (opts.isEditor || hasAnyTerrainEdits(sceneDef.terrainEdits))) {
    attachEditableTerrainOverlay(terrainMesh);
    if (hasAnyTerrainEdits(sceneDef.terrainEdits)) {
      applyTerrainEditsToMesh(terrainMesh, sceneDef.terrainEdits);
      baseTerrainGrid = terrainMeshes.length === 1 ? terrainGrid(terrainMesh) : null;
    }
  }

  // Bake full static solid surface height field (terrain + rocks + cliffs + buildings + static batches)
  // so snow/rain/hail particles & decals collide with rock mountains instead of clipping through them.
  terrainHeightField = buildSceneSurfaceHeightField(root, {
    terrainMesh,
    baseTerrainGrid,
    isWorldMap: sceneDef.isWorldMap,
  });

  // The node index is complete once the scene is composed, so lookups can be cached. Each one
  // otherwise scans every node, and a visibility refresh does dozens of them: on 光明顶 a story
  // event that changes ~240 events in a row took over a minute (issue #1532).
  const unityPathCache = new Map<string, THREE.Object3D[]>();
  let unityPathCacheSize = -1;
  let unityPathMatcher: (q: string) => string[] = () => [];
  const findNodesByUnityPath = (unityPath: string): THREE.Object3D[] => {
    if (unityPathCacheSize !== nodesByPath.size) {
      unityPathCache.clear();
      unityPathCacheSize = nodesByPath.size;
      unityPathMatcher = createGlbPathMatcher(nodesByPath.keys());
    }
    let matched = unityPathCache.get(unityPath);
    if (!matched) {
      matched = [];
      for (const actualPath of unityPathMatcher(unityPath)) {
        matched.push(...(nodesByPath.get(actualPath) ?? []));
      }
      unityPathCache.set(unityPath, matched);
    }
    return matched.slice();
  };

  return {
    root,
    glbRoot,
    fixtures,
    worldLabelHeights,
    terrainMesh,
    terrainMeshes,
    terrainHeightField,
    sceneMixer,
    nodeByPath,
    nodesByPath,
    findNodesByUnityPath,
    waterSystem,
    matAnims,
    meta,
    dispose() {
      sceneMixer?.stopAllAction();
      matAnims.clear();
      waterSystem.clear();
      terrainHeightField?.dispose();
      disposeEditableTerrainOverlay(terrainMesh);
      disposeObjectSubtree(root);
    },
  };
}

/**
 * Helper to load a custom user prop (optional GLB/GLTF/FBX/OBJ model override or WuxiaPrefab fallback).
 */
export async function buildScenePropObject(
  kind: Parameters<typeof createPropMesh>[0],
  colorTint?: string,
  gltfUrl?: string,
  opts?: {
    onError?: (err: unknown) => void;
    viewTarget?: THREE.Vector3;
    cutoutWeight?: { value: number };
    actorScale?: { value: number };
  }
): Promise<THREE.Object3D> {
  if (gltfUrl) {
    try {
      const asset = await loadNativeModelAsset(gltfUrl);
      applyNativeWuxiaMaterials(asset.root, {
        viewTarget: opts?.viewTarget,
        cutoutWeight: opts?.cutoutWeight,
        actorScale: opts?.actorScale,
        defaultShader: 'static',
        enableOutlines: false,
      });
      if (colorTint) {
        const tint = new THREE.Color(colorTint);
        asset.root.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh || !m.material) return;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            const cMat = mat as THREE.MeshLambertMaterial;
            if (cMat.color) cMat.color.multiply(tint);
          }
        });
      }
      const box = new THREE.Box3().setFromObject(asset.root);
      if (!box.isEmpty() && Number.isFinite(box.min.y) && Math.abs(box.min.y) > 0.08) {
        asset.root.position.y -= box.min.y;
      }
      return asset.root;
    } catch (err) {
      opts?.onError?.(err);
      // Fallback to WuxiaPrefab below
    }
  }
  return createPropMesh(kind, colorTint, opts?.viewTarget, opts?.cutoutWeight, opts?.actorScale);
}
