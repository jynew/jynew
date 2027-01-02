import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hasAnyTerrainEdits } from '../../core/editor/terrainBrush';
import { stripModelVariant } from '../../assets/modelProfiles';
import type { MaterialSlotOverride, SceneDef, SceneLight } from '../../core/schema/modSchema';
import {
  disposeObjectSubtree,
  getGltfTextureReport,
  loadNativeModelAsset,
  registerLivePrefabSourceScene,
  type SceneTextureReport,
} from '../core/AssetCache';
import { extractPunctualLightsFromObject } from '../core/glbLights';
import { createGlbPathMatcher, indexGlbNodePaths } from '../core/glbNodeIndex';
import type { GraphicsQuality, Jyx2SceneMeta } from '../core/types';
import { GRAPHICS_PROFILES } from '../core/graphicsQuality';
import { getTerrainTexture } from '../wuxiaTextures';
import { locateFixtures, type SceneFixtures } from './Lanterns';
import { THEME_PRESETS } from './EnvironmentRig';
import {
  applyNativeWuxiaMaterials,
  applyPropMaterialOverrides,
  collectGroundFoliageMaterials,
  separateInstancedMaterials,
  createMaterialAnimationContext,
  isTerrainMeshNode,
  patchStylizedWuxiaLambert,
  resolveAndPrepareModelMaterials,
  type NativeShaderUniformRef,
} from './NativeMaterialSystem';
import {
  applyTerrainEditsToMesh,
  attachEditableTerrainOverlay,
  buildSeamlessTerrainSkirt,
  disposeEditableTerrainOverlay,
  loadSceneWithTerrain,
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
import { detailedWorldTerrain, loadWorldTerrain, prepareTerrainCulling } from './WorldTerrain';
import { addWorldLandmarks, worldPlaces } from './WorldLandmarks';
import { createPropMesh } from './WuxiaPrefabs';
import {
  buildSceneSurfaceHeightField,
  terrainGrid,
  type SceneSurfaceCache,
  type TerrainHeightField,
} from './TerrainGrid';
import { FoliageScatterSystem } from './FoliageScatterSystem';
import { PaintedWaterSystem } from './PaintedWaterSystem';

export interface WorldTreeCollider {
  x: number;
  y: number;
  z: number;
  radius: number;
}

const TREE_NODE_NAME_RE = /^(?:Plane_Tree|Tree_|Tree\d|B3_Songshu|Bamboo_|Palm|BigMap_Tree)/i;

export function isTreeNodeName(name: string): boolean {
  return TREE_NODE_NAME_RE.test((name || '').trim());
}

function markTreeMeshesAndCollectColliders(
  glbRoot: THREE.Object3D,
  isWorldMap: boolean
): WorldTreeCollider[] {
  glbRoot.updateMatrixWorld(true);
  const colliders: WorldTreeCollider[] = [];
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3();

  const walk = (obj: THREE.Object3D, inTreeSubtree: boolean, parentIsTreeContainer: boolean) => {
    const name = (obj.name || '').trim();
    const isTreeContainer =
      name === 'Tree' || name === 'TerrainTrees' || name === 'Trees';
    const isSelfTree =
      !isTreeContainer && (parentIsTreeContainer || isTreeNodeName(name));
    const nextInTree = inTreeSubtree || isSelfTree;

    if (nextInTree && (obj as THREE.Mesh).isMesh) {
      obj.userData.isNonWalkableSurface = true;
    }

    if (isWorldMap && parentIsTreeContainer && !isTreeContainer) {
      obj.getWorldPosition(tmpPos);
      obj.getWorldScale(tmpScale);
      const maxXZ = Math.max(Math.abs(tmpScale.x), Math.abs(tmpScale.z), 0.1);
      const radius = Math.max(0.32, Math.min(0.55, 0.42 * maxXZ));
      colliders.push({ x: tmpPos.x, y: tmpPos.y, z: tmpPos.z, radius });
    }

    for (const child of obj.children) {
      walk(child, nextInTree, isTreeContainer);
    }
  };

  walk(glbRoot, false, false);
  return colliders;
}

export interface ComposedSceneHandle {
  /** Release speculative programs on first draw or if the scene is discarded. */
  releaseWarmup?: () => void;
  root: THREE.Group;
  glbRoot: THREE.Object3D | null;
  fixtures?: SceneFixtures;
  /** Embedded KHR_lights_punctual lights extracted & stripped from the loaded scene GLB. */
  embeddedLights?: SceneLight[];
  worldLabelHeights?: Map<string, number>;
  worldTreeColliders?: WorldTreeCollider[];
  terrainMesh: THREE.Mesh | null;
  terrainMeshes?: THREE.Mesh[];
  terrainHeightField?: TerrainHeightField | null;
  groundFoliageMaterials?: THREE.Material[];
  foliageSystem?: FoliageScatterSystem;
  paintedWaterSystem?: PaintedWaterSystem;
  sceneMixer: THREE.AnimationMixer | null;
  nodeByPath: Map<string, THREE.Object3D>;
  nodesByPath: Map<string, THREE.Object3D[]>;
  findNodesByUnityPath: (unityPath: string) => THREE.Object3D[];
  waterSystem: NativeWaterSystem;
  matAnims: ReturnType<typeof createMaterialAnimationContext>;
  meta: Jyx2SceneMeta | null;
  metaError?: string | null;
  textureReport?: SceneTextureReport;
  setPrefabSourceActive?: (active: boolean) => void;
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

function findCommonTreeContainer(meshes: THREE.Mesh[], glbRoot: THREE.Object3D): THREE.Object3D | null {
  if (meshes.length === 0) return null;
  // Walk up from first mesh to find a named container like TerrainTrees that holds the whole bucket
  let candidate: THREE.Object3D | null = meshes[0].parent;
  while (candidate && candidate !== glbRoot) {
    if (/TerrainTrees/i.test(candidate.name)) {
      const target = candidate;
      const allInside = meshes.every((m) => {
        let p: THREE.Object3D | null = m.parent;
        while (p) {
          if (p === target) return true;
          p = p.parent;
        }
        return false;
      });
      if (allInside) return target;
    }
    candidate = candidate.parent;
  }
  return null;
}

function batchBillboardTrees(
  glbRoot: THREE.Object3D,
  protectedNodes: Set<THREE.Object3D>,
  batchParent: THREE.Group,
  opts?: { parentUnderSourceGroup?: boolean }
): void {
  glbRoot.updateMatrixWorld(true);
  const buckets = new Map<string, { geom: THREE.BufferGeometry; mat: THREE.Material; meshes: THREE.Mesh[] }>();

  glbRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (
      !mesh.isMesh ||
      protectedNodes.has(mesh) ||
      mesh.userData?._jyx3StaticBatch ||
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

  const fallbackBatchGroup = new THREE.Group();
  fallbackBatchGroup.name = 'BillboardTreesBatch';
  let batchIdx = 0;
  const invParent = new THREE.Matrix4();
  const localMat = new THREE.Matrix4();

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 3) continue;
    const targetParent =
      opts?.parentUnderSourceGroup
        ? (findCommonTreeContainer(bucket.meshes, glbRoot) ?? fallbackBatchGroup)
        : fallbackBatchGroup;
    const useLocal = targetParent !== fallbackBatchGroup;
    if (useLocal) {
      targetParent.updateMatrixWorld(true);
      invParent.copy(targetParent.matrixWorld).invert();
    }

    const inst = new THREE.InstancedMesh(bucket.geom, bucket.mat, bucket.meshes.length);
    inst.name = `BatchedBillboardTrees_${batchIdx++}`;
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.userData._jyx3StaticBatch = true;
    inst.raycast = NOOP_BATCH_RAYCAST;

    let maxScale = 1;
    for (let i = 0; i < bucket.meshes.length; i++) {
      const src = bucket.meshes[i];
      if (useLocal) {
        localMat.multiplyMatrices(invParent, src.matrixWorld);
        inst.setMatrixAt(i, localMat);
      } else {
        inst.setMatrixAt(i, src.matrixWorld);
      }
      maxScale = Math.max(maxScale, src.matrixWorld.getMaxScaleOnAxis());
      src.visible = false;
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    if (inst.boundingSphere) inst.boundingSphere.radius += Math.max(2.5, maxScale * 0.75); // billboard rotation and wind
    targetParent.add(inst);
  }

  if (fallbackBatchGroup.children.length > 0) {
    batchParent.add(fallbackBatchGroup);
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
      (m.material as THREE.ShaderMaterial | undefined)?.uniforms?.uTopFaceOnly?.value > 0.5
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
    if (name === 'NPC' || name === 'Dynamic' || /^GasWalls\d*$/i.test(name)) {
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
  // Shadow-only markers historically select all numbered copies, even
  // when the unsuffixed name is present. Index once for the whole list.
  const matchPaths = createGlbPathMatcher(nodesByPath.keys(), true);
  const seen = new Set<THREE.Object3D>();
  let markedCount = 0;
  for (const query of shadowOnlyNodePaths) {
    if (!query) continue;
    const clean = query.replace(/^Level\//, '');
    for (const q of new Set([query, `Level/${clean}`, clean])) {
      for (const actualPath of matchPaths(q)) {
        for (const node of nodesByPath.get(actualPath) ?? []) {
          if (seen.has(node)) continue;
          seen.add(node);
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

// Three's sphere test is intentionally coarse for long rows of columns, walls
// and gates. Reject a whole static batch with a tighter box in the colour pass.
// Restore count immediately for shadow passes, raycasts and other cameras.
function cullStaticInstances(mesh: THREE.InstancedMesh, bounds: THREE.Box3): void {
  const matrix = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  let count = mesh.count;
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(matrix);
    count = mesh.count;
    if (!frustum.intersectsBox(bounds)) mesh.count = 0;
  };
  mesh.onAfterRender = () => { mesh.count = count; };
}

/**
 * Spatially batches and instances identical static GLB meshes so Draw Calls drop sharply
 * for mobile 60fps+ performance while leaving protected/interactive/outlined nodes untouched.
 */
export function optimizeStaticSceneBatches(
  glbRoot: THREE.Object3D,
  protectedSet: Set<THREE.Object3D>,
  batchParent: THREE.Group,
  chunkSize = 42,
  batchParents = false
): { batchedDrawGroups: number; instancedCount: number; mergedCount: number } {
  glbRoot.updateMatrixWorld(true);
  const candidates: THREE.Mesh[] = [];
  const hideSource = (mesh: THREE.Mesh) => {
    // A visibility flag would also hide the children (wall trim, shutters).
    // Layer masks only affect the source draw, not child traversal.
    if (batchParents && mesh.children.length > 0) {
      mesh.userData._jyx3BatchedParentMask = mesh.layers.mask;
      mesh.layers.disableAll();
    } else {
      mesh.visible = false;
    }
  };

  glbRoot.traverse((obj) => {
    if (protectedSet.has(obj)) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !isVisibleInHierarchy(mesh, glbRoot) || !mesh.geometry || Array.isArray(mesh.material)) return;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    // Editor callers keep the full transform hierarchy for direct selection.
    // During play we can hide just the parent's draw, even with live children.
    if (!batchParents && mesh.children.some(child =>
      !child.userData.isJyx2Outline && !child.userData.isJyx2GhostDepth)) return;
    if (mesh.morphTargetInfluences || mesh.layers.mask === 0) return;
    if (mesh.matrixWorld.determinant() <= 0) return;
    if (
      mesh.userData?.isJyx2Outline ||
      mesh.userData?.isJyx2GhostDepth ||
      mesh.userData?.isJyx2Ghost ||
      mesh.userData?.isNativeWater ||
      mesh.userData?.isJyx2Lightbeam ||
      mesh.userData?.isShadowsOnly ||
      mesh.userData?._jyx3StaticBatch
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
    const nonWalk = m.userData?.isNonWalkableSurface ? 1 : 0;
    const key = `${spatialKey(m, chunkSize)}:${m.geometry.uuid}:${(m.material as THREE.Material).uuid}:${m.castShadow ? 1 : 0}:${m.receiveShadow ? 1 : 0}:${nonWalk}:${ink}:${m.layers.mask}:${m.renderOrder}`;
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
    inst.layers.mask = b.meshes[0].layers.mask;
    inst.renderOrder = b.meshes[0].renderOrder;
    inst.castShadow = b.meshes[0].castShadow;
    inst.receiveShadow = b.meshes[0].receiveShadow;
    if (b.meshes[0].customDepthMaterial) inst.customDepthMaterial = b.meshes[0].customDepthMaterial;
    if (b.meshes[0].customDistanceMaterial) inst.customDistanceMaterial = b.meshes[0].customDistanceMaterial;
    if (b.meshes[0].onBeforeShadow !== THREE.Object3D.prototype.onBeforeShadow) {
      inst.onBeforeShadow = b.meshes[0].onBeforeShadow;
    }
    if (b.meshes[0].userData?.isNonWalkableSurface) inst.userData.isNonWalkableSurface = true;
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
      hideSource(b.meshes[i]);
      handled.add(b.meshes[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    if (inst.boundingSphere && b.mat.userData?.jyx2WindSway) {
      inst.boundingSphere.radius += 1.5;
    }
    if (inkMesh && inst.boundingSphere) {
      inkMesh.boundingSphere = inst.boundingSphere.clone();
    }
    if (batchParents && !b.mat.userData.jyx2WindSway && !(b.mat instanceof THREE.ShaderMaterial) &&
        !(b.mat as THREE.MeshStandardMaterial).displacementMap) {
      inst.computeBoundingBox();
      if (inst.boundingBox) {
        // Leave room for the outline and quantized GLB vertex positions.
        const bounds = inst.boundingBox.clone().expandByScalar(inkMesh ? 0.5 : 0.02);
        cullStaticInstances(inst, bounds);
        if (inkMesh) cullStaticInstances(inkMesh, bounds);
      }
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
    const nonWalk = m.userData?.isNonWalkableSurface ? 1 : 0;
    const key = `${cx},${cz}:${(m.material as THREE.Material).uuid}:${attrNames}:${m.castShadow ? 1 : 0}:${m.receiveShadow ? 1 : 0}:${nonWalk}:${m.layers.mask}:${m.renderOrder}`;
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
        mesh.layers.mask = sourceMeshes[0].layers.mask;
        mesh.renderOrder = sourceMeshes[0].renderOrder;
        mesh.castShadow = sourceMeshes[0].castShadow;
        mesh.receiveShadow = sourceMeshes[0].receiveShadow;
        if (sourceMeshes[0].userData?.isNonWalkableSurface) mesh.userData.isNonWalkableSurface = true;
        batchGroup.add(mesh);
        for (const s of sourceMeshes) hideSource(s);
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

const NOOP_BATCH_RAYCAST = (): void => {};
const ZERO_SCALE_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

interface CrowdInstBatchRecord {
  kind: 'inst';
  container: THREE.Object3D;
  inst: THREE.InstancedMesh;
  slots: Array<{ orig: THREE.Object3D; baseMatrix: THREE.Matrix4 }>;
  lastVisible: boolean[];
}

interface CrowdBakedBatchRecord {
  kind: 'baked';
  container: THREE.Object3D;
  baked: THREE.Mesh;
  bakedOutline?: THREE.Mesh;
  orig: THREE.Object3D;
}

type CrowdBatchVisibilityRecord = CrowdInstBatchRecord | CrowdBakedBatchRecord;

function isCrowdSlotVisible(orig: THREE.Object3D, container: THREE.Object3D): boolean {
  if (orig.userData?._jyx3BatchHidden) return false;
  let cur: THREE.Object3D | null = orig.parent;
  while (cur && cur !== container) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

/**
 * Syncs per-slot visibility for crowd-instanced static skinned groups (`CrowdInst_*` /
 * `BakedStaticSkinned_*`) whenever child nodes inside a crowd container are shown/hidden
 * by story commands such as `ReplaceSceneObject`.
 */
export function syncCrowdBatchVisibility(glbRoot: THREE.Object3D | null | undefined): void {
  if (!glbRoot) return;
  const records = glbRoot.userData?._jyx3CrowdBatches as CrowdBatchVisibilityRecord[] | undefined;
  if (!records || records.length === 0) return;

  for (const rec of records) {
    if (rec.kind === 'baked') {
      const vis = isCrowdSlotVisible(rec.orig, rec.container);
      rec.baked.visible = vis;
      if (rec.bakedOutline) rec.bakedOutline.visible = vis;
      continue;
    }
    let dirty = false;
    for (let i = 0; i < rec.slots.length; i++) {
      const slot = rec.slots[i];
      const vis = isCrowdSlotVisible(slot.orig, rec.container);
      if (vis !== rec.lastVisible[i]) {
        rec.lastVisible[i] = vis;
        rec.inst.setMatrixAt(i, vis ? slot.baseMatrix : ZERO_SCALE_MATRIX);
        dirty = true;
      }
    }
    if (dirty) {
      rec.inst.instanceMatrix.needsUpdate = true;
    }
  }
}

/**
 * Repairs Unity-exported GLB meshes named `<Base>_Skin` that lost their skin binding
 * (so they exported as ordinary non-skinned Mesh at identity TRS) while an empty sibling
 * node `<Base>` still holds the attachment transform (e.g. Guo Xiang's hair `头发_Skin`
 * / `头发` and Yuelingshan's `Object01_Skin` / `Object01`).
 */
export function repairUnskinnedSkinNodes(root: THREE.Object3D): number {
  let repaired = 0;
  const getOrigName = (o: THREE.Object3D): string =>
    String(
      (o.userData?._jyx3OrigName as string | undefined) ||
        (o.userData?.name as string | undefined) ||
        o.name ||
        ''
    );
  const hasMeshDescendant = (node: THREE.Object3D): boolean => {
    let found = false;
    node.traverse((c) => {
      if (c !== node && (c as THREE.Mesh).isMesh) found = true;
    });
    return found;
  };
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & { isSkinnedMesh?: boolean };
    if (!mesh.isMesh || mesh.isSkinnedMesh || !mesh.parent) return;
    const origName = getOrigName(mesh);
    const dedupMatch = (mesh.name || '').match(/^(.+)_Skin(_\d+)?$/);
    const baseName = origName.endsWith('_Skin')
      ? origName.slice(0, -'_Skin'.length)
      : dedupMatch?.[1] ?? '';
    if (!baseName) return;
    const dedupSuffix = dedupMatch?.[2] ?? '';
    const nearZeroPos =
      Math.abs(mesh.position.x) < 1e-4 &&
      Math.abs(mesh.position.y) < 1e-4 &&
      Math.abs(mesh.position.z) < 1e-4;
    const nearIdQuat =
      Math.abs(mesh.quaternion.x) < 1e-4 &&
      Math.abs(mesh.quaternion.y) < 1e-4 &&
      Math.abs(mesh.quaternion.z) < 1e-4 &&
      Math.abs(Math.abs(mesh.quaternion.w) - 1) < 1e-4;
    const nearUnitScale =
      Math.abs(mesh.scale.x - 1) < 1e-4 &&
      Math.abs(mesh.scale.y - 1) < 1e-4 &&
      Math.abs(mesh.scale.z - 1) < 1e-4;
    if (!nearZeroPos || !nearIdQuat || !nearUnitScale) return;

    const sibling = mesh.parent.children.find((c) => {
      if (c === mesh || (c as THREE.Mesh).isMesh || hasMeshDescendant(c)) return false;
      const cOrig = getOrigName(c);
      if (cOrig === baseName || c.name === baseName) return true;
      if (dedupSuffix && c.name === `${baseName}${dedupSuffix}`) return true;
      return false;
    });
    if (!sibling) return;
    const sibMoved =
      Math.abs(sibling.position.x) > 1e-4 ||
      Math.abs(sibling.position.y) > 1e-4 ||
      Math.abs(sibling.position.z) > 1e-4 ||
      Math.abs(sibling.quaternion.x) > 1e-4 ||
      Math.abs(sibling.quaternion.y) > 1e-4 ||
      Math.abs(sibling.quaternion.z) > 1e-4 ||
      Math.abs(sibling.scale.x - 1) > 1e-4 ||
      Math.abs(sibling.scale.y - 1) > 1e-4 ||
      Math.abs(sibling.scale.z - 1) > 1e-4;
    if (!sibMoved) return;

    mesh.position.copy(sibling.position);
    mesh.quaternion.copy(sibling.quaternion);
    mesh.scale.copy(sibling.scale);
    repaired++;
  });
  if (repaired > 0) root.updateMatrixWorld(true);
  return repaired;
}

/**
 * Bakes zero-animation SkinnedMeshes (e.g. hundreds of static crowd soldiers/cavalry) into
 * static geometries and instances them (plus sibling static gear meshes) directly under their
 * parent toggle container (e.g. `Level/NPC/背景 (1)`, `Level/NPC/第1波`) so `ReplaceSceneObject`
 * group visibility stays 100% intact while slashing draw calls & bone updates by 50x-100x.
 */
export function optimizeStaticSkinnedGroups(
  glbRoot: THREE.Object3D,
  animations: THREE.AnimationClip[] | undefined,
  explicitProtectedNodes: Set<THREE.Object3D>,
  minStaticSkinnedThreshold = 24,
  protectedSet?: Set<THREE.Object3D>
): { bakedSkinnedCount: number; instancedStaticCount: number; drawGroups: number } {
  // 1. Collect every bone/node targeted by any animation clip so animated characters stay untouched.
  const animatedNodeNames = new Set<string>();
  if (animations?.length) {
    for (const clip of animations) {
      for (const tr of clip.tracks) {
        const parsed = THREE.PropertyBinding.parseTrackName(tr.name);
        if (parsed.nodeName) animatedNodeNames.add(parsed.nodeName);
        const dotIdx = tr.name.indexOf('.');
        if (dotIdx > 0) animatedNodeNames.add(tr.name.slice(0, dotIdx));
      }
    }
  }
  const animatedNodes = new Set<THREE.Object3D>();
  if (animatedNodeNames.size > 0) {
    glbRoot.traverse((obj) => {
      if (obj.name && animatedNodeNames.has(obj.name)) {
        obj.traverse((c) => animatedNodes.add(c));
      }
    });
  }

  // 2. Identify all zero-animation SkinnedMeshes.
  const staticSkinnedMeshes: THREE.SkinnedMesh[] = [];
  glbRoot.traverse((obj) => {
    const sk = obj as THREE.SkinnedMesh;
    if (
      !sk.isSkinnedMesh ||
      !sk.skeleton ||
      !sk.geometry ||
      Array.isArray(sk.material) ||
      sk.userData?.isJyx2Outline ||
      sk.userData?.isJyx2GhostDepth ||
      sk.userData?.isShadowsOnly
    ) {
      return;
    }
    if (animatedNodes.has(sk)) return;
    for (const bone of sk.skeleton.bones) {
      if (bone && animatedNodes.has(bone)) return;
    }
    const pos = sk.geometry.getAttribute('position');
    const sIdx = sk.geometry.getAttribute('skinIndex');
    const sWgt = sk.geometry.getAttribute('skinWeight');
    if (!pos || !sIdx || !sWgt) return;
    staticSkinnedMeshes.push(sk);
  });

  if (staticSkinnedMeshes.length < minStaticSkinnedThreshold) {
    return { bakedSkinnedCount: 0, instancedStaticCount: 0, drawGroups: 0 };
  }

  glbRoot.updateMatrixWorld(true);

  const isStructuralParent = (p: THREE.Object3D | null): boolean => {
    if (!p || p === glbRoot) return true;
    const n = p.name || '';
    return n === 'NPC' || n === 'Dynamic' || n === 'Level' || /^GasWalls\d*$/i.test(n);
  };

  const resolveToggleContainer = (mesh: THREE.Object3D): THREE.Object3D => {
    let cur: THREE.Object3D | null = mesh.parent;
    if (!cur || cur === glbRoot) return glbRoot;
    while (cur) {
      if (explicitProtectedNodes.has(cur)) return cur;
      if (isStructuralParent(cur.parent)) return cur;
      cur = cur.parent;
    }
    return mesh.parent ?? glbRoot;
  };

  // Pose-baked static geometry cache keyed by `${sourceGeom.uuid}|${poseHash}`
  const bakedGeoCache = new Map<string, THREE.BufferGeometry>();
  const tmpMat = new THREE.Matrix4();
  const tmpPos = new THREE.Vector3();
  const tmpAcc = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();
  const tmpNormAcc = new THREE.Vector3();
  const tmpNormalMat3 = new THREE.Matrix3();

  const buildStrippedStaticGeometry = (
    srcGeo: THREE.BufferGeometry,
    newPos?: Float32Array,
    newNorm?: Float32Array
  ): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    for (const [attrName, attr] of Object.entries(srcGeo.attributes)) {
      if (attrName === 'skinIndex' || attrName === 'skinWeight') continue;
      if (attrName === 'position' && newPos) {
        g.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
      } else if (attrName === 'normal' && newNorm) {
        g.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
      } else {
        g.setAttribute(attrName, attr);
      }
    }
    if (srcGeo.index) g.setIndex(srcGeo.index);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };

  const bakeStaticSkinnedGeometry = (sk: THREE.SkinnedMesh): THREE.BufferGeometry => {
    const skeleton = sk.skeleton;
    const bones = skeleton.bones;
    const inverses = skeleton.boneInverses;
    const boneCount = bones.length;
    const localBoneMats: THREE.Matrix4[] = new Array(boneCount);
    let isIdentityPose = true;
    const hashParts: number[] = [];

    for (let b = 0; b < boneCount; b++) {
      const m = new THREE.Matrix4();
      const bone = bones[b];
      const inv = inverses[b];
      if (bone && inv) {
        // v_meshLocal = bindMatrixInverse * bone.matrixWorld * boneInverse * bindMatrix * v_raw
        tmpMat.multiplyMatrices(bone.matrixWorld, inv);
        m.multiplyMatrices(sk.bindMatrixInverse, tmpMat).multiply(sk.bindMatrix);
      }
      localBoneMats[b] = m;
      const e = m.elements;
      if (isIdentityPose) {
        if (
          Math.abs(e[0] - 1) > 1e-3 || Math.abs(e[5] - 1) > 1e-3 ||
          Math.abs(e[10] - 1) > 1e-3 || Math.abs(e[15] - 1) > 1e-3 ||
          Math.abs(e[1]) > 1e-3 || Math.abs(e[2]) > 1e-3 || Math.abs(e[3]) > 1e-3 ||
          Math.abs(e[4]) > 1e-3 || Math.abs(e[6]) > 1e-3 || Math.abs(e[7]) > 1e-3 ||
          Math.abs(e[8]) > 1e-3 || Math.abs(e[9]) > 1e-3 || Math.abs(e[11]) > 1e-3 ||
          Math.abs(e[12]) > 1e-3 || Math.abs(e[13]) > 1e-3 || Math.abs(e[14]) > 1e-3
        ) {
          isIdentityPose = false;
        }
      }
      // Quantize to 2 decimals so clones with identical posed rigs share 1 baked BufferGeometry
      for (let k = 0; k < 16; k++) {
        hashParts.push(Math.round(e[k] * 100));
      }
    }

    const poseKey = isIdentityPose
      ? `${sk.geometry.uuid}|ID`
      : `${sk.geometry.uuid}|${hashParts.join(',')}`;
    const cached = bakedGeoCache.get(poseKey);
    if (cached) return cached;

    if (isIdentityPose) {
      const stripped = buildStrippedStaticGeometry(sk.geometry);
      bakedGeoCache.set(poseKey, stripped);
      return stripped;
    }

    const posAttr = sk.geometry.getAttribute('position');
    const normAttr = sk.geometry.getAttribute('normal');
    const idxAttr = sk.geometry.getAttribute('skinIndex');
    const wgtAttr = sk.geometry.getAttribute('skinWeight');
    const vertCount = posAttr.count;
    const outPos = new Float32Array(vertCount * 3);
    const outNorm = normAttr ? new Float32Array(vertCount * 3) : undefined;
    const boneNormMats: THREE.Matrix3[] | undefined = normAttr
      ? localBoneMats.map((m) => new THREE.Matrix3().setFromMatrix4(m))
      : undefined;

    for (let v = 0; v < vertCount; v++) {
      const px = posAttr.getX(v);
      const py = posAttr.getY(v);
      const pz = posAttr.getZ(v);
      tmpAcc.set(0, 0, 0);
      if (outNorm && normAttr) tmpNormAcc.set(0, 0, 0);

      const ix = [idxAttr.getX(v), idxAttr.getY(v), idxAttr.getZ(v), idxAttr.getW(v)];
      const wt = [wgtAttr.getX(v), wgtAttr.getY(v), wgtAttr.getZ(v), wgtAttr.getW(v)];

      for (let k = 0; k < 4; k++) {
        const w = wt[k];
        if (w === 0) continue;
        const bi = ix[k];
        const bm = localBoneMats[bi];
        if (!bm) continue;
        tmpPos.set(px, py, pz).applyMatrix4(bm);
        tmpAcc.addScaledVector(tmpPos, w);
        if (outNorm && normAttr && boneNormMats) {
          tmpNormalMat3.copy(boneNormMats[bi]);
          tmpNorm
            .set(normAttr.getX(v), normAttr.getY(v), normAttr.getZ(v))
            .applyMatrix3(tmpNormalMat3);
          tmpNormAcc.addScaledVector(tmpNorm, w);
        }
      }
      outPos[v * 3] = tmpAcc.x;
      outPos[v * 3 + 1] = tmpAcc.y;
      outPos[v * 3 + 2] = tmpAcc.z;
      if (outNorm) {
        if (tmpNormAcc.lengthSq() > 1e-10) tmpNormAcc.normalize();
        outNorm[v * 3] = tmpNormAcc.x;
        outNorm[v * 3 + 1] = tmpNormAcc.y;
        outNorm[v * 3 + 2] = tmpNormAcc.z;
      }
    }

    const baked = buildStrippedStaticGeometry(sk.geometry, outPos, outNorm);
    bakedGeoCache.set(poseKey, baked);
    return baked;
  };

  interface ContainerBatchItem {
    orig: THREE.Mesh;
    geom: THREE.BufferGeometry;
    mat: THREE.Material;
    outlineMat: THREE.MeshBasicMaterial | null;
    castShadow: boolean;
    receiveShadow: boolean;
    fromSkinned: boolean;
  }

  const byContainer = new Map<THREE.Object3D, ContainerBatchItem[]>();
  const skinnedByContainer = new Map<THREE.Object3D, THREE.SkinnedMesh[]>();
  const crowdContainers = new Set<THREE.Object3D>();
  const bakedSkinnedSet = new Set<THREE.SkinnedMesh>();

  for (const sk of staticSkinnedMeshes) {
    if (sk.matrixWorld.determinant() <= 0) continue;
    const container = resolveToggleContainer(sk);
    if (!isVisibleInHierarchy(sk, container)) continue;
    const mat = sk.material as THREE.Material;
    const kind = (mat.userData?.jyx2Converted as string | undefined) ?? '';
    if (kind === 'water' || kind === 'lightbeam' || kind === 'ghost' || kind === 'billboard') continue;
    let skList = skinnedByContainer.get(container);
    if (!skList) {
      skList = [];
      skinnedByContainer.set(container, skList);
    }
    skList.push(sk);
  }

  for (const [container, skList] of skinnedByContainer.entries()) {
    // Only bake containers that actually hold a crowd (>= minStaticSkinnedThreshold static
    // skinned meshes AND >= 6 distinct direct child subtrees), leaving single named NPCs and
    // small story squads (e.g. 3 horsemen under Level/NPC/郭襄剧情) native & individually toggleable.
    if (skList.length < minStaticSkinnedThreshold) continue;
    const distinctChildren = new Set<THREE.Object3D>();
    for (const sk of skList) {
      let child: THREE.Object3D | null = sk;
      while (child && child.parent && child.parent !== container) {
        child = child.parent;
      }
      distinctChildren.add(child ?? sk);
    }
    if (distinctChildren.size < 6) continue;
    const list: ContainerBatchItem[] = [];
    for (const sk of skList) {
      const mat = sk.material as THREE.Material;
      const bakedGeom = bakeStaticSkinnedGeometry(sk);
      const outMesh = sk.userData?._jyx2OutlineMesh as THREE.Mesh | undefined;
      const outlineMat =
        outMesh && outMesh.visible && outMesh.material instanceof THREE.MeshBasicMaterial
          ? outMesh.material
          : null;
      list.push({
        orig: sk,
        geom: bakedGeom,
        mat,
        outlineMat,
        castShadow: sk.castShadow,
        receiveShadow: sk.receiveShadow,
        fromSkinned: true,
      });
      bakedSkinnedSet.add(sk);
    }
    byContainer.set(container, list);
    crowdContainers.add(container);
  }

  // Also batch non-skinned static attachments (lances, shields, saddles, helmets) inside the
  // same crowd containers so soldiers' bone-attached static props are instanced too.
  for (const container of crowdContainers) {
    const list = byContainer.get(container);
    if (!list) continue;
    container.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (
        !m.isMesh ||
        (m as THREE.SkinnedMesh).isSkinnedMesh ||
        (m as THREE.InstancedMesh).isInstancedMesh ||
        !m.geometry ||
        Array.isArray(m.material) ||
        animatedNodes.has(m) ||
        explicitProtectedNodes.has(m) ||
        m.userData?.isJyx2Outline ||
        m.userData?.isJyx2GhostDepth ||
        m.userData?.isJyx2Ghost ||
        m.userData?.isNativeWater ||
        m.userData?.isJyx2Lightbeam ||
        m.userData?.isShadowsOnly ||
        m.userData?._jyx3StaticBatch
      ) {
        return;
      }
      if (!isVisibleInHierarchy(m, container)) return;
      if (m.matrixWorld.determinant() <= 0) return;
      if (m.children.some((c) => (c as THREE.Mesh).isMesh && !c.userData?.isJyx2Outline && !c.userData?.isJyx2GhostDepth)) {
        return;
      }
      const mat = m.material as THREE.Material;
      const kind = (mat.userData?.jyx2Converted as string | undefined) ?? '';
      if (
        kind === 'water' || kind === 'lightbeam' || kind === 'ghost' ||
        kind === 'billboard' || kind === 'terrain' || mat.transparent || mat.userData?.jyx2Dissolve
      ) {
        return;
      }
      if (!m.geometry.getAttribute('position')) return;
      const outMesh = m.userData?._jyx2OutlineMesh as THREE.Mesh | undefined;
      const outlineMat =
        outMesh && outMesh.visible && outMesh.material instanceof THREE.MeshBasicMaterial
          ? outMesh.material
          : null;
      list.push({
        orig: m,
        geom: m.geometry,
        mat,
        outlineMat,
        castShadow: m.castShadow,
        receiveShadow: m.receiveShadow,
        fromSkinned: false,
      });
    });
  }

  let bakedSkinnedCount = 0;
  let instancedStaticCount = 0;
  let drawGroups = 0;
  const crowdBatchRecords: CrowdBatchVisibilityRecord[] = [];
  const invContainerMat = new THREE.Matrix4();
  const relMat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();

  for (const [container, items] of byContainer.entries()) {
    if (items.length === 0) continue;
    invContainerMat.copy(container.matrixWorld).invert();

    const buckets = new Map<string, ContainerBatchItem[]>();
    for (const item of items) {
      const outKey = item.outlineMat
        ? `${item.outlineMat.color.getHex()}:${item.outlineMat.userData._baseOutlineNDC ?? 0}`
        : '';
      const key = `${item.geom.uuid}:${item.mat.uuid}:${item.castShadow ? 1 : 0}:${item.receiveShadow ? 1 : 0}:${outKey}`;
      let arr = buckets.get(key);
      if (!arr) {
        arr = [];
        buckets.set(key, arr);
      }
      arr.push(item);
    }

    for (const arr of buckets.values()) {
      // Static non-skinned meshes only batch if 2+ share geometry+material; baked skins always convert.
      if (arr.length === 1 && !arr[0].fromSkinned) continue;
      const first = arr[0];

      if (arr.length === 1) {
        relMat.multiplyMatrices(invContainerMat, first.orig.matrixWorld);
        relMat.decompose(pos, quat, scale);
        const bakedMesh = new THREE.Mesh(first.geom, first.mat);
        bakedMesh.name = `BakedStaticSkinned_${drawGroups++}`;
        bakedMesh.position.copy(pos);
        bakedMesh.quaternion.copy(quat);
        bakedMesh.scale.copy(scale);
        bakedMesh.castShadow = first.castShadow;
        bakedMesh.receiveShadow = first.receiveShadow;
        bakedMesh.userData._jyx3StaticBatch = true;
        container.add(bakedMesh);
        protectedSet?.add(bakedMesh);

        let outBaked: THREE.Mesh | undefined;
        if (first.outlineMat) {
          outBaked = new THREE.Mesh(first.geom, first.outlineMat);
          outBaked.name = `${bakedMesh.name}_Outline`;
          outBaked.position.copy(pos);
          outBaked.quaternion.copy(quat);
          outBaked.scale.copy(scale);
          outBaked.castShadow = false;
          outBaked.receiveShadow = false;
          outBaked.raycast = NOOP_BATCH_RAYCAST;
          outBaked.userData.isJyx2Outline = true;
          outBaked.userData._jyx3StaticBatch = true;
          bakedMesh.userData._jyx2OutlineMesh = outBaked;
          container.add(outBaked);
          protectedSet?.add(outBaked);
        }
        crowdBatchRecords.push({
          kind: 'baked',
          container,
          baked: bakedMesh,
          bakedOutline: outBaked,
          orig: first.orig,
        });
        first.orig.visible = false;
        first.orig.userData._batchedStaticSkinned = true;
        const origOut = first.orig.userData._jyx2OutlineMesh as THREE.Mesh | undefined;
        if (origOut) origOut.visible = false;
        bakedSkinnedCount++;
        continue;
      }

      const inst = new THREE.InstancedMesh(first.geom, first.mat, arr.length);
      inst.name = `CrowdInst_${drawGroups++}`;
      inst.castShadow = first.castShadow;
      inst.receiveShadow = first.receiveShadow;
      inst.userData._jyx3StaticBatch = true;
      const slots: Array<{ orig: THREE.Object3D; baseMatrix: THREE.Matrix4 }> = [];

      for (let i = 0; i < arr.length; i++) {
        const it = arr[i];
        relMat.multiplyMatrices(invContainerMat, it.orig.matrixWorld);
        inst.setMatrixAt(i, relMat);
        slots.push({ orig: it.orig, baseMatrix: relMat.clone() });
        it.orig.visible = false;
        if (it.fromSkinned) {
          it.orig.userData._batchedStaticSkinned = true;
          bakedSkinnedCount++;
        } else {
          instancedStaticCount++;
        }
        const origOut = it.orig.userData._jyx2OutlineMesh as THREE.Mesh | undefined;
        if (origOut) origOut.visible = false;
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingBox();
      inst.computeBoundingSphere();
      container.add(inst);
      protectedSet?.add(inst);
      crowdBatchRecords.push({
        kind: 'inst',
        container,
        inst,
        slots,
        lastVisible: new Array(slots.length).fill(true),
      });

      if (first.outlineMat) {
        const outInst = new THREE.InstancedMesh(first.geom, first.outlineMat, arr.length);
        outInst.name = `${inst.name}_Outline`;
        outInst.instanceMatrix = inst.instanceMatrix;
        outInst.castShadow = false;
        outInst.receiveShadow = false;
        outInst.raycast = NOOP_BATCH_RAYCAST;
        outInst.userData.isJyx2Outline = true;
        outInst.userData._jyx3StaticBatch = true;
        if (inst.boundingBox) outInst.boundingBox = inst.boundingBox.clone();
        if (inst.boundingSphere) outInst.boundingSphere = inst.boundingSphere.clone();
        container.add(outInst);
        protectedSet?.add(outInst);
      }
    }
  }

  // Freeze static bone transforms on baked-out skeletons so updateMatrixWorld skips ~50k static bones/frame.
  for (const sk of bakedSkinnedSet) {
    if (!sk.userData._batchedStaticSkinned) continue;
    for (const bone of sk.skeleton.bones) {
      if (bone && !animatedNodes.has(bone)) {
        bone.matrixAutoUpdate = false;
      }
    }
  }

  if (crowdBatchRecords.length > 0) {
    glbRoot.userData._jyx3CrowdBatches = crowdBatchRecords;
  }

  return { bakedSkinnedCount, instancedStaticCount, drawGroups };
}

/**
 * Binds glTF animations onto narrow per-subtree roots instead of `glbRoot` so Three.js
 * PropertyBinding doesn't DFS-scan tens of thousands of static nodes per track.
 */
function bindSceneAnimationsFast(
  glbRoot: THREE.Object3D,
  animations: THREE.AnimationClip[],
  frozenNames: Set<string>
): THREE.AnimationMixer {
  const nodeByName = new Map<string, THREE.Object3D[]>();
  glbRoot.traverse((obj) => {
    if (!obj.name) return;
    let list = nodeByName.get(obj.name);
    if (!list) {
      list = [];
      nodeByName.set(obj.name, list);
    }
    list.push(obj);
  });

  const isGroupStop = (p: THREE.Object3D | null): boolean => {
    if (!p || p === glbRoot) return true;
    const n = p.name || '';
    return n === 'NPC' || n === 'Dynamic' || n === 'Level';
  };

  const resolveTrackRoot = (track: THREE.KeyframeTrack): THREE.Object3D => {
    const parsed = THREE.PropertyBinding.parseTrackName(track.name);
    const nodeName = parsed.nodeName;
    if (!nodeName || nodeName.includes('/')) return glbRoot;
    const matches = nodeByName.get(nodeName);
    if (!matches || matches.length !== 1) return glbRoot;
    let cur = matches[0];
    // Climb to the character/object root so sibling bone tracks share one compact action
    // while keeping PropertyBinding DFS tiny (~50 nodes instead of 45,000).
    for (let step = 0; step < 8; step++) {
      if (isGroupStop(cur.parent)) break;
      cur = cur.parent!;
    }
    return cur;
  };

  const mixer = new THREE.AnimationMixer(glbRoot);
  animations.forEach((clip, idx) => {
    const isFrozen = (t: THREE.KeyframeTrack) => frozenNames.has(t.name.split('.')[0]);
    const liveGroups = new Map<THREE.Object3D, THREE.KeyframeTrack[]>();
    const frozenGroups = new Map<THREE.Object3D, THREE.KeyframeTrack[]>();

    for (const tr of clip.tracks) {
      const targetRoot = resolveTrackRoot(tr);
      const map = frozenNames.size && isFrozen(tr) ? frozenGroups : liveGroups;
      let arr = map.get(targetRoot);
      if (!arr) {
        arr = [];
        map.set(targetRoot, arr);
      }
      arr.push(tr);
    }

    let subIdx = 0;
    for (const [subRoot, tracks] of liveGroups.entries()) {
      const subClip =
        liveGroups.size === 1 && frozenGroups.size === 0
          ? clip
          : new THREE.AnimationClip(`${clip.name}#g${subIdx++}`, clip.duration, tracks);
      const action = mixer.clipAction(subClip, subRoot === glbRoot ? undefined : subRoot);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.time = (idx * 0.43) % Math.max(0.1, clip.duration);
      action.play();
    }
    for (const [subRoot, tracks] of frozenGroups.entries()) {
      const holdClip = new THREE.AnimationClip(`${clip.name}#still${subIdx++}`, clip.duration, tracks);
      const hold = mixer.clipAction(holdClip, subRoot === glbRoot ? undefined : subRoot);
      hold.play();
      hold.paused = true;
    }
  });

  return mixer;
}

/**
 * Composes an entire 3D exploration or custom MOD scene onto the Three.js Native pipeline
 * (real GLB geometry OR custom WuxiaPrefabs terrain/sky/mountains/water/grass).
 */
export async function composeNativeScene(
  sceneDef: SceneDef,
  quality: GraphicsQuality,
  opts: {
    isCancelled: () => boolean;
    maxAnisotropy?: number;
    isEditor?: boolean;
    staticTerrainRange?: boolean;
    surfaces?: { cache: SceneSurfaceCache; revision: number };
    /** A speculative scene stays private until the engine takes ownership. */
    yieldToFrame?: () => Promise<void>;
  }
): Promise<ComposedSceneHandle | null> {
  const root = new THREE.Group();
  root.name = `NativeScene_${sceneDef.id}`;
  let nodeByPath = new Map<string, THREE.Object3D>();
  let nodesByPath = new Map<string, THREE.Object3D[]>();
  const waterSystem = new NativeWaterSystem();
  const matAnims = createMaterialAnimationContext();
  let glbRoot: THREE.Object3D | null = null;
  let fixtures: SceneFixtures | undefined;
  let embeddedLights: SceneLight[] = [];
  let worldLabelHeights: Map<string, number> | undefined;
  let worldTreeColliders: WorldTreeCollider[] | undefined;
  let terrainMesh: THREE.Mesh | null = null;
  const terrainMeshes: THREE.Mesh[] = [];
  let terrainHeightField: TerrainHeightField | null = null;
  let baseTerrainGrid: ReturnType<typeof terrainGrid> = null;
  let sceneMixer: THREE.AnimationMixer | null = null;
  let meta: Jyx2SceneMeta | null = null;
  let metaError: string | null = null;
  let textureReport: SceneTextureReport | undefined;
  const seenTerrainErrors = new Set<string>();
  const recordTerrainTextureFailure = (info: { url: string; resolvedUrl: string; reason: string }) => {
    const key = info.url || info.resolvedUrl;
    if (!key || seenTerrainErrors.has(key)) return;
    seenTerrainErrors.add(key);
    if (!textureReport) {
      textureReport = { total: 0, failed: 0, terrainFailed: 0, failedSamples: [] };
    }
    textureReport.terrainFailed++;
    if (textureReport.failedSamples.length < 6) {
      textureReport.failedSamples.push({
        uri: info.url,
        url: info.resolvedUrl || info.url,
        reason: info.reason,
      });
    }
  };
  let unregisterLiveSource: (() => void) | null = null;

  const preset = THEME_PRESETS[sceneDef.theme] ?? THEME_PRESETS.village;
  let enableTerrainCulling: (() => void) | undefined;
  const yieldToFrame = opts.yieldToFrame;
  const pause = yieldToFrame && (async () => {
    await yieldToFrame();
    if (!opts.isCancelled()) return false;
    sceneMixer?.stopAllAction();
    matAnims.clear();
    waterSystem.clear();
    if (glbRoot && !glbRoot.parent) disposeObjectSubtree(glbRoot);
    disposeObjectSubtree(root);
    return true;
  });

  if (sceneDef.sceneGltfUrl) {
    const naturalWorld = sceneDef.isWorldMap;
    const [{ gltf, meta: loadedMeta, metaError: loadedMetaError, terrainTextureFailures }, heights] = await Promise.all([
      loadSceneWithTerrain(sceneDef.sceneGltfUrl, sceneDef.sceneMetaUrl, !!opts.yieldToFrame),
      naturalWorld ? loadWorldTerrain(sceneDef.sceneGltfUrl) : null,
    ]);
    if (yieldToFrame) await yieldToFrame();
    if (opts.isCancelled()) {
      disposeObjectSubtree(gltf.scene);
      return null;
    }

    meta = loadedMeta;
    metaError = loadedMetaError;
    textureReport = getGltfTextureReport(gltf);
    for (const f of terrainTextureFailures) {
      recordTerrainTextureFailure({ url: f.uri, resolvedUrl: f.url, reason: f.reason });
    }
    glbRoot = gltf.scene;
    embeddedLights = extractPunctualLightsFromObject(glbRoot, {
      strip: true,
      sourceGltfUrl: sceneDef.sceneGltfUrl,
    });
    repairUnskinnedSkinNodes(glbRoot);

    ({ nodeByPath, nodesByPath } = indexGlbNodePaths(glbRoot));
    if (!yieldToFrame) {
      unregisterLiveSource = registerLivePrefabSourceScene(sceneDef.sceneGltfUrl, {
        root: glbRoot, nodeByPath, nodesByPath,
      });
    }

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
        if (isTerrainMeshNode(obj)) {
          terrainMesh = obj as THREE.Mesh;
          terrainMeshes.push(terrainMesh);
        }
      }
    });

    markHiddenSelfSubtrees(glbRoot, nodesByPath, sceneDef.hiddenSelfNodePaths);
    markShadowOnlySubtrees(glbRoot, nodesByPath, sceneDef.shadowOnlyNodePaths);

    if (pause && await pause()) return null;
    applyNativeWuxiaMaterials(glbRoot, {
      sceneUrl: sceneDef.sceneGltfUrl,
      filterSurfaces: !opts.isEditor,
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
    if (pause && await pause()) return null;
    const entry = /kezhan/i.test(meta?.sceneName ?? '') ? new THREE.Vector3().copy(sceneDef.spawnPoint) : undefined;
    if (!sceneDef.isWorldMap) fixtures = locateFixtures(glbRoot, entry);

    const explicitIndividualPaths: string[] = [];
    for (const npc of sceneDef.npcs) {
      if (npc.targetNodePaths) explicitIndividualPaths.push(...npc.targetNodePaths);
    }
    for (const ch of sceneDef.chests) {
      if (ch.targetNodePaths) explicitIndividualPaths.push(...ch.targetNodePaths);
    }
    for (const p of sceneDef.portals) {
      if (p.targetNodePaths) explicitIndividualPaths.push(...p.targetNodePaths);
    }
    if (sceneDef.hiddenSelfNodePaths) {
      explicitIndividualPaths.push(...sceneDef.hiddenSelfNodePaths);
    }
    if (sceneDef.sceneNodeOverrides) {
      for (const pathKey of Object.keys(sceneDef.sceneNodeOverrides)) {
        explicitIndividualPaths.push(pathKey);
      }
    }
    const protectedPaths: string[] = [...explicitIndividualPaths];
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
    const explicitIndividualNodes = new Set<THREE.Object3D>();
    if (explicitIndividualPaths.length > 0) {
      const prunedExplicit = pruneAncestorRedundantPaths(explicitIndividualPaths);
      let matchExplicit: ((q: string) => string[]) | null = null;
      for (const q0 of prunedExplicit) {
        const clean = q0.replace(/^Level\//, '');
        for (const q of new Set([q0, `Level/${clean}`, clean])) {
          const direct = nodesByPath.get(q);
          if (direct) {
            for (const n of direct) explicitIndividualNodes.add(n);
            continue;
          }
          if (!matchExplicit) matchExplicit = createGlbPathMatcher(nodesByPath.keys());
          for (const actual of matchExplicit(q)) {
            for (const n of nodesByPath.get(actual) ?? []) explicitIndividualNodes.add(n);
          }
        }
      }
    }
    const useOriginalTerrain =
      !!terrainMesh &&
      terrainMeshes.length === 1 &&
      !protectedSet.has(terrainMesh) &&
      (sceneDef.isWorldMap || (!opts.isEditor && !hasAnyTerrainEdits(sceneDef.terrainEdits)));
    if (terrainMesh && terrainMeshes.length === 1) {
      // Capture regular height grid BEFORE detailedWorldTerrain replaces geometry with adaptive tiles.
      baseTerrainGrid = terrainGrid(terrainMesh);
    }
    const places = naturalWorld && useOriginalTerrain && meta ? worldPlaces(glbRoot, meta) : null;
    if (terrainMesh && terrainMeshes.length === 1 && meta?.terrainSplat) {
      upgradeTerrainMaterial(terrainMesh, meta.terrainSplat, sceneDef.isWorldMap,
        useOriginalTerrain && (!sceneDef.isWorldMap || places) ? glbRoot : undefined, protectedSet,
        recordTerrainTextureFailure);
    }
    if (pause && await pause()) return null;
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
          const labels = await addWorldLandmarks(sceneDef, meta, places, root, terrainMesh, protectedSet, detailed, pause);
          if (!labels) return null;
          worldLabelHeights = labels;
        }
      }
      root.add(buildOceanExtensionGroup(oceanY, sharedOceanMat,
        bounds.min.x, bounds.max.x, bounds.min.z, bounds.max.z));
    }

    if (naturalWorld && pause && await pause()) return null;
    // Bake & instance large zero-animation skinned crowds in BOTH runtime and editor so massive
    // scenes (e.g. Scene 91 with 6,541 static skinned soldiers) render smoothly without freezing.
    optimizeStaticSkinnedGroups(glbRoot, gltf.animations, explicitIndividualNodes, 24, protectedSet);

    if (!opts.isEditor) {
      elevateBuriedExitLights(glbRoot, meta);
      if (!terrainMesh) finishCaveCutaway(glbRoot);
      if (!hasAnyTerrainEdits(sceneDef.terrainEdits)) {
        enableTerrainCulling = prepareTerrainCulling(glbRoot, terrainMeshes, protectedSet, opts.staticTerrainRange);
      }
      for (const tm of terrainMeshes) protectedSet.add(tm);
      if (sceneDef.isWorldMap) {
        batchBillboardTrees(glbRoot, protectedSet, root);
      } else {
        const originalTerrain =
          hasAnyTerrainEdits(sceneDef.terrainEdits) || terrainMeshes.length !== 1 ? null : terrainMesh;
        if (originalTerrain) addTerrainBorder(glbRoot, originalTerrain, root);
        addLandscapeDetails(glbRoot, root, protectedSet, originalTerrain, matAnims);
      }
      worldTreeColliders = markTreeMeshesAndCollectColliders(glbRoot, Boolean(sceneDef.isWorldMap));
      if (pause && await pause()) return null;
      optimizeStaticSceneBatches(glbRoot, protectedSet, root, sceneDef.isWorldMap ? 22 : 24, true);
    } else {
      worldTreeColliders = markTreeMeshesAndCollectColliders(glbRoot, Boolean(sceneDef.isWorldMap));
      // In editor mode, batch billboard trees (parented under TerrainTrees so toggling TerrainTrees
      // visibility in Hierarchy remains O(1) instant) and batch ultra-dense static scenes (>2,500 meshes)
      // so giant world maps run smoothly at 60 FPS without thousands of raw draw calls.
      let visibleMeshCount = 0;
      let billboardCount = 0;
      glbRoot.traverseVisible((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && !m.userData?.isJyx2Outline && !m.userData?.isJyx2GhostDepth) {
          visibleMeshCount++;
          const mat = Array.isArray(m.material) ? null : m.material;
          if (mat?.userData?.jyx2Converted === 'billboard') billboardCount++;
        }
      });
      if (sceneDef.isWorldMap || billboardCount >= 128 || visibleMeshCount > 2500) {
        const editorProtected = collectProtectedNodes(glbRoot, nodesByPath, explicitIndividualPaths, gltf.animations);
        for (const tm of terrainMeshes) editorProtected.add(tm);
        if (sceneDef.isWorldMap || billboardCount >= 128) {
          batchBillboardTrees(glbRoot, editorProtected, root, { parentUnderSourceGroup: true });
        }
        if (visibleMeshCount > 2500) {
          optimizeStaticSceneBatches(glbRoot, editorProtected, root, 28);
        }
      }
    }

    // Play embedded animated NPCs with staggered phases. Nodes a MOD marks `animate: false` in
    // `sceneNodeOverrides` (statues exported with an idle clip) hold their clip's first frame instead
    // of looping — stopping them outright would show the rig's bind (T) pose.
    if (gltf.animations && gltf.animations.length > 0) {
      const frozenNames = new Set<string>();
      let matchFrozen: ((q: string) => string[]) | undefined;
      for (const [path, ov] of Object.entries(sceneDef.sceneNodeOverrides ?? {})) {
        if (ov?.animate !== false) continue;
        matchFrozen ??= createGlbPathMatcher(nodesByPath.keys());
        const clean = path.replace(/^Level\//, '');
        for (const q of new Set([path, `Level/${clean}`, clean])) {
          for (const actual of matchFrozen(q)) {
            for (const node of nodesByPath.get(actual) ?? []) node.traverse((c) => c.name && frozenNames.add(c.name));
          }
        }
      }
      sceneMixer = bindSceneAnimationsFast(glbRoot, gltf.animations, frozenNames);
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

  if (terrainMesh && (hasAnyTerrainEdits(sceneDef.terrainEdits) || (opts.isEditor && !terrainMesh.userData.isWorldRelief))) {
    attachEditableTerrainOverlay(terrainMesh);
    if (hasAnyTerrainEdits(sceneDef.terrainEdits)) {
      applyTerrainEditsToMesh(terrainMesh, sceneDef.terrainEdits);
      baseTerrainGrid = terrainMeshes.length === 1 ? terrainGrid(terrainMesh) : null;
    }
  }

  // Bake full static solid surface height field (terrain + rocks + cliffs + buildings + static batches)
  // so snow/rain/hail particles & decals collide with rock mountains instead of clipping through them.
  // Skip in editor when scene has no weather active to keep large-scene loading snappy.
  const needsSurfaceHeightField =
    !opts.isEditor || Boolean(sceneDef.atmosphere?.particleMode && sceneDef.atmosphere.particleMode !== 'none');
  if (needsSurfaceHeightField) {
    if (pause && await pause()) return null;
    const options = { terrainMesh, baseTerrainGrid, isWorldMap: sceneDef.isWorldMap, weatherBlockers: meta?.weatherBlockers };
    const { surfaces } = opts;
    if (surfaces && !opts.isEditor && meta) {
      const variant = [surfaces.revision, quality, !!terrainMesh?.userData.isWorldRelief].join('/');
      const surface = await surfaces.cache.getOrBuild(sceneDef, variant, meta, root, options, pause);
      if (surface === undefined) return null;
      terrainHeightField = surface;
    } else {
      terrainHeightField = buildSceneSurfaceHeightField(root, options);
    }
  }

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

  const foliageSystem = new FoliageScatterSystem(matAnims, {
    enableOcclusionCutout: !opts.isEditor,
  });
  if (sceneDef.foliage?.layers?.length) {
    foliageSystem.sync(sceneDef.foliage);
  }
  root.add(foliageSystem.group);

  const paintedWaterSystem = new PaintedWaterSystem(waterSystem, sceneDef.isWorldMap);
  if (sceneDef.water) {
    paintedWaterSystem.sync(sceneDef.water);
  }
  root.add(paintedWaterSystem.group);

  // Bake the complete surface first. Culling changes only the submitted
  // terrain indices. Picking continues to see the entire original grid.
  enableTerrainCulling?.();
  if (!opts.isEditor && glbRoot) separateInstancedMaterials(root);
  const groundFoliageMaterials = collectGroundFoliageMaterials(root);

  const handle: ComposedSceneHandle = {
    root,
    glbRoot,
    fixtures,
    embeddedLights,
    worldLabelHeights,
    worldTreeColliders,
    terrainMesh,
    terrainMeshes,
    terrainHeightField,
    groundFoliageMaterials,
    foliageSystem,
    paintedWaterSystem,
    sceneMixer,
    nodeByPath,
    nodesByPath,
    findNodesByUnityPath,
    waterSystem,
    matAnims,
    meta,
    metaError,
    textureReport,
    setPrefabSourceActive(active) {
      if (!active) {
        unregisterLiveSource?.();
        unregisterLiveSource = null;
      } else if (!unregisterLiveSource && sceneDef.sceneGltfUrl && glbRoot) {
        unregisterLiveSource = registerLivePrefabSourceScene(sceneDef.sceneGltfUrl, {
          root: glbRoot, nodeByPath, nodesByPath,
        });
      }
    },
    dispose() {
      handle.releaseWarmup?.();
      unregisterLiveSource?.();
      unregisterLiveSource = null;
      sceneMixer?.stopAllAction();
      matAnims.clear();
      waterSystem.clear();
      foliageSystem.dispose();
      paintedWaterSystem.dispose();
      terrainHeightField?.dispose();
      disposeEditableTerrainOverlay(terrainMesh);
      disposeObjectSubtree(root);
    },
  };
  return handle;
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
    emissive?: string;
    emissiveIntensity?: number;
    materialOverrides?: Record<string, MaterialSlotOverride>;
    onShaderCreated?: (mat: THREE.Material, refs: NativeShaderUniformRef) => void;
  }
): Promise<THREE.Object3D> {
  if (gltfUrl) {
    try {
      const asset = await loadNativeModelAsset(stripModelVariant(gltfUrl));
      await resolveAndPrepareModelMaterials(asset.root, gltfUrl, {
        instanceOverrides: opts?.materialOverrides,
      });
      applyNativeWuxiaMaterials(asset.root, {
        viewTarget: opts?.viewTarget,
        cutoutWeight: opts?.cutoutWeight,
        actorScale: opts?.actorScale,
        defaultShader: 'static',
        enableOutlines: false,
        onShaderCreated: opts?.onShaderCreated,
      });
      if (colorTint || opts?.emissive || opts?.emissiveIntensity !== undefined) {
        applyPropMaterialOverrides(asset.root, {
          colorTint,
          emissive: opts?.emissive,
          emissiveIntensity: opts?.emissiveIntensity,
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
  const mesh = createPropMesh(kind, colorTint, opts?.viewTarget, opts?.cutoutWeight, opts?.actorScale);
  if (opts?.emissive || opts?.emissiveIntensity !== undefined) {
    applyPropMaterialOverrides(mesh, {
      emissive: opts?.emissive,
      emissiveIntensity: opts?.emissiveIntensity,
    });
  }
  return mesh;
}
