import * as THREE from 'three';
import type { SceneDef } from '../../core/schema/modSchema';
import type { EngineCore } from '../core/EngineCore';
import { finishPendingShaderLinks, type PostProcessingPipeline } from '../core/PostProcessingPipeline';
import { GRAPHICS_PROFILES } from '../core/graphicsQuality';
import { THEME_PRESETS } from './EnvironmentRig';
import { applySceneQuality } from './NativeMaterialSystem';
import type { ComposedSceneHandle } from './NativeSceneComposer';
import type { ScenePreparation } from './SceneReturnCache';

/** A camera used only to prioritise uploads. The live camera, lights,
 * canvas, shadow maps and scene graph stay with the playing map. */
function arrivalTextures(handle: ComposedSceneHandle, spawn: THREE.Vector3Like, aspect: number) {
  const textures = new Set<THREE.Texture>();
  const view = handle.meta?.camera;
  if (!view?.offset) return textures;
  const camera = new THREE.PerspectiveCamera(view.fov || 50, aspect, 0.35, 2400);
  camera.position.copy(spawn).add(view.offset);
  camera.lookAt(spawn.x, spawn.y + 0.6, spawn.z);
  camera.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
  const add = (material: THREE.Material) => {
    if (!material.visible) return;
    const mat = material as THREE.MeshLambertMaterial;
    if (mat.map) textures.add(mat.map);
    if (mat.aoMap) textures.add(mat.aoMap);
    if (mat.emissiveMap) textures.add(mat.emissiveMap);
    for (const tile of mat.userData.terrainTiles ?? []) textures.add(tile);
  };
  handle.root.traverseVisible(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !camera.layers.test(mesh.layers) ||
        (mesh.frustumCulled && !frustum.intersectsObject(mesh))) return;
    if (Array.isArray(mesh.material)) mesh.material.forEach(add);
    else add(mesh.material);
  });
  return textures;
}

// WebGLRenderer.compile only visits colour materials. Submit the common
// directional shadow layouts too. These proxies never draw, reparent a mesh
// or replace its authored depth material. Release after the first real draw.
function primeShadows(handle: ComposedSceneHandle, post: PostProcessingPipeline, lighting: THREE.Scene,
  materials: THREE.Material[]) {
  const variants = new Set<number>();
  const casters = new THREE.Group();
  handle.root.traverseVisible(obj => {
    const mesh = obj as THREE.Mesh;
    const mat = mesh.material as THREE.MeshLambertMaterial;
    if (!mesh.isMesh || !mesh.castShadow || mesh.customDepthMaterial || mesh.morphTargetInfluences ||
        !mat?.visible || !mat.map || mat.alphaMap || mat.displacementMap) return;
    const instanced = (mesh as THREE.InstancedMesh).isInstancedMesh;
    const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh;
    const side = mat.shadowSide ?? (mat.side === THREE.DoubleSide ? THREE.DoubleSide :
      mat.side === THREE.FrontSide ? THREE.BackSide : THREE.FrontSide);
    const key = side | (mat.alphaTest > 0 ? 4 : 0) | (instanced ? 8 : 0) | (skinned ? 16 : 0);
    if (variants.has(key)) return;
    variants.add(key);
    const depth = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking, map: mat.map, alphaTest: mat.alphaTest, side,
    });
    materials.push(depth);
    casters.add(instanced ? new THREE.InstancedMesh(mesh.geometry, depth, 1) :
      skinned ? new THREE.SkinnedMesh(mesh.geometry, depth) : new THREE.Mesh(mesh.geometry, depth));
  });
  if (casters.children.length) post.compileVisible(casters, lighting);
}

/** Predict standard lighting only. The foreground still uses the actual rig,
 * including any custom lights, weather changes, actors and effects. */
export async function warmArrival(
  core: EngineCore, post: PostProcessingPipeline, scene: SceneDef, handle: ComposedSceneHandle,
  spawn: THREE.Vector3Like, task: ScenePreparation, standby = false, player?: THREE.Group
): Promise<void> {
  const { renderer } = core;
  const meta = handle.meta;
  if (!meta || !task.isBackground() || core.isContextLost()) return;
  if ((standby || (!scene.lights?.length && !handle.embeddedLights?.length)) &&
      renderer.extensions.has('KHR_parallel_shader_compile')) {
    // A portal can be abandoned at the very first yield, while ANGLE is
    // still linking. Finish those programs before disposing their materials.
    // Limit the wait to this submission, excluding later quality downshifts.
    const materials: THREE.Material[] = [];
    let programs = renderer.info.programs;
    const first = programs?.length ?? 0;
    handle.releaseWarmup = () => {
      handle.releaseWarmup = undefined;
      finishPendingShaderLinks(renderer, programs);
      for (const material of materials) material.dispose();
    };
    const lighting = standby ? core.scene : new THREE.Scene();
    if (standby) {
      post.compileVisible();
    } else {
      const sun = new THREE.DirectionalLight();
      sun.castShadow = renderer.shadowMap.enabled;
      lighting.add(sun, new THREE.DirectionalLight(), new THREE.HemisphereLight());
      const night = THEME_PRESETS[scene.theme]?.isNight;
      const cave = !scene.isWorldMap && !meta.skybox?.baseUrl && !meta.terrainSplat;
      const lamps = night || cave ? handle.fixtures?.lamps.filter(l => !l.stand || scene.theme === 'night_inn').length ?? 0 : 0;
      const count = (meta.lights?.filter(l => l.type === 'point').length ?? 0) +
        Number(!!(night || cave || scene.hasPointLight)) + lamps;
      const points = Math.min(count, GRAPHICS_PROFILES[core.getQuality()].pointLights);
      for (let i = 0; i < points; i++) lighting.add(new THREE.PointLight());
      if (meta.fog?.enabled && meta.fog.end <= meta.fog.start) lighting.fog = new THREE.FogExp2(0);
      else if (scene.isWorldMap || meta.fog?.enabled) lighting.fog = new THREE.Fog(0, 1, 2);
    }
    applySceneQuality(handle.root, core.getQuality(), core.getMaxAnisotropy(), post.samples);
    post.compileVisible(handle.root, lighting);
    if (player) {
      applySceneQuality(player, core.getQuality(), core.getMaxAnisotropy(), post.samples);
      post.compileVisible(player, lighting);
    }
    if (renderer.shadowMap.enabled) primeShadows(handle, post, lighting, materials);
    programs = programs?.slice(first) ?? [];
    renderer.getContext().flush();
    await task.yieldToFrame();
  }
  if (!task.isBackground() || core.isContextLost()) return;
  // Limit transfer bursts, even when a destination has hundreds of maps.
  // Texture residency is charged to the same budget as a return trip.
  let pixels = 0;
  let batch = 0;
  for (const tex of arrivalTextures(handle, spawn, core.camera.aspect)) {
    if (!task.isBackground() || core.isContextLost()) return;
    if (renderer.properties.has(tex) || !tex.image?.width || !tex.image.height) continue;
    const area = tex.image.width * tex.image.height;
    if (pixels + area > 16 * 1024 * 1024) continue;
    renderer.initTexture(tex);
    pixels += area;
    batch += area;
    if (batch >= 1024 * 1024) {
      await task.yieldToFrame();
      batch = 0;
    }
  }
  if (task.isBackground()) {
    // Resolve uniform locations in idle slices only for programs the GPU
    // has finished. A click immediately hands off to the regular first draw.
    const gl = renderer.getContext();
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    if (!parallel) return;
    let start = performance.now();
    for (const p of renderer.info.programs ?? []) {
      if (!task.isBackground() || core.isContextLost()) break;
      if (p.program && gl.getProgramParameter(p.program, parallel.COMPLETION_STATUS_KHR)) p.getUniforms();
      if (performance.now() - start > 2) {
        await task.yieldToFrame();
        start = performance.now();
      }
    }
  }
}
