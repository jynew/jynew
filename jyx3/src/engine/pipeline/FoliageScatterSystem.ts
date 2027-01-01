/**
 * GPU-instanced scattered foliage renderer (#1545, #1549).
 * Renders built-in procedural grass/flower/shrub cards AND custom imported 3D models
 * (`layer.gltfUrl`) as zero-collision `THREE.InstancedMesh` batches with stylized
 * wuxia shading, vertex wind sway, and automatic winter snow hiding
 * (`mat.userData.jyx3GroundFoliage = true`).
 */

import * as THREE from 'three';
import {
  getRuntimeAssetContextVersion,
  isLocalModAssetPath,
} from '../../assets/assetResolver';
import { getMaterialProfileRevision, stripModelVariant } from '../../assets/modelProfiles';
import {
  FOLIAGE_SPECIES_MAP,
  type FoliageSpeciesPreset,
} from '../../core/editor/foliageBrush';
import type { FoliageLayer, SceneFoliageConfig } from '../../core/schema/modSchema';
import { disposeObjectSubtree, loadNativeModelAsset, trackPendingAsset } from '../core/AssetCache';
import {
  applyNativeWuxiaMaterials,
  patchStylizedWuxiaLambert,
  resolveAndPrepareModelMaterials,
  type InstancedOccluderBounds,
  type MaterialAnimationContext,
} from './NativeMaterialSystem';

const NOOP_RAYCAST = (): void => {};

const cachedSpeciesTextures = new Map<string, THREE.CanvasTexture>();
const cachedSpeciesGeoms = new Map<string, THREE.BufferGeometry>();

interface CustomFoliageSubmeshTemplate {
  geometry: THREE.BufferGeometry;
  rawMaterials: THREE.Material[];
  isMultiMat: boolean;
  castShadow: boolean;
  localBox: THREE.Box3;
  localSphere: THREE.Sphere;
}

interface CustomFoliageModelTemplate {
  submeshes: CustomFoliageSubmeshTemplate[];
  height: number;
}

const resolvedCustomTemplates = new Map<string, CustomFoliageModelTemplate>();
const inflightCustomTemplates = new Map<string, Promise<CustomFoliageModelTemplate | null>>();
const MAX_CUSTOM_FOLIAGE_TEMPLATES = 64;

function getCustomTemplateCacheKey(gltfUrl: string): string {
  const rev = isLocalModAssetPath(gltfUrl) ? getRuntimeAssetContextVersion() : 0;
  return `${gltfUrl}|rev=${rev}|mat=${getMaterialProfileRevision()}`;
}

/**
 * Loads and normalizes a custom 3D foliage asset (GLB/GLTF/FBX/OBJ) into baked
 * static submesh geometries anchored flush at `(0, 0, 0)` with RAW unconverted
 * source materials (so `sync()` applies `applyNativeWuxiaMaterials` directly
 * without calling `.clone()` afterward, which would drop `onBeforeCompile`!).
 */
function ensureCustomFoliageTemplate(
  gltfUrl: string
): Promise<CustomFoliageModelTemplate | null> {
  const key = getCustomTemplateCacheKey(gltfUrl);
  const existing = resolvedCustomTemplates.get(key);
  if (existing) return Promise.resolve(existing);

  const pending = inflightCustomTemplates.get(key);
  if (pending) return pending;

  const task = loadNativeModelAsset(stripModelVariant(gltfUrl))
    .then(async ({ root }) => {
      // Resolve shared textures & custom material overrides onto raw materials BEFORE baking.
      await resolveAndPrepareModelMaterials(root, gltfUrl);
      root.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(root);
      const offset = new THREE.Vector3();
      let height = 1;
      if (!box.isEmpty()) {
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        box.getCenter(center);
        box.getSize(size);
        offset.set(-center.x, -box.min.y, -center.z);
        height = Math.max(0.1, size.y);
      }

      const normMatrix = new THREE.Matrix4().makeTranslation(offset.x, offset.y, offset.z);
      const bakedMatrix = new THREE.Matrix4();
      const submeshes: CustomFoliageSubmeshTemplate[] = [];

      root.traverse((obj) => {
        if (!obj.visible) return;
        if (
          obj.userData?.isJyx2Outline ||
          obj.userData?.isJyx2GhostDepth ||
          obj.userData?.isShadowsOnly ||
          obj.userData?.isJyx2Lightbeam
        ) {
          return;
        }
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;

        bakedMatrix.multiplyMatrices(normMatrix, mesh.matrixWorld);
        const geo = mesh.geometry.clone();
        geo.applyMatrix4(bakedMatrix);
        if (!geo.getAttribute('normal')) {
          geo.computeVertexNormals();
        }
        geo.computeBoundingBox();
        geo.computeBoundingSphere();

        const isMultiMat = Array.isArray(mesh.material) && mesh.material.length > 1;
        const rawList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const clonedRawMats = rawList.map((m) => {
          const base = m ? m.clone() : new THREE.MeshLambertMaterial({ color: 0x5c8a47 });
          base.userData = {
            ...(m?.userData ?? {}),
            _sharedCachedMaterial: false,
            jyx3AutoHeight: height,
          };
          return base;
        });
        if (clonedRawMats.length === 0) {
          const fallback = new THREE.MeshLambertMaterial({ color: 0x5c8a47 });
          fallback.userData = { _sharedCachedMaterial: false, jyx3AutoHeight: height };
          clonedRawMats.push(fallback);
        }

        const localBox = geo.boundingBox ? geo.boundingBox.clone() : new THREE.Box3();
        const localSphere = geo.boundingSphere ? geo.boundingSphere.clone() : new THREE.Sphere();
        submeshes.push({
          geometry: geo,
          rawMaterials: clonedRawMats,
          isMultiMat,
          castShadow: height >= 1.1,
          localBox,
          localSphere,
        });
      });

      disposeObjectSubtree(root);
      if (submeshes.length === 0) return null;

      if (resolvedCustomTemplates.size >= MAX_CUSTOM_FOLIAGE_TEMPLATES) {
        const oldestKey = resolvedCustomTemplates.keys().next().value;
        if (oldestKey !== undefined) {
          const evicted = resolvedCustomTemplates.get(oldestKey);
          resolvedCustomTemplates.delete(oldestKey);
          if (evicted) {
            for (const s of evicted.submeshes) {
              s.geometry.dispose();
              for (const m of s.rawMaterials) m.dispose();
            }
          }
        }
      }

      const tpl: CustomFoliageModelTemplate = { submeshes, height };
      resolvedCustomTemplates.set(key, tpl);
      return tpl;
    })
    .catch((err) => {
      console.warn(`[FoliageScatterSystem] Failed to load custom foliage model "${gltfUrl}":`, err);
      return null;
    })
    .finally(() => {
      inflightCustomTemplates.delete(key);
    });

  inflightCustomTemplates.set(key, task);
  return task;
}

function createProceduralFoliageTexture(preset: FoliageSpeciesPreset): THREE.CanvasTexture {
  const existing = cachedSpeciesTextures.get(preset.id);
  if (existing) return existing;

  const size = 128;
  const canvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!canvas) {
    const fallback = new THREE.DataTexture(
      new Uint8Array([90, 140, 65, 255]),
      1,
      1,
      THREE.RGBAFormat
    );
    fallback.needsUpdate = true;
    return fallback as unknown as THREE.CanvasTexture;
  }
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const baseColor = new THREE.Color(preset.swatch);
  const darkHex = `#${baseColor.clone().multiplyScalar(0.62).getHexString()}`;
  const midHex = `#${baseColor.getHexString()}`;
  const lightHex = `#${baseColor.clone().lerp(new THREE.Color('#c8e48e'), 0.32).getHexString()}`;

  if (preset.style === 'bush') {
    const blobs: Array<[number, number, number, string]> = [
      [64, 86, 36, darkHex],
      [42, 78, 28, darkHex],
      [86, 78, 28, darkHex],
      [64, 66, 34, midHex],
      [40, 62, 24, midHex],
      [88, 62, 24, midHex],
      [54, 48, 22, lightHex],
      [76, 48, 22, lightHex],
      [64, 40, 20, lightHex],
    ];
    for (const [cx, cy, r, col] of blobs) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2;
      const dist = 28 + (i % 3) * 7;
      ctx.fillStyle = i % 2 === 0 ? lightHex : midHex;
      ctx.beginPath();
      ctx.ellipse(
        64 + Math.cos(ang) * dist,
        66 + Math.sin(ang) * (dist * 0.72),
        10,
        6,
        ang,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  } else if (preset.style === 'fern') {
    const fronds = [-0.85, -0.52, -0.2, 0.2, 0.52, 0.85];
    for (let f = 0; f < fronds.length; f++) {
      const lean = fronds[f];
      ctx.strokeStyle = f % 2 === 0 ? midHex : lightHex;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(64, 124);
      const tipX = 64 + lean * 52;
      const tipY = 22 + Math.abs(lean) * 28;
      const ctrlX = 64 + lean * 24;
      const ctrlY = 54;
      ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
      ctx.stroke();

      for (let t = 0.18; t <= 0.92; t += 0.12) {
        const inv = 1 - t;
        const px = inv * inv * 64 + 2 * inv * t * ctrlX + t * t * tipX;
        const py = inv * inv * 124 + 2 * inv * t * ctrlY + t * t * tipY;
        const leafLen = (1 - t * 0.65) * 14;
        ctx.fillStyle = t > 0.6 ? lightHex : f % 2 === 0 ? midHex : darkHex;
        ctx.beginPath();
        ctx.ellipse(px - leafLen * 0.6, py, leafLen * 0.65, 3.6, -0.4 + lean * 0.4, 0, Math.PI * 2);
        ctx.ellipse(px + leafLen * 0.6, py, leafLen * 0.65, 3.6, 0.4 + lean * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    const bladeCount = preset.style === 'tall_grass' ? 13 : 16;
    for (let i = 0; i < bladeCount; i++) {
      const frac = i / Math.max(1, bladeCount - 1);
      const bx = 22 + frac * 84 + Math.sin(i * 4.3) * 4;
      const lean = (frac - 0.5) * 44 + Math.cos(i * 7.1) * 14;
      const topY =
        preset.style === 'tall_grass'
          ? 8 + (i % 3) * 11
          : 26 + (i % 4) * 12;
      const w = preset.style === 'tall_grass' ? 5.5 : 6.2;
      const grad = ctx.createLinearGradient(bx, 126, bx + lean, topY);
      grad.addColorStop(0, darkHex);
      grad.addColorStop(0.55, midHex);
      grad.addColorStop(1, lightHex);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(bx - w * 0.5, 126);
      ctx.quadraticCurveTo(bx + lean * 0.42 - w * 0.25, (126 + topY) * 0.5, bx + lean, topY);
      ctx.quadraticCurveTo(bx + lean * 0.42 + w * 0.25, (126 + topY) * 0.5, bx + w * 0.5, 126);
      ctx.closePath();
      ctx.fill();
    }

    if (preset.style === 'flower') {
      const bloomCol = preset.accentSwatch ?? '#f3cb46';
      const centers: Array<[number, number, number]> = [
        [36, 42, 10],
        [64, 28, 12],
        [90, 44, 10],
        [50, 56, 9],
        [78, 58, 9],
      ];
      for (const [fx, fy, fr] of centers) {
        ctx.fillStyle = bloomCol;
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(fx + Math.cos(a) * fr * 0.58, fy + Math.sin(a) * fr * 0.58, fr * 0.48, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = bloomCol === '#f3cb46' ? '#b86e14' : '#f4d35e';
        ctx.beginPath();
        ctx.arc(fx, fy, fr * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedSpeciesTextures.set(preset.id, tex);
  return tex;
}

/**
 * Builds a 3-plane star-crossed card geometry (12 verts, 6 tris) anchored at `y = 0`
 * with upward normals so stylized directional lighting matches surrounding terrain seamlessly.
 */
function createCrossedCardGeometry(preset: FoliageSpeciesPreset): THREE.BufferGeometry {
  const existing = cachedSpeciesGeoms.get(preset.id);
  if (existing) return existing;

  const w = preset.baseWidth;
  const h = preset.baseHeight;
  const hw = w * 0.5;
  const planes = 3;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let p = 0; p < planes; p++) {
    const ang = (p / planes) * Math.PI;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const baseV = p * 4;
    const tilt = preset.style === 'bush' ? 0.12 : 0.06;
    const x0 = -hw * ca;
    const z0 = -hw * sa;
    const x1 = hw * ca;
    const z1 = hw * sa;
    positions.push(
      x0, 0, z0,
      x1, 0, z1,
      x1 * (1 - tilt), h, z1 * (1 - tilt),
      x0 * (1 - tilt), h, z0 * (1 - tilt)
    );
    for (let k = 0; k < 4; k++) {
      normals.push(0, 1, 0);
    }
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(baseV, baseV + 1, baseV + 2, baseV, baseV + 2, baseV + 3);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeBoundingSphere();
  cachedSpeciesGeoms.set(preset.id, geom);
  return geom;
}

export interface FoliagePickHit {
  x: number;
  y: number;
  z: number;
  speciesId: string;
  instanceIndex: number;
  distance: number;
}

export class FoliageScatterSystem {
  public readonly group = new THREE.Group();
  private layerMeshes: THREE.InstancedMesh[] = [];
  private pickableLayers: Array<{
    layer: FoliageLayer;
    localBox: THREE.Box3;
    localSphere: THREE.Sphere;
  }> = [];
  private ownedMaterials: THREE.Material[] = [];
  private registeredWindRefs: Array<{ uTime: { value: number }; uWindStrength: { value: number } }> = [];
  private matAnims?: MaterialAnimationContext;
  private readonly enableOcclusionCutout: boolean;
  private lastConfig: SceneFoliageConfig | null = null;
  private disposed = false;
  private syncSeq = 0;

  constructor(
    matAnims?: MaterialAnimationContext,
    opts?: { enableOcclusionCutout?: boolean }
  ) {
    this.matAnims = matAnims;
    this.enableOcclusionCutout = opts?.enableOcclusionCutout ?? true;
    this.group.name = 'NativeScatteredFoliage';
  }

  private unregisterWindRefs(): void {
    if (!this.matAnims || this.registeredWindRefs.length === 0) return;
    const drop = new Set(this.registeredWindRefs);
    const list = this.matAnims.windMaterials;
    for (let i = list.length - 1; i >= 0; i--) {
      if (drop.has(list[i])) list.splice(i, 1);
    }
    this.registeredWindRefs = [];
  }

  public getGroundFoliageMaterials(): THREE.Material[] {
    return this.ownedMaterials;
  }

  private clearMeshes(): void {
    this.unregisterWindRefs();
    for (const mesh of this.layerMeshes) {
      this.group.remove(mesh);
      if (mesh.customDepthMaterial) mesh.customDepthMaterial.dispose();
      if (mesh.customDistanceMaterial) mesh.customDistanceMaterial.dispose();
      mesh.dispose();
    }
    this.layerMeshes = [];
    this.pickableLayers = [];
    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials = [];
  }

  /**
   * Ray-picks the nearest rendered foliage instance (custom 3D tree canopy/trunk or crossed-card bush)
   * strictly closer than `maxDistance`, so the eraser snaps to the tree actually under the cursor (#1573).
   */
  public pickInstance(raycaster: THREE.Raycaster, maxDistance = Infinity): FoliagePickHit | null {
    if (this.pickableLayers.length === 0) return null;
    const ray = raycaster.ray;
    let best: FoliagePickHit | null = null;
    let bestDist = maxDistance;
    const sphereCenter = new THREE.Vector3();
    const worldSphere = new THREE.Sphere();
    const sphereHit = new THREE.Vector3();
    const localRay = new THREE.Ray();
    const localHit = new THREE.Vector3();
    const worldHit = new THREE.Vector3();

    for (const entry of this.pickableLayers) {
      const { layer, localBox, localSphere } = entry;
      for (let i = 0; i < layer.instances.length; i++) {
        const [x, y, z, rotY, rawScale] = layer.instances[i];
        const s = Math.max(0.2, Math.min(4.0, rawScale || 1));
        const baseY = y - 0.02;

        // Coarse bounding-sphere reject (handles rotated instances safely)
        const cosR = Math.cos(rotY);
        const sinR = Math.sin(rotY);
        const scx = localSphere.center.x * s;
        const scy = localSphere.center.y * s;
        const scz = localSphere.center.z * s;
        sphereCenter.set(
          x + scx * cosR + scz * sinR,
          baseY + scy,
          z - scx * sinR + scz * cosR
        );
        worldSphere.set(sphereCenter, Math.max(0.2, localSphere.radius * s * 1.05));
        if (!ray.intersectSphere(worldSphere, sphereHit)) continue;
        const approxDist = ray.origin.distanceTo(sphereCenter) - worldSphere.radius;
        if (approxDist >= bestDist) continue;

        // Fine local-space AABB test
        const ox = ray.origin.x - x;
        const oy = ray.origin.y - baseY;
        const oz = ray.origin.z - z;
        const invS = 1 / s;
        localRay.origin.set(
          (ox * cosR - oz * sinR) * invS,
          oy * invS,
          (ox * sinR + oz * cosR) * invS
        );
        const dx = ray.direction.x;
        const dy = ray.direction.y;
        const dz = ray.direction.z;
        localRay.direction.set(
          dx * cosR - dz * sinR,
          dy,
          dx * sinR + dz * cosR
        ).normalize();

        if (!localRay.intersectBox(localBox, localHit)) continue;
        const hx = localHit.x * s;
        const hy = localHit.y * s;
        const hz = localHit.z * s;
        worldHit.set(
          x + hx * cosR + hz * sinR,
          baseY + hy,
          z - hx * sinR + hz * cosR
        );
        const dist = ray.origin.distanceTo(worldHit);
        if (dist < bestDist) {
          bestDist = dist;
          best = {
            x,
            y,
            z,
            speciesId: layer.speciesId,
            instanceIndex: i,
            distance: dist,
          };
        }
      }
    }
    return best;
  }

  public sync(config?: SceneFoliageConfig | null): void {
    if (this.disposed) return;
    this.lastConfig = config ?? null;
    const mySeq = ++this.syncSeq;

    this.clearMeshes();

    const layers: FoliageLayer[] = config?.layers ?? [];
    if (layers.length === 0) return;

    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();
    const missingCustomUrls = new Set<string>();

    for (const layer of layers) {
      if (!layer.instances?.length) continue;
      const count = layer.instances.length;

      // Custom 3D model foliage layer (#1549)
      if (layer.gltfUrl) {
        const key = getCustomTemplateCacheKey(layer.gltfUrl);
        const tpl = resolvedCustomTemplates.get(key);
        if (tpl && tpl.submeshes.length > 0) {
          const unionBox = new THREE.Box3();
          for (const sub of tpl.submeshes) {
            if (!sub.geometry.boundingBox) sub.geometry.computeBoundingBox();
            if (sub.geometry.boundingBox) unionBox.union(sub.geometry.boundingBox);
          }
          if (!unionBox.isEmpty()) {
            const localSphere = unionBox.getBoundingSphere(new THREE.Sphere());
            this.pickableLayers.push({ layer, localBox: unionBox, localSphere });
          }
          const tint = layer.colorTint ? new THREE.Color(layer.colorTint) : null;
          const isGroundFoliage = tpl.height < 2.2;
          for (let sIdx = 0; sIdx < tpl.submeshes.length; sIdx++) {
            const sub = tpl.submeshes[sIdx];
            // Clone raw unconverted materials BEFORE applyNativeWuxiaMaterials so onBeforeCompile
            // (wind sway + occlusion cutout + stylized shading) is never stripped!
            const rawClones = sub.rawMaterials.map((rm) => {
              const c = rm.clone();
              c.userData = { ...(rm.userData ?? {}), _sharedCachedMaterial: false };
              if (tint && 'color' in c && (c as THREE.MeshLambertMaterial).color) {
                (c as THREE.MeshLambertMaterial).color.multiply(tint);
              }
              return c;
            });

            const explicitCutoutValues = rawClones
              .map((m) => m.userData?.jyx3OcclusionCutout)
              .filter((v): v is boolean => typeof v === 'boolean');
            const allowCutout = explicitCutoutValues.includes(true)
              ? true
              : explicitCutoutValues.length > 0 && explicitCutoutValues.every((v) => v === false)
                ? false
                : tpl.height >= 1.2;

            const instMat: THREE.Material | THREE.Material[] = sub.isMultiMat
              ? rawClones
              : rawClones[0];

            const inst = new THREE.InstancedMesh(sub.geometry, instMat, count);
            inst.name = `ScatteredCustomFoliage_${layer.speciesId}_${sIdx}`;

            applyNativeWuxiaMaterials(inst, {
              defaultShader: 'static',
              enableOutlines: false,
              maxAnisotropy: 4,
              viewTarget:
                this.enableOcclusionCutout && allowCutout ? this.matAnims?.viewTarget : undefined,
              cutoutWeight:
                this.enableOcclusionCutout && allowCutout ? this.matAnims?.cutoutWeight : undefined,
              actorScale:
                this.enableOcclusionCutout && allowCutout ? this.matAnims?.actorScale : undefined,
              onShaderCreated: (_m, refs) => {
                if (this.matAnims && refs.uTime && refs.uWindStrength) {
                  const entry = { uTime: refs.uTime, uWindStrength: refs.uWindStrength };
                  this.matAnims.windMaterials.push(entry);
                  this.registeredWindRefs.push(entry);
                }
              },
            });

            const finalMats = Array.isArray(inst.material) ? inst.material : [inst.material];
            for (const fm of finalMats) {
              if (!fm) continue;
              fm.userData = {
                ...(fm.userData ?? {}),
                // Only low shrubs/grass hide under snow and are skipped by occlusion checks.
                // Tall custom trees keep their native shader kind so they cast & trigger cutout!
                ...(isGroundFoliage ? { jyx3GroundFoliage: true } : {}),
                ...(tpl.height < 1.2 && fm.userData?.jyx3OcclusionCutout !== true
                  ? { jyx2Converted: 'grass' }
                  : {}),
              };
              this.ownedMaterials.push(fm);
            }

            inst.castShadow = sub.castShadow;
            inst.receiveShadow = true;
            inst.frustumCulled = false;
            inst.raycast = NOOP_RAYCAST;
            inst.userData._jyx3StaticBatch = true;
            inst.userData.isLandscapeDetail = true;
            if (allowCutout) {
              const occBounds: InstancedOccluderBounds = {
                localBox: sub.localBox,
                localSphere: sub.localSphere,
              };
              inst.userData.jyx3InstancedOccluder = occBounds;
            }

            for (let i = 0; i < count; i++) {
              const [x, y, z, rotY, scale] = layer.instances[i];
              dummy.position.set(x, y - 0.02, z);
              dummy.rotation.set(0, rotY, 0);
              const s = Math.max(0.2, Math.min(4.0, scale || 1));
              dummy.scale.set(s, s, s);
              dummy.updateMatrix();
              inst.setMatrixAt(i, dummy.matrix);

              const shade =
                0.92 + ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.14;
              tmpColor.setRGB(shade, shade, shade);
              inst.setColorAt(i, tmpColor);
            }
            inst.instanceMatrix.needsUpdate = true;
            if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
            inst.computeBoundingSphere();

            this.group.add(inst);
            this.layerMeshes.push(inst);
          }
          continue;
        }
        // Trigger async template load; fall through to render lightweight bush placeholder while loading
        missingCustomUrls.add(layer.gltfUrl);
      }

      const preset =
        FOLIAGE_SPECIES_MAP.get(layer.speciesId) ??
        FOLIAGE_SPECIES_MAP.get(layer.gltfUrl ? 'bush_low' : 'grass_short')!;
      const geom = createCrossedCardGeometry(preset);
      const tex = createProceduralFoliageTexture(preset);
      const mat = new THREE.MeshLambertMaterial({
        name: `FoliageScatter_${layer.speciesId}`,
        map: tex,
        color: layer.colorTint ? new THREE.Color(layer.colorTint) : new THREE.Color(0xffffff),
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        transparent: false,
      });
      patchStylizedWuxiaLambert(mat, {
        mode: 'lambert',
        surface: 'canopy',
        wrap: 0.25,
        brightness: 1.04,
        normalLift: 0.72,
        windSway: true,
        onUniforms: (refs) => {
          if (this.matAnims && refs.uTime && refs.uWindStrength) {
            const entry = { uTime: refs.uTime, uWindStrength: refs.uWindStrength };
            this.matAnims.windMaterials.push(entry);
            this.registeredWindRefs.push(entry);
          }
        },
      });
      mat.userData.jyx2Converted = 'grass';
      mat.userData.jyx3GroundFoliage = true;
      this.ownedMaterials.push(mat);

      const inst = new THREE.InstancedMesh(geom, mat, count);
      inst.name = `ScatteredFoliage_${layer.speciesId}`;
      inst.castShadow = false;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      inst.raycast = NOOP_RAYCAST;
      inst.userData._jyx3StaticBatch = true;
      inst.userData.isLandscapeDetail = true;

      for (let i = 0; i < count; i++) {
        const [x, y, z, rotY, scale] = layer.instances[i];
        dummy.position.set(x, y - 0.02, z);
        dummy.rotation.set(0, rotY, 0);
        const s = Math.max(0.2, Math.min(4.0, scale || 1));
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);

        const shade =
          0.9 + ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.18;
        tmpColor.setRGB(shade, shade, shade);
        inst.setColorAt(i, tmpColor);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

      this.group.add(inst);
      this.layerMeshes.push(inst);
      if (!geom.boundingBox) geom.computeBoundingBox();
      if (geom.boundingBox) {
        const localBox = geom.boundingBox.clone();
        const localSphere = localBox.getBoundingSphere(new THREE.Sphere());
        this.pickableLayers.push({ layer, localBox, localSphere });
      }
    }

    if (missingCustomUrls.size > 0) {
      trackPendingAsset(
        Promise.all(Array.from(missingCustomUrls).map((u) => ensureCustomFoliageTemplate(u))).then(
          (results) => {
            if (this.disposed || this.syncSeq !== mySeq) return;
            if (results.some(Boolean) && this.lastConfig) {
              this.sync(this.lastConfig);
            }
          }
        )
      );
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.lastConfig = null;
    this.clearMeshes();
  }
}
