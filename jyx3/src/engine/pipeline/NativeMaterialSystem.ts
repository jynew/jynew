import * as THREE from 'three';
import { resolveModAssetUrlAsync } from '../../assets/assetResolver';
import { getAllCustomMaterials, getModelProfile } from '../../assets/modelProfiles';
import type {
  CustomMaterialDef,
  CustomMaterialShader,
  MaterialSlotOverride,
  ModelProfile,
  WindSwayConfig,
} from '../../core/schema/modSchema';
import { blendRockFooting, rockFloor } from './RockFooting';
import { addCharacterInk, characterInkProfile } from '../character/CharacterInk';
import { loadCachedTexture } from '../core/AssetCache';
import type { GraphicsQuality, Jyx2TerrainSplatMeta } from '../core/types';
import { GRAPHICS_PROFILES } from '../core/graphicsQuality';
import { getGroundDetail } from './GroundDetail';
import { getBrushTile, paintedGrass, paintedGround, paintedLeaves } from './PaintedSurfaces';
import { createNativeWaterMaterial, NativeWaterSystem } from './NativeWaterSystem';

export type Jyx2ShaderKind =
  | 'lightbeam'
  | 'mktoon'
  | 'additive'
  | 'ghost'
  | 'grass'
  | 'leaf'
  | 'foliage'
  | 'billboard'
  | 'water'
  | 'character'
  | 'bigmap_items'
  | 'bigmap'
  | 'scenesuf'
  | 'static'
  | 'terrain'
  | 'standard'
  | 'unlit';

export type StylizedShadingMode = 'mktoon' | 'cartoon' | 'lambert';

/**
 * Recognizes terrain meshes across single- and multi-terrain Unity GLBs even after
 * `THREE.GLTFLoader` deduplicates duplicate `"Terrain"` nodes as `"Terrain_1"`, `"Terrain_2"`, etc.
 */
export function isTerrainMeshNode(obj: THREE.Object3D): boolean {
  const orig = String(
    (obj.userData?._jyx3OrigName as string | undefined) ||
      (obj.userData?.name as string | undefined) ||
      obj.name ||
      ''
  ).toLowerCase();
  const name = (obj.name || '').toLowerCase();
  return (
    orig === 'terrain' ||
    orig.includes('terrainmesh') ||
    /^terrain_\d+$/.test(name) ||
    name.includes('terrainmesh')
  );
}

export interface NativeShaderUniformRef {
  uTime?: { value: number };
  uWindStrength?: { value: number };
  uHitFlash?: { value: number };
  uHitFlashColor?: { value: THREE.Color };
  uHighlight?: { value: number };
  uPlayerPos?: { value: THREE.Vector3 };
  uDissolveWeight?: { value: number };
}

export interface WeatherGroundUniforms {
  uWeatherGroundCover: { value: number };
  uWeatherGroundTint: { value: THREE.Color };
  uWeatherGroundTileScale: { value: number };
  uWeatherGroundMap: { value: THREE.Texture | null };
  uWeatherGroundShelter: { value: THREE.Vector4 };
  setMap(tex: THREE.Texture | null): void;
}

export interface NativeMaterialOptions {
  defaultShader?: Jyx2ShaderKind;
  terrainSplat?: Jyx2TerrainSplatMeta | null;
  terrainMesh?: THREE.Mesh | null;
  terrainMeshes?: THREE.Mesh[];
  waterSystem?: NativeWaterSystem;
  isWorldMap?: boolean;
  enableOutlines?: boolean;
  viewTarget?: THREE.Vector3;
  cutoutWeight?: { value: number };
  actorScale?: { value: number };
  maxAnisotropy?: number;
  /** Source of a complete scene, excluding standalone models and props. */
  sceneUrl?: string;
  filterSurfaces?: boolean;
  onShaderCreated?: (mat: THREE.Material, refs: NativeShaderUniformRef) => void;
}

export interface MaterialAnimationContext {
  viewTarget: THREE.Vector3;
  cutoutWeight: { value: number };
  actorScale: { value: number };
  windMaterials: Array<{ uTime: { value: number }; uWindStrength: { value: number } }>;
  timeMaterials: Array<{ uTime: { value: number } }>;
  dissolveMaterials: Array<{ uPlayerPos: { value: THREE.Vector3 }; uDissolveWeight?: { value: number } }>;
  clear: () => void;
  update: (
    elapsed: number,
    windStrength: number,
    playerPos?: THREE.Vector3,
    opts?: { occluded?: boolean; dt?: number; actorScale?: number }
  ) => void;
}

export function createMaterialAnimationContext(): MaterialAnimationContext {
  const viewTarget = new THREE.Vector3(0, -999, 0);
  const cutoutWeight = { value: 0 };
  const actorScale = { value: 1 };
  const windMaterials: MaterialAnimationContext['windMaterials'] = [];
  const timeMaterials: MaterialAnimationContext['timeMaterials'] = [];
  const dissolveMaterials: MaterialAnimationContext['dissolveMaterials'] = [];
  return {
    viewTarget,
    cutoutWeight,
    actorScale,
    windMaterials,
    timeMaterials,
    dissolveMaterials,
    clear() {
      viewTarget.y = -999;
      cutoutWeight.value = 0;
      actorScale.value = 1;
      windMaterials.length = 0;
      timeMaterials.length = 0;
      dissolveMaterials.length = 0;
    },
    update(
      elapsed: number,
      windStrength: number,
      playerPos?: THREE.Vector3,
      opts?: { occluded?: boolean; dt?: number; actorScale?: number }
    ) {
      if (opts?.actorScale !== undefined && Number.isFinite(opts.actorScale)) {
        actorScale.value = Math.max(0.25, opts.actorScale);
      }
      const occluded = Boolean(playerPos) && (opts?.occluded ?? true);
      const dt = opts?.dt;
      if (occluded && playerPos) {
        viewTarget.copy(playerPos);
        cutoutWeight.value = dt !== undefined ? Math.min(1, cutoutWeight.value + dt * 9.0) : 1;
        for (const d of dissolveMaterials) {
          d.uPlayerPos.value.copy(playerPos);
          if (d.uDissolveWeight) d.uDissolveWeight.value = cutoutWeight.value;
        }
      } else {
        if (dt !== undefined && cutoutWeight.value > 0.001 && playerPos) {
          viewTarget.copy(playerPos);
          cutoutWeight.value = Math.max(0, cutoutWeight.value - dt * 8.5);
          for (const d of dissolveMaterials) {
            if (d.uDissolveWeight) d.uDissolveWeight.value = cutoutWeight.value;
          }
        } else {
          cutoutWeight.value = 0;
        }
        if (cutoutWeight.value <= 0.001) {
          cutoutWeight.value = 0;
          viewTarget.y = -999;
          for (const d of dissolveMaterials) {
            d.uPlayerPos.value.y = -999;
            if (d.uDissolveWeight) d.uDissolveWeight.value = 0;
          }
        }
      }
      for (const w of windMaterials) {
        w.uTime.value = elapsed;
        w.uWindStrength.value = windStrength;
      }
      for (const t of timeMaterials) {
        t.uTime.value = elapsed;
      }
    },
  };
}

const _occRaycaster = new THREE.Raycaster();
const _occTarget = new THREE.Vector3();
const _occDir = new THREE.Vector3();
const _occInstMat = new THREE.Matrix4();
const _occWorldMat = new THREE.Matrix4();
const _occInvMat = new THREE.Matrix4();
const _occLocalRay = new THREE.Ray();
const _occLocalHit = new THREE.Vector3();
const _occWorldHit = new THREE.Vector3();
const _occInstSphere = new THREE.Sphere();
const _occSphere = new THREE.Sphere();
const ACTOR_OCCLUSION_HEIGHTS = [1.05, 1.55, 0.65] as const;

export interface InstancedOccluderBounds {
  localBox: THREE.Box3;
  localSphere: THREE.Sphere;
}

export interface ActorOcclusionResult {
  occluded: boolean;
  byScene: boolean;
  byTerrain: boolean;
}

function isObjectChainVisible(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function isBillboardMesh(mesh: THREE.Mesh): boolean {
  const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return rawMat?.userData?.jyx2Converted === 'billboard';
}

const NOOP_RAYCAST = (): void => {};

function canBlockActor(mesh: THREE.Object3D): mesh is THREE.Mesh {
  if (!(mesh instanceof THREE.Mesh)) return false;
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) return false;
  const ud = mesh.userData;
  if (ud?.jyx3OcclusionCutout === false) return false;
  if (ud?.isWorldRelief) return true;
  if (
    ud?.isJyx2Lightbeam ||
    ud?.isJyx2Outline ||
    ud?.isJyx2GhostDepth ||
    ud?.isMapRevealSilhouette ||
    ud?.isShadowsOnly ||
    ud?.isJyx2Sky ||
    ud?.isTerrainBorder
  ) {
    return false;
  }
  const lowerName = (mesh.name || '').toLowerCase();
  if (lowerName === 'terrain' || lowerName.includes('terrainmesh')) return false;

  const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const rawMat = rawMats[0];
  if (rawMat) {
    if (!rawMat.visible) return false;
    if (rawMats.every((m) => m && m.userData?.jyx3OcclusionCutout === false)) return false;
    const explicitOptIn = rawMats.some((m) => m && m.userData?.jyx3OcclusionCutout === true);
    const kind = rawMat.userData?.jyx2Converted;
    if (!explicitOptIn && (kind === 'terrain' || kind === 'water' || kind === 'grass')) return false;
    if (rawMat.transparent && rawMat.opacity < 0.5) return false;
  }
  return true;
}

function rayHitsInstancedBoxMesh(
  ray: THREE.Ray,
  near: number,
  far: number,
  mesh: THREE.InstancedMesh,
  minHitY: number
): boolean {
  const customBounds = mesh.userData?.jyx3InstancedOccluder as InstancedOccluderBounds | undefined;
  const geom = mesh.geometry;
  let localBox = customBounds?.localBox;
  let localSphere = customBounds?.localSphere;
  if (!localBox && geom) {
    if (!geom.boundingBox) geom.computeBoundingBox();
    localBox = geom.boundingBox ?? undefined;
  }
  if (!localSphere && geom) {
    if (!geom.boundingSphere) geom.computeBoundingSphere();
    localSphere = geom.boundingSphere ?? undefined;
  }
  if (!localBox) return false;

  if (!mesh.boundingSphere) mesh.computeBoundingSphere();
  if (mesh.boundingSphere) {
    _occSphere.copy(mesh.boundingSphere).applyMatrix4(mesh.matrixWorld);
    if (!ray.intersectsSphere(_occSphere)) return false;
  }

  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, _occInstMat);
    _occWorldMat.multiplyMatrices(mesh.matrixWorld, _occInstMat);
    if (localSphere) {
      _occInstSphere.copy(localSphere).applyMatrix4(_occWorldMat);
      if (!ray.intersectsSphere(_occInstSphere)) continue;
    }
    _occInvMat.copy(_occWorldMat).invert();
    _occLocalRay.copy(ray).applyMatrix4(_occInvMat);
    if (_occLocalRay.intersectBox(localBox, _occLocalHit)) {
      _occWorldHit.copy(_occLocalHit).applyMatrix4(_occWorldMat);
      const t = _occWorldHit.distanceTo(ray.origin);
      if (t >= near && t <= far && _occWorldHit.y > minHitY) {
        return true;
      }
    }
  }
  return false;
}

function rayHitsBillboardMatrix(
  ray: THREE.Ray,
  near: number,
  far: number,
  worldMat: THREE.Matrix4,
  box: THREE.Box3,
  minHitY: number
): boolean {
  const e = worldMat.elements;
  const ox = e[12];
  const oy = e[13];
  const oz = e[14];
  const sx = Math.hypot(e[0], e[1], e[2]);
  const sy = Math.hypot(e[4], e[5], e[6]);
  const halfW = Math.max(Math.abs(box.min.x), Math.abs(box.max.x)) * sx * 0.72;
  const yMin = oy + box.min.y * sy;
  const yMax = oy + box.max.y * sy;
  const fx = ox - ray.origin.x;
  const fz = oz - ray.origin.z;
  const fLen = Math.hypot(fx, fz);
  if (fLen < 0.0001) return false;
  const nx = fx / fLen;
  const nz = fz / fLen;
  const denom = ray.direction.x * nx + ray.direction.z * nz;
  if (Math.abs(denom) < 0.0001) return false;
  const t = ((ox - ray.origin.x) * nx + (oz - ray.origin.z) * nz) / denom;
  if (t < near || t > far) return false;
  const hy = ray.origin.y + t * ray.direction.y;
  if (hy < yMin || hy > yMax || hy <= minHitY) return false;
  const hx = ray.origin.x + t * ray.direction.x - ox;
  const hz = ray.origin.z + t * ray.direction.z - oz;
  // Horizontal right vector perpendicular to camera-to-billboard forward
  const u = hx * -nz + hz * nx;
  return Math.abs(u) <= halfW;
}

function rayHitsBillboardMesh(
  ray: THREE.Ray,
  near: number,
  far: number,
  mesh: THREE.Mesh,
  minHitY: number
): boolean {
  const geom = mesh.geometry;
  if (!geom) return false;
  if (!geom.boundingBox) geom.computeBoundingBox();
  const box = geom.boundingBox;
  if (!box) return false;
  if (mesh instanceof THREE.InstancedMesh) {
    if (!mesh.boundingSphere) mesh.computeBoundingSphere();
    if (mesh.boundingSphere) {
      _occSphere.copy(mesh.boundingSphere).applyMatrix4(mesh.matrixWorld);
      if (!ray.intersectsSphere(_occSphere)) return false;
    }
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, _occInstMat);
      _occWorldMat.multiplyMatrices(mesh.matrixWorld, _occInstMat);
      if (rayHitsBillboardMatrix(ray, near, far, _occWorldMat, box, minHitY)) return true;
    }
    return false;
  }
  return rayHitsBillboardMatrix(ray, near, far, mesh.matrixWorld, box, minHitY);
}

/**
 * Checks whether visible opaque scene geometry or world-map relief terrain lies
 * strictly on the camera-to-actor sightline. Distinguishes terrain occlusion
 * (mountains) from scene prop/building/billboard-tree occlusion so mountains
 * reveal a translucent silhouette instead of dissolving holes, while trees and
 * buildings dissolve cleanly around the actor at their true 3D depth.
 */
export function checkActorOcclusion(
  cameraPos: THREE.Vector3,
  actorPos: THREE.Vector3,
  occluderRoots: THREE.Object3D | THREE.Object3D[] | null | undefined,
  opts: { actorScale?: number; raycaster?: THREE.Raycaster } = {}
): ActorOcclusionResult {
  if (!occluderRoots || actorPos.y <= -500) {
    return { occluded: false, byScene: false, byTerrain: false };
  }
  const scale = Math.max(0.25, opts.actorScale ?? 1);
  const raycaster = opts.raycaster ?? _occRaycaster;
  const roots = Array.isArray(occluderRoots) ? occluderRoots : [occluderRoots];
  // Three's recursive raycaster includes invisible nodes. World maps retain
  // thousands of hidden source meshes under their visible batches. Filter
  // once per check, before casting any of the three rays, and honour toggles.
  const solidBlockers: THREE.Mesh[] = [];
  const billboardBlockers: THREE.Mesh[] = [];
  const instancedBoxBlockers: THREE.InstancedMesh[] = [];
  for (const root of roots) {
    if (!isObjectChainVisible(root)) continue;
    root.traverseVisible(obj => {
      if (!canBlockActor(obj)) return;
      if (isBillboardMesh(obj)) billboardBlockers.push(obj);
      else if (obj instanceof THREE.InstancedMesh && obj.userData?.jyx3InstancedOccluder) {
        instancedBoxBlockers.push(obj);
      } else solidBlockers.push(obj);
    });
  }
  if (!solidBlockers.length && !billboardBlockers.length && !instancedBoxBlockers.length) {
    return { occluded: false, byScene: false, byTerrain: false };
  }
  const hits: THREE.Intersection[] = [];
  const minHitY = actorPos.y + 0.3 * scale;
  let byScene = false;
  let byTerrain = false;

  for (const hOffset of ACTOR_OCCLUSION_HEIGHTS) {
    _occTarget.set(actorPos.x, actorPos.y + hOffset * scale, actorPos.z);
    _occDir.subVectors(_occTarget, cameraPos);
    const dist = _occDir.length();
    if (dist < 0.65) continue;
    _occDir.divideScalar(dist);

    raycaster.set(cameraPos, _occDir);
    raycaster.near = 0.25;
    raycaster.far = dist - 0.3 * Math.min(scale, 1.5);

    if (solidBlockers.length && (!byScene || !byTerrain)) {
      hits.length = 0;
      raycaster.intersectObjects(solidBlockers, false, hits);
      // Floor/shin-height hits never obscure the character.
      for (const hit of hits) {
        if (hit.point.y <= minHitY) continue;
        if (hit.object.userData?.isWorldRelief) byTerrain = true;
        else byScene = true;
        if (byScene && byTerrain) break;
      }
    }
    if (!byScene && billboardBlockers.length) {
      for (const bb of billboardBlockers) {
        if (rayHitsBillboardMesh(raycaster.ray, raycaster.near, raycaster.far, bb, minHitY)) {
          byScene = true;
          break;
        }
      }
    }
    if (!byScene && instancedBoxBlockers.length) {
      for (const inst of instancedBoxBlockers) {
        if (rayHitsInstancedBoxMesh(raycaster.ray, raycaster.near, raycaster.far, inst, minHitY)) {
          byScene = true;
          break;
        }
      }
    }
    if (byScene && byTerrain) break;
  }
  return { occluded: byScene || byTerrain, byScene, byTerrain };
}

/**
 * Returns true only when visible opaque scene geometry actually lies on the
 * camera-to-actor sightline between cameraPos and the actor's body capsule.
 * Walls behind or beside the actor do NOT count as occlusion.
 */
export function checkActorOccludedFromCamera(
  cameraPos: THREE.Vector3,
  actorPos: THREE.Vector3,
  occluderRoots: THREE.Object3D | THREE.Object3D[] | null | undefined,
  raycaster: THREE.Raycaster = _occRaycaster,
  actorScale = 1
): boolean {
  return checkActorOcclusion(cameraPos, actorPos, occluderRoots, { raycaster, actorScale }).occluded;
}

export interface StylizedWuxiaOpts {
  mode?: StylizedShadingMode;
  wrap?: number;
  brightness?: number;
  windSway?: boolean;
  windBaseY?: number;
  wind?: WindSwayConfig;
  windHeightScale?: number;
  cylindricalBillboard?: boolean;
  normalLift?: number;
  surface?: 'terrain' | 'canopy' | 'architecture' | 'character';
  worldScale?: boolean;
  lightThreshold?: number;
  lightSmoothness?: number;
  shadowIntensity?: number;
  shadowColor?: string;
  highlightColor?: string;
  steps?: number;
  toonEffect?: number;
  rimStrength?: number;
  dissolve?: boolean;
  dissolveWorkDistance?: number;
  dissolveRatio?: number;
  onUniforms?: (refs: NativeShaderUniformRef) => void;
}

/**
 * Clear a tight dithered window strictly IN FRONT of the active actor only when
 * scene geometry actually occludes the actor's body capsule from the camera.
 * Geometry behind or beside the actor is never cut. The depth pass still casts
 * full shadows.
 */
export function protectActorView(
  mat: THREE.Material,
  target: THREE.Vector3,
  cutoutWeight: { value: number } = { value: 1 },
  actorScale: { value: number } = { value: 1 }
): void {
  const baseCompile = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + ':view3';
  mat.onBeforeCompile = (shader, renderer) => {
    baseCompile.call(mat, shader, renderer);
    shader.uniforms.uActorTarget = { value: target };
    shader.uniforms.uActorCutoutWeight = cutoutWeight;
    shader.uniforms.uActorScale = actorScale;
    shader.vertexShader =
      'varying vec3 vActorRelCam;\n' +
      shader.vertexShader.replace(
        '#include <logdepthbuf_vertex>',
        /* glsl */ `
        #include <logdepthbuf_vertex>
        vActorRelCam = mvPosition.xyz * mat3(viewMatrix);
      `
      );
    shader.fragmentShader =
      'uniform vec3 uActorTarget; uniform float uActorCutoutWeight; uniform float uActorScale; varying vec3 vActorRelCam;\n' +
      shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        /* glsl */ `
      #include <clipping_planes_fragment>
      if (uActorTarget.y > -500.0 && uActorCutoutWeight > 0.001) {
        float fragDist = length(vActorRelCam);
        if (fragDist > 0.35) {
          float actorS = max(0.25, uActorScale);
          vec3 rayDir = vActorRelCam / fragDist;
          vec3 segA = uActorTarget + vec3(0.0, 0.14 * actorS, 0.0) - cameraPosition;
          float segH = 1.60 * actorS;
          float denom = max(0.0001, 1.0 - rayDir.y * rayDir.y);
          float uSeg = clamp((dot(rayDir, segA) * rayDir.y - segA.y) / (segH * denom), 0.0, 1.0);
          vec3 bodyPt = segA + vec3(0.0, uSeg * segH, 0.0);
          float bodyDist = dot(bodyPt, rayDir);
          float depthMargin = 0.18 * actorS;
          if (bodyDist > 0.5 && fragDist < bodyDist - depthMargin) {
            float bodyHeight = vActorRelCam.y + cameraPosition.y - uActorTarget.y;
            float minH = 0.18 * actorS;
            if (bodyHeight > minH) {
              float perpDist = length(bodyPt - rayDir * bodyDist);
              float high = smoothstep(0.9 * actorS, 2.8 * actorS, bodyHeight);
              float innerR = mix(0.28, 0.40, high) * actorS;
              float outerR = mix(0.68, 0.90, high) * actorS;
              if (perpDist < outerR) {
                float keep = smoothstep(innerR, outerR, perpDist);
                float depthFade = 1.0 - smoothstep(bodyDist - 0.60 * actorS, bodyDist - depthMargin, fragDist);
                float heightFade = smoothstep(minH, 0.45 * actorS, bodyHeight);
                keep = mix(1.0, keep, depthFade * heightFade * uActorCutoutWeight);
                float threshold = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
                if (keep <= threshold) discard;
              }
            }
          }
        }
      }
    `
      );
  };
}

const bladePattern = /^(?:grass|flower|bush|reed)/i;

function applyWindVertex(source: string): string {
  return source
    .replace(
      '#include <common>',
      /* glsl */ `
#include <common>
uniform float uTime;
uniform float uWindStrength;
uniform float uWindBaseY;
uniform float uWindMode;
uniform float uWindAmp;
uniform float uWindFreq;
uniform float uWindLeafFlutter;
uniform float uWindHeightScale;
`
    )
    .replace(
      '#include <project_vertex>',
      /* glsl */ `
#ifdef USE_INSTANCING
  mat4 jyxWindModel = modelMatrix * instanceMatrix;
#else
  mat4 jyxWindModel = modelMatrix;
#endif
vec4 jyxWindW = jyxWindModel * vec4( transformed, 1.0 );
vec3 jyxWindOrigin = ( jyxWindModel * vec4( 0.0, uWindBaseY, 0.0, 1.0 ) ).xyz;
float jyxWindH = max( 0.0, jyxWindW.y - jyxWindOrigin.y );
if ( uWindMode < 0.5 ) {
  float jyxBend = jyxWindH * smoothstep( 0.0, 0.35, jyxWindH );
  float jyxPhase = uTime * 1.7 + jyxWindW.x * 0.42 + jyxWindW.z * 0.37;
  float jyxAmp = clamp( jyxBend * 0.05, 0.0, 0.08 ) * uWindStrength;
  float jyxGust = sin( jyxPhase ) + 0.3 * sin( jyxPhase * 1.85 + 1.1 );
  jyxWindW.x += jyxGust * jyxAmp;
  jyxWindW.z += ( jyxGust * 0.55 + sin( jyxPhase * 0.7 + 0.8 ) * 0.25 ) * jyxAmp;
} else {
  float jyxNormH = clamp( jyxWindH / max( 0.5, uWindHeightScale ), 0.0, 1.5 );
  float jyxTreePhase = uTime * ( 1.15 * uWindFreq ) + jyxWindOrigin.x * 0.27 + jyxWindOrigin.z * 0.23;
  float jyxTreeBend = jyxNormH * jyxNormH;
  float jyxTreeGust = sin( jyxTreePhase ) + 0.35 * sin( jyxTreePhase * 1.73 + 0.9 );
  float jyxTreeDisp = jyxTreeBend * uWindAmp * uWindStrength;
  jyxWindW.x += jyxTreeGust * jyxTreeDisp;
  jyxWindW.z += ( jyxTreeGust * 0.6 + sin( jyxTreePhase * 0.72 + 0.85 ) * 0.25 ) * jyxTreeDisp;
  if ( uWindMode > 1.5 ) {
    float jyxLeafPhase = uTime * ( 3.6 * uWindFreq ) + jyxWindW.x * 2.1 + jyxWindW.y * 1.7 + jyxWindW.z * 1.9;
    float jyxLeafAmp = smoothstep( 0.15, 0.7, jyxNormH ) * uWindLeafFlutter * uWindAmp * 0.45 * uWindStrength;
    jyxWindW.x += sin( jyxLeafPhase ) * jyxLeafAmp;
    jyxWindW.y += cos( jyxLeafPhase * 1.31 + 0.7 ) * jyxLeafAmp * 0.45;
    jyxWindW.z += sin( jyxLeafPhase * 0.87 + 1.3 ) * jyxLeafAmp;
  }
}
vec4 mvPosition = viewMatrix * jyxWindW;
gl_Position = projectionMatrix * mvPosition;
`
    );
}

function resolveWindUniformValues(
  wind: WindSwayConfig | undefined,
  fallbackBaseY: number,
  fallbackHeightScale: number
): {
  mode: number;
  amp: number;
  freq: number;
  leafFlutter: number;
  baseY: number;
  heightScale: number;
} {
  if (!wind || !wind.enabled) {
    return { mode: 0, amp: 0.08, freq: 1.0, leafFlutter: 0.35, baseY: fallbackBaseY, heightScale: fallbackHeightScale };
  }
  const mode = wind.mode === 'tree_leaf' ? 2 : wind.mode === 'tree_trunk' ? 1 : 0;
  return {
    mode,
    amp: THREE.MathUtils.clamp(wind.amplitude ?? (mode === 0 ? 0.08 : 0.18), 0, 2),
    freq: THREE.MathUtils.clamp(wind.frequency ?? 1.0, 0.1, 6),
    leafFlutter: THREE.MathUtils.clamp(wind.leafFlutter ?? 0.35, 0, 2),
    baseY: wind.baseY ?? fallbackBaseY,
    heightScale: Math.max(0.2, wind.heightScale ?? fallbackHeightScale),
  };
}

const MKTOON_DIR_LOOP_TARGET = `#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif`;

const MKTOON_DIR_LOOP_REPLACEMENT = `#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	int jyxDirIdx = 0;
	float jyxAtten = 1.0;
	float jyxHalfNdotL = 0.0;
	float jyxThresh = 0.65;
	float jyxSmooth = 0.01;
	float jyxToon = 1.0;
	vec3 jyxLit = vec3( 1.0 );
	float jyxMask = 1.0;
	vec3 jyxShad = vec3( 0.0 );
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		jyxAtten = 1.0;
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		jyxAtten = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		jyxHalfNdotL = max( 0.0, dot( geometryNormal, directLight.direction ) * 0.5 + 0.5 );
		jyxThresh = uLightThreshold * 0.5 + 0.5;
		jyxSmooth = max( 0.008, uLightSmoothness * 0.25 );
		jyxToon = smoothstep( jyxThresh - jyxSmooth, jyxThresh + jyxSmooth, jyxHalfNdotL );
		jyxLit = uHighlightColor * directLight.color;
		if ( jyxDirIdx == 0 ) {
			jyxMask = jyxToon * jyxAtten;
			jyxShad = mix( jyxLit, uShadowColor, uShadowIntensity );
			reflectedLight.directDiffuse += material.diffuseColor * mix( jyxShad, jyxLit, jyxMask );
		} else {
			reflectedLight.directDiffuse += material.diffuseColor * ( jyxLit * ( mix( 0.28, 1.0, jyxToon ) * jyxAtten ) );
		}
		jyxDirIdx ++;
	}
	#pragma unroll_loop_end
#endif`;

/**
 * Patches MeshLambertMaterial to match Unity JYX2 shaders 1:1:
 * - 'mktoon': Faithful MKToonSurface + MKToonLight (Half-Lambert threshold ramp + cool-indigo _ShadowColor)
 * - 'cartoon': Faithful SkillEffect/Character & Bigmap_Items (stepped cartoon diffuse + subtle silhouette rim)
 * - 'lambert': Faithful Unity Built-in Lambert (direct irradiance without 1/PI darkening) + optional wind sway
 */
export function patchStylizedWuxiaLambert(
  mat: THREE.MeshLambertMaterial,
  opts: StylizedWuxiaOpts = {}
): void {
  const mode: StylizedShadingMode = opts.mode ?? 'lambert';
  const wrap = opts.wrap ?? 0.08;
  const brightness = opts.brightness ?? (mode === 'mktoon' ? 0.75 : 0.94);
  const windSway = Boolean(opts.windSway);
  const cylindricalBillboard = Boolean(opts.cylindricalBillboard);
  const surface = opts.surface ?? (cylindricalBillboard ? 'canopy' : undefined);
  const normalLift = THREE.MathUtils.clamp(opts.normalLift ?? 0, 0, 0.98);
  const lightThreshold = opts.lightThreshold ?? 0.3;
  const lightSmoothness = opts.lightSmoothness ?? 0.029;
  const shadowIntensity = opts.shadowIntensity ?? 0.8;
  const shadowColor = new THREE.Color(opts.shadowColor || '#00124D');
  const highlightColor = new THREE.Color(opts.highlightColor || '#FFFFFF');
  const steps = Math.max(1, opts.steps ?? 3);
  const toonEffect = THREE.MathUtils.clamp(opts.toonEffect ?? 0.5, 0, 1);
  const rimStrength = opts.rimStrength ?? 0;
  const dissolve = Boolean(opts.dissolve);
  const dissolveWorkDist = Math.max(0.5, opts.dissolveWorkDistance ?? 2.2);
  const dissolveRatio = THREE.MathUtils.clamp(opts.dissolveRatio ?? 0.65, 0, 0.95);
  const isTerrain = surface === 'terrain';
  let weatherGroundHasMap = false;
  const wgUniforms: WeatherGroundUniforms | null = isTerrain
    ? {
        uWeatherGroundCover: { value: 0 },
        uWeatherGroundTint: { value: new THREE.Color('#ffffff') },
        uWeatherGroundTileScale: { value: 0.18 },
        uWeatherGroundMap: { value: null },
        uWeatherGroundShelter: { value: new THREE.Vector4(0, 0, -1, -1) },
        setMap(tex: THREE.Texture | null) {
          this.uWeatherGroundMap.value = tex;
          const next = Boolean(tex);
          if (next !== weatherGroundHasMap) {
            weatherGroundHasMap = next;
            mat.needsUpdate = true;
          }
        },
      }
    : null;
  if (wgUniforms) {
    mat.userData.__jyx3WeatherGround = wgUniforms;
  }

  mat.customProgramCacheKey = () =>
    `jyx3:v7:${surface}:${opts.worldScale ? 1 : 0}:${mode}:${cylindricalBillboard ? 'billboard' : 'mesh'}:${windSway ? 'wind' : 'still'}:${normalLift > 0.01 ? 'foliage' : 'solid'}:${dissolve ? 'dissolve' : 'opaque'}${isTerrain ? (weatherGroundHasMap ? ':wgm1' : ':wgm0') : ''}`;

  const windValues = resolveWindUniformValues(
    opts.wind,
    opts.windBaseY ?? 0.0,
    Math.max(0.5, opts.windHeightScale ?? 4.0)
  );
  const sharedTime = { value: 0 };
  const sharedWindStrength = { value: 1.0 };
  if (windSway || cylindricalBillboard) {
    mat.userData._jyx3WindUniforms = { uTime: sharedTime, uWindStrength: sharedWindStrength };
    mat.userData._jyx3WindParams = windValues;
  }
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedTime;
    shader.uniforms.uWindStrength = sharedWindStrength;
    shader.uniforms.uWindBaseY = { value: windValues.baseY };
    shader.uniforms.uWindMode = { value: windValues.mode };
    shader.uniforms.uWindAmp = { value: windValues.amp };
    shader.uniforms.uWindFreq = { value: windValues.freq };
    shader.uniforms.uWindLeafFlutter = { value: windValues.leafFlutter };
    shader.uniforms.uWindHeightScale = { value: windValues.heightScale };
    shader.uniforms.uWrap = { value: wrap };
    shader.uniforms.uBrightness = { value: brightness };
    shader.uniforms.uNormalLift = { value: normalLift };
    shader.uniforms.uHitFlash = { value: 0.0 };
    shader.uniforms.uHitFlashColor = { value: new THREE.Color('#fff0c0') };
    shader.uniforms.uHighlight = { value: 0.0 };
    shader.uniforms.uLightThreshold = { value: lightThreshold };
    shader.uniforms.uLightSmoothness = { value: lightSmoothness };
    shader.uniforms.uShadowIntensity = { value: shadowIntensity };
    shader.uniforms.uShadowColor = { value: shadowColor };
    shader.uniforms.uHighlightColor = { value: highlightColor };
    shader.uniforms.uSteps = { value: steps };
    shader.uniforms.uToonEffect = { value: toonEffect };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uPlayerPos = { value: new THREE.Vector3(0, -999, 0) };
    shader.uniforms.uDissolveWeight = { value: 1.0 };
    shader.uniforms.uDissolveWorkDist = { value: dissolveWorkDist };
    shader.uniforms.uDissolveRatio = { value: dissolveRatio };
    mat.userData._uHighlight = shader.uniforms.uHighlight;

    opts.onUniforms?.({
      ...(windSway || cylindricalBillboard
        ? {
            uTime: shader.uniforms.uTime,
            uWindStrength: shader.uniforms.uWindStrength,
          }
        : {}),
      uHitFlash: shader.uniforms.uHitFlash,
      uHitFlashColor: shader.uniforms.uHitFlashColor,
      uHighlight: shader.uniforms.uHighlight,
      ...(dissolve
        ? {
            uPlayerPos: shader.uniforms.uPlayerPos,
            uDissolveWeight: shader.uniforms.uDissolveWeight,
          }
        : {}),
    });

    if (cylindricalBillboard) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
#include <common>
uniform float uTime;
uniform float uWindStrength;
`
        )
        .replace(
          '#include <normal_vertex>',
          /* glsl */ `
#ifndef FLAT_SHADED
  vNormal = normalize( vec3( 0.0, 0.55, 0.835 ) );
#endif
`
        )
        .replace(
          '#include <project_vertex>',
          /* glsl */ `
#ifdef USE_INSTANCING
  mat4 jyxBillModel = modelMatrix * instanceMatrix;
#else
  mat4 jyxBillModel = modelMatrix;
#endif
vec3 jyxBillOrigin = ( jyxBillModel * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
float jyxBillSx = length( jyxBillModel[0].xyz );
float jyxBillSy = length( jyxBillModel[1].xyz );
float jyxBillSz = length( jyxBillModel[2].xyz );
vec3 jyxCamRight = vec3( viewMatrix[0][0], 0.0, viewMatrix[2][0] );
float jyxRightLen = length( jyxCamRight );
jyxCamRight = jyxRightLen > 0.0001 ? jyxCamRight / jyxRightLen : vec3( 1.0, 0.0, 0.0 );
vec3 jyxCamUp = vec3( 0.0, 1.0, 0.0 );
vec3 jyxCamFwd = normalize( cross( jyxCamRight, jyxCamUp ) );
float jyxBillPhase = uTime * 1.45 + jyxBillOrigin.x * 0.35 + jyxBillOrigin.z * 0.31;
float jyxBillSway = sin( jyxBillPhase ) * clamp( max( 0.0, transformed.y ) * 0.045, 0.0, 0.14 ) * uWindStrength;
vec3 jyxBillWorld = jyxBillOrigin
  + jyxCamRight * ( ( transformed.x + jyxBillSway ) * jyxBillSx )
  + jyxCamUp * ( transformed.y * jyxBillSy )
  + jyxCamFwd * ( transformed.z * jyxBillSz );
vec4 mvPosition = viewMatrix * vec4( jyxBillWorld, 1.0 );
gl_Position = projectionMatrix * mvPosition;
`
        );
    } else if (windSway) {
      shader.vertexShader = applyWindVertex(shader.vertexShader);
    }

    if (dissolve) {
      // Compute world position after cylindricalBillboard / windSway / instancing so
      // dissolve never misses vJyxDissolveWorldPos when combined with wind or billboard.
      shader.vertexShader =
        'varying vec3 vJyxDissolveWorldPos;\n' +
        shader.vertexShader.replace(
          '#include <logdepthbuf_vertex>',
          /* glsl */ `
#include <logdepthbuf_vertex>
vJyxDissolveWorldPos = mvPosition.xyz * mat3(viewMatrix) + cameraPosition;
`
        );
    }

    if (surface && surface !== 'character') {
      shader.uniforms.uBrush = { value: getBrushTile() };
      if (wgUniforms) {
        shader.uniforms.uGroundDetail = { value: getGroundDetail() };
        shader.uniforms.uWeatherGroundCover = wgUniforms.uWeatherGroundCover;
        shader.uniforms.uWeatherGroundTint = wgUniforms.uWeatherGroundTint;
        shader.uniforms.uWeatherGroundTileScale = wgUniforms.uWeatherGroundTileScale;
        shader.uniforms.uWeatherGroundShelter = wgUniforms.uWeatherGroundShelter;
        if (weatherGroundHasMap) {
          shader.uniforms.uWeatherGroundMap = wgUniforms.uWeatherGroundMap;
        }
        // The native splat pass and any editable overlay can supply grass weights.
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>', 'float jyxGrassCover = -1.;\n#include <map_fragment>'
        );
      }
      const canopy = surface === 'canopy';
      const varying = `varying vec3 vJyxPaintPos; ${canopy ? 'varying float vJyxHeight;' : ''} ${isTerrain ? 'varying float vJyxWorldNormalY;' : ''}`;
      shader.vertexShader = `${varying}\n` + shader.vertexShader.replace(
        '#include <logdepthbuf_vertex>',
        /* glsl */ `
#include <logdepthbuf_vertex>
vJyxPaintPos = mvPosition.xyz * mat3(viewMatrix) + cameraPosition;
${isTerrain ? `
  #ifdef USE_INSTANCING
    vJyxWorldNormalY = normalize((modelMatrix * instanceMatrix * vec4(objectNormal, 0.0)).xyz).y;
  #else
    vJyxWorldNormalY = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz).y;
  #endif
` : ''}
${canopy ? `
  #ifdef USE_INSTANCING
    float rootY = (modelMatrix * instanceMatrix)[3].y;
  #else
    float rootY = modelMatrix[3].y;
  #endif
  vJyxHeight = clamp((vJyxPaintPos.y - rootY) * ${opts.worldScale ? '0.21' : '0.145'} - 0.57, -0.48, 0.46);
` : ''}
`
      );
      const weatherBlend = isTerrain
        ? /* glsl */ `
  if (uWeatherGroundCover > 0.001) {
    vec2 wgOutside = abs(vJyxPaintPos.xz - uWeatherGroundShelter.xy) - uWeatherGroundShelter.zw;
    float wgOut = smoothstep(-0.35, 0.75, max(wgOutside.x, wgOutside.y));
    float wgSlope = smoothstep(0.42, 0.86, vJyxWorldNormalY);
    float wgNoise = texture2D(uBrush, vJyxPaintPos.xz * 0.09).r;
    float wgMask = clamp(uWeatherGroundCover * wgOut * wgSlope * mix(0.86, 1.12, wgNoise), 0.0, 1.0);
    vec3 wgCol = uWeatherGroundTint${weatherGroundHasMap ? ' * texture2D(uWeatherGroundMap, vJyxPaintPos.xz * uWeatherGroundTileScale).rgb' : ''};
    diffuseColor.rgb = mix(diffuseColor.rgb, wgCol, wgMask);
    if (jyxGrassCover >= 0.0) jyxGrassCover *= (1.0 - wgMask);
  }
`
        : '';
      const pigment = canopy ? paintedLeaves : isTerrain
        ? weatherBlend + `diffuseColor.rgb = paintGround(diffuseColor.rgb, vJyxPaintPos.xz * ${opts.worldScale ? '0.50' : '1.0'}, jyxGrassCover);`
        : /* glsl */ `
  #ifdef JYX_SCENE_PALETTE
    const vec3 jyxArchTint = vec3(1.0);
  #else
    vec3 jyxArchTint = max(diffuse, vec3(0.0));
  #endif
  vec3 stone = diffuseColor.rgb / max(jyxArchTint, vec3(0.001));
  // Cool coloured tiles and lift dark carved wood without bleaching the plaster.
  vec2 grain = texture2D(uBrush, (vJyxPaintPos.xz + vJyxPaintPos.y * vec2(0.74, -0.5)) * 0.24).rg;
  float moss = smoothstep(0.012, 0.062, stone.g - max(stone.r, stone.b));
  stone = mix(stone, vec3(0.45, 0.86, 0.96) * stone.g, moss);
  diffuseColor.rgb = (stone * 1.12 + 0.105 * sqrt(max(stone, vec3(0.))))
      * (0.89 + grain.r * 0.14 + grain.g * 0.08) * jyxArchTint;
`;
      const wgDecls = isTerrain
        ? `uniform float uWeatherGroundCover; uniform vec3 uWeatherGroundTint; uniform float uWeatherGroundTileScale; uniform vec4 uWeatherGroundShelter; ${weatherGroundHasMap ? 'uniform sampler2D uWeatherGroundMap;' : ''}\n`
        : '';
      shader.fragmentShader = `${varying}\nuniform sampler2D uBrush;\n${wgDecls}${isTerrain ? paintedGround : ''}\n`
        + shader.fragmentShader.replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n' + pigment);
    }

    let lambertPars = THREE.ShaderChunk.lights_lambert_pars_fragment
      .replace(
        'void RE_Direct_Lambert(',
        /* glsl */ `
uniform float uWrap;
uniform float uBrightness;
uniform float uNormalLift;
uniform float uHitFlash;
uniform vec3 uHitFlashColor;
uniform float uHighlight;
uniform float uLightThreshold;
uniform float uLightSmoothness;
uniform float uShadowIntensity;
uniform vec3 uShadowColor;
uniform vec3 uHighlightColor;
uniform float uSteps;
uniform float uToonEffect;
uniform float uRimStrength;
void RE_Direct_Lambert(`
      )
      .replace(
        'reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
        'reflectedLight.indirectDiffuse += irradiance * material.diffuseColor;'
      );

    if (mode === 'cartoon') {
      lambertPars = lambertPars.replace(
        `	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );`,
        /* glsl */ `	float jyxRawNL = max( 0.0, dot( geometryNormal, directLight.direction ) );
	float jyxDif = ( jyxRawNL + 1.0 ) * 0.5;
	jyxDif = smoothstep( 0.0, 1.0, jyxDif );
	float jyxToonStep = floor( jyxDif * uSteps ) / max( 1.0, uSteps );
	jyxDif = mix( jyxDif, jyxToonStep, uToonEffect );
	reflectedLight.directDiffuse += ( jyxDif * directLight.color ) * material.diffuseColor;`
      );
    } else if (mode === 'mktoon') {
      lambertPars = lambertPars.replace(
        `	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );`,
        `	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	reflectedLight.directDiffuse += ( dotNL * directLight.color ) * material.diffuseColor;`
      );
    } else {
      lambertPars = lambertPars.replace(
        `	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );`,
        `	float jyxRawNL = dot( geometryNormal, directLight.direction );
	float dotNL = mix( saturate( jyxRawNL ), saturate( ( jyxRawNL + uWrap ) / ( 1.0 + uWrap ) ), 0.35 );
	reflectedLight.directDiffuse += ( dotNL * directLight.color ) * material.diffuseColor;`
      );
    }

    let frag = shader.fragmentShader.replace(
      '#include <lights_lambert_pars_fragment>',
      lambertPars
    );

    if (dissolve) {
      frag = frag
        .replace(
          '#include <common>',
          /* glsl */ `
#include <common>
varying vec3 vJyxDissolveWorldPos;
uniform vec3 uPlayerPos;
uniform float uDissolveWeight;
uniform float uDissolveWorkDist;
uniform float uDissolveRatio;
float jyxBayer4x4( vec2 p ) {
  int x = int( mod( p.x, 4.0 ) );
  int y = int( mod( p.y, 4.0 ) );
  int idx = x + y * 4;
  if ( idx == 0 ) return 0.0625;
  if ( idx == 1 ) return 0.5625;
  if ( idx == 2 ) return 0.1875;
  if ( idx == 3 ) return 0.6875;
  if ( idx == 4 ) return 0.8125;
  if ( idx == 5 ) return 0.3125;
  if ( idx == 6 ) return 0.9375;
  if ( idx == 7 ) return 0.4375;
  if ( idx == 8 ) return 0.2500;
  if ( idx == 9 ) return 0.7500;
  if ( idx == 10 ) return 0.1250;
  if ( idx == 11 ) return 0.6250;
  if ( idx == 12 ) return 1.0000;
  if ( idx == 13 ) return 0.5000;
  if ( idx == 14 ) return 0.8750;
  return 0.3750;
}
`
        )
        .replace(
          '#include <clipping_planes_fragment>',
          /* glsl */ `
#include <clipping_planes_fragment>
if ( uPlayerPos.y > -500.0 && uDissolveWeight > 0.001 ) {
  vec3 jyxToFrag = vJyxDissolveWorldPos - cameraPosition;
  float jyxFragDist = length( jyxToFrag );
  if ( jyxFragDist > 0.35 ) {
    vec3 jyxRayDir = jyxToFrag / jyxFragDist;
    vec3 jyxSegA = uPlayerPos + vec3( 0.0, 0.18, 0.0 ) - cameraPosition;
    float jyxSegH = 1.54;
    float jyxDenom = max( 0.0001, 1.0 - jyxRayDir.y * jyxRayDir.y );
    float jyxU = clamp( ( dot( jyxRayDir, jyxSegA ) * jyxRayDir.y - jyxSegA.y ) / ( jyxSegH * jyxDenom ), 0.0, 1.0 );
    vec3 jyxBodyPt = jyxSegA + vec3( 0.0, jyxU * jyxSegH, 0.0 );
    float jyxBodyDist = dot( jyxBodyPt, jyxRayDir );
    if ( jyxBodyDist > 0.5 && jyxFragDist < jyxBodyDist - 0.25 ) {
      float jyxPerp = length( jyxBodyPt - jyxRayDir * jyxBodyDist );
      if ( jyxPerp < uDissolveWorkDist ) {
        float jyxKeep = smoothstep( 0.0, uDissolveWorkDist, jyxPerp );
        jyxKeep = mix( 1.0 - uDissolveRatio * uDissolveWeight, 1.0, jyxKeep );
        if ( jyxKeep < jyxBayer4x4( gl_FragCoord.xy ) ) discard;
      }
    }
  }
}
`
        );
    }

    if (mode === 'mktoon') {
      const lightsBegin = THREE.ShaderChunk.lights_fragment_begin.replace(
        MKTOON_DIR_LOOP_TARGET,
        MKTOON_DIR_LOOP_REPLACEMENT
      );
      frag = frag.replace('#include <lights_fragment_begin>', lightsBegin);
    } else if (normalLift > 0.01) {
      // Lift crossed billboard / grass / leaf normals toward World-Up in view space so back-facing crossed planes never turn pitch black
      frag = frag.replace(
        '#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace(
          'vec3 geometryNormal = normal;',
          'vec3 jyxWorldUpView = normalize( vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] ) );\nvec3 geometryNormal = normalize( mix( normal, jyxWorldUpView, uNormalLift ) );'
        )
      );
    }

    frag = frag.replace(
      'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
      /* glsl */ `
vec3 outgoingLight = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * uBrightness + totalEmissiveRadiance;
if ( uRimStrength > 0.001 ) {
  float jyxRim = pow( clamp( 1.0 - max( 0.0, dot( geometryNormal, geometryViewDir ) ), 0.0, 1.0 ), 3.2 );
  outgoingLight += diffuseColor.rgb * jyxRim * uRimStrength;
}
outgoingLight = mix( outgoingLight, vec3( 0.85, 0.22, 0.16 ) + outgoingLight * 0.35, uHighlight * 0.65 );
outgoingLight = mix( outgoingLight, uHitFlashColor * 1.25, uHitFlash );
`
    );

    // Center alpha-to-coverage on the original cutout threshold. Offsetting
    // the whole transition above it erases narrow grass at a distance.
    if (mat.alphaToCoverage) {
      frag = frag.replace('#include <alphatest_fragment>', /* glsl */ `
        float fw = max(0.002, min(fwidth(diffuseColor.a), 0.55)) * 0.48;
        diffuseColor.a = smoothstep(alphaTest - fw, alphaTest + fw, diffuseColor.a);
        if (diffuseColor.a <= 0.) discard;
      `);
    }
    shader.fragmentShader = frag;
  };
}

export const patchStylizedWuxiaPBR = patchStylizedWuxiaLambert;

function getLightbeamDetailTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  return loadCachedTexture('/assets/jyx2-vfx/Lightbeam_Cloud_Alpha.png', { repeat: true });
}

/**
 * 1:1 port of JYX2 Lightbeam_Detail.shader (LB_WuMingGu / ExitLight / LB_MaoCao).
 * Uses view-space tangent-projection falloff R*G channels + animated Lightbeam_Cloud_Alpha detail.
 */
function createLightbeamMaterial(
  srcMat: THREE.MeshStandardMaterial,
  onUniforms?: (refs: NativeShaderUniformRef) => void,
  opts?: { topFaceOnly?: boolean }
): THREE.ShaderMaterial {
  const ud = srcMat.userData || {};
  const map = srcMat.map ?? null;
  if (map) {
    map.colorSpace = THREE.NoColorSpace;
    map.wrapS = THREE.ClampToEdgeWrapping;
    map.wrapT = THREE.ClampToEdgeWrapping;
    map.needsUpdate = true;
  }
  const detailMap = getLightbeamDetailTexture();
  const tint = srcMat.color ? srcMat.color.clone() : new THREE.Color(0.958, 0.89, 0.487);
  const alpha = srcMat.opacity > 0.02 ? srcMat.opacity : 0.7569;
  const width = Math.max(0.1, Number(ud.lbWidth ?? 7.46));
  const tweak = Number(ud.lbTweak ?? 7.85);
  const detailContrast = THREE.MathUtils.clamp(Number(ud.lbDetailContrast ?? 1.0), 0, 1);
  const detailScale = new THREE.Vector2(
    Number(ud.lbDetailScaleX ?? 3.0),
    Number(ud.lbDetailScaleY ?? 0.0)
  );
  const detailAnim = new THREE.Vector2(
    Number(ud.lbDetailAnimX ?? 0.0),
    Number(ud.lbDetailAnimY ?? 1.5)
  );
  const uTime = { value: 0 };
  onUniforms?.({ uTime });

  return new THREE.ShaderMaterial({
    name: srcMat.name,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uMap: { value: map },
      uHasMap: { value: map ? 1.0 : 0.0 },
      uDetailMap: { value: detailMap },
      uHasDetail: { value: detailMap ? 1.0 : 0.0 },
      uColor: { value: tint },
      uAlpha: { value: alpha },
      uWidth: { value: width },
      uTweak: { value: tweak },
      uDetailContrast: { value: detailContrast },
      uDetailScale: { value: detailScale },
      uDetailAnim: { value: detailAnim },
      uTopFaceOnly: { value: opts?.topFaceOnly ? 1.0 : 0.0 },
      uTime,
    },
    vertexShader: /* glsl */ `
      uniform float uWidth;
      uniform float uTweak;
      uniform float uTopFaceOnly;
      varying vec2 vGateUv;
      uniform vec2 uDetailScale;
      uniform vec2 uDetailAnim;
      uniform float uTime;
      varying vec2 vFalloffUV1;
      varying vec2 vFalloffUV2;
      varying vec2 vDetailUv;
      varying float vEyeDepth;
      varying float vWorldNormalY;
      void main() {
        vec3 jyxN = normalize( normal );
        vGateUv = uv;
        vWorldNormalY = normalize( mat3( modelMatrix ) * jyxN ).y;
        vec3 jyxRefUp = abs( jyxN.y ) < 0.99 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
        vec3 jyxT = normalize( cross( jyxRefUp, jyxN ) );
        vec3 jyxB = cross( jyxN, jyxT );
        vec3 jyxDeltaW = cameraPosition - ( modelMatrix * vec4( position, 1.0 ) ).xyz;
        vec3 jyxObjView = vec3(
          dot( jyxDeltaW, modelMatrix[0].xyz ) / max( 1e-6, dot( modelMatrix[0].xyz, modelMatrix[0].xyz ) ),
          dot( jyxDeltaW, modelMatrix[1].xyz ) / max( 1e-6, dot( modelMatrix[1].xyz, modelMatrix[1].xyz ) ),
          dot( jyxDeltaW, modelMatrix[2].xyz ) / max( 1e-6, dot( modelMatrix[2].xyz, modelMatrix[2].xyz ) )
        );
        vec3 jyxObjViewDir = normalize( jyxObjView );
        vec3 jyxRef = vec3( dot( jyxT, jyxObjViewDir ), dot( jyxB, jyxObjViewDir ), dot( jyxN, jyxObjViewDir ) );
        float jyxZ = sqrt( max( 0.0001, ( jyxRef.z + uTweak ) * uWidth ) );
        float jyxFx = ( jyxRef.x / jyxZ ) + 0.5;
        float jyxFy = ( jyxRef.y / jyxZ ) + 0.5;
        vFalloffUV1 = vec2( jyxFx, uv.y );
        vFalloffUV2 = vec2( jyxFx, jyxFy );
        vDetailUv = vec2( uv.x * uDetailScale.x, uv.y * uDetailScale.y ) + uDetailAnim * ( uTime * 0.05 );
        vec4 mvPos = modelViewMatrix * vec4( position, 1.0 );
        if (uTopFaceOnly > 0.5) {
          vec4 gate = modelMatrix * vec4(position, 1.0);
          gate.y = mix(modelMatrix[3].y, gate.y, 0.16);
          mvPos = viewMatrix * gate;
        }
        vEyeDepth = max( 0.0, -mvPos.z );
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform sampler2D uDetailMap;
      uniform float uHasDetail;
      uniform vec3 uColor;
      uniform float uAlpha;
      uniform float uDetailContrast;
      uniform float uTopFaceOnly;
      uniform float uTime;
      varying vec2 vGateUv;
      varying vec2 vFalloffUV1;
      varying vec2 vFalloffUV2;
      varying vec2 vDetailUv;
      varying float vEyeDepth;
      varying float vWorldNormalY;
      void main() {
        if ( uTopFaceOnly > 0.5 ) {
          if (vWorldNormalY < 0.45) discard;
          // Open-ended threshold with a small gold lozenge at either end. Leave
          // the centre quiet so shoes and their contact shadows remain visible.
          vec2 p = abs(vGateUv - 0.5);
          float tip = abs(p.x - 0.36) + p.y * 0.86;
          float seal = 1. - smoothstep(0.004, 0.012, abs(tip - 0.038));
          float line = (1. - smoothstep(0.002, 0.013, p.y)) * (1. - smoothstep(0.30, 0.32, p.x));
          float pulse = 0.5 + 0.5 * sin(uTime * 2.2 - p.x * 14.);
          float halo = (1. - smoothstep(0., 0.145, p.y)) * (1. - smoothstep(0.25, 0.45, p.x));
          float alpha = seal * 0.74 + (line * 0.37 + halo * (0.055 + 0.085 * pulse)) * smoothstep(0.08, 0.27, p.x);
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(mix(vec3(0.85, 0.52, 0.11), vec3(1.5, 1.12, 0.46), seal + line), alpha);
          return;
        }
        float falloff1 = uHasMap > 0.5 ? texture2D( uMap, vFalloffUV1 ).r : 1.0;
        float falloff2 = uHasMap > 0.5 ? texture2D( uMap, vFalloffUV2 ).g : 1.0;
        vec4 col = vec4( uColor, clamp( uAlpha * falloff1 * falloff2, 0.0, 1.0 ) );
        if ( uHasDetail > 0.5 ) {
          vec4 det = texture2D( uDetailMap, vDetailUv );
          det = mix( vec4( 1.0 ), det, uDetailContrast );
          col *= det;
        }
        col.a *= clamp( vEyeDepth * 0.2, 0.0, 1.0 );
        if ( col.a < 0.004 ) discard;
        gl_FragColor = col;
      }
    `,
  });
}

/**
 * 1:1 port of MKToonOutlineOnlyBase.cginc aspect-corrected NDC ink outline extrusion
 * (consistent pixel stroke width horizontally & vertically on 16:9 viewports + SkinnedMesh support).
 */
export function createOutlineMaterial(
  colorHex: string,
  ndcWidth: number
): THREE.MeshBasicMaterial {
  const col = new THREE.Color(colorHex || '#161210');
  if (col.r + col.g + col.b < 0.02) col.setRGB(0.025, 0.02, 0.018);

  const mat = new THREE.MeshBasicMaterial({
    color: col,
    side: THREE.BackSide,
    depthWrite: true,
    fog: true,
  });
  mat.userData._baseOutlineNDC = ndcWidth;
  mat.userData._targetOutlineNDC = ndcWidth;
  mat.customProgramCacheKey = () => `jyx3:outline_ndc_v2`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutlineNDC = {
      value: Number(mat.userData._targetOutlineNDC ?? ndcWidth),
    };
    mat.userData._uOutlineNDC = shader.uniforms.uOutlineNDC;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
#include <common>
uniform float uOutlineNDC;
`
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
#include <project_vertex>
#ifdef USE_SKINNING
  vec3 jyxOutViewN = normalize( normalMatrix * objectNormal + vec3( 0.0, 0.0, 0.0001 ) );
#elif defined(USE_INSTANCING)
  mat3 basis = mat3(instanceMatrix);
  vec3 n = normal / max(vec3(0.00001), vec3(dot(basis[0],basis[0]), dot(basis[1],basis[1]), dot(basis[2],basis[2])));
  vec3 jyxOutViewN = normalize(normalMatrix * basis * n + vec3(0., 0., 0.0001));
#else
  vec3 jyxOutViewN = normalize( normalMatrix * normal + vec3( 0.0, 0.0, 0.0001 ) );
#endif
vec2 jyxOutClipN = ( projectionMatrix * vec4( jyxOutViewN, 0.0 ) ).xy;
float jyxAspect = projectionMatrix[1][1] / max( 0.0001, projectionMatrix[0][0] );
vec2 jyxAspectN = vec2( jyxOutClipN.x * jyxAspect, jyxOutClipN.y );
float jyxOutLen = length( jyxAspectN );
if ( jyxOutLen > 0.0001 ) {
  vec2 jyxUnit = jyxAspectN / jyxOutLen;
  gl_Position.xy += vec2( jyxUnit.x / jyxAspect, jyxUnit.y ) * uOutlineNDC * gl_Position.w;
}
`
      );
  };
  return mat;
}

export interface GhostShadowMaterialOptions {
  name?: string;
  rimColor?: THREE.Color | string;
  rimIntensity?: number;
  alpha?: number;
  side?: THREE.Side;
}

/**
 * Pass 1 of Unity SkillEffect/GhostShadow: transparent-queue depth-only pre-pass
 * (`ColorMask 0`, `ZWrite On`) so back/internal overlapping limbs don't bleed through.
 */
export function createGhostDepthMaterial(
  side: THREE.Side = THREE.FrontSide,
  name = 'GhostDepth'
): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    name,
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    transparent: true,
    side,
  });
}

/**
 * Pass 2 of Unity SkillEffect/GhostShadow: view-space Fresnel rim glow with additive
 * `Blend SrcAlpha One`, `ZWrite Off`, supporting SkinnedMesh and MorphTargets.
 */
export function createGhostShadowMaterial(
  opts: GhostShadowMaterialOptions = {}
): THREE.ShaderMaterial {
  const rimCol =
    opts.rimColor instanceof THREE.Color
      ? opts.rimColor.clone()
      : new THREE.Color(opts.rimColor || '#D2D2F1');
  const rimIntensity = opts.rimIntensity ?? 0.1;
  const alpha = opts.alpha ?? 1.0;

  return new THREE.ShaderMaterial({
    name: opts.name || 'GhostShadow',
    transparent: true,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    side: opts.side ?? THREE.FrontSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms: {
      uRimColor: { value: rimCol },
      uRimIntensity: { value: rimIntensity },
      uAlpha: { value: alpha },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <morphtarget_pars_vertex>
      #include <skinning_pars_vertex>
      varying vec3 vGhostViewNormal;
      varying vec3 vGhostViewDir;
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
        vGhostViewNormal = normalize( transformedNormal );
        vGhostViewDir = normalize( -mvPosition.xyz );
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uRimColor;
      uniform float uRimIntensity;
      uniform float uAlpha;
      varying vec3 vGhostViewNormal;
      varying vec3 vGhostViewDir;
      void main() {
        vec3 n = normalize( vGhostViewNormal );
        if ( !gl_FrontFacing ) n = -n;
        vec3 v = normalize( vGhostViewDir );
        float val = 1.0 - clamp( dot( n, v ), 0.0, 1.0 );
        float mult = val * ( 1.0 + uRimIntensity );
        vec3 rgb = uRimColor * mult;
        float a = clamp( uAlpha * mult, 0.0, 1.0 );
        if ( a < 0.002 ) discard;
        gl_FragColor = vec4( rgb, a );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function classifyShaderFromMaterial(
  srcMat: THREE.Material,
  fallbackShader: Jyx2ShaderKind
): Jyx2ShaderKind {
  const tag = (srcMat.userData?.jyx2Shader as string | undefined)?.toLowerCase();
  if (
    tag === 'lightbeam' ||
    tag === 'mktoon' ||
    tag === 'additive' ||
    tag === 'ghost' ||
    tag === 'grass' ||
    tag === 'leaf' ||
    tag === 'foliage' ||
    tag === 'billboard' ||
    tag === 'water' ||
    tag === 'character' ||
    tag === 'bigmap_items' ||
    tag === 'bigmap' ||
    tag === 'scenesuf' ||
    tag === 'static' ||
    tag === 'terrain'
  ) {
    return tag;
  }
  if (srcMat.userData?.jyx2Water) return 'water';
  const lowerName = (srcMat.name || '').toLowerCase();
  if (lowerName.includes('terraincompositemat')) return 'terrain';
  if (lowerName.includes('bigmaptree')) return 'billboard';
  if (lowerName.includes('exitlight') || lowerName.includes('lightbeam')) return 'lightbeam';
  if (lowerName.includes('ghost') && !(srcMat as THREE.MeshStandardMaterial).map) return 'ghost';
  return fallbackShader;
}

const FOLIAGE_LEAF_MAT_RE =
  /^(?:tree|bush|flower|grass|bamboo|palm|leaf|b[1-4]_(?:meihua|songshu|bush|leaf|grass)|wmg_tree)/i;

const STATIC_GRASS_MAT_RE =
  /^(?:background|bigmap\s+b1_bush|b1_bush|denglong|hehua|heye|chuang|bed|door|window|house|bridge|langan|stair|sark|pengzi|pot|penzai|pingfeng|rock|table|chair|desk|wall|roof|floor|ground|lantern)/i;

/**
 * Unity's Custom/Leaf shader is a static double-sided alpha-cutout Lambert shader
 * (it has no vertex displacement pass) and is reused on both foliage cards and rigid
 * architecture/furniture props (Chuang_01 beds, Door_01_1 doors/windows, Sark_12_2,
 * House_21, Bridge_03, Langan_05, Stair_06, Pot_2_l, etc.). Only true foliage cards
 * should receive upward-lifted foliage lighting and skip shadow reception.
 */
export function isFoliageLeafMaterial(name: string | undefined): boolean {
  const trimmed = (name || '').trim();
  if (!trimmed) return false;
  return FOLIAGE_LEAF_MAT_RE.test(trimmed);
}

/**
 * Unity's Custom/Grass shader multiplies vertex wind displacement by `_GlobalWind`.
 * Static backdrop/prop materials (e.g. BackgroundTree_01_1, BigMap B1_Bush_02,
 * BackgroundHouse_*, Denglong_02, Hehua, Heye) set `_GlobalWind = 0` in JYX2.
 */
export function shouldEnableGrassWindSway(srcMat: THREE.Material): boolean {
  const explicitWind = srcMat.userData?.windStrength;
  if (explicitWind !== undefined && explicitWind !== null) {
    const val = Number(explicitWind);
    if (Number.isFinite(val)) return val > 0.001;
  }
  const trimmed = (srcMat.name || '').trim();
  if (!trimmed) return true;
  return !STATIC_GRASS_MAT_RE.test(trimmed);
}

function isMaterialTransparent(mat: THREE.Material | THREE.Material[]): boolean {
  const arr = Array.isArray(mat) ? mat : [mat];
  return arr.some((m) => m.transparent || m.alphaTest > 0.01);
}

function applyTextureAnisotropy(tex: THREE.Texture | null | undefined, aniso: number): void {
  if (!tex || tex.anisotropy === aniso) return;
  tex.anisotropy = aniso;
  if (tex.image) tex.needsUpdate = true;
}

/** Preserve authored actor silhouettes even when low quality skips scenery outlines. */
export function applyOutlineQuality(mat: THREE.Material, quality: GraphicsQuality): void {
  mat.visible = quality !== 'low' || mat.userData.isCharacterOutline === true;
}

/**
 * Three caches the last instancing flag on each material. Alternating a wall
 * and its instanced copies otherwise rebuilds program parameters every frame.
 * Split only mixed, opaque stock materials. Images, UVs and uniforms stay shared.
 */
export function separateInstancedMaterials(root: THREE.Object3D): void {
  const regular = new Set<THREE.MeshLambertMaterial>();
  const batches: THREE.InstancedMesh[] = [];
  const collect = (obj: THREE.Object3D) => {
    if (!(obj instanceof THREE.Mesh) || !obj.layers.mask) return;
    const mat = obj.material;
    if (!(mat instanceof THREE.MeshLambertMaterial) || !mat.defines?.JYX_SCENE_PALETTE ||
        mat.transparent || !mat.depthWrite || mat.userData._sharedCachedMaterial) return;
    if (obj instanceof THREE.InstancedMesh) batches.push(obj);
    else regular.add(mat);
  };
  // The battle container may still be hidden while its backdrop is being built.
  for (const child of root.children) child.traverseVisible(collect);

  const variants = new Map<THREE.MeshLambertMaterial, THREE.MeshLambertMaterial>();
  let depth: THREE.MeshDepthMaterial | undefined;
  for (const batch of batches) {
    const source = batch.material as THREE.MeshLambertMaterial;
    // Keep wind, cutouts, displacement and clipping on their own depth paths.
    if (batch.castShadow && !batch.customDepthMaterial && !source.alphaTest && !source.alphaHash &&
        !source.clipShadows && !source.displacementMap) {
      depth ??= new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      batch.customDepthMaterial = depth;
    }
    if (!regular.has(source)) continue;
    let variant = variants.get(source);
    if (!variant) {
      variant = source.clone();
      // Material.clone() does not carry the native shading hooks.
      variant.defines = { ...source.defines };
      variant.onBeforeCompile = source.onBeforeCompile;
      variant.customProgramCacheKey = source.customProgramCacheKey;
      variant.userData = { ...source.userData };
      variants.set(source, variant);
    }
    batch.material = variant;
  }
}

// Sample only the material's existing colour texture. The marker survives
// module reloads and does not retain a second copy of the map on prefab clones.
function filterSurface(mat: THREE.MeshLambertMaterial): void {
  mat.userData.jyx3SurfaceFilter = true;
  const compile = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + ':surface-detail';
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    if (!mat.defines?.JYX_SURFACE_DETAIL) return;
    // Retain the standard include and alpha. Cave cutaways and other material
    // hooks append their own coverage tests there. Reuse its albedo sample and
    // limit the additional mip contrast to keep colours stable in motion.
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
      #include <map_fragment>
      #if defined(USE_MAP) && !defined(DECODE_VIDEO_TEXTURE)
        vec3 coarse = texture2D(map, vMapUv, 1.0).rgb;
        const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
        float fineY = dot(sampledDiffuseColor.rgb, luma);
        float detail = (fineY - dot(coarse, luma)) / max(0.04, fineY);
        diffuseColor.rgb *= 1.0 + clamp(detail * 0.4, -0.09, 0.09);
      #endif
    `);
  };
}

/**
 * Keep node visibility under gameplay control. A quality change can turn off
 * an outline material without revealing hidden NPCs, chests or their siblings.
 */
export function applySceneQuality(
  root: THREE.Object3D, quality: GraphicsQuality,
  aniso: number | null = GRAPHICS_PROFILES[quality].anisotropy, samples = GRAPHICS_PROFILES[quality].samples
): void {
  const seen = new Set<THREE.Material>();
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    if (m instanceof THREE.InstancedMesh && m.userData.isLandscapeDetail) {
      m.count = Math.round(m.instanceMatrix.count * GRAPHICS_PROFILES[quality].detail);
      m.visible = m.count > 0;
    }
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (!mat || seen.has(mat)) continue;
      seen.add(mat);
      if (m.userData.isJyx2Outline && !m.userData.isTempHighlightOutline && !mat.userData.interacting) {
        applyOutlineQuality(mat, quality);
      }
      if (
        mat.alphaTest > 0 &&
        !mat.transparent &&
        ['grass', 'leaf', 'foliage', 'billboard'].includes(mat.userData.jyx2Converted)
      ) {
        const coverage = samples > 0;
        if (mat.alphaToCoverage !== coverage) {
          mat.alphaToCoverage = coverage;
          mat.needsUpdate = true;
        }
      }
      if (mat instanceof THREE.MeshLambertMaterial && mat.userData.jyx3SurfaceFilter) {
        const enabled = quality === 'high' || quality === 'extreme';
        if (enabled !== !!mat.defines?.JYX_SURFACE_DETAIL) {
          mat.defines ??= {};
          if (enabled) mat.defines.JYX_SURFACE_DETAIL = 1;
          else delete mat.defines.JYX_SURFACE_DETAIL;
          mat.needsUpdate = true;
        }
      }
      // An automatic step down must not invalidate every resident WebGL texture.
      // New textures will get the new profile when they are loaded.
      if (aniso === null) continue;
      const anyMat = mat as THREE.MeshLambertMaterial;
      applyTextureAnisotropy(anyMat.map, aniso);
      applyTextureAnisotropy(anyMat.emissiveMap, aniso);
      applyTextureAnisotropy(anyMat.aoMap, aniso);
      for (const tile of mat.userData.terrainTiles ?? []) {
        applyTextureAnisotropy(tile, aniso);
      }
      const uniforms = (mat as THREE.ShaderMaterial).uniforms;
      if (uniforms) {
        for (const u of [uniforms.uMap, uniforms.uDetailMap]) {
          if (u?.value instanceof THREE.Texture) applyTextureAnisotropy(u.value, aniso);
        }
      }
    }
  });
}

/**
 * Upgrades imported Unity / GLTF / FBX materials to the 1:1 JYX2 Stylized Wuxia shader pipeline.
 */
export function applyNativeWuxiaMaterials(
  root: THREE.Object3D,
  options: NativeMaterialOptions = {}
): void {
  const defaultShader = options.defaultShader ?? 'static';
  const stockScene = /(?:^|\/)assets\/jyx2-3d\/scenes\//i.test(options.sceneUrl ?? '');
  const enableOutlines = options.enableOutlines ?? true;
  const maxAnisotropy = Math.max(1, options.maxAnisotropy ?? 16);
  const convertedMap = new Map<THREE.Material, THREE.Material>();
  const slabLightbeamMap = new Map<THREE.Material, THREE.Material>();
  const disposedSrc = new Set<THREE.Material>();
  const outlineTargets: Array<{ mesh: THREE.Mesh; width: number; color: string }> = [];
  const ghostDepthTargets: Array<{ mesh: THREE.Mesh; side: THREE.Side }> = [];

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (
      !mesh.isMesh ||
      !mesh.material ||
      mesh.userData?.isJyx2Outline ||
      mesh.userData?.isJyx2GhostDepth
    ) {
      return;
    }

    const srcList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    // Unity leaves trigger cubes unpainted and skips submeshes whose slot index exceeds
    // MeshRenderer.sharedMaterials.Length (e.g. 08_dalunsi Bamboo3 (13) trunk, 17_huizubuluo
    // Tree_06 leaves). The GLTF exporter fills missing slots with a solid DefaultJyx2Mat
    // placeholder; hide it whenever a multi-primitive parent has a real-material sibling.
    const hasRealMaterialSibling = Boolean(
      mesh.parent &&
      mesh.parent.children.some(
        (child) =>
          child !== mesh &&
          child instanceof THREE.Mesh &&
          !Array.isArray(child.material) &&
          Boolean(child.material?.name) &&
          child.material.name !== 'DefaultJyx2Mat'
      )
    );
    if (
      srcList.length === 1 &&
      srcList[0]?.name === 'DefaultJyx2Mat' &&
      (/^cube(\s*\(\d+\))?$/i.test(mesh.name.trim()) || hasRealMaterialSibling)
    ) {
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return;
    }

    // Unity ShadowCastingMode.ShadowsOnly: keep casting shadow in shadow pass, write no color/depth, emit no outline
    if (mesh.userData?.isShadowsOnly) {
      const primarySrc = srcList.find((m): m is THREE.Material => Boolean(m)) as
        | THREE.MeshStandardMaterial
        | undefined;
      const srcMap = primarySrc?.map ?? null;
      applyTextureAnisotropy(srcMap, maxAnisotropy);
      const isCutout = Boolean(
        srcMap && ((primarySrc?.alphaTest ?? 0) > 0.01 || primarySrc?.transparent)
      );
      const shadowOnlyMat = new THREE.MeshBasicMaterial({
        name: primarySrc?.name || 'ShadowsOnly',
        colorWrite: false,
        depthWrite: false,
        map: isCutout ? srcMap : null,
        alphaTest: isCutout ? Math.max(0.35, primarySrc?.alphaTest ?? 0) : 0,
        side: isCutout ? THREE.DoubleSide : (primarySrc?.side ?? THREE.FrontSide),
      });
      shadowOnlyMat.userData = { jyx2Converted: 'shadows_only' };
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.material = shadowOnlyMat;
      for (const rawMat of srcList) {
        if (rawMat && !disposedSrc.has(rawMat) && !rawMat.userData?._sharedCachedMaterial) {
          disposedSrc.add(rawMat);
          rawMat.dispose();
        }
      }
      return;
    }

    const nextList: THREE.Material[] = [];
    let meshCastShadow = true;
    let meshReceiveShadow = true;
    let bestOutline: { width: number; color: string } | null = null;
    let ghostDepthSide: THREE.Side | null = null;

    for (const rawMat of srcList) {
      if (!rawMat) continue;

      const isNamedTerrain =
        mesh === options.terrainMesh ||
        Boolean(options.terrainMeshes?.includes(mesh)) ||
        isTerrainMeshNode(mesh);
      const rawKind = classifyShaderFromMaterial(rawMat, defaultShader);
      const ud = rawMat.userData || {};
      const customShaderOverride = ud.jyx3ShaderOverride as CustomMaterialShader | undefined;
      const customWind = ud.jyx3Wind as WindSwayConfig | undefined;
      const customNormalLift =
        typeof ud.jyx3NormalLift === 'number' && Number.isFinite(ud.jyx3NormalLift)
          ? THREE.MathUtils.clamp(ud.jyx3NormalLift, 0, 0.98)
          : undefined;
      const customOcclusionCutout =
        typeof ud.jyx3OcclusionCutout === 'boolean' ? ud.jyx3OcclusionCutout : undefined;
      const customAutoHeight =
        typeof ud.jyx3AutoHeight === 'number' && Number.isFinite(ud.jyx3AutoHeight)
          ? Math.max(0.5, ud.jyx3AutoHeight)
          : 4.0;
      const customWindEnabled = Boolean(customWind?.enabled);
      const isCustomPrepared = Boolean(ud.jyx3CustomMaterialApplied);
      const kind: Jyx2ShaderKind =
        customShaderOverride && customShaderOverride !== 'auto'
          ? customShaderOverride
          : isNamedTerrain && (rawKind === 'static' || rawKind === 'scenesuf' || rawKind === 'mktoon')
            ? 'terrain'
            : rawKind;
      const foot = options.terrainMesh && (kind === 'static' || kind === 'mktoon')
        ? rockFloor(options.terrainMesh, rawMat.name) : undefined;
      const isExitSlab =
        kind === 'lightbeam' &&
        (/exitlight/i.test(mesh.name || '') || /exitlight/i.test(mesh.parent?.name || ''));
      if (
        kind === 'lightbeam' ||
        kind === 'additive' ||
        kind === 'ghost' ||
        kind === 'grass' ||
        kind === 'billboard' ||
        kind === 'water'
      ) {
        meshCastShadow = false;
        meshReceiveShadow = kind === 'grass' && bladePattern.test(rawMat.name.trim()) && shouldEnableGrassWindSway(rawMat);
        if (kind === 'lightbeam') {
          mesh.renderOrder = 6;
          mesh.userData.isJyx2Lightbeam = true;
        } else if (kind === 'ghost') {
          mesh.renderOrder = 11;
          mesh.userData.isJyx2Ghost = true;
          if (ghostDepthSide === null) {
            ghostDepthSide = rawMat.side ?? THREE.FrontSide;
          }
        }
      } else if (kind === 'leaf' || kind === 'foliage') {
        const isFoliageLeaf = kind === 'foliage' || isFoliageLeafMaterial(rawMat.name);
        meshCastShadow = true;
        meshReceiveShadow = !isFoliageLeaf;
      } else if (kind === 'terrain') {
        meshCastShadow = false;
        meshReceiveShadow = true;
      }

      if (foot) {
        // A solid shadow or outline would put the hard-edged apron back.
        meshCastShadow = false;
        mesh.renderOrder = -1;
      }
      const rawOw = Number(ud.outlineWidth ?? 0);
      if (
        enableOutlines && !foot &&
        // Ink on the many thin twigs produces a black net at the game camera distance.
        !/^(tree_|bamboo_|bush_)/i.test(rawMat.name) &&
        !bestOutline &&
        (kind === 'character' ||
          kind === 'bigmap_items' ||
          kind === 'mktoon' ||
          (kind === 'static' && rawOw > 0.005)) &&
        rawOw > 0.001
      ) {
        const ndcWidth =
          kind === 'character'
            ? THREE.MathUtils.clamp(rawOw * 0.2, 0.0018, 0.0024)
            : kind === 'bigmap_items'
              ? 0.0018
              : kind === 'mktoon'
                ? THREE.MathUtils.clamp(rawOw * 0.042, 0.0011, 0.0022)
                : THREE.MathUtils.clamp(rawOw * 0.036, 0.001, 0.0018);
        bestOutline = { width: ndcWidth, color: String(ud.outlineColor ?? '#1b1410') };
      } else if (enableOutlines && !bestOutline && kind === 'character') {
        bestOutline = { width: 0.0021, color: '#1b1410' };
      }

      // A body can share its source material with a separate hat, staff or basket.
      const portrait = kind === 'character' ? characterInkProfile(mesh, rawMat) : undefined;
      let grassWindBaseY = 0;
      if (kind === 'grass' && shouldEnableGrassWindSway(rawMat) && mesh.geometry) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        const minY = mesh.geometry.boundingBox?.min.y ?? 0;
        if (Number.isFinite(minY) && minY > 0.25) {
          grassWindBaseY = minY;
        }
      }
      const targetCache = isExitSlab ? slabLightbeamMap : convertedMap;
      const cached =
        portrait || kind !== rawKind || grassWindBaseY > 0 || customWindEnabled || isCustomPrepared
          ? undefined
          : targetCache.get(rawMat);
      if (cached) {
        nextList.push(cached);
        continue;
      }

      const std = rawMat as THREE.MeshStandardMaterial;
      const map = std.map ?? null;
      const emissiveMap = std.emissiveMap ?? null;
      applyTextureAnisotropy(map, maxAnisotropy);
      applyTextureAnisotropy(emissiveMap, maxAnisotropy);

      const color = std.color ? std.color.clone() : new THREE.Color(0xffffff);
      const emissive = std.emissive ? std.emissive.clone() : new THREE.Color(0x000000);
      // The bamboo partitions and cave floors are baked for a darker key.
      if (std.name === 'Wall_23') color.multiply(new THREE.Color(0.64, 0.54, 0.54));
      if (/^\d+_shandong$/i.test(std.name)) color.multiplyScalar(1.32);
      const side = std.side ?? THREE.FrontSide;
      const opacity = std.opacity ?? 1;
      const transparent = Boolean(std.transparent);
      const alphaTest = std.alphaTest ?? 0;
      const vertexColors = Boolean(std.vertexColors);

      let replacement: THREE.Material;

      const willProtectView =
        Boolean(options.viewTarget) &&
        !(mesh as THREE.SkinnedMesh).isSkinnedMesh &&
        customOcclusionCutout !== false &&
        (customOcclusionCutout === true ||
          ['grass', 'leaf', 'foliage', 'billboard', 'mktoon', 'static', 'bigmap_items', 'scenesuf', 'unlit'].includes(
            kind
          ));
      const rawWorkDist = ud.dissolveWorkDist ?? ud.workDistance;
      const enableStandaloneDissolve = !willProtectView && Boolean(ud.jyx2Dissolve);
      const dissolveWorkDistance = rawWorkDist !== undefined ? Number(rawWorkDist) : undefined;
      const dissolveRatio = ud.dissolveRatio !== undefined ? Number(ud.dissolveRatio) : undefined;

      const caveCeiling = std.name === 'xxx5' && !map && color.r + color.g + color.b < 0.002;
      if (caveCeiling) {
        // The void above a cutaway cave meets the background at the map edge.
        replacement = new THREE.MeshBasicMaterial({ name: std.name, color: '#0b1723', side });
      } else if (kind === 'unlit') {
        const isCutout = alphaTest > 0.01;
        const um = new THREE.MeshBasicMaterial({
          name: std.name,
          map,
          color,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          depthWrite: !(!isCutout && transparent),
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
          vertexColors,
        });
        if (customWindEnabled) {
          const wv = resolveWindUniformValues(customWind, customWind?.baseY ?? 0, customAutoHeight);
          const sharedTime = { value: 0 };
          const sharedWindStrength = { value: 1 };
          um.userData._jyx3WindUniforms = { uTime: sharedTime, uWindStrength: sharedWindStrength };
          um.userData._jyx3WindParams = wv;
          um.customProgramCacheKey = () => 'jyx3:unlit:wind:1';
          um.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = sharedTime;
            shader.uniforms.uWindStrength = sharedWindStrength;
            shader.uniforms.uWindBaseY = { value: wv.baseY };
            shader.uniforms.uWindMode = { value: wv.mode };
            shader.uniforms.uWindAmp = { value: wv.amp };
            shader.uniforms.uWindFreq = { value: wv.freq };
            shader.uniforms.uWindLeafFlutter = { value: wv.leafFlutter };
            shader.uniforms.uWindHeightScale = { value: wv.heightScale };
            options.onShaderCreated?.(um, {
              uTime: shader.uniforms.uTime,
              uWindStrength: shader.uniforms.uWindStrength,
            });
            shader.vertexShader = applyWindVertex(shader.vertexShader);
          };
        }
        replacement = um;
      } else if (kind === 'lightbeam') {
        let lbRefs: NativeShaderUniformRef | undefined;
        replacement = createLightbeamMaterial(
          std,
          (refs) => {
            lbRefs = refs;
          },
          { topFaceOnly: isExitSlab }
        );
        if (lbRefs) options.onShaderCreated?.(replacement, lbRefs);
      } else if (kind === 'ghost') {
        replacement = createGhostShadowMaterial({
          name: std.name || 'SiSheEr_ghost',
          rimColor: ud.rimColor ? String(ud.rimColor) : '#D2D2F1',
          rimIntensity: ud.rimIntensity !== undefined ? Number(ud.rimIntensity) : 0.1,
          alpha: opacity > 0.02 ? opacity : 1.0,
          side,
        });
      } else if (kind === 'additive') {
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
          // Character silk/gauze overlays exported as additive (e.g. multi-layer Bubble1cg on
          // SkinnedMesh) stack HDR > 3.0 and blow out Bloom into solid white glowsticks.
          // Render skinned additive materials as soft, scene-lit translucent gauze instead.
          const gauze = new THREE.MeshLambertMaterial({
            name: std.name,
            map,
            color,
            side: THREE.DoubleSide,
            transparent: true,
            depthWrite: false,
            opacity: 0.34,
          });
          patchStylizedWuxiaLambert(gauze, { mode: 'lambert', wrap: 0.14 });
          replacement = gauze;
        } else {
          replacement = new THREE.MeshBasicMaterial({
            name: std.name,
            map,
            color: color.clone().multiplyScalar(1.35),
            side: THREE.DoubleSide,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            opacity: 0.72,
          });
        }
      } else if (kind === 'water') {
        const wm = createNativeWaterMaterial({
          name: std.name,
          deepColor: color,
          shallowColor: ud.waterShallowColor ? String(ud.waterShallowColor) : undefined,
          isWorldMap: options.isWorldMap || std.name.toLowerCase().includes('water-jyx2'),
          map,
        });
        options.waterSystem?.register(wm);
        replacement = wm;
      } else if (kind === 'terrain') {
        const tm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          side: THREE.FrontSide,
        });
        patchStylizedWuxiaLambert(tm, { mode: 'lambert', wrap: 0.08, surface: 'terrain', worldScale: options.isWorldMap });
        replacement = tm;
      } else if (kind === 'grass') {
        const enableGrassWind = shouldEnableGrassWindSway(rawMat);
        const blade = bladePattern.test(std.name.trim());
        const params = {
          name: std.name, map, color, vertexColors,
          side: THREE.DoubleSide, transparent: false, fog: true,
          alphaTest: blade && enableGrassWind ? 0.38 : Math.max(0.32, alphaTest || 0.38),
        };
        if ((enableGrassWind && blade) || customWindEnabled) {
          const gm = new THREE.MeshLambertMaterial(params);
          patchStylizedWuxiaLambert(gm, {
            brightness: 1.07,
            wrap: 0.35,
            normalLift: customNormalLift ?? 0.91,
            windSway: true,
            windBaseY: customWind?.baseY ?? grassWindBaseY,
            wind: customWind,
            windHeightScale: customAutoHeight,
            onUniforms: (refs) => options.onShaderCreated?.(gm, refs),
          });
          if (!isCustomPrepared && !customWindEnabled && enableGrassWind && blade) {
            const baseCompile = gm.onBeforeCompile;
            gm.customProgramCacheKey = () => 'jyx3:painted_blades:2';
            gm.onBeforeCompile = (shader, renderer) => {
              baseCompile.call(gm, shader, renderer);
              shader.vertexShader = 'varying float vBladeTip;\n' + shader.vertexShader.replace(
                '#include <begin_vertex>', '#include <begin_vertex>\nvBladeTip = clamp(1.0 - uv.y, 0., 1.);'
              );
              shader.fragmentShader = 'varying float vBladeTip;\n' + shader.fragmentShader.replace(
                '#include <color_fragment>', '#include <color_fragment>\n' + paintedGrass
              );
            };
          }
          replacement = gm;
        } else {
          // Background cards, furniture and lanterns already include baked light.
          const gm = new THREE.MeshBasicMaterial(params);
          if (enableGrassWind) {
            const wv = resolveWindUniformValues(customWind, grassWindBaseY, customAutoHeight);
            const sharedTime = { value: 0 };
            const sharedWindStrength = { value: 1 };
            gm.userData._jyx3WindUniforms = { uTime: sharedTime, uWindStrength: sharedWindStrength };
            gm.userData._jyx3WindParams = wv;
            gm.customProgramCacheKey = () => 'jyx3:v9:grass_unlit_wind';
            gm.onBeforeCompile = (shader) => {
              shader.uniforms.uTime = sharedTime;
              shader.uniforms.uWindStrength = sharedWindStrength;
              shader.uniforms.uWindBaseY = { value: wv.baseY };
              shader.uniforms.uWindMode = { value: wv.mode };
              shader.uniforms.uWindAmp = { value: wv.amp };
              shader.uniforms.uWindFreq = { value: wv.freq };
              shader.uniforms.uWindLeafFlutter = { value: wv.leafFlutter };
              shader.uniforms.uWindHeightScale = { value: wv.heightScale };
              options.onShaderCreated?.(gm, {
                uTime: shader.uniforms.uTime, uWindStrength: shader.uniforms.uWindStrength,
              });
              shader.vertexShader = applyWindVertex(shader.vertexShader);
            };
          }
          replacement = gm;
        }
      } else if (kind === 'billboard') {
        const rawEmissiveIntensity =
          typeof std.emissiveIntensity === 'number' && Number.isFinite(std.emissiveIntensity)
            ? std.emissiveIntensity
            : 1.0;
        const bm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: rawEmissiveIntensity,
          side: THREE.DoubleSide,
          transparent: false,
          alphaTest: Math.max(0.42, alphaTest || 0.45),
          vertexColors,
        });
        patchStylizedWuxiaLambert(bm, {
          mode: 'lambert',
          wrap: 0.55,
          brightness: 1.04,
          normalLift: 0.85,
          cylindricalBillboard: true,
          windSway: true,
          onUniforms: (refs) => options.onShaderCreated?.(bm, refs),
        });
        replacement = bm;
      } else if (kind === 'leaf' || kind === 'foliage') {
        // JYX2 Custom/Leaf has NO vertex wind displacement pass; it is a static double-sided
        // alpha-cutout Lambert shader used for foliage AND rigid furniture/architecture (beds,
        // doors, cabinets, houses, bridges, stairs, railings, pots).
        const isFoliageLeaf = kind === 'foliage' || isFoliageLeafMaterial(std.name);
        const rawEmissiveIntensity =
          typeof std.emissiveIntensity === 'number' && Number.isFinite(std.emissiveIntensity)
            ? std.emissiveIntensity
            : 1.0;
        const effectiveEmissiveIntensity =
          Math.abs(rawEmissiveIntensity - 1.0) > 1e-3
            ? rawEmissiveIntensity
            : hasBrightEmission(emissive)
              ? 1.15
              : 1.0;
        const explicitTransparent = Boolean(ud.jyx3ExplicitTransparent);
        const effectiveLeafTransparent = isCustomPrepared
          ? explicitTransparent
            ? transparent
            : alphaTest > 0.01
              ? false
              : transparent
          : false;
        const lm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: effectiveEmissiveIntensity,
          side: isCustomPrepared ? side : THREE.DoubleSide,
          transparent: effectiveLeafTransparent,
          depthWrite: !effectiveLeafTransparent,
          opacity: isCustomPrepared ? opacity : 1,
          alphaTest: isCustomPrepared && alphaTest > 0
            ? alphaTest
            : isFoliageLeaf
              ? (std.name === 'Tree_09_2' ? 0.59 : 0.32)
              : Math.max(0.36, alphaTest || 0.44),
          vertexColors,
        });
        patchStylizedWuxiaLambert(lm, {
          mode: 'lambert',
          wrap: isFoliageLeaf ? 0.3 : 0.1,
          brightness: 1.0,
          normalLift: customNormalLift ?? (isFoliageLeaf ? 0.61 : 0),
          surface: isCustomPrepared ? undefined : isFoliageLeaf ? 'canopy' : 'architecture',
          worldScale: options.isWorldMap,
          windSway: customWindEnabled,
          windBaseY: customWind?.baseY ?? 0,
          wind: customWind,
          windHeightScale: customAutoHeight,
          dissolve: enableStandaloneDissolve,
          dissolveWorkDistance,
          dissolveRatio,
          onUniforms: (refs) => options.onShaderCreated?.(lm, refs),
        });
        replacement = lm;
      } else if (kind === 'mktoon') {
        const isCutout = alphaTest > 0.01;
        const rawEmissiveIntensity =
          typeof std.emissiveIntensity === 'number' && Number.isFinite(std.emissiveIntensity)
            ? std.emissiveIntensity
            : 1.0;
        const effectiveEmissiveIntensity =
          Math.abs(rawEmissiveIntensity - 1.0) > 1e-3
            ? rawEmissiveIntensity
            : hasBrightEmission(emissive)
              ? 1.15
              : 1.0;
        const mkm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: effectiveEmissiveIntensity,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          depthWrite: !(!isCutout && transparent),
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
          vertexColors,
        });
        patchStylizedWuxiaLambert(mkm, {
          mode: 'mktoon',
          surface: isCustomPrepared ? undefined : 'architecture',
          lightThreshold: ud.lightThreshold !== undefined ? Number(ud.lightThreshold) : 0.3,
          lightSmoothness: ud.lightSmoothness !== undefined ? Number(ud.lightSmoothness) : 0.029,
          shadowIntensity: ud.shadowIntensity !== undefined ? Number(ud.shadowIntensity) : 0.8,
          shadowColor: ud.shadowColor ? String(ud.shadowColor) : '#00124D',
          highlightColor: ud.highlightColor ? String(ud.highlightColor) : '#FFFFFF',
          brightness: 0.99,
          normalLift: customNormalLift,
          windSway: customWindEnabled,
          windBaseY: customWind?.baseY ?? 0,
          wind: customWind,
          windHeightScale: customAutoHeight,
          dissolve: enableStandaloneDissolve,
          dissolveWorkDistance,
          dissolveRatio,
          onUniforms: (refs) => options.onShaderCreated?.(mkm, refs),
        });
        replacement = mkm;
      } else if (kind === 'character' || kind === 'bigmap_items' || kind === 'scenesuf') {
        const isCutout = alphaTest > 0.01;
        const rawEmissiveIntensity =
          typeof std.emissiveIntensity === 'number' && Number.isFinite(std.emissiveIntensity)
            ? std.emissiveIntensity
            : 1.0;
        const effectiveEmissiveIntensity =
          Math.abs(rawEmissiveIntensity - 1.0) > 1e-3
            ? rawEmissiveIntensity
            : hasBrightEmission(emissive)
              ? 1.15
              : 1.0;
        const cm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          // Optional baked occlusion can describe cloth folds without a specular lobe.
          aoMap: kind === 'character' ? std.aoMap ?? null : null,
          aoMapIntensity: std.aoMapIntensity ?? 1,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: effectiveEmissiveIntensity,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          depthWrite: !(!isCutout && transparent),
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
          vertexColors,
        });
        patchStylizedWuxiaLambert(cm, {
          mode: 'cartoon',
          surface: kind === 'character' ? 'character' : isCustomPrepared ? undefined : 'architecture',
          steps: ud.steps !== undefined ? Number(ud.steps) : 3,
          toonEffect: ud.toonEffect !== undefined ? Number(ud.toonEffect) : 0.5,
          brightness: 1.0,
          rimStrength: kind === 'character' ? 0.14 : 0.04,
          normalLift: customNormalLift,
          windSway: customWindEnabled,
          windBaseY: customWind?.baseY ?? 0,
          wind: customWind,
          windHeightScale: customAutoHeight,
          dissolve: enableStandaloneDissolve,
          dissolveWorkDistance,
          dissolveRatio,
          onUniforms: (refs) => options.onShaderCreated?.(cm, refs),
        });
        if (portrait) mesh.geometry = addCharacterInk(mesh.geometry, cm, portrait);
        replacement = cm;
      } else {
        const isCutout = alphaTest > 0.01;
        const rawEmissiveIntensity =
          typeof std.emissiveIntensity === 'number' && Number.isFinite(std.emissiveIntensity)
            ? std.emissiveIntensity
            : 1.0;
        const effectiveEmissiveIntensity =
          Math.abs(rawEmissiveIntensity - 1.0) > 1e-3
            ? rawEmissiveIntensity
            : hasBrightEmission(emissive)
              ? 1.15
              : 1.0;
        const pm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: effectiveEmissiveIntensity,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          depthWrite: !(!isCutout && transparent),
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
          vertexColors,
        });
        patchStylizedWuxiaLambert(pm, {
          surface: isCustomPrepared
            ? undefined
            : customNormalLift && customNormalLift > 0.05
              ? 'canopy'
              : 'architecture',
          mode: 'lambert',
          wrap: customNormalLift && customNormalLift > 0.05 ? 0.25 : 0.1,
          brightness: 1.0,
          normalLift: customNormalLift,
          windSway: customWindEnabled,
          windBaseY: customWind?.baseY ?? 0,
          wind: customWind,
          windHeightScale: customAutoHeight,
          dissolve: enableStandaloneDissolve,
          dissolveWorkDistance,
          dissolveRatio,
          onUniforms: (refs) => options.onShaderCreated?.(pm, refs),
        });
        replacement = pm;
      }

      const hasWindSway =
        customWindEnabled ||
        kind === 'billboard' ||
        (kind === 'grass' && shouldEnableGrassWindSway(rawMat));
      const isGroundFoliage = isGroundFoliageMeshMaterial(std.name, mesh);
      replacement.userData = {
        ...rawMat.userData,
        ...replacement.userData,
        jyx2Converted: kind,
        jyx2WindSway: hasWindSway,
        ...(isGroundFoliage ? { jyx3GroundFoliage: true } : {}),
      };
      delete replacement.userData._sharedCachedMaterial;
      if (willProtectView && options.viewTarget) {
        protectActorView(replacement, options.viewTarget, options.cutoutWeight, options.actorScale);
      }
      // The shipped maps classify autumn leaves and masonry after applying the
      // GLB base colour. Preserve that order without changing editable MOD tints.
      if (stockScene && !isCustomPrepared && replacement instanceof THREE.MeshLambertMaterial &&
          kind !== 'character' && kind !== 'billboard' && kind !== 'terrain') {
        replacement.defines ??= {};
        replacement.defines.JYX_SCENE_PALETTE = 1;
      }
      if (options.filterSurfaces && map?.generateMipmaps && !isCustomPrepared &&
          replacement instanceof THREE.MeshLambertMaterial && !replacement.transparent &&
          (kind === 'standard' || kind === 'mktoon' || kind === 'static' ||
            (kind === 'leaf' && !isFoliageLeafMaterial(std.name)))) {
        filterSurface(replacement);
      }
      if (foot) blendRockFooting(replacement, foot);
      if (!portrait && kind === rawKind && !customWindEnabled && !isCustomPrepared) {
        targetCache.set(rawMat, replacement);
      }
      if (!disposedSrc.has(rawMat) && !rawMat.userData?._sharedCachedMaterial) {
        disposedSrc.add(rawMat);
        rawMat.dispose();
      }
      const matWithShadow = replacement as THREE.MeshLambertMaterial;
      if (
        meshCastShadow &&
        (matWithShadow.transparent || matWithShadow.alphaTest > 0.01) &&
        Boolean(matWithShadow.map || matWithShadow.alphaMap)
      ) {
        replacement.shadowSide = THREE.DoubleSide;
      }
      nextList.push(replacement);
    }

    mesh.castShadow = meshCastShadow;
    mesh.receiveShadow = meshReceiveShadow;
    mesh.material = Array.isArray(mesh.material) ? nextList : (nextList[0] ?? mesh.material);
    if (meshCastShadow && nextList.length > 0) {
      const hasAlphaBlendTextured = nextList.some((m) => {
        const sm = m as THREE.MeshLambertMaterial;
        return sm.transparent && sm.alphaTest <= 0.01 && Boolean(sm.map || sm.alphaMap);
      });
      const hasAnyWind = nextList.some((m) => Boolean(m.userData?.jyx2WindSway));
      if (hasAlphaBlendTextured || hasAnyWind) {
        const patchShadowWind = (
          mat: THREE.MeshDepthMaterial | THREE.MeshDistanceMaterial,
          isDistance: boolean
        ) => {
          const uTime = { value: 0 };
          const uWindStrength = { value: 1 };
          const uWindBaseY = { value: 0 };
          const uWindMode = { value: 0 };
          const uWindAmp = { value: 0 };
          const uWindFreq = { value: 1 };
          const uWindLeafFlutter = { value: 0.35 };
          const uWindHeightScale = { value: 4 };
          mat.userData._jyx3ShadowWindUniforms = {
            uTime,
            uWindStrength,
            uWindBaseY,
            uWindMode,
            uWindAmp,
            uWindFreq,
            uWindLeafFlutter,
            uWindHeightScale,
          };
          mat.customProgramCacheKey = () => (isDistance ? 'jyx3:dist:wind:1' : 'jyx3:depth:wind:1');
          mat.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = uTime;
            shader.uniforms.uWindStrength = uWindStrength;
            shader.uniforms.uWindBaseY = uWindBaseY;
            shader.uniforms.uWindMode = uWindMode;
            shader.uniforms.uWindAmp = uWindAmp;
            shader.uniforms.uWindFreq = uWindFreq;
            shader.uniforms.uWindLeafFlutter = uWindLeafFlutter;
            shader.uniforms.uWindHeightScale = uWindHeightScale;
            shader.vertexShader = applyWindVertex(shader.vertexShader);
            if (isDistance) {
              shader.vertexShader = shader.vertexShader.replace(
                'vWorldPosition = worldPosition.xyz;',
                'vWorldPosition = jyxWindW.xyz;'
              );
            }
          };
        };
        const depthMat = new THREE.MeshDepthMaterial({
          depthPacking: THREE.RGBADepthPacking,
          side: hasAlphaBlendTextured ? THREE.DoubleSide : THREE.FrontSide,
        });
        const distMat = new THREE.MeshDistanceMaterial({
          side: hasAlphaBlendTextured ? THREE.DoubleSide : THREE.FrontSide,
        });
        if (hasAnyWind) {
          patchShadowWind(depthMat, false);
          patchShadowWind(distMat, true);
        }
        mesh.customDepthMaterial = depthMat;
        mesh.customDistanceMaterial = distMat;
        mesh.onBeforeShadow = (_r, _obj, _cam, _shadowCam, _geom, activeDepthMat, group) => {
          const idx = (group as { materialIndex?: number } | undefined)?.materialIndex ?? 0;
          const activeMat = (
            Array.isArray(mesh.material) ? mesh.material[idx] ?? mesh.material[0] : mesh.material
          ) as THREE.MeshLambertMaterial | undefined;
          if (!activeMat) return;
          // Three.js r174 WebGLShadowMap.getDepthMaterial resets alphaTest from activeMat right
          // before onBeforeShadow, so re-apply cutout alphaTest for BLEND leaf textures here (#1582).
          if (
            activeMat.transparent &&
            activeMat.alphaTest <= 0.01 &&
            Boolean(activeMat.map || activeMat.alphaMap)
          ) {
            activeDepthMat.alphaTest = 0.35;
            activeDepthMat.side = THREE.DoubleSide;
          }
          const shadowWind = activeDepthMat.userData?._jyx3ShadowWindUniforms as
            | Record<string, { value: number }>
            | undefined;
          if (shadowWind) {
            const srcU = activeMat.userData?._jyx3WindUniforms as
              | { uTime: { value: number }; uWindStrength: { value: number } }
              | undefined;
            const srcP = activeMat.userData?._jyx3WindParams as
              | {
                  mode: number;
                  amp: number;
                  freq: number;
                  leafFlutter: number;
                  baseY: number;
                  heightScale: number;
                }
              | undefined;
            if (srcU && srcP && activeMat.userData?.jyx2WindSway) {
              shadowWind.uTime.value = srcU.uTime.value;
              shadowWind.uWindStrength.value = srcU.uWindStrength.value;
              shadowWind.uWindMode.value = srcP.mode;
              shadowWind.uWindAmp.value = srcP.amp;
              shadowWind.uWindFreq.value = srcP.freq;
              shadowWind.uWindLeafFlutter.value = srcP.leafFlutter;
              shadowWind.uWindBaseY.value = srcP.baseY;
              shadowWind.uWindHeightScale.value = srcP.heightScale;
            } else {
              shadowWind.uWindAmp.value = 0;
              shadowWind.uWindStrength.value = 0;
            }
          }
        };
      }
    }
    if (mesh.userData?.isShadowsOnly) {
      mesh.raycast = NOOP_RAYCAST;
    }

    if (ghostDepthSide !== null && mesh.geometry) {
      ghostDepthTargets.push({ mesh, side: ghostDepthSide });
    }

    if (bestOutline && mesh.geometry && !isMaterialTransparent(mesh.material)) {
      const posAttr = mesh.geometry.getAttribute('position');
      if (posAttr && posAttr.count <= 18000) {
        outlineTargets.push({ mesh, width: bestOutline.width, color: bestOutline.color });
      }
    }
  });

  for (const t of ghostDepthTargets) {
    const parent = t.mesh.parent;
    if (!parent) continue;
    const skinned = t.mesh as THREE.SkinnedMesh;
    const isSkinned = Boolean(skinned.isSkinnedMesh && skinned.skeleton);
    const mat = createGhostDepthMaterial(t.side, `${t.mesh.name || 'Ghost'}_DepthMat`);
    const depthObj = isSkinned
      ? new THREE.SkinnedMesh(t.mesh.geometry, mat)
      : new THREE.Mesh(t.mesh.geometry, mat);
    if (isSkinned && depthObj instanceof THREE.SkinnedMesh) {
      depthObj.bind(skinned.skeleton, skinned.bindMatrix);
    }
    depthObj.name = `${t.mesh.name}_GhostDepth`;
    depthObj.position.copy(t.mesh.position);
    depthObj.rotation.copy(t.mesh.rotation);
    depthObj.scale.copy(t.mesh.scale);
    depthObj.castShadow = false;
    depthObj.receiveShadow = false;
    depthObj.renderOrder = 10;
    depthObj.visible = t.mesh.visible;
    depthObj.raycast = NOOP_RAYCAST;
    depthObj.userData = { isJyx2GhostDepth: true, ghostDepthForUuid: t.mesh.uuid };
    t.mesh.userData._jyx2GhostDepthMesh = depthObj;
    parent.add(depthObj);
  }

  // Share outline materials on large scenes (>64 outlined meshes) to avoid thousands of
  // duplicate ShaderProgram compilations & uniform allocations (e.g. Scene 91 has 8,654).
  // WuxiaEngine.highlightEntity swaps in a temporary clone when hovering shared outlines.
  const shareOutlines = outlineTargets.length > 64;
  const sharedOutlinePool = shareOutlines ? new Map<string, THREE.MeshBasicMaterial>() : null;

  for (const t of outlineTargets) {
    const parent = t.mesh.parent;
    if (!parent) continue;
    const skinned = t.mesh as THREE.SkinnedMesh;
    const isSkinned = Boolean(skinned.isSkinnedMesh && skinned.skeleton);
    const surfaces = Array.isArray(t.mesh.material) ? t.mesh.material : [t.mesh.material];
    const isCharOutline = defaultShader === 'character' ||
      surfaces.some(m => m.userData.jyx2Converted === 'character');
    const needsViewProtect = Boolean(options.viewTarget && !isSkinned);
    let mat: THREE.MeshBasicMaterial;
    if (sharedOutlinePool) {
      const key = `${t.color}|${t.width}|${isCharOutline ? 1 : 0}|${needsViewProtect ? 1 : 0}`;
      let pooled = sharedOutlinePool.get(key);
      if (!pooled) {
        pooled = createOutlineMaterial(t.color, t.width);
        pooled.userData.isCharacterOutline = isCharOutline;
        pooled.userData._sharedOutlineMaterial = true;
        if (needsViewProtect && options.viewTarget) {
          protectActorView(pooled, options.viewTarget, options.cutoutWeight, options.actorScale);
        }
        sharedOutlinePool.set(key, pooled);
      }
      mat = pooled;
    } else {
      mat = createOutlineMaterial(t.color, t.width);
      mat.userData.isCharacterOutline = isCharOutline;
      if (needsViewProtect && options.viewTarget) {
        protectActorView(mat, options.viewTarget, options.cutoutWeight, options.actorScale);
      }
    }
    const outObj = isSkinned
      ? new THREE.SkinnedMesh(t.mesh.geometry, mat)
      : new THREE.Mesh(t.mesh.geometry, mat);
    if (isSkinned && outObj instanceof THREE.SkinnedMesh) {
      outObj.bind(skinned.skeleton, skinned.bindMatrix);
    }
    outObj.name = `${t.mesh.name}_Outline`;
    outObj.position.copy(t.mesh.position);
    outObj.rotation.copy(t.mesh.rotation);
    outObj.scale.copy(t.mesh.scale);
    outObj.castShadow = false;
    outObj.receiveShadow = false;
    outObj.visible = t.mesh.visible;
    outObj.raycast = NOOP_RAYCAST;
    outObj.userData = { isJyx2Outline: true, outlineForUuid: t.mesh.uuid };
    t.mesh.userData._jyx2OutlineMesh = outObj;
    parent.add(outObj);
  }
}

/** Ground grass/flower materials hidden automatically while snow or heavy ground cover is active. */
export const GROUND_FOLIAGE_MAT_RE =
  /^(?:(?:b\d+_)?grass(?:_t)?_\d+|flowers?(?:_t)?_\d+|environment_grass_xiaocao)/i;

export function isGroundFoliageMeshMaterial(matName: string, mesh?: THREE.Object3D | null): boolean {
  const name = (matName || '').trim();
  if (GROUND_FOLIAGE_MAT_RE.test(name)) return true;
  let cur: THREE.Object3D | null | undefined = mesh;
  while (cur) {
    const rawPath = String(cur.userData?._jyx3NodePath ?? cur.userData?._jyx3RawPath ?? '');
    if (/(?:^|\/)Dynamic\/Grass(?:\/|$)/i.test(rawPath)) return true;
    if (cur.name === 'Grass' && cur.parent?.name === 'Dynamic') return true;
    cur = cur.parent;
  }
  return false;
}

export function collectGroundFoliageMaterials(root: THREE.Object3D): THREE.Material[] {
  const seen = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat && mat.userData?.jyx3GroundFoliage) seen.add(mat);
    }
  });
  return Array.from(seen);
}

function hasBrightEmission(em: THREE.Color): boolean {
  return em.r + em.g + em.b > 0.35;
}

/**
 * Applies non-destructive colorTint / emissive / emissiveIntensity overrides to a prop or GLB node
 * in-place, cloning shared cached materials before mutating and backing up original values so
 * clearing overrides restores the model's exact original appearance with zero reload flash.
 */
export function applyPropMaterialOverrides(
  root: THREE.Object3D,
  opts: { colorTint?: string; emissive?: string; emissiveIntensity?: number }
): void {
  const hasTint = Boolean(opts.colorTint?.trim());
  const hasEmissive = Boolean(opts.emissive?.trim());
  const hasIntensity =
    typeof opts.emissiveIntensity === 'number' && Number.isFinite(opts.emissiveIntensity);

  const tintColor = hasTint ? new THREE.Color(opts.colorTint!) : null;
  const emissiveColor = hasEmissive ? new THREE.Color(opts.emissive!) : null;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material || mesh.userData?.isJyx2Outline) return;

    const processMat = (rawMat: THREE.Material): THREE.Material => {
      const m = rawMat as THREE.MeshLambertMaterial;
      if (!m || (!m.color && !m.emissive)) return rawMat;

      // Skip cloning untouched materials when no overrides are active
      if (!hasTint && !hasEmissive && !hasIntensity && !m.userData?._jyx3OrigMat) {
        return rawMat;
      }

      let target = m;
      if (target.userData?._sharedCachedMaterial) {
        target = target.clone();
        target.userData = { ...m.userData, _sharedCachedMaterial: false };
      }

      if (!target.userData._jyx3OrigMat) {
        target.userData._jyx3OrigMat = {
          color: target.color ? target.color.clone() : null,
          emissive: target.emissive ? target.emissive.clone() : null,
          emissiveIntensity:
            typeof target.emissiveIntensity === 'number' ? target.emissiveIntensity : 1.0,
        };
      }
      const orig = target.userData._jyx3OrigMat as {
        color: THREE.Color | null;
        emissive: THREE.Color | null;
        emissiveIntensity: number;
      };

      if (target.color && orig.color) {
        target.color.copy(orig.color);
        if (tintColor) target.color.multiply(tintColor);
      }
      if (target.emissive && orig.emissive) {
        if (emissiveColor) {
          target.emissive.copy(emissiveColor);
        } else {
          target.emissive.copy(orig.emissive);
        }
        if (hasIntensity) {
          target.emissiveIntensity = Math.max(0, Math.min(20, opts.emissiveIntensity!));
        } else if (emissiveColor) {
          target.emissiveIntensity = Math.max(1.0, orig.emissiveIntensity);
        } else {
          target.emissiveIntensity = orig.emissiveIntensity;
        }
      }
      return target;
    };

    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(processMat)
      : processMat(mesh.material);
  });
}

// ============================================================================
// #1572 — Shared Textures, Per-Material Inspection & Custom Material Resolver
// ============================================================================

export interface InspectedModelMaterialSlot {
  name: string;
  meshCount: number;
  hasMap: boolean;
  colorHex: string;
  transparent: boolean;
  opacity: number;
  alphaTest: number;
  doubleSide: boolean;
}

export function inspectModelMaterials(root: THREE.Object3D): InspectedModelMaterialSlot[] {
  const map = new Map<string, InspectedModelMaterialSlot>();
  root.traverse((obj) => {
    if (
      obj.userData?.isJyx2Outline ||
      obj.userData?.isJyx2GhostDepth ||
      obj.userData?.isShadowsOnly ||
      obj.userData?.isJyx2Lightbeam
    ) {
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const seenOnMesh = new Set<string>();
    for (const raw of mats) {
      if (!raw) continue;
      const slotName = raw.name || '';
      const key = slotName || '(default)';
      const existing = map.get(key);
      if (existing) {
        if (!seenOnMesh.has(key)) {
          existing.meshCount += 1;
          seenOnMesh.add(key);
        }
        continue;
      }
      const std = raw as THREE.MeshStandardMaterial;
      const colorHex = std.color ? `#${std.color.getHexString()}` : '#ffffff';
      map.set(key, {
        name: slotName,
        meshCount: 1,
        hasMap: Boolean(std.map),
        colorHex,
        transparent: Boolean(std.transparent),
        opacity: typeof std.opacity === 'number' ? std.opacity : 1,
        alphaTest: typeof std.alphaTest === 'number' ? std.alphaTest : 0,
        doubleSide: std.side === THREE.DoubleSide,
      });
      seenOnMesh.add(key);
    }
  });
  return Array.from(map.values());
}

export interface ResolvedMaterialSpec {
  shader?: CustomMaterialShader;
  map?: string;
  emissiveMap?: string;
  color?: string;
  emissive?: string;
  emissiveIntensity?: number;
  alphaTest?: number;
  transparent?: boolean;
  opacity?: number;
  doubleSide?: boolean;
  repeat?: [number, number];
  offset?: [number, number];
  flipY?: boolean;
  normalLift?: number;
  wind?: WindSwayConfig;
  occlusionCutout?: boolean;
}

function assignDefinedSpec(target: ResolvedMaterialSpec, patch: Partial<ResolvedMaterialSpec> | undefined): void {
  if (!patch) return;
  if (patch.shader !== undefined) target.shader = patch.shader;
  if (patch.map !== undefined) target.map = patch.map;
  if (patch.emissiveMap !== undefined) target.emissiveMap = patch.emissiveMap;
  if (patch.color !== undefined) target.color = patch.color;
  if (patch.emissive !== undefined) target.emissive = patch.emissive;
  if (patch.emissiveIntensity !== undefined) target.emissiveIntensity = patch.emissiveIntensity;
  if (patch.alphaTest !== undefined) target.alphaTest = patch.alphaTest;
  if (patch.transparent !== undefined) target.transparent = patch.transparent;
  if (patch.opacity !== undefined) target.opacity = patch.opacity;
  if (patch.doubleSide !== undefined) target.doubleSide = patch.doubleSide;
  if (patch.repeat !== undefined) target.repeat = patch.repeat;
  if (patch.offset !== undefined) target.offset = patch.offset;
  if (patch.flipY !== undefined) target.flipY = patch.flipY;
  if (patch.normalLift !== undefined) target.normalLift = patch.normalLift;
  if (patch.wind !== undefined) target.wind = { ...patch.wind };
  if (patch.occlusionCutout !== undefined) target.occlusionCutout = patch.occlusionCutout;
}

function expandSlotOverride(
  target: ResolvedMaterialSpec,
  ov: MaterialSlotOverride | undefined,
  materials: Record<string, CustomMaterialDef> | undefined
): void {
  if (!ov) return;
  if (ov.materialId && materials?.[ov.materialId]) {
    assignDefinedSpec(target, materials[ov.materialId]);
  }
  assignDefinedSpec(target, ov);
}

/**
 * Pure deterministic precedence resolver for one material slot:
 * legacy `materialTextures['*']` < `materialTextures[slot]` <
 * `modelProfiles.materialOverrides['*']` < `modelProfiles.materialOverrides[slot]` <
 * `instanceOverrides['*']` < `instanceOverrides[slot]`.
 * Each override expands its `materialId` from `materials` before applying local fields.
 */
export function mergeMaterialSlotSpec(
  slotName: string,
  opts: {
    profile?: ModelProfile;
    instanceOverrides?: Record<string, MaterialSlotOverride>;
    materials?: Record<string, CustomMaterialDef>;
  }
): ResolvedMaterialSpec | null {
  const { profile, instanceOverrides, materials } = opts;
  const spec: ResolvedMaterialSpec = {};
  let touched = false;

  const legWild = profile?.materialTextures?.['*'];
  const legSlot = slotName ? profile?.materialTextures?.[slotName] : undefined;
  if (legWild) {
    spec.map = legWild;
    touched = true;
  }
  if (legSlot) {
    spec.map = legSlot;
    touched = true;
  }

  const profWild = profile?.materialOverrides?.['*'];
  const profSlot = slotName ? profile?.materialOverrides?.[slotName] : undefined;
  if (profWild) {
    expandSlotOverride(spec, profWild, materials);
    touched = true;
  }
  if (profSlot) {
    expandSlotOverride(spec, profSlot, materials);
    touched = true;
  }

  const instWild = instanceOverrides?.['*'];
  const instSlot = slotName ? instanceOverrides?.[slotName] : undefined;
  if (instWild) {
    expandSlotOverride(spec, instWild, materials);
    touched = true;
  }
  if (instSlot) {
    expandSlotOverride(spec, instSlot, materials);
    touched = true;
  }

  return touched ? spec : null;
}

function loadSharedTextureWithTransform(
  resolvedUrl: string,
  spec: ResolvedMaterialSpec
): THREE.Texture {
  const baseTex = loadCachedTexture(resolvedUrl);
  const needsTransform =
    (spec.repeat !== undefined && (spec.repeat[0] !== 1 || spec.repeat[1] !== 1)) ||
    (spec.offset !== undefined && (spec.offset[0] !== 0 || spec.offset[1] !== 0)) ||
    spec.flipY !== undefined;
  if (!needsTransform) return baseTex;

  const cloned = baseTex.clone();
  cloned.source = baseTex.source;
  cloned.wrapS = THREE.RepeatWrapping;
  cloned.wrapT = THREE.RepeatWrapping;
  if (spec.repeat) cloned.repeat.set(spec.repeat[0], spec.repeat[1]);
  if (spec.offset) cloned.offset.set(spec.offset[0], spec.offset[1]);
  if (spec.flipY !== undefined) cloned.flipY = spec.flipY;
  cloned.needsUpdate = true;
  return cloned;
}

/**
 * Resolves shared custom textures & material definitions (`ModPackage.materials` +
 * `ModelProfile.materialOverrides` + optional instance overrides) onto a model's raw
 * materials BEFORE `applyNativeWuxiaMaterials`. Textures are shared via `loadCachedTexture`
 * (zero duplicate GPU uploads across models referencing the same file).
 */
export async function resolveAndPrepareModelMaterials(
  root: THREE.Object3D,
  modelUrl: string | undefined,
  opts: {
    instanceOverrides?: Record<string, MaterialSlotOverride>;
    profile?: ModelProfile;
    materials?: Record<string, CustomMaterialDef>;
  } = {}
): Promise<boolean> {
  const profile = opts.profile ?? getModelProfile(modelUrl);
  const materials = opts.materials ?? getAllCustomMaterials();
  const instanceOverrides = opts.instanceOverrides;

  const hasAny =
    Boolean(profile?.materialTextures && Object.keys(profile.materialTextures).length > 0) ||
    Boolean(profile?.materialOverrides && Object.keys(profile.materialOverrides).length > 0) ||
    Boolean(instanceOverrides && Object.keys(instanceOverrides).length > 0);
  if (!hasAny) return false;

  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const autoHeight = box.isEmpty() ? 4.0 : Math.max(0.5, box.max.y - box.min.y);

  // Collect all resolved specs and deduplicate texture URL resolutions.
  const rawUrls = new Set<string>();
  const meshSlotSpecs = new Map<string, ResolvedMaterialSpec | null>();
  const getSpec = (slotName: string): ResolvedMaterialSpec | null => {
    const key = slotName || '';
    if (meshSlotSpecs.has(key)) return meshSlotSpecs.get(key)!;
    const s = mergeMaterialSlotSpec(key, { profile, instanceOverrides, materials });
    meshSlotSpecs.set(key, s);
    return s;
  };

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      const spec = getSpec(mat.name || '');
      if (!spec) continue;
      if (spec.map) rawUrls.add(spec.map);
      if (spec.emissiveMap) rawUrls.add(spec.emissiveMap);
    }
  });

  if (rawUrls.size === 0 && Array.from(meshSlotSpecs.values()).every((v) => !v)) {
    return false;
  }

  const resolvedUrlMap = new Map<string, string>();
  await Promise.all(
    Array.from(rawUrls).map(async (rawUrl) => {
      try {
        resolvedUrlMap.set(rawUrl, await resolveModAssetUrlAsync(rawUrl));
      } catch {
        resolvedUrlMap.set(rawUrl, rawUrl);
      }
    })
  );

  let applied = false;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const applyOne = (rawMat: THREE.Material): THREE.Material => {
      if (!rawMat) return rawMat;
      const spec = getSpec(rawMat.name || '');
      if (!spec) return rawMat;

      applied = true;
      const next = rawMat.clone() as THREE.MeshStandardMaterial;
      next.userData = {
        ...(rawMat.userData ?? {}),
        _sharedCachedMaterial: false,
        jyx3CustomMaterialApplied: true,
        jyx3AutoHeight: autoHeight,
      };
      if (spec.shader !== undefined) next.userData.jyx3ShaderOverride = spec.shader;
      if (spec.normalLift !== undefined) next.userData.jyx3NormalLift = spec.normalLift;
      if (spec.wind !== undefined) next.userData.jyx3Wind = { ...spec.wind };
      if (spec.occlusionCutout !== undefined) {
        next.userData.jyx3OcclusionCutout = spec.occlusionCutout;
      }

      if (spec.map && 'map' in next) {
        const res = resolvedUrlMap.get(spec.map) ?? spec.map;
        next.map = loadSharedTextureWithTransform(res, spec);
      }
      if (spec.emissiveMap && 'emissiveMap' in next) {
        const res = resolvedUrlMap.get(spec.emissiveMap) ?? spec.emissiveMap;
        next.emissiveMap = loadSharedTextureWithTransform(res, spec);
      }
      if (spec.color && 'color' in next && next.color) {
        try {
          next.color.set(spec.color);
        } catch {
          // ignore invalid hex
        }
      }
      if (spec.emissive && 'emissive' in next && next.emissive) {
        try {
          next.emissive.set(spec.emissive);
        } catch {
          // ignore invalid hex
        }
      }
      if (spec.emissiveIntensity !== undefined && 'emissiveIntensity' in next) {
        next.emissiveIntensity = spec.emissiveIntensity;
      }
      if (spec.alphaTest !== undefined) {
        next.alphaTest = spec.alphaTest;
      }
      if (spec.transparent !== undefined) {
        next.transparent = spec.transparent;
        next.userData.jyx3ExplicitTransparent = true;
      }
      if (spec.opacity !== undefined) {
        next.opacity = spec.opacity;
      }
      if (spec.doubleSide !== undefined) {
        next.side = spec.doubleSide ? THREE.DoubleSide : THREE.FrontSide;
      }
      next.needsUpdate = true;
      return next;
    };

    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(applyOne)
      : applyOne(mesh.material);
  });

  return applied;
}
