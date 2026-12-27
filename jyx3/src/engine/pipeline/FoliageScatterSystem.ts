/**
 * GPU-instanced scattered foliage renderer (#1545).
 * Renders each vegetation species as a single zero-collision `THREE.InstancedMesh`
 * with stylized wuxia shading, vertex wind sway, and automatic winter snow hiding
 * (`mat.userData.jyx3GroundFoliage = true`).
 */

import * as THREE from 'three';
import {
  FOLIAGE_SPECIES_MAP,
  type FoliageSpeciesPreset,
} from '../../core/editor/foliageBrush';
import type { FoliageLayer, SceneFoliageConfig } from '../../core/schema/modSchema';
import {
  patchStylizedWuxiaLambert,
  type MaterialAnimationContext,
} from './NativeMaterialSystem';

const NOOP_RAYCAST = (): void => {};

const cachedSpeciesTextures = new Map<string, THREE.CanvasTexture>();
const cachedSpeciesGeoms = new Map<string, THREE.BufferGeometry>();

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
    // Layered leafy shrub dome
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
    // Tiny leaf notches around silhouette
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
    // Arching fern fronds radiating from base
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

      // Leaflets along frond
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
    // Grass / tall grass / wildflower blades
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
  const planes = preset.style === 'bush' ? 3 : 3;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let p = 0; p < planes; p++) {
    const ang = (p / planes) * Math.PI;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const baseV = p * 4;
    // Slight inward tilt at top for richer overhead camera readability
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
    // Soft upward-biased normals prevent harsh dark back-faces on grass tufts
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

export class FoliageScatterSystem {
  public readonly group = new THREE.Group();
  private layerMeshes = new Map<string, THREE.InstancedMesh>();
  private ownedMaterials: THREE.MeshLambertMaterial[] = [];
  private registeredWindRefs: Array<{ uTime: { value: number }; uWindStrength: { value: number } }> = [];
  private matAnims?: MaterialAnimationContext;

  constructor(matAnims?: MaterialAnimationContext) {
    this.matAnims = matAnims;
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

  public sync(config?: SceneFoliageConfig | null): void {
    // Clear previous instanced meshes cleanly (textures & shared geometries stay cached)
    this.unregisterWindRefs();
    for (const mesh of this.layerMeshes.values()) {
      this.group.remove(mesh);
      mesh.dispose();
    }
    this.layerMeshes.clear();
    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials = [];

    const layers: FoliageLayer[] = config?.layers ?? [];
    if (layers.length === 0) return;

    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();

    for (const layer of layers) {
      if (!layer.instances?.length) continue;
      const preset =
        FOLIAGE_SPECIES_MAP.get(layer.speciesId) ??
        FOLIAGE_SPECIES_MAP.get('grass_short')!;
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

      const count = layer.instances.length;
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

        // Subtle deterministic brightness variation per tuft (0.88..1.08)
        const shade = 0.9 + ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.18;
        tmpColor.setRGB(shade, shade, shade);
        inst.setColorAt(i, tmpColor);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

      this.group.add(inst);
      this.layerMeshes.set(layer.speciesId, inst);
    }
  }

  public dispose(): void {
    this.unregisterWindRefs();
    for (const mesh of this.layerMeshes.values()) {
      this.group.remove(mesh);
      mesh.dispose();
    }
    this.layerMeshes.clear();
    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials = [];
  }
}
