import * as THREE from 'three';
import type { SceneDef } from '../../core/schema/modSchema';
import {
  disposeObjectSubtree,
  fetchSceneMeta,
  loadNativeModelAsset,
  loadSceneGlb,
} from '../core/AssetCache';
import type { GraphicsQuality, Jyx2SceneMeta } from '../core/types';
import { getTerrainTexture } from '../wuxiaTextures';
import { THEME_PRESETS } from './EnvironmentRig';
import {
  applyNativeWuxiaMaterials,
  createMaterialAnimationContext,
  patchStylizedWuxiaLambert,
} from './NativeMaterialSystem';
import {
  buildSeamlessTerrainSkirt,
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
 * Composes an entire 3D exploration or custom MOD scene onto the Three.js Native pipeline
 * (real GLB geometry OR custom WuxiaPrefabs terrain/sky/mountains/water/grass).
 */
export async function composeNativeScene(
  sceneDef: SceneDef,
  quality: GraphicsQuality,
  opts: { isCancelled: () => boolean; maxAnisotropy?: number }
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
    const groundGeo = new THREE.PlaneGeometry(size, size, 32, 32);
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
      disposeObjectSubtree(root);
    },
  };
}

/**
 * Helper to load a custom user prop (optional GLB/FBX model override or WuxiaPrefab fallback).
 */
export async function buildScenePropObject(
  kind: Parameters<typeof createPropMesh>[0],
  colorTint?: string,
  gltfUrl?: string
): Promise<THREE.Object3D> {
  if (gltfUrl) {
    try {
      const asset = await loadNativeModelAsset(gltfUrl);
      applyNativeWuxiaMaterials(asset.root, { defaultShader: 'static' });
      return asset.root;
    } catch {
      // Fallback to WuxiaPrefab below
    }
  }
  return createPropMesh(kind, colorTint);
}
