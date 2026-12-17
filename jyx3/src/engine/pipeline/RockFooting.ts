import * as THREE from 'three';
import { retainSceneTextures } from '../core/AssetCache';
import { terrainGrid } from './TerrainGrid';

type Grid = NonNullable<ReturnType<typeof terrainGrid>>;
interface Floor {
  heights: THREE.DataTexture;
  // Signed inverse extents also handle mirrored X/Z axes.
  rect: THREE.Vector4;
  base: THREE.Vector2;
}

const floors = new WeakMap<THREE.Mesh, Floor>();

function fill(floor: Floor, grid: Grid): void {
  const { side, x0, z0, dx, dz, elevation } = grid;
  const zero = elevation(0);
  floor.rect.set(x0, z0, 1 / (side * dx), 1 / (side * dz));
  floor.base.set(zero, 0.5 / side);
  const data = floor.heights.image.data as Uint16Array;
  for (let i = 0; i < grid.count; ++i) data[i] = THREE.DataUtils.toHalfFloat(elevation(i) - zero);
  floor.heights.needsUpdate = true;
}

/** Only the thin earth aprons use this field. Keep boulders and cliff walls solid. */
export function rockFloor(terrain: THREE.Mesh, materialName: string): Floor | undefined {
  if (!/^UnderRock_[12]$/i.test(materialName)) return;
  const cached = floors.get(terrain);
  if (cached) return cached;
  const grid = terrainGrid(terrain);
  if (!grid) return;
  const heights = new THREE.DataTexture(
    new Uint16Array(grid.count), grid.side, grid.side, THREE.RedFormat, THREE.HalfFloatType
  );
  heights.name = 'Rock footing heights';
  heights.magFilter = heights.minFilter = THREE.LinearFilter;
  const floor = { heights, rect: new THREE.Vector4(), base: new THREE.Vector2() };
  fill(floor, grid);
  floors.set(terrain, floor);
  retainSceneTextures(terrain, [heights]);
  return floor;
}

export function updateRockFloor(terrain: THREE.Mesh): void {
  const floor = floors.get(terrain);
  if (!floor) return;
  const grid = terrainGrid(terrain);
  if (grid && grid.side === floor.heights.image.width) fill(floor, grid);
}

/** Reveal the actual ground through the feathered edge, including shadows,
 * path junctions and editor paint. Keep depth writes and the original mesh
 * for occlusion, picking and surface snapping. */
export function blendRockFooting(mat: THREE.Material, floor: Floor): void {
  const compile = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.transparent = true;
  mat.forceSinglePass = true;
  mat.customProgramCacheKey = () => key + ':rock-foot';
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    shader.uniforms.uFootHeights = { value: floor.heights };
    shader.uniforms.uFootRect = { value: floor.rect };
    shader.uniforms.uFootBase = { value: floor.base };
    shader.fragmentShader = /* glsl */ `
uniform sampler2D uFootHeights;
uniform vec4 uFootRect;
uniform vec2 uFootBase;
` + shader.fragmentShader.replace('#include <alphatest_fragment>', /* glsl */ `
#include <alphatest_fragment>
    vec2 footUV = (vJyxPaintPos.xz - uFootRect.xy) * uFootRect.zw + uFootBase.y;
    float floorY = texture2D(uFootHeights, footUV).r + uFootBase.x;
    vec3 edgePigment = texture2D(uBrush, vJyxPaintPos.xz * 0.206).rgb - 0.5;
    float h = (vJyxPaintPos.y - floorY) * clamp(1. + dot(edgePigment, vec3(1.3, .94, .52)), .43, 1.86);
    float cover = .34 * smoothstep(.008, .029, h) + .66 * smoothstep(.018, .155, h);
    if (cover < .003) discard;
    diffuseColor.a *= cover;
`);
  };
}
