import * as THREE from 'three';
import { loadCachedTexture } from '../core/AssetCache';
import type { GraphicsQuality, Jyx2TerrainSplatMeta } from '../core/types';
import {
  patchStylizedWuxiaLambert,
  type NativeShaderUniformRef,
} from './NativeMaterialSystem';

/**
 * Upgrades any Unity splat Terrain mesh to MeshStandardMaterial with
 * multi-layer splat blending, procedural close-range micro-detail, PBR IBL & shadows.
 */
export function upgradeTerrainMaterial(
  terrainMesh: THREE.Mesh,
  splat: Jyx2TerrainSplatMeta,
  isWorldMap = false
): void {
  if (!splat.splatUrls?.length || !splat.layers?.length) return;
  const fallbackTile = splat.layers.find((l) => l && l.url)?.url;
  if (!fallbackTile) return;

  const splat0 = loadCachedTexture(splat.splatUrls[0], { isControlMap: true });
  const splat1 = loadCachedTexture(splat.splatUrls[1] ?? splat.splatUrls[0], {
    isControlMap: true,
  });

  const layerMaps: THREE.Texture[] = [];
  const layerRepeats: THREE.Vector2[] = [];
  const count = Math.min(8, splat.layers.length);

  for (let i = 0; i < 8; i++) {
    const l = i < count ? splat.layers[i] : null;
    if (l && l.url) {
      layerMaps.push(loadCachedTexture(l.url, { repeat: true }));
      layerRepeats.push(new THREE.Vector2(l.repeatX || 12, l.repeatY || 12));
    } else {
      layerMaps.push(loadCachedTexture(fallbackTile, { repeat: true }));
      layerRepeats.push(new THREE.Vector2(12, 12));
    }
  }

  const prevMat = terrainMesh.material as THREE.MeshStandardMaterial;
  const map = prevMat?.map ?? layerMaps[0];
  const mat = new THREE.MeshLambertMaterial({
    name: prevMat?.name || 'Jyx3NativeTerrain',
    map,
    side: THREE.FrontSide,
  });

  patchStylizedWuxiaLambert(mat, {
    mode: 'lambert',
    wrap: isWorldMap ? 0.22 : 0.1,
    brightness: 1.0,
  });
  const baseCompile = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => `jyx3:v3:terrain_splat_${count}`;
  mat.onBeforeCompile = (shader, renderer) => {
    baseCompile(shader, renderer);
    shader.uniforms.uSplat0 = { value: splat0 };
    shader.uniforms.uSplat1 = { value: splat1 };
    shader.uniforms.uLayer0 = { value: layerMaps[0] };
    shader.uniforms.uLayer1 = { value: layerMaps[1] };
    shader.uniforms.uLayer2 = { value: layerMaps[2] };
    shader.uniforms.uLayer3 = { value: layerMaps[3] };
    shader.uniforms.uLayer4 = { value: layerMaps[4] };
    shader.uniforms.uLayer5 = { value: layerMaps[5] };
    shader.uniforms.uLayer6 = { value: layerMaps[6] };
    shader.uniforms.uLayer7 = { value: layerMaps[7] };
    shader.uniforms.uRepeats = { value: layerRepeats };
    shader.uniforms.uLayerCount = { value: count };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_pars_fragment>',
        /* glsl */ `
#include <map_pars_fragment>
uniform sampler2D uSplat0;
uniform sampler2D uSplat1;
uniform sampler2D uLayer0;
uniform sampler2D uLayer1;
uniform sampler2D uLayer2;
uniform sampler2D uLayer3;
uniform sampler2D uLayer4;
uniform sampler2D uLayer5;
uniform sampler2D uLayer6;
uniform sampler2D uLayer7;
uniform vec2 uRepeats[8];
uniform float uLayerCount;
`
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
#ifdef USE_MAP
  vec4 w0 = texture2D( uSplat0, vMapUv );
  vec3 splatRgb = vec3( 0.0 );
  float wSum = w0.r + w0.g + w0.b + w0.a;
  splatRgb += texture2D( uLayer0, vMapUv * uRepeats[0] ).rgb * w0.r;
  if ( uLayerCount > 1.5 ) splatRgb += texture2D( uLayer1, vMapUv * uRepeats[1] ).rgb * w0.g;
  if ( uLayerCount > 2.5 ) splatRgb += texture2D( uLayer2, vMapUv * uRepeats[2] ).rgb * w0.b;
  if ( uLayerCount > 3.5 ) splatRgb += texture2D( uLayer3, vMapUv * uRepeats[3] ).rgb * w0.a;
  if ( uLayerCount > 4.5 ) {
    vec4 w1 = texture2D( uSplat1, vMapUv );
    wSum += w1.r + w1.g + w1.b + w1.a;
    splatRgb += texture2D( uLayer4, vMapUv * uRepeats[4] ).rgb * w1.r;
    if ( uLayerCount > 5.5 ) splatRgb += texture2D( uLayer5, vMapUv * uRepeats[5] ).rgb * w1.g;
    if ( uLayerCount > 6.5 ) splatRgb += texture2D( uLayer6, vMapUv * uRepeats[6] ).rgb * w1.b;
    if ( uLayerCount > 7.5 ) splatRgb += texture2D( uLayer7, vMapUv * uRepeats[7] ).rgb * w1.a;
  }
  vec3 finalRgb = wSum > 0.01 ? ( splatRgb / wSum ) : texture2D( map, vMapUv ).rgb;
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

  prevMat?.dispose();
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
