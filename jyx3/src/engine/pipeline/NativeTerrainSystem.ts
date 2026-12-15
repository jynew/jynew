import * as THREE from 'three';
import { loadCachedTexture } from '../core/AssetCache';
import type { GraphicsQuality, Jyx2TerrainSplatMeta, VisualStyle } from '../core/types';
import {
  patchNextGenWuxiaPBR,
  patchStylizedWuxiaLambert,
  type NativeShaderUniformRef,
} from './NativeMaterialSystem';

/**
 * Upgrades any Unity splat Terrain mesh to either Next-Gen AA PBR Height-Blended Anti-Tiling Terrain
 * or 1:1 Classic Lambert splat Terrain.
 */
export function upgradeTerrainMaterial(
  terrainMesh: THREE.Mesh,
  splat: Jyx2TerrainSplatMeta,
  isWorldMap = false,
  visualStyle: VisualStyle = 'nextgen_aa'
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
  const isNextGen = visualStyle === 'nextgen_aa';

  if (isNextGen) {
    const mat = new THREE.MeshStandardMaterial({
      name: prevMat?.name || 'Jyx3NextGenTerrain',
      map,
      roughness: isWorldMap ? 0.82 : 0.86,
      metalness: 0.02,
      envMapIntensity: 0.48,
      side: THREE.FrontSide,
    });
    mat.customProgramCacheKey = () =>
      `jyx3:nextgen_terrain:v1:${count}:${isWorldMap ? 'wm' : 'sc'}`;
    mat.onBeforeCompile = (shader) => {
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

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
#include <common>
varying vec3 vTerrainWorldPos;
`
        )
        .replace(
          '#include <project_vertex>',
          /* glsl */ `
#include <project_vertex>
vTerrainWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_pars_fragment>',
          /* glsl */ `
#include <map_pars_fragment>
varying vec3 vTerrainWorldPos;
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

float jyxTerrainHash( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 );
}
float jyxTerrainNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( jyxTerrainHash( i ), jyxTerrainHash( i + vec2( 1.0, 0.0 ) ), u.x ),
    mix( jyxTerrainHash( i + vec2( 0.0, 1.0 ) ), jyxTerrainHash( i + vec2( 1.0, 1.0 ) ), u.x ),
    u.y
  );
}
vec3 jyxSampleDetiled( sampler2D tex, vec2 uv, float macroMix ) {
  vec3 cA = texture2D( tex, uv ).rgb;
  vec2 rotUv = vec2( uv.x * 0.866 - uv.y * 0.5, uv.x * 0.5 + uv.y * 0.866 ) * 0.53 + vec2( 0.37, 0.71 );
  vec3 cB = texture2D( tex, rotUv ).rgb;
  return mix( cA, cB, macroMix );
}
`
        )
        .replace(
          '#include <map_fragment>',
          /* glsl */ `
#ifdef USE_MAP
  vec4 w0 = texture2D( uSplat0, vMapUv );
  float macroNoise = jyxTerrainNoise( vTerrainWorldPos.xz * ${isWorldMap ? '0.085' : '0.18'} );
  float macroSub = jyxTerrainNoise( vTerrainWorldPos.xz * ${isWorldMap ? '0.025' : '0.06'} );
  float detileMix = clamp( macroNoise * 0.42, 0.0, 0.42 );

  vec3 l0 = jyxSampleDetiled( uLayer0, vMapUv * uRepeats[0], detileMix );
  float h0 = ( 0.35 + dot( l0, vec3( 0.3, 0.59, 0.11 ) ) ) * w0.r;
  vec3 splatRgb = l0 * ( w0.r * ( 0.65 + h0 * 0.7 ) );
  float wSum = w0.r * ( 0.65 + h0 * 0.7 );

  if ( uLayerCount > 1.5 ) {
    vec3 l1 = jyxSampleDetiled( uLayer1, vMapUv * uRepeats[1], detileMix );
    float hw = w0.g * ( 0.65 + ( 0.35 + dot( l1, vec3( 0.3, 0.59, 0.11 ) ) ) * 0.7 );
    splatRgb += l1 * hw;
    wSum += hw;
  }
  if ( uLayerCount > 2.5 ) {
    vec3 l2 = jyxSampleDetiled( uLayer2, vMapUv * uRepeats[2], detileMix );
    float hw = w0.b * ( 0.65 + ( 0.35 + dot( l2, vec3( 0.3, 0.59, 0.11 ) ) ) * 0.7 );
    splatRgb += l2 * hw;
    wSum += hw;
  }
  if ( uLayerCount > 3.5 ) {
    vec3 l3 = jyxSampleDetiled( uLayer3, vMapUv * uRepeats[3], detileMix );
    float hw = w0.a * ( 0.65 + ( 0.35 + dot( l3, vec3( 0.3, 0.59, 0.11 ) ) ) * 0.7 );
    splatRgb += l3 * hw;
    wSum += hw;
  }
  if ( uLayerCount > 4.5 ) {
    vec4 w1 = texture2D( uSplat1, vMapUv );
    vec3 l4 = jyxSampleDetiled( uLayer4, vMapUv * uRepeats[4], detileMix );
    float hw4 = w1.r * ( 0.65 + ( 0.35 + dot( l4, vec3( 0.3, 0.59, 0.11 ) ) ) * 0.7 );
    splatRgb += l4 * hw4;
    wSum += hw4;
    if ( uLayerCount > 5.5 ) {
      vec3 l5 = jyxSampleDetiled( uLayer5, vMapUv * uRepeats[5], detileMix );
      float hw5 = w1.g * ( 0.65 + ( 0.35 + dot( l5, vec3( 0.3, 0.59, 0.11 ) ) ) * 0.7 );
      splatRgb += l5 * hw5;
      wSum += hw5;
    }
    if ( uLayerCount > 6.5 ) {
      vec3 l6 = jyxSampleDetiled( uLayer6, vMapUv * uRepeats[6], detileMix );
      float hw6 = w1.b * ( 0.65 + ( 0.35 + dot( l6, vec3( 0.3, 0.59, 0.11 ) ) ) * 0.7 );
      splatRgb += l6 * hw6;
      wSum += hw6;
    }
    if ( uLayerCount > 7.5 ) {
      vec3 l7 = jyxSampleDetiled( uLayer7, vMapUv * uRepeats[7], detileMix );
      float hw7 = w1.a * ( 0.65 + ( 0.35 + dot( l7, vec3( 0.3, 0.59, 0.11 ) ) ) * 0.7 );
      splatRgb += l7 * hw7;
      wSum += hw7;
    }
  }
  vec3 finalRgb = wSum > 0.01 ? ( splatRgb / wSum ) : texture2D( map, vMapUv ).rgb;
  // Subtle large-scale macro tonal breakup eliminates visible grid tiling
  finalRgb *= mix( 0.90, 1.11, macroSub * 0.65 + macroNoise * 0.35 );
  diffuseColor.rgb *= finalRgb;
#endif
`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `
#include <roughnessmap_fragment>
float jyxTerLuma = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
roughnessFactor = clamp( roughnessFactor * mix( 0.76, 1.14, 1.0 - jyxTerLuma ), 0.30, 0.96 );
`
        )
        .replace(
          '#include <normal_fragment_maps>',
          /* glsl */ `
#include <normal_fragment_maps>
float jyxTerFade = 1.0 - smoothstep( 14.0, 56.0, length( vViewPosition ) );
vec3 jyxTerViewUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
float jyxTerSlope = 1.0 - clamp( dot( normal, jyxTerViewUp ), 0.0, 1.0 );
if ( jyxTerFade > 0.01 ) {
  vec3 jyxTSx = dFdx( -vViewPosition );
  vec3 jyxTSy = dFdy( -vViewPosition );
  vec3 jyxTR1 = cross( jyxTSy, normal );
  vec3 jyxTR2 = cross( normal, jyxTSx );
  float jyxTDet = dot( jyxTSx, jyxTR1 );
  float jyxTSgn = jyxTDet < 0.0 ? -1.0 : 1.0;
  vec3 jyxTGrad = jyxTSgn * ( dFdx( jyxTerLuma ) * jyxTR1 + dFdy( jyxTerLuma ) * jyxTR2 );
  float jyxBumpAmt = ( 0.24 + jyxTerSlope * 0.34 ) * jyxTerFade;
  normal = normalize( abs( jyxTDet ) * normal - jyxBumpAmt * jyxTGrad );
}
diffuseColor.rgb *= mix( 1.0, 0.84, smoothstep( 0.18, 0.62, jyxTerSlope ) );
`
        );
    };
    prevMat?.dispose();
    terrainMesh.material = mat;
    terrainMesh.castShadow = false;
    terrainMesh.receiveShadow = true;
    return;
  }

  // Classic 1:1 Lambert Terrain Splat
  const mat = new THREE.MeshLambertMaterial({
    name: prevMat?.name || 'Jyx3NativeTerrain',
    map,
    side: THREE.FrontSide,
  });

  patchStylizedWuxiaLambert(mat, {
    mode: 'lambert',
    wrap: isWorldMap ? 0.22 : 0.1,
    brightness: isWorldMap ? 1.05 : 0.98,
  });
  const baseCompile = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => `jyx3:v2:terrain_splat_${count}`;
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
      );
  };

  prevMat?.dispose();
  terrainMesh.material = mat;
  terrainMesh.castShadow = false;
  terrainMesh.receiveShadow = true;
}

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

function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const bladeAngles = [0, Math.PI * 0.34, Math.PI * 0.68];
  let vBase = 0;
  for (const ang of bladeAngles) {
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const w0 = 0.085;
    const w1 = 0.04;
    const h1 = 0.22;
    const h2 = 0.44;

    const pts = [
      [-w0 * cos, 0, -w0 * sin],
      [w0 * cos, 0, w0 * sin],
      [-w1 * cos, h1, -w1 * sin + 0.025],
      [w1 * cos, h1, w1 * sin + 0.025],
      [0, h2, 0.07],
    ];
    const vColors = [
      [0.09, 0.16, 0.06],
      [0.09, 0.16, 0.06],
      [0.30, 0.45, 0.15],
      [0.30, 0.45, 0.15],
      [0.62, 0.76, 0.28],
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

function createReedPlumeGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let vBase = 0;

  // 2 crossed reed stalks with soft feathery buff-gold plumes (Guofeng autumn/golden-hour feel)
  for (let s = 0; s < 2; s++) {
    const yaw = s * 1.45 + 0.35;
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const h = s === 0 ? 0.96 : 0.82;
    const lean = s === 0 ? 0.14 : -0.11;
    const pts = [
      [-0.014 * c, 0, -0.014 * sn],
      [0.014 * c, 0, 0.014 * sn],
      [-0.010 * c + lean * 0.45, h * 0.58, -0.010 * sn],
      [0.010 * c + lean * 0.45, h * 0.58, 0.010 * sn],
      [lean, h, 0.03],
    ];
    const stalkCols = [
      [0.14, 0.21, 0.08],
      [0.14, 0.21, 0.08],
      [0.36, 0.42, 0.18],
      [0.36, 0.42, 0.18],
      [0.54, 0.52, 0.28],
    ];
    for (let i = 0; i < pts.length; i++) {
      positions.push(pts[i][0], pts[i][1], pts[i][2]);
      normals.push(0, 1, 0);
      colors.push(stalkCols[i][0], stalkCols[i][1], stalkCols[i][2]);
    }
    indices.push(
      vBase + 0, vBase + 1, vBase + 2,
      vBase + 1, vBase + 3, vBase + 2,
      vBase + 2, vBase + 3, vBase + 4
    );
    vBase += 5;

    // Crossed warm silver-gold feathery plume cards at upper 38% of stalk
    for (let p = 0; p < 2; p++) {
      const pyaw = yaw + p * (Math.PI * 0.5);
      const pc = Math.cos(pyaw) * 0.055;
      const ps = Math.sin(pyaw) * 0.055;
      const yLo = h * 0.60;
      const yMid = h * 0.84;
      const yTop = h * 1.12;
      const plumePts = [
        [lean * 0.55 - pc * 0.4, yLo, 0.01 - ps * 0.4],
        [lean * 0.55 + pc * 0.4, yLo, 0.01 + ps * 0.4],
        [lean * 0.88 - pc, yMid, 0.03 - ps],
        [lean * 0.88 + pc, yMid, 0.03 + ps],
        [lean * 1.15, yTop, 0.05],
      ];
      const plumeCols = [
        [0.62, 0.56, 0.40],
        [0.62, 0.56, 0.40],
        [0.92, 0.85, 0.68],
        [0.92, 0.85, 0.68],
        [1.00, 0.96, 0.86],
      ];
      for (let i = 0; i < plumePts.length; i++) {
        positions.push(plumePts[i][0], plumePts[i][1], plumePts[i][2]);
        normals.push(0, 1, 0);
        colors.push(plumeCols[i][0], plumeCols[i][1], plumeCols[i][2]);
      }
      indices.push(
        vBase + 0, vBase + 1, vBase + 2,
        vBase + 1, vBase + 3, vBase + 2,
        vBase + 2, vBase + 3, vBase + 4
      );
      vBase += 5;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

function createWildflowerGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  // Slender green stem + 4 blossom petals at tip
  const stem = [
    [-0.015, 0, 0],
    [0.015, 0, 0],
    [-0.01, 0.34, 0.02],
    [0.01, 0.34, 0.02],
  ];
  for (const p of stem) {
    positions.push(p[0], p[1], p[2]);
    normals.push(0, 1, 0);
    colors.push(0.24, 0.42, 0.16);
  }
  indices.push(0, 1, 2, 1, 3, 2);
  let vBase = 4;

  for (let p = 0; p < 4; p++) {
    const a = (p / 4) * Math.PI * 2;
    const dx = Math.cos(a) * 0.095;
    const dz = Math.sin(a) * 0.095;
    const px = -Math.sin(a) * 0.04;
    const pz = Math.cos(a) * 0.04;
    positions.push(0, 0.34, 0.02, dx - px, 0.37, 0.02 + dz - pz, dx + px, 0.37, 0.02 + dz + pz);
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    colors.push(0.98, 0.88, 0.45, 0.96, 0.84, 0.92, 0.96, 0.84, 0.92);
    indices.push(vBase, vBase + 1, vBase + 2);
    vBase += 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Scatters GPU InstancedMesh wind-swaying & player-reactive meadow grass tufts + wildflowers
 * strictly over exposed outdoor terrain points (upward raycast keeps interiors 100% clean).
 */
export function scatterInstancedMeadowGrass(
  terrainMesh: THREE.Mesh,
  architectureRoot: THREE.Object3D | null,
  quality: GraphicsQuality,
  tintHex: string,
  onShaderCreated?: (mat: THREE.Material, refs: NativeShaderUniformRef) => void,
  opts?: { bounds?: { minX: number; maxX: number; minZ: number; maxZ: number }; isMobile?: boolean; visualStyle?: VisualStyle }
): THREE.Group | null {
  if (quality === 'low') return null;

  const isNextGen = (opts?.visualStyle ?? 'nextgen_aa') === 'nextgen_aa';
  const targetCount = opts?.isMobile
    ? quality === 'medium'
      ? 420
      : 720
    : quality === 'extreme'
      ? 1400
      : quality === 'high'
        ? 950
        : 480;

  const box = new THREE.Box3().setFromObject(terrainMesh);
  if (box.isEmpty()) return null;

  const minX = Math.max(box.min.x + 2.5, opts?.bounds?.minX ?? -Infinity);
  const maxX = Math.min(box.max.x - 2.5, opts?.bounds?.maxX ?? Infinity);
  const minZ = Math.max(box.min.z + 2.5, opts?.bounds?.minZ ?? -Infinity);
  const maxZ = Math.min(box.max.z - 2.5, opts?.bounds?.maxZ ?? Infinity);
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  if (spanX < 6 || spanZ < 6) return null;

  const ray = new THREE.Raycaster();
  const upDir = new THREE.Vector3(0, 1, 0);
  const downDir = new THREE.Vector3(0, -1, 0);
  const grassMatrices: THREE.Matrix4[] = [];
  const flowerMatrices: THREE.Matrix4[] = [];
  const reedMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const attempts = targetCount * 3;
  for (let i = 0; i < attempts && grassMatrices.length < targetCount; i++) {
    const x = minX + rand() * spanX;
    const z = minZ + rand() * spanZ;

    ray.set(new THREE.Vector3(x, box.max.y + 12, z), downDir);
    const tHits = ray.intersectObject(terrainMesh, false);
    if (tHits.length === 0) continue;
    const hit = tHits[0];
    if (hit.face && hit.face.normal.y < 0.88) continue;

    if (architectureRoot) {
      ray.set(new THREE.Vector3(x, hit.point.y + 0.08, z), upDir);
      const archHits = ray.intersectObject(architectureRoot, true);
      if (archHits.length > 0 && archHits[0].distance < 9.5) continue;
      ray.set(new THREE.Vector3(x, hit.point.y + 1.4, z), downDir);
      const floorHits = ray.intersectObject(architectureRoot, true);
      if (floorHits.length > 0 && floorHits[0].point.y >= hit.point.y - 0.12) continue;
    }

    dummy.position.set(x, hit.point.y - 0.02, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const sc = 0.72 + rand() * 0.68;
    dummy.scale.set(sc, sc * (0.82 + rand() * 0.38), sc);
    dummy.updateMatrix();
    grassMatrices.push(dummy.matrix.clone());

    if (isNextGen && i % 9 === 0 && flowerMatrices.length < Math.floor(targetCount * 0.14)) {
      dummy.scale.setScalar(0.85 + rand() * 0.45);
      dummy.updateMatrix();
      flowerMatrices.push(dummy.matrix.clone());
    }
    if (isNextGen && i % 13 === 0 && reedMatrices.length < Math.floor(targetCount * 0.11)) {
      const rsc = 0.88 + rand() * 0.52;
      dummy.scale.set(rsc, rsc * (0.9 + rand() * 0.35), rsc);
      dummy.updateMatrix();
      reedMatrices.push(dummy.matrix.clone());
    }
  }

  if (grassMatrices.length === 0) return null;

  const group = new THREE.Group();
  group.name = 'NativeMeadowFoliage';

  const makeFoliageMat = (color: THREE.Color, translucency = 0.62, rimStrength = 0.26) => {
    if (isNextGen) {
      const m = new THREE.MeshStandardMaterial({
        color,
        vertexColors: true,
        roughness: 0.72,
        metalness: 0.0,
        envMapIntensity: 0.42,
        side: THREE.DoubleSide,
      });
      patchNextGenWuxiaPBR(m, {
        profile: {
          category: 'foliage',
          roughness: 0.72,
          metalness: 0,
          envMapIntensity: 0.42,
          microBump: 0,
          cavityAo: 0.12,
          translucency,
          sssWrap: 0,
          anisoSheen: 0,
          rimStrength,
          emissiveBoost: 0,
        },
        windSway: true,
        playerBend: true,
        normalLift: 0.76,
        onUniforms: (refs) => onShaderCreated?.(m, refs),
      });
      return m;
    }
    const lm = new THREE.MeshLambertMaterial({
      color,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    patchStylizedWuxiaLambert(lm, {
      wrap: 0.38,
      brightness: 0.94,
      windSway: true,
      onUniforms: (refs) => onShaderCreated?.(lm, refs),
    });
    return lm;
  };

  const grassGeo = createGrassTuftGeometry();
  const grassMat = makeFoliageMat(new THREE.Color(tintHex), 0.64, 0.28);
  const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassMatrices.length);
  grassInst.name = 'NativeMeadowGrass';
  grassInst.castShadow = false;
  grassInst.receiveShadow = true;
  const grassTints = [
    new THREE.Color('#dceac4'),
    new THREE.Color('#f4eed0'),
    new THREE.Color('#c8dfb2'),
    new THREE.Color('#e8dfa8'),
  ];
  for (let i = 0; i < grassMatrices.length; i++) {
    grassInst.setMatrixAt(i, grassMatrices[i]);
    if (isNextGen) {
      grassInst.setColorAt(i, grassTints[i % grassTints.length]);
    }
  }
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  group.add(grassInst);

  if (flowerMatrices.length > 0) {
    const flGeo = createWildflowerGeometry();
    const flMat = makeFoliageMat(new THREE.Color('#ffffff'), 0.48, 0.22);
    const flInst = new THREE.InstancedMesh(flGeo, flMat, flowerMatrices.length);
    flInst.name = 'NativeWildflowers';
    flInst.castShadow = false;
    flInst.receiveShadow = false;
    const flowerPalette = [
      new THREE.Color('#f8cb64'),
      new THREE.Color('#fff5e6'),
      new THREE.Color('#f08ca0'),
      new THREE.Color('#b6aaf2'),
    ];
    for (let i = 0; i < flowerMatrices.length; i++) {
      flInst.setMatrixAt(i, flowerMatrices[i]);
      flInst.setColorAt(i, flowerPalette[i % flowerPalette.length]);
    }
    flInst.instanceMatrix.needsUpdate = true;
    if (flInst.instanceColor) flInst.instanceColor.needsUpdate = true;
    group.add(flInst);
  }

  if (reedMatrices.length > 0) {
    const reedGeo = createReedPlumeGeometry();
    const reedMat = makeFoliageMat(new THREE.Color('#ffffff'), 0.72, 0.36);
    const reedInst = new THREE.InstancedMesh(reedGeo, reedMat, reedMatrices.length);
    reedInst.name = 'NativeReedPlumes';
    reedInst.castShadow = false;
    reedInst.receiveShadow = true;
    for (let i = 0; i < reedMatrices.length; i++) {
      reedInst.setMatrixAt(i, reedMatrices[i]);
    }
    reedInst.instanceMatrix.needsUpdate = true;
    group.add(reedInst);
  }

  return group;
}
