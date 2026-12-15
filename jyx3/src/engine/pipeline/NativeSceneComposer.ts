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
  patchStylizedWuxiaPBR,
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

export interface ComposedSceneHandle {
  root: THREE.Group;
  glbRoot: THREE.Object3D | null;
  terrainMesh: THREE.Mesh | null;
  sceneMixer: THREE.AnimationMixer | null;
  nodeByPath: Map<string, THREE.Object3D>;
  waterSystem: NativeWaterSystem;
  matAnims: ReturnType<typeof createMaterialAnimationContext>;
  meta: Jyx2SceneMeta | null;
  dispose: () => void;
}

/**
 * Composes an entire 3D exploration or custom MOD scene onto the Three.js Native pipeline
 * (real GLB geometry OR custom WuxiaPrefabs terrain/sky/mountains/water/grass).
 */
export async function composeNativeScene(
  sceneDef: SceneDef,
  quality: GraphicsQuality,
  opts: { isCancelled: () => boolean }
): Promise<ComposedSceneHandle | null> {
  const root = new THREE.Group();
  root.name = `NativeScene_${sceneDef.id}`;
  const nodeByPath = new Map<string, THREE.Object3D>();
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

    const archGroup = new THREE.Group();
    glbRoot.traverse((obj) => {
      const parts: string[] = [];
      let cur: THREE.Object3D | null = obj;
      while (cur && cur !== glbRoot) {
        if (cur.name) parts.unshift(cur.name);
        cur = cur.parent;
      }
      if (parts.length > 0) {
        nodeByPath.set(parts.join('/'), obj);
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
      onShaderCreated: (_mat, refs) => {
        if (refs.uTime && refs.uWindStrength) {
          matAnims.windMaterials.push({
            uTime: refs.uTime,
            uWindStrength: refs.uWindStrength,
          });
        }
      },
    });

    if (terrainMesh && meta?.terrainSplat) {
      upgradeTerrainMaterial(terrainMesh, meta.terrainSplat);
    }

    root.add(glbRoot);

    if (terrainMesh) {
      if (sceneDef.isWorldMap) {
        const oceanMat = createNativeWaterMaterial({
          name: 'NativeBigMapOceanHorizon',
          deepColor: '#0c1c94',
          shallowColor: '#256ef5',
          isWorldMap: true,
        });
        waterSystem.register(oceanMat);
        root.add(buildOceanExtensionGroup(4.95, oceanMat));
      } else {
        root.add(buildSeamlessTerrainSkirt(terrainMesh, preset.skirtGroundColor));

        const isIndoorFloor =
          sceneDef.theme === 'night_inn' ||
          sceneDef.name.includes('地牢') ||
          sceneDef.name.includes('密室') ||
          sceneDef.name.includes('山洞');
        if (!isIndoorFloor) {
          // Level hierarchy serves as architecture collision filter so grass never clips indoor rooms
          const levelRoot = glbRoot.getObjectByName('Level') ?? archGroup;
          const grassInst = scatterInstancedMeadowGrass(
            terrainMesh,
            levelRoot,
            quality,
            preset.grassTint,
            (_mat, refs) => {
              if (refs.uTime && refs.uWindStrength) {
                matAnims.windMaterials.push({
                  uTime: refs.uTime,
                  uWindStrength: refs.uWindStrength,
                });
              }
            }
          );
          if (grassInst) root.add(grassInst);
        }
      }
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
    const groundMat = new THREE.MeshStandardMaterial({
      map: getTerrainTexture(sceneDef.theme),
      roughness: 0.92,
      metalness: 0.02,
    });
    patchStylizedWuxiaPBR(groundMat, { wrap: 0.28, toonBlend: 0.16 });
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

  return {
    root,
    glbRoot,
    terrainMesh,
    sceneMixer,
    nodeByPath,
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
