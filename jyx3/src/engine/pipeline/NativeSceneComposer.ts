import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SceneDef } from '../../core/schema/modSchema';
import {
  disposeObjectSubtree,
  fetchSceneMeta,
  loadNativeModelAsset,
  loadSceneGlb,
} from '../core/AssetCache';
import type { GraphicsQuality, Jyx2SceneMeta, VisualStyle } from '../core/types';
import { getTerrainTexture } from '../wuxiaTextures';
import { THEME_PRESETS } from './EnvironmentRig';
import {
  applyNativeWuxiaMaterials,
  createMaterialAnimationContext,
  patchStylizedWuxiaLambert,
} from './NativeMaterialSystem';
import {
  buildSeamlessTerrainSkirt,
  scatterInstancedMeadowGrass,
  upgradeTerrainMaterial,
} from './NativeTerrainSystem';
import {
  buildOceanExtensionGroup,
  createNativeWaterMaterial,
  NativeWaterSystem,
} from './NativeWaterSystem';
import { createPropMesh } from './WuxiaPrefabs';
import { buildWuxiaSceneDressing } from './WuxiaSceneDressing';

export interface ComposedSceneHandle {
  root: THREE.Group;
  glbRoot: THREE.Object3D | null;
  terrainMesh: THREE.Mesh | null;
  waterMeshes: THREE.Mesh[];
  sceneMixer: THREE.AnimationMixer | null;
  nodeByPath: Map<string, THREE.Object3D>;
  nodesByPath: Map<string, THREE.Object3D[]>;
  findNodesByUnityPath: (unityPath: string) => THREE.Object3D[];
  waterSystem: NativeWaterSystem;
  matAnims: ReturnType<typeof createMaterialAnimationContext>;
  meta: Jyx2SceneMeta | null;
  dispose: () => void;
}

function batchBillboardTrees(glbRoot: THREE.Object3D, batchParent: THREE.Group): void {
  glbRoot.updateMatrixWorld(true);
  const buckets = new Map<string, { geom: THREE.BufferGeometry; mat: THREE.Material; meshes: THREE.Mesh[] }>();

  glbRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible || mesh.userData?.isJyx2Outline) return;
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

export function matchesGlbPath(actualPath: string, queryPath: string): boolean {
  if (actualPath === queryPath) return true;
  const actSegs = actualPath.split('/');
  const qSegs = queryPath.split('/');
  if (actSegs.length !== qSegs.length) return false;
  for (let i = 0; i < qSegs.length; i++) {
    const act = actSegs[i];
    const q = THREE.PropertyBinding.sanitizeNodeName(qSegs[i]);
    if (act === q) continue;
    if (act.startsWith(`${q}_`) && /^\d+$/.test(act.slice(q.length + 1))) continue;
    return false;
  }
  return true;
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
  });

  return protectedSet;
}

/**
 * Spatially batches and instances identical static GLB meshes so Draw Calls drop ~60-80%
 * for Redmi K80 60fps+ mobile performance while leaving protected/interactive nodes untouched.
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
    if (!mesh.isMesh || !mesh.visible || !mesh.geometry || Array.isArray(mesh.material)) return;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (mesh.userData?.isJyx2Outline || mesh.userData?.isNativeWater || mesh.userData?.isJyx2Lightbeam) return;
    const lowerName = (mesh.name || '').toLowerCase();
    if (lowerName === 'terrain' || lowerName.includes('terrainmesh')) return;

    const mat = mesh.material as THREE.Material;
    const kind = (mat.userData?.jyx2Converted as string | undefined) ?? '';
    if (
      kind === 'water' ||
      kind === 'lightbeam' ||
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

  // Pass 1: InstancedMesh for repeated identical geometry + material (e.g. trees, rocks, fences, tiles)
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

  // Pass 2: Spatial-chunk mergeGeometries for remaining unique geometries sharing material & attribute signature
  const wp = new THREE.Vector3();
  const mergeBuckets = new Map<string, THREE.Mesh[]>();
  for (const m of candidates) {
    if (handled.has(m)) continue;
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
      let cloned = s.geometry.index ? s.geometry.toNonIndexed() : s.geometry.clone();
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
 * Composes an entire 3D exploration or custom MOD scene onto the Three.js Native pipeline.
 */
export async function composeNativeScene(
  sceneDef: SceneDef,
  quality: GraphicsQuality,
  opts: {
    isCancelled: () => boolean;
    maxAnisotropy?: number;
    visualStyle?: VisualStyle;
    isMobile?: boolean;
  }
): Promise<ComposedSceneHandle | null> {
  const root = new THREE.Group();
  root.name = `NativeScene_${sceneDef.id}`;
  const nodeByPath = new Map<string, THREE.Object3D>();
  const nodesByPath = new Map<string, THREE.Object3D[]>();
  const waterSystem = new NativeWaterSystem();
  const matAnims = createMaterialAnimationContext();
  const waterMeshes: THREE.Mesh[] = [];
  let glbRoot: THREE.Object3D | null = null;
  let terrainMesh: THREE.Mesh | null = null;
  let sceneMixer: THREE.AnimationMixer | null = null;
  let meta: Jyx2SceneMeta | null = null;

  const visualStyle: VisualStyle = opts.visualStyle ?? 'nextgen_aa';
  const preset = THEME_PRESETS[sceneDef.theme] ?? THEME_PRESETS.village;

  if (sceneDef.sceneGltfUrl) {
    const [gltf, loadedMeta] = await Promise.all([
      loadSceneGlb(sceneDef.sceneGltfUrl),
      sceneDef.sceneMetaUrl ? fetchSceneMeta(sceneDef.sceneMetaUrl) : Promise.resolve(null),
    ]);
    if (opts.isCancelled()) return null;

    meta = loadedMeta;
    glbRoot = gltf.scene;

    glbRoot.traverse((obj) => {
      const parts: string[] = [];
      let cur: THREE.Object3D | null = obj;
      while (cur && cur !== glbRoot) {
        if (cur.name) parts.unshift(cur.name);
        cur = cur.parent;
      }
      if (parts.length > 0) {
        const key = parts.join('/');
        nodeByPath.set(key, obj);
        const list = nodesByPath.get(key);
        if (list) list.push(obj);
        else nodesByPath.set(key, [obj]);
      }
      if (obj.userData?.hiddenByDefault) {
        obj.visible = false;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const lower = (obj.name || '').toLowerCase();
        if (lower === 'terrain' || lower.includes('terrainmesh')) {
          terrainMesh = obj as THREE.Mesh;
        }
      }
    });

    const registerShaderRefs = (_mat: THREE.Material, refs: ReturnType<typeof Object> & { uTime?: { value: number }; uWindStrength?: { value: number }; uPlayerPos?: { value: THREE.Vector3 }; uSunDir?: { value: THREE.Vector3 } }) => {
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
      if (refs.uSunDir) {
        matAnims.sunMaterials.push({ uSunDir: refs.uSunDir });
      }
    };

    applyNativeWuxiaMaterials(glbRoot, {
      defaultShader: 'static',
      terrainSplat: meta?.terrainSplat,
      waterSystem,
      isWorldMap: sceneDef.isWorldMap,
      enableOutlines: visualStyle === 'classic' && quality !== 'low',
      visualStyle,
      maxAnisotropy: opts.maxAnisotropy ?? (quality === 'extreme' ? 8 : quality === 'high' ? 8 : quality === 'medium' ? 4 : 1),
      onShaderCreated: registerShaderRefs,
    });

    glbRoot.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.userData?.isNativeWater) {
        waterMeshes.push(m);
      }
    });

    if (terrainMesh && meta?.terrainSplat) {
      upgradeTerrainMaterial(terrainMesh, meta.terrainSplat, sceneDef.isWorldMap, visualStyle);
    }

    root.add(glbRoot);

    if (sceneDef.isWorldMap) {
      batchBillboardTrees(glbRoot, root);
    }

    // Collect protected nodes so static batching never breaks interactive chests/doors/NPCs/animations
    if (visualStyle === 'nextgen_aa') {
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
      const protectedSet = collectProtectedNodes(
        glbRoot,
        nodesByPath,
        protectedPaths,
        gltf.animations
      );
      optimizeStaticSceneBatches(glbRoot, protectedSet, root, sceneDef.isWorldMap ? 64 : 36);
    }

    // Outdoor Next-Gen interactive grass & wildflower foliage
    if (
      visualStyle === 'nextgen_aa' &&
      !sceneDef.isWorldMap &&
      terrainMesh &&
      (sceneDef.theme === 'village' || sceneDef.theme === 'bamboo' || sceneDef.theme === 'manor')
    ) {
      const grassBounds = meta?.bounds
        ? {
            minX: meta.bounds.min.x,
            maxX: meta.bounds.max.x,
            minZ: meta.bounds.min.z,
            maxZ: meta.bounds.max.z,
          }
        : undefined;
      const foliageGroup = scatterInstancedMeadowGrass(
        terrainMesh,
        glbRoot,
        quality,
        preset.grassTint,
        (_m, refs) => registerShaderRefs(_m, refs),
        { bounds: grassBounds, isMobile: opts.isMobile, visualStyle }
      );
      if (foliageGroup) root.add(foliageGroup);
    }

    if (visualStyle === 'nextgen_aa' && !meta?.isBattle && !/^battle/i.test(sceneDef.id)) {
      const dressingGroup = buildWuxiaSceneDressing(
        sceneDef,
        glbRoot,
        meta,
        Boolean(opts.isMobile),
        (_m, refs) => registerShaderRefs(_m, refs)
      );
      if (dressingGroup) root.add(dressingGroup);
    }

    if (terrainMesh && sceneDef.isWorldMap) {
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
          visualStyle,
        });
        waterSystem.register(sharedOceanMat);
      }
      const extGrp = buildOceanExtensionGroup(oceanY, sharedOceanMat);
      extGrp.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) waterMeshes.push(c as THREE.Mesh);
      });
      root.add(extGrp);
    }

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
    const size = sceneDef.groundSize || 64;
    const groundGeo = new THREE.PlaneGeometry(size, size, 32, 32);
    const groundMat =
      visualStyle === 'nextgen_aa'
        ? new THREE.MeshStandardMaterial({
            map: getTerrainTexture(sceneDef.theme),
            roughness: 0.85,
            metalness: 0.02,
            envMapIntensity: 0.45,
          })
        : new THREE.MeshLambertMaterial({
            map: getTerrainTexture(sceneDef.theme),
          });
    if (visualStyle === 'classic') {
      patchStylizedWuxiaLambert(groundMat as THREE.MeshLambertMaterial, {
        mode: 'lambert',
        wrap: 0.1,
        brightness: 0.96,
      });
    }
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
        visualStyle,
      });
      waterSystem.register(oceanMat);
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(size * 6, size * 6), oceanMat);
      sea.userData.isNativeWater = true;
      sea.rotation.x = -Math.PI / 2;
      sea.position.y = -0.25;
      waterMeshes.push(sea);
      root.add(sea);
    } else {
      root.add(buildSeamlessTerrainSkirt(terrainMesh, preset.skirtGroundColor));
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
    waterMeshes,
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
      disposeObjectSubtree(root);
    },
  };
}

export async function buildScenePropObject(
  kind: Parameters<typeof createPropMesh>[0],
  colorTint?: string,
  gltfUrl?: string,
  visualStyle: VisualStyle = 'nextgen_aa'
): Promise<THREE.Object3D> {
  if (gltfUrl) {
    try {
      const asset = await loadNativeModelAsset(gltfUrl);
      applyNativeWuxiaMaterials(asset.root, { defaultShader: 'static', visualStyle });
      return asset.root;
    } catch {
      // Fallback
    }
  }
  return createPropMesh(kind, colorTint);
}
