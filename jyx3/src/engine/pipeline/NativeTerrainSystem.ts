import * as THREE from 'three';
import {
  buildTerrainHeightDeltaGrid,
  getEffectiveTerrainLayers,
  hasAnyTerrainPaintWeights,
  packTerrainSplatBuffers,
  sampleTerrainHeightDeltaFast,
} from '../../core/editor/terrainBrush';
import { getRuntimeAssetContextVersion } from '../../assets/assetResolver';
import type { TerrainBounds, TerrainEditConfig } from '../../core/schema/modSchema';
import {
  fetchSceneMeta,
  loadCachedTexture,
  loadSceneGlb,
  releaseSceneTextures,
  retainSceneTextures,
  waitForPendingTextures,
  type SceneTextureFailure,
} from '../core/AssetCache';
import type { GraphicsQuality, Jyx2TerrainSplatMeta } from '../core/types';
import { updateRockFloor } from './RockFooting';
import { terrainGrid } from './TerrainGrid';
import {
  createCustomTerrainPaintAtlasTexture,
  getTerrainPaintAtlasTexture,
} from '../wuxiaTextures';
import {
  patchStylizedWuxiaLambert,
  type NativeShaderUniformRef,
} from './NativeMaterialSystem';

// A number of authored dirt paths stop just before the gate. Only continue
// them when the existing control map paints dirt at the exit marker. Paving,
// rock, water, custom terrain and routes without that layer are untouched.
function gatePath(root: THREE.Object3D, terrain: THREE.Mesh, layers: Jyx2TerrainSplatMeta['layers']) {
  const path = layers.findIndex(l => l?.url.includes('Tex_Ground_29-Edit_'));
  const grass = layers.findIndex(l => l?.url.includes('Tex_Ground_15_'));
  if (path < 0 || grass < 0 || path > 3 || grass > 3) return;
  const exit = root.getObjectByName('ExitLight');
  const uv = terrain.geometry.getAttribute('uv');
  const grid = exit && uv && terrainGrid(terrain);
  if (!exit || !grid) return;
  const p = exit.getWorldPosition(new THREE.Vector3());
  const y = grid.sample(p.x, p.z);
  if (y === null || Math.abs(y - p.y) > 0.55) return;
  const axis = new THREE.Vector3().setFromMatrixColumn(exit.matrixWorld, 1).normalize();
  if (Math.abs(axis.y) > 0.3) return;
  const last = grid.side - 1;
  const s = (p.x - grid.x0) / (last * grid.dx), t = (p.z - grid.z0) / (last * grid.dz);
  const uvAt = (i: number) => new THREE.Vector2(uv.getX(i), uv.getY(i));
  const a = uvAt(0);
  const center = a.clone().lerp(uvAt(last), s)
    .addScaledVector(uvAt(last * grid.side).sub(a), t);
  return {
    uv: center, axis: new THREE.Vector4(p.x, p.z, axis.x, axis.z),
    grass: 'rgba'[grass], layer: 'rgba'[path], index: path, y,
  };
}

// The main world's road is one horizontal transparent sprite at Y=5.02.
// Its UVs cover the same 480 m square as the terrain, with both axes reversed.
// Read the original ink mask on the ground so it follows the slopes and
// receives the same light, grit, shadows and depth as the surrounding grass.
function worldRoad(scene: THREE.Object3D, protectedSet?: Set<THREE.Object3D>) {
  const road = scene.getObjectByName('道路');
  if (!(road instanceof THREE.Mesh) || road.material.name !== 'Sprite_road' ||
      !road.visible || !road.material.map || protectedSet?.has(road)) return;
  road.visible = false;
  return road.material.map as THREE.Texture;
}

type TerrainTextureErrorHandler = (info: { url: string; resolvedUrl: string; reason: string }) => void;

function loadTerrainMaps(
  splat: Jyx2TerrainSplatMeta,
  onTextureError?: TerrainTextureErrorHandler,
  pending?: Set<Promise<void>>
) {
  if (!splat.splatUrls?.length || !splat.layers?.length) return;
  const fallbackTile = splat.layers.find(l => l?.url)?.url;
  if (!fallbackTile) return;
  const controls = splat.splatUrls.slice(0, 2).map(url =>
    loadCachedTexture(url, { isControlMap: true, onError: onTextureError, pending })
  );
  const layers = splat.layers.slice(0, controls.length * 4);
  const layerMaps = layers.map(l =>
    loadCachedTexture(l?.url || fallbackTile, { repeat: true, onError: onTextureError, pending })
  );
  return { controls, layers, layerMaps };
}

/** Decode control maps and tiles in parallel with the GLB and its shared
 * buffers. Transfer their ownership even on cancellation, before disposal. */
export async function loadSceneWithTerrain(gltfUrl: string, metaUrl?: string, background = false) {
  // A cancelled portal must not hold up an unrelated map's loading screen.
  const isolated = background ? new Set<Promise<void>>() : undefined;
  const pending = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const terrainTextureFailures: SceneTextureFailure[] = [];
  let metaError: string | null = null;
  const onTerrainError: TerrainTextureErrorHandler = (info) => {
    terrainTextureFailures.push({ uri: info.url, url: info.resolvedUrl, reason: info.reason });
  };
  let active = true;
  try {
    const [gltf, meta] = await Promise.all([
      loadSceneGlb(gltfUrl),
      metaUrl ? fetchSceneMeta(metaUrl).then(data => {
        if (active && data.terrainSplat && gltfUrl.startsWith('/assets/jyx2-3d/scenes/')) {
          const maps = loadTerrainMaps(data.terrainSplat, onTerrainError, isolated);
          if (maps) {
            textures.push(...maps.controls, ...maps.layerMaps);
            retainSceneTextures(pending, textures);
          }
        }
        return data;
      }).catch((err: unknown) => {
        metaError = err instanceof Error ? err.message : String(err ?? 'Failed to fetch scene meta');
        return null;
      }) : null,
    ]);
    if (isolated?.size) await waitForPendingTextures(10_000, isolated);
    if (textures.length) retainSceneTextures(gltf.scene, textures);
    return { gltf, meta, metaError, terrainTextureFailures };
  } finally {
    active = false;
    releaseSceneTextures(pending);
  }
}

/** Blend up to eight native tile layers with a world-space painted finish. */
export function upgradeTerrainMaterial(
  terrainMesh: THREE.Mesh,
  splat: Jyx2TerrainSplatMeta,
  isWorldMap = false,
  scene?: THREE.Object3D,
  protectedSet?: Set<THREE.Object3D>,
  onTextureError?: TerrainTextureErrorHandler,
): void {
  const maps = loadTerrainMaps(splat, onTextureError);
  if (!maps) return;
  const { controls, layers, layerMaps } = maps;

  // The exported meadow sets use this specific base layer. Other terrains
  // (including snow and custom layers) retain albedo-based classification.
  const meadow = !isWorldMap && !!splat.layers[0]?.url.includes('Tex_Ground_15_');
  const gate = !isWorldMap && scene ? gatePath(scene, terrainMesh, splat.layers) : undefined;
  const count = layers.length;
  const road = isWorldMap && scene && layers[3]?.url.includes('SGT_Mud_2_') ?
    worldRoad(scene, protectedSet) : undefined;
  const sandPath = isWorldMap && !!scene && layers[0]?.url.includes('Tex_Ground_09_') &&
    layers[1]?.url.includes('SGT_Sand_3_');
  const layerRepeats = layers.map(l => new THREE.Vector2(l?.repeatX || 12, l?.repeatY || 12));
  // Specialise for the actual layers. An unused alpha channel can be opaque
  // on RGB masks. It must neither darken the other layers nor bind a tile.
  const weights = layers.map((_, i) => `w${i < 4 ? 0 : 1}.${'rgba'[i % 4]}`);
  const samples = weights.map((w, i) => `texture2D(uLayer${i}, vMapUv * uRepeats[${i}]).rgb * ${w}`);

  retainSceneTextures(terrainMesh, [...controls, ...layerMaps]);
  const prevMat = terrainMesh.material as THREE.MeshStandardMaterial;
  const map = prevMat?.map ?? layerMaps[0];
  const mat = new THREE.MeshLambertMaterial({
    name: prevMat?.name || 'Jyx3NativeTerrain',
    map,
    side: THREE.FrontSide,
  });

  mat.userData.terrainTiles = layerMaps;
  if (meadow) mat.userData.meadow = { control: controls[0], gate: gate?.axis };
  patchStylizedWuxiaLambert(mat, {
    surface: 'terrain',
    worldScale: isWorldMap,
    mode: 'lambert',
    wrap: isWorldMap ? 0.22 : 0.1,
    brightness: 1.0,
  });
  const baseCompile = mat.onBeforeCompile;
  const baseCacheKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () =>
    `jyx3:v7:terrain_splat_${count}_${isWorldMap}_${meadow}:${gate ? gate.grass + gate.layer : '-'}:${road ? 'road' : sandPath ? 'sand' : '-'}:${baseCacheKey()}`;
  mat.onBeforeCompile = (shader, renderer) => {
    baseCompile(shader, renderer);
    shader.uniforms.uSplat0 = { value: controls[0] };
    if (count > 4) shader.uniforms.uSplat1 = { value: controls[1] };
    if (road) shader.uniforms.uRoad = { value: road };
    layerMaps.forEach((value, i) => { shader.uniforms[`uLayer${i}`] = { value }; });
    shader.uniforms.uRepeats = { value: layerRepeats };
    if (gate) {
      shader.uniforms.uGate = { value: gate.axis };
      shader.uniforms.uOrigin = { value: new THREE.Vector3(gate.uv.x, gate.uv.y, gate.y) };
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_pars_fragment>',
        /* glsl */ `
#include <map_pars_fragment>
uniform sampler2D uSplat0;
${road ? 'uniform sampler2D uRoad;' : ''}
${count > 4 ? 'uniform sampler2D uSplat1;' : ''}
${layers.map((_, i) => `uniform sampler2D uLayer${i};`).join('\n')}
uniform vec2 uRepeats[${count}];
uniform vec4 uGate;
uniform vec3 uOrigin;
`
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
#ifdef USE_MAP
  vec4 w0 = texture2D( uSplat0, vMapUv );
  ${count > 1 ? `
  // Keep original albedo UVs and soften only the paint masks. Combine the
  // fine footprint with a slightly broken, wider one at hard brush borders.
  vec2 margin = texture2D(uBrush, vJyxPaintPos.xz * ${isWorldMap ? '.055' : '.123'}).rg - .5;
  vec2 blendUv = vMapUv + margin * 2.35 / vec2(textureSize(uSplat0, 0));
  w0 = mix(w0, textureLod(uSplat0, blendUv, 1.68), .59);` : ''}
  ${count > 4 ? `
  vec4 w1 = mix(texture2D(uSplat1, vMapUv), textureLod(uSplat1, blendUv, 1.68), .59);` : ''}
  ${sandPath ? `
  // The sample world paints thin trails directly into its sand channel.
  float worn = w0.r * smoothstep(.012, .36, w0.g) * .62;
  w0.rg += vec2(-worn, worn);` : ''}
  float wSum = ${weights.join(' + ')};
  vec3 splatRgb = ${samples.join('\n      + ')};
  ${meadow ? 'jyxGrassCover = wSum > .001 ? w0.r / wSum : -1.;' : ''}
  vec3 baseFallback = ${count >= 8 ? 'texture2D(uLayer0, vMapUv * uRepeats[0]).rgb' : 'texture2D(map, vMapUv).rgb'};
  vec3 finalRgb = mix(baseFallback, splatRgb / max(.001, wSum), smoothstep(.001, .08, wSum));
  ${road ? `
    vec2 roadUv = 1. - vMapUv + margin * .94 / vec2(textureSize(uRoad, 0));
    float trail = texture2D(uRoad, roadUv).a;
    float shoulder = textureLod(uRoad, roadUv, 1.12).a;
    float coverage = smoothstep(.012, .45, mix(trail, shoulder, .46));
    vec3 earth = texture2D(uLayer3, vMapUv * uRepeats[3]).rgb;
    vec3 dirt = earth * vec3(1.4, 1.66, 1.5) + vec3(.077, .049, .024);
    finalRgb = mix(finalRgb, dirt, .96 * coverage);
    if (w0.r > .98 && coverage > 0.) jyxGrassCover = 1. - coverage;` : ''}
  ${gate ? `
    vec2 fromGate = vJyxPaintPos.xz - uGate.xy;
    float along = dot(fromGate, uGate.zw);
    float across = dot(fromGate, vec2(uGate.w, -uGate.z));
    if (abs(across) < 4. && abs(along) < 12.) {
      float path = texture2D(uSplat0, uOrigin.xy).${gate.layer};
      vec2 brush = texture2D(uBrush, vJyxPaintPos.xz * 0.099).rg - 0.5;
      float edge = abs(across + 0.21 * sin(0.51 * along)) + dot(brush, vec2(1.15, 0.54));
      float wear = (1. - smoothstep(1.28, 2.51, edge))
        * (1. - smoothstep(6., 11.7, abs(along) + 1.63 * brush.x))
        * (1. - smoothstep(0.22, 0.64, abs(vJyxPaintPos.y - uOrigin.z)))
        * smoothstep(0.13, 0.63, path) * w0.${gate.grass};
      vec3 dirt = texture2D(uLayer${gate.index}, vMapUv * uRepeats[${gate.index}]).rgb;
      finalRgb = mix(finalRgb, dirt, wear * 0.96);
      ${meadow ? 'jyxGrassCover *= 1. - wear * .96;' : ''}
    }` : ''}
  diffuseColor.rgb *= finalRgb;
#endif
`
      )
      .replace(
        'reflectedLight.directDiffuse += ( dotNL * directLight.color ) * material.diffuseColor;',
        /* glsl */ `reflectedLight.directDiffuse += ( dotNL * directLight.color ) * material.diffuseColor;
	float jyxTerrainSpec = pow( max( 0.0, dot( geometryNormal, normalize( directLight.direction + geometryViewDir ) ) ), 10.0 ) * 0.032;
	reflectedLight.directDiffuse += directLight.color * jyxTerrainSpec;`
      );
  };

  if (!prevMat?.userData?._sharedCachedMaterial) prevMat?.dispose();
  terrainMesh.material = mat;
  terrainMesh.castShadow = false;
  terrainMesh.receiveShadow = true;
}

/**
 * Generates an organic outward-sloping terrain skirt around square scene bounds
 * so small/medium scenes blend seamlessly into the distant mountain horizon fog.
 */
export function buildSeamlessTerrainSkirt(
  terrainMesh: THREE.Mesh,
  groundColorHex: string
): THREE.Mesh {
  const box = new THREE.Box3().setFromObject(terrainMesh);
  const cx = (box.min.x + box.max.x) * 0.5;
  const cz = (box.min.z + box.max.z) * 0.5;
  const halfX = Math.max(12, (box.max.x - box.min.x) * 0.5);
  const halfZ = Math.max(12, (box.max.z - box.min.z) * 0.5);

  const segs = 48;
  const rings = 4;
  const verts: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const innerCol = new THREE.Color(groundColorHex);
  const outerCol = new THREE.Color(groundColorHex).multiplyScalar(0.62);
  const raycaster = new THREE.Raycaster();

  const edgePoints: Array<{ x: number; z: number; y: number; nx: number; nz: number }> = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const perim = u * 4;
    let lx = 0;
    let lz = 0;
    let nx = 0;
    let nz = 0;
    if (perim < 1) {
      lx = -1 + perim * 2;
      lz = -1;
      nz = -1;
    } else if (perim < 2) {
      lx = 1;
      lz = -1 + (perim - 1) * 2;
      nx = 1;
    } else if (perim < 3) {
      lx = 1 - (perim - 2) * 2;
      lz = 1;
      nz = 1;
    } else {
      lx = -1;
      lz = 1 - (perim - 3) * 2;
      nx = -1;
    }

    const wx = cx + lx * (halfX - 0.6);
    const wz = cz + lz * (halfZ - 0.6);
    raycaster.set(new THREE.Vector3(wx, box.max.y + 10, wz), new THREE.Vector3(0, -1, 0));
    const hits = raycaster.intersectObject(terrainMesh, false);
    const y = hits.length > 0 ? hits[0].point.y - 0.08 : box.min.y - 0.08;
    const dir = new THREE.Vector2(wx - cx + nx * 2, wz - cz + nz * 2).normalize();
    edgePoints.push({ x: wx, z: wz, y, nx: dir.x, nz: dir.y });
  }

  const ringDistances = [0, 14, 48, 120, 260];
  const ringDrops = [0, -0.9, -3.2, -7.8, -16.0];

  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const baseCol = innerCol.clone().lerp(outerCol, t);
    for (let i = 0; i <= segs; i++) {
      const ep = edgePoints[i];
      const d = ringDistances[r];
      const undulate = r === 0 ? 0 : Math.sin(i * 0.7 + r * 1.4) * 0.75;
      const mottle = 0.9 + 0.18 * Math.sin(i * 1.9 + r * 2.3) * Math.cos(i * 0.7);
      verts.push(ep.x + ep.nx * d, ep.y + ringDrops[r] + undulate, ep.z + ep.nz * d);
      colors.push(baseCol.r * mottle, baseCol.g * mottle, baseCol.b * mottle);
    }
  }

  const stride = segs + 1;
  for (let r = 0; r < rings; r++) {
    for (let i = 0; i < segs; i++) {
      const a = r * stride + i;
      const b = a + 1;
      const c = (r + 1) * stride + i;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  patchStylizedWuxiaLambert(mat, { wrap: 0.25, brightness: 0.92 });

  const skirt = new THREE.Mesh(geo, mat);
  skirt.name = 'NativeTerrainSkirt';
  skirt.receiveShadow = true;
  skirt.castShadow = false;
  return skirt;
}

/**
 * Creates a crossed two-blade curved meadow grass tuft geometry (low poly, crisp silhouette).
 */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const bladeAngles = [0, Math.PI * 0.48];
  let vBase = 0;
  for (const ang of bladeAngles) {
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const w0 = 0.085;
    const w1 = 0.04;
    const h1 = 0.22;
    const h2 = 0.42;

    const pts = [
      [-w0 * cos, 0, -w0 * sin],
      [w0 * cos, 0, w0 * sin],
      [-w1 * cos, h1, -w1 * sin + 0.02],
      [w1 * cos, h1, w1 * sin + 0.02],
      [0, h2, 0.06],
    ];
    const vColors = [
      [0.18, 0.26, 0.1],
      [0.18, 0.26, 0.1],
      [0.34, 0.45, 0.18],
      [0.34, 0.45, 0.18],
      [0.44, 0.56, 0.24],
    ];
    for (let i = 0; i < pts.length; i++) {
      positions.push(pts[i][0], pts[i][1], pts[i][2]);
      normals.push(0, 1, 0);
      colors.push(vColors[i][0], vColors[i][1], vColors[i][2]);
    }
    indices.push(
      vBase + 0, vBase + 1, vBase + 2,
      vBase + 1, vBase + 3, vBase + 2,
      vBase + 2, vBase + 3, vBase + 4
    );
    vBase += 5;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Scatters GPU InstancedMesh wind-swaying grass tufts ONLY over exposed outdoor
 * terrain points (verifies upward raycast against architecture so zero grass
 * ever clips through indoor floors or stone courtyards).
 */
export function scatterInstancedMeadowGrass(
  terrainMesh: THREE.Mesh,
  architectureRoot: THREE.Object3D | null,
  quality: GraphicsQuality,
  tintHex: string,
  onShaderCreated?: (mat: THREE.Material, refs: NativeShaderUniformRef) => void
): THREE.InstancedMesh | null {
  if (quality === 'low') return null;

  const targetCount = quality === 'high' ? 650 : 320;
  const box = new THREE.Box3().setFromObject(terrainMesh);
  if (box.isEmpty()) return null;

  const pad = 2.5;
  const spanX = box.max.x - box.min.x - pad * 2;
  const spanZ = box.max.z - box.min.z - pad * 2;
  if (spanX < 8 || spanZ < 8) return null;

  const ray = new THREE.Raycaster();
  const upDir = new THREE.Vector3(0, 1, 0);
  const downDir = new THREE.Vector3(0, -1, 0);
  const matrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  // Deterministic pseudo-random per scene so layout is stable
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const attempts = targetCount * 3;
  for (let i = 0; i < attempts && matrices.length < targetCount; i++) {
    const x = box.min.x + pad + rand() * spanX;
    const z = box.min.z + pad + rand() * spanZ;

    ray.set(new THREE.Vector3(x, box.max.y + 12, z), downDir);
    const tHits = ray.intersectObject(terrainMesh, false);
    if (tHits.length === 0) continue;
    const hit = tHits[0];
    // Skip steep cliffs
    if (hit.face && hit.face.normal.y < 0.88) continue;

    // Check upward for roofs, floors, or paving stones so grass never pokes inside buildings
    if (architectureRoot) {
      ray.set(new THREE.Vector3(x, hit.point.y + 0.08, z), upDir);
      const archHits = ray.intersectObject(architectureRoot, true);
      if (archHits.length > 0 && archHits[0].distance < 8.5) continue;
      ray.set(new THREE.Vector3(x, hit.point.y + 1.2, z), downDir);
      const floorHits = ray.intersectObject(architectureRoot, true);
      if (floorHits.length > 0 && floorHits[0].point.y >= hit.point.y - 0.12) continue;
    }

    dummy.position.set(x, hit.point.y - 0.02, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const sc = 0.72 + rand() * 0.65;
    dummy.scale.set(sc, sc * (0.85 + rand() * 0.35), sc);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
  }

  if (matrices.length === 0) return null;

  const geo = createGrassTuftGeometry();
  const mat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(tintHex),
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  patchStylizedWuxiaLambert(mat, {
    wrap: 0.38,
    brightness: 0.94,
    windSway: true,
    onUniforms: (refs) => onShaderCreated?.(mat, refs),
  });

  const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
  inst.name = 'NativeMeadowGrass';
  inst.castShadow = false;
  inst.receiveShadow = true;
  for (let i = 0; i < matrices.length; i++) {
    inst.setMatrixAt(i, matrices[i]);
  }
  inst.instanceMatrix.needsUpdate = true;
  return inst;
}

interface EditableTerrainUniforms {
  uEditSplat: { value: THREE.DataTexture };
  uEditAtlas: { value: THREE.CanvasTexture };
  uEditBounds: { value: THREE.Vector4 };
  uEditTexSize: { value: number };
  uEditTileRepeat: { value: number };
  uEditActive: { value: number };
}

interface EditableTerrainState {
  baseLocalPositions: Float32Array;
  baseWorldPositions: Float32Array;
  baseWorldBounds: TerrainBounds;
  splatTex: THREE.DataTexture;
  texSize: number;
  uniforms: EditableTerrainUniforms;
  heightDirtyApplied: boolean;
  lastHeightSig: string;
  lastAtlasSig: string;
  customAtlasHandle: { texture: THREE.CanvasTexture; dispose: () => void } | null;
}

export interface ApplyTerrainEditsOptions {
  /** World-space XZ rectangle modified by an interactive drag stamp; restricts vertex updates to that region. */
  dirtyRect?: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Explicit flag from a brush stroke (`false` skips vertex/normal/rockFloor work on texture-only paint). */
  heightsDirty?: boolean;
  /** Defer `updateRockFloor` & bounding recomputation until `pointerup` during live brush dragging. */
  skipRockFloor?: boolean;
  /** Force recomputing bounding volumes & rock floor after a deferred drag completes. */
  finalize?: boolean;
}

function createPackedSplatDataTexture(texSize: number): THREE.DataTexture {
  const width = texSize * 4;
  const buf = new Uint8Array(width * texSize * 4);
  const tex = new THREE.DataTexture(buf, width, texSize, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Returns the world-space XZ bounding rectangle of a terrain mesh.
 * Uses the cached undeformed baseline bounds once editable state is attached.
 */
export function getTerrainWorldBounds(terrainMesh: THREE.Mesh): TerrainBounds {
  const existing = terrainMesh.userData?.__jyx3TerrainEditable as EditableTerrainState | undefined;
  if (existing) {
    return { ...existing.baseWorldBounds };
  }
  terrainMesh.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(terrainMesh);
  if (box.isEmpty()) {
    return { minX: -32, maxX: 32, minZ: -32, maxZ: 32 };
  }
  return {
    minX: Number(box.min.x.toFixed(3)),
    maxX: Number(box.max.x.toFixed(3)),
    minZ: Number(box.min.z.toFixed(3)),
    maxZ: Number(box.max.z.toFixed(3)),
  };
}

/**
 * Idempotently attaches editable vertex-sculpting baselines and a 2-sampler GPU
 * world-space 6-layer splat overlay onto any terrain mesh (both JYX2 GLB
 * terrains upgraded with `upgradeTerrainMaterial` and procedural `CustomSceneTerrain`).
 */
export function attachEditableTerrainOverlay(terrainMesh: THREE.Mesh): void {
  if (terrainMesh.userData?.__jyx3TerrainEditable) return;

  terrainMesh.updateMatrixWorld(true);
  // Clone geometry so live vertex sculpting never mutates shared cached buffers.
  // Tiled high-res world relief meshes already own a fresh geometry referenced by
  // `tileWorldTerrain`'s `onBeforeRender` closure, so keep the object identity intact.
  if (!terrainMesh.userData?.isWorldRelief) {
    terrainMesh.geometry = terrainMesh.geometry.clone();
  }
  delete terrainMesh.geometry.userData._sharedCachedAsset;
  const posAttr = terrainMesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count === 0) return;

  const count = posAttr.count;
  const baseLocalPositions = new Float32Array(count * 3);
  const baseWorldPositions = new Float32Array(count * 3);
  const tmp = new THREE.Vector3();
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < count; i++) {
    const lx = posAttr.getX(i);
    const ly = posAttr.getY(i);
    const lz = posAttr.getZ(i);
    baseLocalPositions[i * 3] = lx;
    baseLocalPositions[i * 3 + 1] = ly;
    baseLocalPositions[i * 3 + 2] = lz;

    tmp.set(lx, ly, lz).applyMatrix4(terrainMesh.matrixWorld);
    baseWorldPositions[i * 3] = tmp.x;
    baseWorldPositions[i * 3 + 1] = tmp.y;
    baseWorldPositions[i * 3 + 2] = tmp.z;

    if (tmp.x < minX) minX = tmp.x;
    if (tmp.x > maxX) maxX = tmp.x;
    if (tmp.z < minZ) minZ = tmp.z;
    if (tmp.z > maxZ) maxZ = tmp.z;
  }

  const baseWorldBounds: TerrainBounds = {
    minX: Number((Number.isFinite(minX) ? minX : -32).toFixed(3)),
    maxX: Number((Number.isFinite(maxX) ? maxX : 32).toFixed(3)),
    minZ: Number((Number.isFinite(minZ) ? minZ : -32).toFixed(3)),
    maxZ: Number((Number.isFinite(maxZ) ? maxZ : 32).toFixed(3)),
  };

  const initialTexSize = 65;
  const splatTex = createPackedSplatDataTexture(initialTexSize);
  const uniforms: EditableTerrainUniforms = {
    uEditSplat: { value: splatTex },
    uEditAtlas: { value: getTerrainPaintAtlasTexture() },
    uEditBounds: {
      value: new THREE.Vector4(
        baseWorldBounds.minX,
        baseWorldBounds.minZ,
        baseWorldBounds.maxX,
        baseWorldBounds.maxZ
      ),
    },
    uEditTexSize: { value: initialTexSize },
    uEditTileRepeat: { value: 10 },
    uEditActive: { value: 0 },
  };

  const mats = Array.isArray(terrainMesh.material)
    ? terrainMesh.material
    : [terrainMesh.material];

  for (const mat of mats) {
    if (!mat || mat.userData?.__jyx3EditShaderPatched) continue;
    const prevCompile = mat.onBeforeCompile.bind(mat);
    const prevCacheKey =
      typeof mat.customProgramCacheKey === 'function'
        ? mat.customProgramCacheKey.bind(mat)
        : null;

    mat.customProgramCacheKey = () =>
      `${prevCacheKey ? prevCacheKey() : mat.type}::jyx3_editable_terrain_v2`;

    mat.onBeforeCompile = (shader, renderer) => {
      prevCompile(shader, renderer);
      shader.uniforms.uEditSplat = uniforms.uEditSplat;
      shader.uniforms.uEditAtlas = uniforms.uEditAtlas;
      shader.uniforms.uEditBounds = uniforms.uEditBounds;
      shader.uniforms.uEditTexSize = uniforms.uEditTexSize;
      shader.uniforms.uEditTileRepeat = uniforms.uEditTileRepeat;
      shader.uniforms.uEditActive = uniforms.uEditActive;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
#include <common>
varying vec3 vJyxEditWorldPos;
`
        )
        .replace(
          '#include <project_vertex>',
          /* glsl */ `
vJyxEditWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
#include <project_vertex>
`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
#include <common>
varying vec3 vJyxEditWorldPos;
uniform sampler2D uEditSplat;
uniform sampler2D uEditAtlas;
uniform vec4 uEditBounds;
uniform float uEditTexSize;
uniform float uEditTileRepeat;
uniform float uEditActive;

vec3 jyxSampleEditLayer( vec2 tileUv, float col, float row ) {
  vec2 f = fract( tileUv );
  vec2 origin = vec2( col * 0.25, row * 0.25 );
  vec2 span = vec2( 0.25 - 1.0 / 1024.0, 0.25 - 1.0 / 1024.0 );
  vec2 uv = origin + vec2( 0.5 / 1024.0, 0.5 / 1024.0 ) + f * span;
  return texture2D( uEditAtlas, uv ).rgb;
}
`
        )
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
if ( uEditActive > 0.5 ) {
  vec2 jyxSpan = max( uEditBounds.zw - uEditBounds.xy, vec2( 0.001 ) );
  vec2 jyxUv01 = ( vJyxEditWorldPos.xz - uEditBounds.xy ) / jyxSpan;
  if ( jyxUv01.x >= 0.0 && jyxUv01.x <= 1.0 && jyxUv01.y >= 0.0 && jyxUv01.y <= 1.0 ) {
    vec2 jyxSplatUv = ( jyxUv01 * ( uEditTexSize - 1.0 ) + 0.5 ) / uEditTexSize;
    vec4 jyxW0 = texture2D( uEditSplat, vec2( jyxSplatUv.x * 0.25, jyxSplatUv.y ) );
    vec4 jyxW1 = texture2D( uEditSplat, vec2( 0.25 + jyxSplatUv.x * 0.25, jyxSplatUv.y ) );
    vec4 jyxW2 = texture2D( uEditSplat, vec2( 0.50 + jyxSplatUv.x * 0.25, jyxSplatUv.y ) );
    vec4 jyxW3 = texture2D( uEditSplat, vec2( 0.75 + jyxSplatUv.x * 0.25, jyxSplatUv.y ) );
    float jyxAlpha = clamp( jyxW3.b, 0.0, 1.0 );
    float jyxWSum = jyxW0.r + jyxW0.g + jyxW0.b + jyxW0.a
                  + jyxW1.r + jyxW1.g + jyxW1.b + jyxW1.a
                  + jyxW2.r + jyxW2.g + jyxW2.b + jyxW2.a
                  + jyxW3.r + jyxW3.g;
    if ( jyxAlpha > 0.004 && jyxWSum > 0.004 ) {
      float jyxScale = uEditTileRepeat / max( jyxSpan.x, jyxSpan.y );
      vec2 jyxTileUv = vJyxEditWorldPos.xz * jyxScale;
      vec3 jyxPaintRgb = vec3( 0.0 );
      if ( jyxW0.r > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 0.0, 0.0 ) * jyxW0.r;
      if ( jyxW0.g > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 1.0, 0.0 ) * jyxW0.g;
      if ( jyxW0.b > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 2.0, 0.0 ) * jyxW0.b;
      if ( jyxW0.a > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 3.0, 0.0 ) * jyxW0.a;
      if ( jyxW1.r > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 0.0, 1.0 ) * jyxW1.r;
      if ( jyxW1.g > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 1.0, 1.0 ) * jyxW1.g;
      if ( jyxW1.b > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 2.0, 1.0 ) * jyxW1.b;
      if ( jyxW1.a > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 3.0, 1.0 ) * jyxW1.a;
      if ( jyxW2.r > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 0.0, 2.0 ) * jyxW2.r;
      if ( jyxW2.g > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 1.0, 2.0 ) * jyxW2.g;
      if ( jyxW2.b > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 2.0, 2.0 ) * jyxW2.b;
      if ( jyxW2.a > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 3.0, 2.0 ) * jyxW2.a;
      if ( jyxW3.r > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 0.0, 3.0 ) * jyxW3.r;
      if ( jyxW3.g > 0.002 ) jyxPaintRgb += jyxSampleEditLayer( jyxTileUv, 1.0, 3.0 ) * jyxW3.g;
      jyxPaintRgb /= jyxWSum;
      diffuseColor.rgb = mix( diffuseColor.rgb, jyxPaintRgb, jyxAlpha );
      // The first editor brush is grass. Fade the native weights at the
      // same rate as the paint colour so a faint stroke leaves no contour.
      ${mat.userData.meadow ? 'if (jyxGrassCover >= 0.) jyxGrassCover = mix(jyxGrassCover, jyxW0.r / jyxWSum, jyxAlpha);' : ''}
    }
  }
}
#include <color_fragment>
`
        );
    };

    mat.userData.__jyx3EditShaderPatched = true;
    mat.needsUpdate = true;
  }

  terrainMesh.userData.__jyx3TerrainEditable = {
    baseLocalPositions,
    baseWorldPositions,
    baseWorldBounds,
    splatTex,
    texSize: initialTexSize,
    uniforms,
    heightDirtyApplied: false,
    lastHeightSig: '',
    lastAtlasSig: '',
    customAtlasHandle: null,
  } satisfies EditableTerrainState;
}

function computeHeightSig(deltas?: Record<string, number> | null): string {
  if (!deltas) return '';
  let count = 0;
  let sum = 0;
  let hash = 2166136261;
  for (const k in deltas) {
    const v = deltas[k];
    if (!v) continue;
    count++;
    sum += v;
    for (let i = 0; i < k.length; i++) {
      hash = Math.imul(hash ^ k.charCodeAt(i), 16777619);
    }
    hash = Math.imul(hash ^ Math.round(v * 1000), 16777619);
  }
  return count === 0 ? '' : `${count}:${hash}:${sum.toFixed(3)}`;
}

/**
 * Applies `sceneDef.terrainEdits` (height sculpting + 6-layer splat paint/blend)
 * live to `terrainMesh` without recreating materials or recompiling shaders.
 */
export function applyTerrainEditsToMesh(
  terrainMesh: THREE.Mesh,
  edits?: TerrainEditConfig | null,
  opts?: ApplyTerrainEditsOptions
): void {
  attachEditableTerrainOverlay(terrainMesh);
  const state = terrainMesh.userData?.__jyx3TerrainEditable as EditableTerrainState | undefined;
  if (!state) return;

  const posAttr = terrainMesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  const hasHeights = Boolean(edits?.heightDeltas && Object.keys(edits.heightDeltas).length > 0);
  const hasSplats = hasAnyTerrainPaintWeights(edits);

  // Sync custom atlas texture slots (built-in overrides + custom layers) without adding GPU samplers
  const effectiveLayers = getEffectiveTerrainLayers(edits);
  const slotUrls = effectiveLayers.map((l) => l.textureUrl);
  const hasAnyCustomTex = slotUrls.some((u) => Boolean(u && u.trim()));
  const nextAtlasSig = hasAnyCustomTex
    ? `${getRuntimeAssetContextVersion()}\n${slotUrls.map((u) => u?.trim() ?? '').join('\n')}`
    : '';
  if (nextAtlasSig !== state.lastAtlasSig) {
    state.lastAtlasSig = nextAtlasSig;
    if (state.customAtlasHandle) {
      state.customAtlasHandle.dispose();
      state.customAtlasHandle = null;
    }
    if (hasAnyCustomTex) {
      const handle = createCustomTerrainPaintAtlasTexture(slotUrls);
      state.customAtlasHandle = handle;
      state.uniforms.uEditAtlas.value = handle.texture;
    } else {
      state.uniforms.uEditAtlas.value = getTerrainPaintAtlasTexture();
    }
  }

  let heightWorkNeeded = opts?.heightsDirty !== false;
  if (heightWorkNeeded && !opts?.dirtyRect) {
    const nextSig = hasHeights ? computeHeightSig(edits?.heightDeltas) : '';
    if (nextSig === state.lastHeightSig && !opts?.finalize) {
      heightWorkNeeded = false;
    } else {
      state.lastHeightSig = nextSig;
    }
  }

  let modifiedHeights = false;
  if (posAttr && heightWorkNeeded && hasHeights && edits) {
    terrainMesh.updateMatrixWorld(true);
    const invWorld = terrainMesh.matrixWorld.clone().invert();
    const tmp = new THREE.Vector3();
    const count = posAttr.count;
    const baseL = state.baseLocalPositions;
    const baseW = state.baseWorldPositions;
    const deltaGrid = buildTerrainHeightDeltaGrid(edits);
    const rect = opts?.dirtyRect;

    if (rect) {
      const { minX, maxX, minZ, maxZ } = rect;
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const wx = baseW[i3];
        const wz = baseW[i3 + 2];
        if (wx < minX || wx > maxX || wz < minZ || wz > maxZ) continue;
        const dy = sampleTerrainHeightDeltaFast(deltaGrid, wx, wz);
        if (dy === 0) {
          posAttr.setXYZ(i, baseL[i3], baseL[i3 + 1], baseL[i3 + 2]);
        } else {
          tmp.set(wx, baseW[i3 + 1] + dy, wz).applyMatrix4(invWorld);
          posAttr.setXYZ(i, tmp.x, tmp.y, tmp.z);
        }
      }
      state.lastHeightSig = '__dirty__';
    } else {
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const wx = baseW[i3];
        const wy = baseW[i3 + 1];
        const wz = baseW[i3 + 2];
        const dy = sampleTerrainHeightDeltaFast(deltaGrid, wx, wz);
        if (dy === 0) {
          posAttr.setXYZ(i, baseL[i3], baseL[i3 + 1], baseL[i3 + 2]);
        } else {
          tmp.set(wx, wy + dy, wz).applyMatrix4(invWorld);
          posAttr.setXYZ(i, tmp.x, tmp.y, tmp.z);
        }
      }
    }
    posAttr.needsUpdate = true;
    terrainMesh.geometry.computeVertexNormals();
    if (!opts?.skipRockFloor) {
      terrainMesh.geometry.computeBoundingBox();
      terrainMesh.geometry.computeBoundingSphere();
    }
    state.heightDirtyApplied = true;
    modifiedHeights = true;
  } else if (posAttr && heightWorkNeeded && state.heightDirtyApplied && !hasHeights) {
    const baseL = state.baseLocalPositions;
    for (let i = 0; i < posAttr.count; i++) {
      const i3 = i * 3;
      posAttr.setXYZ(i, baseL[i3], baseL[i3 + 1], baseL[i3 + 2]);
    }
    posAttr.needsUpdate = true;
    terrainMesh.geometry.computeVertexNormals();
    terrainMesh.geometry.computeBoundingBox();
    terrainMesh.geometry.computeBoundingSphere();
    state.heightDirtyApplied = false;
    state.lastHeightSig = '';
    modifiedHeights = true;
  } else if (opts?.finalize && posAttr && state.heightDirtyApplied) {
    terrainMesh.geometry.computeBoundingBox();
    terrainMesh.geometry.computeBoundingSphere();
    state.lastHeightSig = hasHeights ? computeHeightSig(edits?.heightDeltas) : '';
    modifiedHeights = true;
  }

  if ((modifiedHeights || opts?.finalize) && !opts?.skipRockFloor) {
    updateRockFloor(terrainMesh);
  }

  if (hasSplats && edits) {
    const packed = packTerrainSplatBuffers(edits);
    if (packed.texSize !== state.texSize) {
      state.splatTex.dispose();
      state.splatTex = createPackedSplatDataTexture(packed.texSize);
      state.texSize = packed.texSize;
      state.uniforms.uEditSplat.value = state.splatTex;
      state.uniforms.uEditTexSize.value = packed.texSize;
    }

    const dest = state.splatTex.image.data as Uint8Array;
    const rowBytes = packed.texSize * 4;
    const strideBytes = packed.texSize * 4 * 4;
    for (let row = 0; row < packed.texSize; row++) {
      const srcOffset = row * rowBytes;
      const dstOffset = row * strideBytes;
      dest.set(packed.splat0.subarray(srcOffset, srcOffset + rowBytes), dstOffset);
      dest.set(packed.splat1.subarray(srcOffset, srcOffset + rowBytes), dstOffset + rowBytes);
      dest.set(packed.splat2.subarray(srcOffset, srcOffset + rowBytes), dstOffset + rowBytes * 2);
      dest.set(packed.splat3.subarray(srcOffset, srcOffset + rowBytes), dstOffset + rowBytes * 3);
    }
    state.splatTex.needsUpdate = true;

    const b = edits.bounds ?? state.baseWorldBounds;
    state.uniforms.uEditBounds.value.set(b.minX, b.minZ, b.maxX, b.maxZ);
    state.uniforms.uEditTileRepeat.value = edits.tileRepeat ?? 10;
    state.uniforms.uEditActive.value = 1;
  } else {
    state.uniforms.uEditActive.value = 0;
  }
}

/**
 * Releases mutable GPU splat texture created by `attachEditableTerrainOverlay`.
 */
export function disposeEditableTerrainOverlay(terrainMesh: THREE.Mesh | null): void {
  const state = terrainMesh?.userData?.__jyx3TerrainEditable as EditableTerrainState | undefined;
  if (!state) return;
  if (state.customAtlasHandle) {
    state.customAtlasHandle.dispose();
    state.customAtlasHandle = null;
  }
  state.splatTex.dispose();
  delete terrainMesh!.userData.__jyx3TerrainEditable;
}
