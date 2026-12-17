import * as THREE from 'three';
import { terrainGrid } from './TerrainGrid';

export interface ShoreField {
  mask: THREE.DataTexture;
  worldToUv: THREE.Vector4;
  /** Offsets applied by the vertex shader only. Picking and nav keep the exported surface. */
  offsets: Float32Array;
}

/**
 * Reconstruct the waterline from a regular exported height grid. Reject arbitrary
 * MOD meshes, rotated grids and holes rather than guessing at their layout.
 */
export function buildShoreField(terrain: THREE.Mesh, waterY: number): ShoreField | null {
  if (!Number.isFinite(waterY)) return null;
  const grid = terrainGrid(terrain);
  if (!grid) return null;
  const { side, count, x0, z0, dx, dz, dy, elevation } = grid;
  const land = new Uint8Array(count);
  let dryCount = 0;
  for (let i = 0; i < count; i++) {
    if (elevation(i) >= waterY) {
      land[i] = 1;
      dryCount++;
    }
  }
  if (dryCount === 0 || dryCount === count) return null;

  // Two small binomial filters produce a stable band of shallow water. No
  // camera depth pass, readback or packaged shoreline texture is required.
  const coverage = new Uint8Array(count);
  const offsets = new Float32Array(count);
  const blur = new Float32Array(count);
  for (let y = 0; y < side; ++y) {
    for (let x = 0; x < side; ++x) {
      const i = y * side + x;
      const left = x > 0 ? i - 1 : i, right = x < side - 1 ? i + 1 : i;
      const up = y > 0 ? i - side : i, down = y < side - 1 ? i + side : i;
      const neighbours = land[left] + land[right] + land[up] + land[down];
      blur[i] = (neighbours + 4 * land[i]) * 0.125;
    }
  }
  for (let y = 0; y < side; ++y) {
    for (let x = 0; x < side; ++x) {
      const i = y * side + x;
      let sum = 0, weight = 0, touchesLand = false;
      for (let v = -1; v <= 1; ++v) {
        for (let u = -1; u <= 1; ++u) {
          if (x + u < 0 || x + u >= side || y + v < 0 || y + v >= side) continue;
          const j = i + v * side + u;
          const w = (2 - Math.abs(u)) * (2 - Math.abs(v));
          sum += blur[j] * w;
          weight += w;
          if (land[j]) touchesLand = true;
        }
      }
      coverage[i] = Math.round(255 * sum / weight);
      // Extend the submerged shelf up to the contour. Leave all dry vertices
      // fixed so characters, bridge heads and trees still meet the ground.
      if (!land[i] && touchesLand) {
        offsets[i] = Math.max(0, waterY - 0.005 - elevation(i)) / dy;
      }
    }
  }
  const mask = new THREE.DataTexture(coverage, side, side, THREE.RedFormat);
  mask.magFilter = mask.minFilter = THREE.LinearFilter;
  mask.needsUpdate = true;
  const scaleX = 1 / (side * dx);
  const scaleZ = 1 / (side * dz);
  const worldToUv = new THREE.Vector4(scaleX, scaleZ,
    0.5 / side - x0 * scaleX,
    0.5 / side - z0 * scaleZ);
  return { mask, worldToUv, offsets };
}

export function attachShoreline(
  terrain: THREE.Mesh, water: THREE.ShaderMaterial, waterY: number, adjustShelf = true
): void {
  const mat = terrain.material;
  if (!(mat instanceof THREE.MeshLambertMaterial) || !mat.userData.terrainTiles ||
      !water.uniforms.uShore || water.uniforms.uHasShore?.value || !water.uniforms.uShoreUv) return;
  const field = buildShoreField(terrain, waterY);
  if (!field) return;
  water.uniforms.uShore.value = field.mask;
  water.uniforms.uShoreUv.value.copy(field.worldToUv);
  water.uniforms.uHasShore.value = 1;
  water.addEventListener('dispose', () => field.mask.dispose());
  // Small maps can have several pools at different heights. Only their
  // water colour follows the bank. Keep their terrain and bridge heads intact.
  if (!adjustShelf) return;
  terrain.geometry.setAttribute('shoreOffset', new THREE.BufferAttribute(field.offsets, 1));
  const compile = mat.onBeforeCompile.bind(mat);
  const cacheKey = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => cacheKey + ':shore';
  mat.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    shader.uniforms.uShore = water.uniforms.uShore;
    shader.uniforms.uShoreUv = water.uniforms.uShoreUv;
    shader.vertexShader = 'attribute float shoreOffset;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += shoreOffset;'
    );
    shader.fragmentShader = 'uniform sampler2D uShore; uniform vec4 uShoreUv;\n' + shader.fragmentShader.replace(
      '#include <specularmap_fragment>', /* glsl */ `
        vec2 shoreUv = vJyxPaintPos.xz * uShoreUv.xy + uShoreUv.zw;
        float shore = texture2D(uShore, shoreUv).r;
        if (shore < 0.53) discard;
        float bank = 1. - smoothstep(0.55, 0.9, shore);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.33, 0.27, 0.15), bank * 0.63);
        #include <specularmap_fragment>
      `
    );
  };
}
