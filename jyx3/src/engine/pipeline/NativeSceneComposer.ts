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
import { indexGlbNodePaths, matchesGlbPath } from '../core/glbNodeIndex';
import type { GraphicsQuality, Jyx2SceneMeta } from '../core/types';
import { getTerrainTexture } from '../wuxiaTextures';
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
  NativeWaterSystem,
} from './NativeWaterSystem';
import { createPropMesh } from './WuxiaPrefabs';

export interface ComposedSceneHandle {
  root: THREE.Group;
  glbRoot: THREE.Object3D | null;
  terrainMesh: THREE.Mesh | null;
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

function batchBillboardTrees(glbRoot: THREE.Object3D, batchParent: THREE.Group): void {
  glbRoot.updateMatrixWorld(true);
  const buckets = new Map<string, { geom: THREE.BufferGeometry; mat: THREE.Material; meshes: THREE.Mesh[] }>();

  glbRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (
      !mesh.isMesh ||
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

    const key = `${mesh.geometry.uuid}:${mat.uuid}`;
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
    if (bucket.meshes.length < 8) continue;
    const inst = new THREE.InstancedMesh(bucket.geom, bucket.mat, bucket.meshes.length);
    inst.name = `BatchedBillboardTrees_${batchIdx++}`;
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = false;

    for (let i = 0; i < bucket.meshes.length; i++) {
      const src = bucket.meshes[i];
      inst.setMatrixAt(i, src.matrixWorld);
      src.visible = false;
    }
    inst.instanceMatrix.needsUpdate = true;
    batchGroup.add(inst);
  }

  if (batchGroup.children.length > 0) {
    batchParent.add(batchGroup);
  }
}

export { indexGlbNodePaths, matchesGlbPath } from '../core/glbNodeIndex';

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

  for (const query of protectedPaths) {
    if (!query) continue;
    const clean = query.replace(/^Level\//, '');
    for (const q of [query, `Level/${clean}`, clean]) {
      for (const [actualPath, list] of nodesByPath.entries()) {
        if (matchesGlbPath(actualPath, q)) {
          for (const node of list) protectSubtree(node);
        }
      }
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
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (
      mesh.userData?.isJyx2Outline ||
      mesh.userData?.isJyx2GhostDepth ||
      mesh.userData?.isJyx2Ghost ||
      mesh.userData?._jyx2OutlineMesh ||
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
    const key = `${m.geometry.uuid}:${(m.material as THREE.Material).uuid}:${m.castShadow ? 1 : 0}:${m.receiveShadow ? 1 : 0}`;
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
    for (let i = 0; i < b.meshes.length; i++) {
      inst.setMatrixAt(i, b.meshes[i].matrixWorld);
      b.meshes[i].visible = false;
      handled.add(b.meshes[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    batchGroup.add(inst);
    instancedCount += b.meshes.length;
  }

  // Pass 2: Spatial-chunk mergeGeometries for remaining unique geometries sharing material & attributes
  const wp = new THREE.Vector3();
  const mergeBuckets = new Map<string, THREE.Mesh[]>();
  for (const m of candidates) {
    if (handled.has(m)) continue;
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
  let terrainMesh: THREE.Mesh | null = null;
  let sceneMixer: THREE.AnimationMixer | null = null;
  let meta: Jyx2SceneMeta | null = null;

  const preset = THEME_PRESETS[sceneDef.theme] ?? THEME_PRESETS.village;

  if (sceneDef.sceneGltfUrl) {
    const [gltf, loadedMeta] = await Promise.all([
      loadSceneGlb(sceneDef.sceneGltfUrl),
      sceneDef.sceneMetaUrl ? fetchSceneMeta(sceneDef.sceneMetaUrl) : Promise.resolve(null),
    ]);
    if (opts.isCancelled()) return null;

    meta = loadedMeta;
    glbRoot = gltf.scene;

    const indexed = indexGlbNodePaths(glbRoot);
    for (const [k, v] of indexed.nodeByPath) nodeByPath.set(k, v);
    for (const [k, v] of indexed.nodesByPath) nodesByPath.set(k, v);

    glbRoot.traverse((obj) => {
      if (obj.userData?.hiddenByDefault && !hasHiddenDefaultAncestor(obj, glbRoot)) {
        obj.visible = false;
        obj.userData._jyx2HiddenRoot = true;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const lower = (obj.name || '').toLowerCase();
        if (lower === 'terrain' || lower.includes('terrainmesh')) {
          terrainMesh = obj as THREE.Mesh;
        }
      }
    });

    markShadowOnlySubtrees(glbRoot, nodesByPath, sceneDef.shadowOnlyNodePaths);

    applyNativeWuxiaMaterials(glbRoot, {
      defaultShader: 'static',
      terrainSplat: meta?.terrainSplat,
      waterSystem,
      isWorldMap: sceneDef.isWorldMap,
      enableOutlines: quality !== 'low',
      maxAnisotropy: opts.maxAnisotropy ?? (quality === 'extreme' ? 16 : quality === 'high' ? 8 : quality === 'medium' ? 4 : 1),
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
          matAnims.dissolveMaterials.push({ uPlayerPos: refs.uPlayerPos });
        }
      },
    });

    if (terrainMesh && meta?.terrainSplat) {
      upgradeTerrainMaterial(terrainMesh, meta.terrainSplat, sceneDef.isWorldMap);
    }

    root.add(glbRoot);

    if (sceneDef.isWorldMap) {
      batchBillboardTrees(glbRoot, root);
    }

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
    if (!opts.isEditor) {
      const protectedSet = collectProtectedNodes(glbRoot, nodesByPath, protectedPaths, gltf.animations);
      if (terrainMesh) protectedSet.add(terrainMesh);
      optimizeStaticSceneBatches(glbRoot, protectedSet, root, sceneDef.isWorldMap ? 64 : 36);
    }

    if (terrainMesh && sceneDef.isWorldMap) {
      // Reuse the exact GLB ocean ShaderMaterial and Y height so inner ocean & outer horizon have ZERO seam
      let sharedOceanMat: THREE.ShaderMaterial | null = null;
      let oceanY = 4.95;
      glbRoot.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (!m.isMesh || sharedOceanMat) return;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const found = mats.find(
          (mt) => mt && (mt.userData?.jyx2Converted === 'water' || (mt.name || '').toLowerCase().includes('water'))
        );
        if (found && found instanceof THREE.ShaderMaterial) {
          sharedOceanMat = found;
          const wp = new THREE.Vector3();
          m.getWorldPosition(wp);
          if (Math.abs(wp.y) > 0.1) oceanY = wp.y;
        }
      });
      if (!sharedOceanMat) {
        sharedOceanMat = createNativeWaterMaterial({
          name: 'NativeBigMapOceanHorizon',
          isWorldMap: true,
        });
        waterSystem.register(sharedOceanMat);
      }
      root.add(buildOceanExtensionGroup(oceanY, sharedOceanMat));
    }

    // Play embedded animated NPCs with staggered phases
    if (gltf.animations && gltf.animations.length > 0) {
      sceneMixer = new THREE.AnimationMixer(glbRoot);
      gltf.animations.forEach((clip, idx) => {
        const action = sceneMixer!.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.time = (idx * 0.43) % Math.max(0.1, clip.duration);
        action.play();
      });
    }
  } else {
    // Custom MOD scene without an exported Unity GLB: full Three.js Native terrain + skirt + prefabs
    const size = sceneDef.groundSize || 64;
    const groundGeo = new THREE.PlaneGeometry(size, size, 64, 64);
    const groundMat = new THREE.MeshLambertMaterial({
      map: getTerrainTexture(sceneDef.theme),
    });
    patchStylizedWuxiaLambert(groundMat, { mode: 'lambert', wrap: 0.1, brightness: 0.96 });
    terrainMesh = new THREE.Mesh(groundGeo, groundMat);
    terrainMesh.name = 'CustomSceneTerrain';
    terrainMesh.rotation.x = -Math.PI / 2;
    terrainMesh.receiveShadow = true;
    root.add(terrainMesh);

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
    }
  }

  const findNodesByUnityPath = (unityPath: string): THREE.Object3D[] => {
    const matched: THREE.Object3D[] = [];
    for (const [actualPath, list] of nodesByPath.entries()) {
      if (matchesGlbPath(actualPath, unityPath)) {
        matched.push(...list);
      }
    }
    return matched;
  };

  return {
    root,
    glbRoot,
    terrainMesh,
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
  opts?: { onError?: (err: unknown) => void }
): Promise<THREE.Object3D> {
  if (gltfUrl) {
    try {
      const asset = await loadNativeModelAsset(gltfUrl);
      applyNativeWuxiaMaterials(asset.root, {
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
  return createPropMesh(kind, colorTint);
}
