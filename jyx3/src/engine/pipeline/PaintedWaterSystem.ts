/**
 * Dynamic painted water surface renderer (#1550).
 * Generates a smooth, seamless water mesh from sparse `SceneWaterConfig.cells`
 * reusing the stylized `createNativeWaterMaterial` shader registered with `NativeWaterSystem`.
 */

import * as THREE from 'three';
import {
  getEffectiveWaterBounds,
  hasAnyPaintedWater,
} from '../../core/editor/waterBrush';
import type { SceneWaterConfig } from '../../core/schema/modSchema';
import { createNativeWaterMaterial, type NativeWaterSystem } from './NativeWaterSystem';

const NOOP_RAYCAST = (): void => {};

export class PaintedWaterSystem {
  public readonly group = new THREE.Group();
  private waterMesh: THREE.Mesh | null = null;
  private waterMat: THREE.ShaderMaterial | null = null;
  private waterSystem: NativeWaterSystem;
  private isWorldMap: boolean;

  constructor(waterSystem: NativeWaterSystem, isWorldMap = false) {
    this.waterSystem = waterSystem;
    this.isWorldMap = isWorldMap;
    this.group.name = 'NativePaintedWater';
  }

  private ensureMaterial(config: SceneWaterConfig): THREE.ShaderMaterial {
    if (!this.waterMat) {
      this.waterMat = createNativeWaterMaterial({
        name: 'Jyx3PaintedWaterMat',
        deepColor: config.deepColor || '#143c5e',
        shallowColor: config.shallowColor || '#3c8ca8',
        opacity: config.opacity ?? 0.84,
        isWorldMap: this.isWorldMap,
      });
      this.waterMat.userData.jyx2Converted = 'water';
      this.waterMat.userData.isPaintedWater = true;
      this.waterSystem.register(this.waterMat);
    }
    this.waterMat.uniforms.uDeepColor.value.set(config.deepColor || '#143c5e');
    this.waterMat.uniforms.uShallowColor.value.set(config.shallowColor || '#3c8ca8');
    this.waterMat.uniforms.uOpacity.value = config.opacity ?? 0.84;
    const baseWave = this.isWorldMap ? 0.16 : 0.46;
    this.waterMat.uniforms.uWaveScale.value = baseWave * (config.waveScale ?? 1.0);
    return this.waterMat;
  }

  public sync(config?: SceneWaterConfig | null): void {
    if (!config || !hasAnyPaintedWater(config)) {
      if (this.waterMesh) {
        this.group.remove(this.waterMesh);
        this.waterMesh.geometry.dispose();
        this.waterMesh = null;
      }
      return;
    }

    const mat = this.ensureMaterial(config);
    const b = getEffectiveWaterBounds(config);
    const spanX = b.maxX - b.minX;
    const spanZ = b.maxZ - b.minZ;
    if (spanX <= 1e-4 || spanZ <= 1e-4) return;

    const N = config.gridSize ?? 64;
    const stride = N + 1;
    const stepX = spanX / N;
    const stepZ = spanZ / N;

    // Dense grid of painted water elevations (NaN = absent)
    const gridY = new Float32Array(stride * stride);
    gridY.fill(NaN);
    let minGx = N;
    let maxGx = 0;
    let minGz = N;
    let maxGz = 0;
    let cellCount = 0;

    for (const key in config.cells) {
      const val = config.cells[key];
      if (!Number.isFinite(val)) continue;
      const comma = key.indexOf(',');
      if (comma <= 0) continue;
      const gx = Number(key.slice(0, comma));
      const gz = Number(key.slice(comma + 1));
      if (gx >= 0 && gx <= N && gz >= 0 && gz <= N) {
        gridY[gz * stride + gx] = val;
        if (gx < minGx) minGx = gx;
        if (gx > maxGx) maxGx = gx;
        if (gz < minGz) minGz = gz;
        if (gz > maxGz) maxGz = gz;
        cellCount++;
      }
    }

    if (cellCount === 0) {
      if (this.waterMesh) {
        this.group.remove(this.waterMesh);
        this.waterMesh.geometry.dispose();
        this.waterMesh = null;
      }
      return;
    }

    // Include 1-cell border vertices so the water plane tucks smoothly into carved riverbanks
    const extMinGx = Math.max(0, minGx - 1);
    const extMaxGx = Math.min(N, maxGx + 1);
    const extMinGz = Math.max(0, minGz - 1);
    const extMaxGz = Math.min(N, maxGz + 1);

    const vertIndex = new Int32Array(stride * stride);
    vertIndex.fill(-1);
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const getOrCreateVertex = (gx: number, gz: number, fallbackY: number): number => {
      const idx = gz * stride + gx;
      const existing = vertIndex[idx];
      if (existing >= 0) return existing;

      let y = gridY[idx];
      if (Number.isNaN(y)) {
        // Average immediate painted neighbors so shoreline edges stay level with adjacent water
        let sum = 0;
        let cnt = 0;
        for (let dz = -1; dz <= 1; dz++) {
          const nz = gz + dz;
          if (nz < 0 || nz > N) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = gx + dx;
            if (nx < 0 || nx > N) continue;
            const ny = gridY[nz * stride + nx];
            if (!Number.isNaN(ny)) {
              sum += ny;
              cnt++;
            }
          }
        }
        y = cnt > 0 ? sum / cnt : fallbackY;
      }

      const vi = positions.length / 3;
      const wx = b.minX + gx * stepX;
      const wz = b.minZ + gz * stepZ;
      positions.push(wx, y, wz);
      normals.push(0, 1, 0);
      uvs.push(gx / N, gz / N);
      vertIndex[idx] = vi;
      return vi;
    };

    for (let gz = extMinGz; gz < extMaxGz; gz++) {
      for (let gx = extMinGx; gx < extMaxGx; gx++) {
        const y00 = gridY[gz * stride + gx];
        const y10 = gridY[gz * stride + (gx + 1)];
        const y01 = gridY[(gz + 1) * stride + gx];
        const y11 = gridY[(gz + 1) * stride + (gx + 1)];
        const hasAny =
          !Number.isNaN(y00) ||
          !Number.isNaN(y10) ||
          !Number.isNaN(y01) ||
          !Number.isNaN(y11);
        if (!hasAny) continue;

        let fbSum = 0;
        let fbCnt = 0;
        if (!Number.isNaN(y00)) { fbSum += y00; fbCnt++; }
        if (!Number.isNaN(y10)) { fbSum += y10; fbCnt++; }
        if (!Number.isNaN(y01)) { fbSum += y01; fbCnt++; }
        if (!Number.isNaN(y11)) { fbSum += y11; fbCnt++; }
        const fallbackY = fbCnt > 0 ? fbSum / fbCnt : 0;

        const v00 = getOrCreateVertex(gx, gz, fallbackY);
        const v10 = getOrCreateVertex(gx + 1, gz, fallbackY);
        const v01 = getOrCreateVertex(gx, gz + 1, fallbackY);
        const v11 = getOrCreateVertex(gx + 1, gz + 1, fallbackY);
        indices.push(v00, v01, v10, v10, v01, v11);
      }
    }

    if (indices.length === 0) {
      if (this.waterMesh) {
        this.group.remove(this.waterMesh);
        this.waterMesh.geometry.dispose();
        this.waterMesh = null;
      }
      return;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeBoundingSphere();

    if (this.waterMesh) {
      this.waterMesh.geometry.dispose();
      this.waterMesh.geometry = geo;
      this.waterMesh.material = mat;
    } else {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'PaintedWaterSurfaceMesh';
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      mesh.raycast = NOOP_RAYCAST;
      mesh.userData.isNativeWater = true;
      mesh.userData.isPaintedWater = true;
      this.waterMesh = mesh;
      this.group.add(mesh);
    }
  }

  public dispose(): void {
    if (this.waterMesh) {
      this.group.remove(this.waterMesh);
      this.waterMesh.geometry.dispose();
      this.waterMesh = null;
    }
    if (this.waterMat) {
      this.waterMat.dispose();
      this.waterMat = null;
    }
  }
}
