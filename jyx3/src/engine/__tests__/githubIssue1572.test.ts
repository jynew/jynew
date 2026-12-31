import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import { collectModAssetPaths } from '../../core/mod/modBundle';
import { findAssetReferences } from '../../core/mod/assetUsage';
import {
  deserializeProjectFilesToMod,
  inferAssetCategoryFromPath,
  serializeModToProjectFiles,
} from '../../core/mod/modProjectFormat';
import {
  CustomMaterialDefSchema,
  ModAssetCategorySchema,
  ModPackageSchema,
  ModelProfileSchema,
  ScenePropSchema,
  WindSwayConfigSchema,
} from '../../core/schema/modSchema';
import {
  applyNativeWuxiaMaterials,
  checkActorOcclusion,
  inspectModelMaterials,
  mergeMaterialSlotSpec,
  resolveAndPrepareModelMaterials,
  type InstancedOccluderBounds,
  type NativeShaderUniformRef,
} from '../pipeline/NativeMaterialSystem';

describe('GitHub Issue #1572 — shared textures, custom materials, wind sway & instanced occlusion cutout', () => {
  it('validates texture category, WindSwayConfig, CustomMaterialDef, and materialOverrides schemas', () => {
    expect(ModAssetCategorySchema.parse('texture')).toBe('texture');
    expect(inferAssetCategoryFromPath('assets/textures/pine_shared.png')).toBe('texture');

    const wind = WindSwayConfigSchema.parse({
      enabled: true,
      mode: 'tree_leaf',
      amplitude: 0.25,
      frequency: 1.2,
      leafFlutter: 0.5,
      heightScale: 6.0,
    });
    expect(wind.enabled).toBe(true);
    expect(wind.mode).toBe('tree_leaf');

    const matDef = CustomMaterialDefSchema.parse({
      id: 'pine_leaf_shared',
      name: '共享松针',
      shader: 'foliage',
      map: 'assets/textures/pine_shared.png',
      alphaTest: 0.42,
      doubleSide: true,
      normalLift: 0.65,
      wind,
      occlusionCutout: true,
    });
    expect(matDef.map).toBe('assets/textures/pine_shared.png');

    const prof = ModelProfileSchema.parse({
      materialOverrides: {
        PineLeaves: { materialId: 'pine_leaf_shared', color: '#e6f5d6' },
      },
    });
    expect(prof.materialOverrides?.PineLeaves?.materialId).toBe('pine_leaf_shared');

    const prop = ScenePropSchema.parse({
      id: 'prop_pine_1',
      name: '松树',
      kind: 'pine',
      gltfUrl: 'assets/models/pine_normal.glb',
      position: { x: 0, y: 0, z: 0 },
      materialOverrides: {
        PineLeaves: { color: '#ffd9b3' },
      },
    });
    expect(prop.materialOverrides?.PineLeaves?.color).toBe('#ffd9b3');
  });

  it('persists data/materials.json round-trip and deduplicates shared texture across 4 models', () => {
    const mod = createBlankMod();
    const sharedTex = 'assets/textures/pine_shared.png';
    mod.materials = {
      pine_bark: {
        id: 'pine_bark',
        name: '共享松树皮',
        shader: 'static',
        map: sharedTex,
        wind: { enabled: true, mode: 'tree_trunk', amplitude: 0.14, frequency: 1.0 },
      },
      pine_leaf: {
        id: 'pine_leaf',
        name: '共享松针',
        shader: 'foliage',
        map: sharedTex,
        alphaTest: 0.4,
        doubleSide: true,
        wind: { enabled: true, mode: 'tree_leaf', amplitude: 0.2, frequency: 1.0, leafFlutter: 0.45 },
      },
    };
    mod.modelProfiles = {
      'assets/models/pine_normal.glb': {
        materialOverrides: {
          Trunk: { materialId: 'pine_bark' },
          Leaves: { materialId: 'pine_leaf' },
        },
      },
      'assets/models/pine_old.glb': {
        materialOverrides: {
          Trunk: { materialId: 'pine_bark' },
          Leaves: { materialId: 'pine_leaf', color: '#cfd8b8' },
        },
      },
      'assets/models/pine_young.glb': {
        materialOverrides: {
          Trunk: { materialId: 'pine_bark' },
          Leaves: { materialId: 'pine_leaf' },
        },
      },
      'assets/models/pine_damaged.glb': {
        materialOverrides: {
          '*': { map: sharedTex },
        },
      },
    };
    mod.scenes[0].props.push({
      id: 'wall_1',
      name: '石墙',
      kind: 'house',
      gltfUrl: 'assets/models/wall.glb',
      position: { x: 2, y: 0, z: 2 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      materialOverrides: {
        WallMat: { map: sharedTex },
      },
    });

    expect(ModPackageSchema.safeParse(mod).success).toBe(true);

    // Project directory serialize / deserialize round-trip
    const files = serializeModToProjectFiles(mod);
    expect(files['data/materials.json']).toBeDefined();
    expect(files['data/model-profiles.json']).toBeDefined();

    const parsed = deserializeProjectFilesToMod(files);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.mod.materials?.pine_leaf?.wind?.mode).toBe('tree_leaf');
    expect(parsed.mod.modelProfiles?.['assets/models/pine_old.glb']?.materialOverrides?.Leaves?.color).toBe(
      '#cfd8b8'
    );

    // Shared texture must be collected exactly ONCE when bundling
    const collected = collectModAssetPaths(parsed.mod);
    const texHits = collected.filter((p) => p === sharedTex);
    expect(texHits).toHaveLength(1);

    // findAssetReferences tracks references across materials, modelProfiles, and props
    const usages = findAssetReferences(parsed.mod, { path: sharedTex });
    expect(usages.length).toBeGreaterThanOrEqual(4);
  });

  it('inspects multi-material tree slots and merges override precedence deterministically', () => {
    const group = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.3, 3),
      new THREE.MeshStandardMaterial({ name: 'PineTrunk', color: 0x6b4f35 })
    );
    const leaves = new THREE.Mesh(
      new THREE.ConeGeometry(1.5, 3),
      new THREE.MeshStandardMaterial({ name: 'PineLeaves', color: 0x2f6b3c, alphaTest: 0.35 })
    );
    const leaves2 = new THREE.Mesh(
      new THREE.ConeGeometry(1.1, 2),
      new THREE.MeshStandardMaterial({ name: 'PineLeaves', color: 0x2f6b3c })
    );
    group.add(trunk, leaves, leaves2);

    const slots = inspectModelMaterials(group);
    expect(slots).toHaveLength(2);
    expect(slots.find((s) => s.name === 'PineTrunk')?.meshCount).toBe(1);
    expect(slots.find((s) => s.name === 'PineLeaves')?.meshCount).toBe(2);

    const spec = mergeMaterialSlotSpec('PineLeaves', {
      materials: {
        shared_leaf: {
          id: 'shared_leaf',
          name: '共享松叶',
          shader: 'foliage',
          map: 'assets/textures/leaf_base.png',
          alphaTest: 0.45,
          doubleSide: true,
          wind: { enabled: true, mode: 'tree_leaf', amplitude: 0.2 },
        },
      },
      profile: {
        materialTextures: { '*': 'assets/textures/legacy_all.png', PineLeaves: 'assets/textures/legacy_leaf.png' },
        materialOverrides: {
          '*': { color: '#dddddd' },
          PineLeaves: { materialId: 'shared_leaf', normalLift: 0.72 },
        },
      },
      instanceOverrides: {
        PineLeaves: { color: '#ffeedd' },
      },
    });
    expect(spec).not.toBeNull();
    expect(spec?.map).toBe('assets/textures/leaf_base.png');
    expect(spec?.shader).toBe('foliage');
    expect(spec?.alphaTest).toBe(0.45);
    expect(spec?.doubleSide).toBe(true);
    expect(spec?.normalLift).toBe(0.72);
    expect(spec?.color).toBe('#ffeedd');
    expect(spec?.wind?.mode).toBe('tree_leaf');
  });

  it('applies per-slot wind sway & preserves onBeforeCompile without affecting non-wind slots', async () => {
    const root = new THREE.Group();
    const trunkMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 3, 0.4),
      new THREE.MeshStandardMaterial({ name: 'Trunk', color: 0x6b4f35 })
    );
    const leafMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      new THREE.MeshStandardMaterial({ name: 'Leaves', color: 0x3b7a3d })
    );
    leafMesh.position.y = 3;
    root.add(trunkMesh, leafMesh);

    const applied = await resolveAndPrepareModelMaterials(root, 'assets/models/pine_test.glb', {
      materials: {
        leaf_wind: {
          id: 'leaf_wind',
          name: '松针风摆',
          shader: 'foliage',
          color: '#7ab563',
          alphaTest: 0.42,
          doubleSide: true,
          normalLift: 0.68,
          wind: { enabled: true, mode: 'tree_leaf', amplitude: 0.28, frequency: 1.4, leafFlutter: 0.55 },
        },
      },
      profile: {
        materialOverrides: {
          Leaves: { materialId: 'leaf_wind' },
        },
      },
    });
    expect(applied).toBe(true);

    const windRegistered: Array<{ name: string; refs: NativeShaderUniformRef }> = [];
    applyNativeWuxiaMaterials(root, {
      defaultShader: 'static',
      enableOutlines: false,
      onShaderCreated: (mat, refs) => {
        if (refs.uTime && refs.uWindStrength) {
          windRegistered.push({ name: mat.name, refs });
        }
      },
    });

    const leafMat = leafMesh.material as unknown as THREE.MeshLambertMaterial;
    const trunkMat = trunkMesh.material as unknown as THREE.MeshLambertMaterial;
    expect(leafMat.userData.jyx2WindSway).toBe(true);
    expect(leafMat.alphaTest).toBeCloseTo(0.42, 2);
    expect(leafMat.side).toBe(THREE.DoubleSide);
    expect(leafMat.onBeforeCompile).toBeTypeOf('function');
    expect(trunkMat.userData.jyx2WindSway).toBe(false);

    // Trigger onBeforeCompile with a mock shader to verify wind uniform hookup & custom tree shader GLSL
    const mockShader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <project_vertex>\n#include <logdepthbuf_vertex>',
      fragmentShader: '#include <common>\n#include <map_fragment>\n#include <clipping_planes_fragment>',
    };
    leafMat.onBeforeCompile(mockShader as never, {} as never);
    expect(mockShader.uniforms.uWindMode?.value).toBe(2);
    expect(mockShader.uniforms.uWindAmp?.value).toBeCloseTo(0.28, 3);
    expect(mockShader.uniforms.uWindFreq?.value).toBeCloseTo(1.4, 3);
    expect(mockShader.uniforms.uWindLeafFlutter?.value).toBeCloseTo(0.55, 3);
    expect(mockShader.vertexShader).toContain('uWindLeafFlutter');
    expect(windRegistered.some((e) => e.name === 'Leaves')).toBe(true);
    expect(windRegistered.some((e) => e.name === 'Trunk')).toBe(false);
  });

  it('detects scattered custom InstancedMesh trees with NOOP_RAYCAST in checkActorOcclusion', () => {
    const geom = new THREE.BoxGeometry(1.6, 4.0, 1.6);
    geom.translate(0, 2.0, 0);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();

    const mat = new THREE.MeshLambertMaterial({ color: 0x3b7a3d });
    mat.userData.jyx2Converted = 'static';

    const inst = new THREE.InstancedMesh(geom, mat, 1);
    const dummy = new THREE.Object3D();
    dummy.position.set(0, 0, 5);
    dummy.updateMatrix();
    inst.setMatrixAt(0, dummy.matrix);
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.raycast = () => {};
    const occBounds: InstancedOccluderBounds = {
      localBox: geom.boundingBox!.clone(),
      localSphere: geom.boundingSphere!.clone(),
    };
    inst.userData.jyx3InstancedOccluder = occBounds;
    inst.updateMatrixWorld(true);

    const camPos = new THREE.Vector3(0, 2.2, 0);
    const actorBehindTree = new THREE.Vector3(0, 0, 10);
    const actorBesideTree = new THREE.Vector3(8, 0, 10);

    const blocked = checkActorOcclusion(camPos, actorBehindTree, inst);
    expect(blocked.occluded).toBe(true);
    expect(blocked.byScene).toBe(true);
    expect(blocked.byTerrain).toBe(false);

    const clear = checkActorOcclusion(camPos, actorBesideTree, inst);
    expect(clear.occluded).toBe(false);
    expect(clear.byScene).toBe(false);

    // Explicit occlusionCutout: false opts out cleanly
    mat.userData.jyx3OcclusionCutout = false;
    const optedOut = checkActorOcclusion(camPos, actorBehindTree, inst);
    expect(optedOut.occluded).toBe(false);
    expect(optedOut.byScene).toBe(false);
  });
});
