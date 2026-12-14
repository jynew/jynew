import * as THREE from 'three';

export type Jyx2ShaderKind =
  | 'additive'
  | 'grass'
  | 'leaf'
  | 'billboard'
  | 'water'
  | 'character'
  | 'scenesuf'
  | 'static'
  | 'terrain'
  | 'standard';

export interface Jyx2TerrainLayerMeta {
  url: string;
  repeatX: number;
  repeatY: number;
}

export interface Jyx2TerrainSplatMeta {
  splatUrls: string[];
  layers: Array<Jyx2TerrainLayerMeta | null>;
}

const textureLoader = new THREE.TextureLoader();
const splatTexCache = new Map<string, THREE.Texture>();

function loadTerrainSplatTexture(url: string, isControlMap: boolean): THREE.Texture {
  const key = `${isControlMap ? 'ctrl' : 'tile'}:${url}`;
  const cached = splatTexCache.get(key);
  if (cached) return cached;

  const tex = textureLoader.load(url);
  // Unity Texture2D.EncodeToPNG/JPG stores bottom-up rows, so flipY=false aligns directly with glTF UV (nx, 1-nz)
  tex.flipY = false;
  if (isControlMap) {
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
  } else {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
  }
  splatTexCache.set(key, tex);
  return tex;
}

const UNITY_LAMBERT_PARS = /* glsl */ `
varying vec3 vViewPosition;
struct LambertMaterial {
  vec3 diffuseColor;
  float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
  reflectedLight.directDiffuse += dotNL * directLight.color * material.diffuseColor;
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * material.diffuseColor;
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;

const UNITY_HALF_LAMBERT_TOON_PARS = /* glsl */ `
varying vec3 vViewPosition;
struct LambertMaterial {
  vec3 diffuseColor;
  float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
  float difLight = smoothstep( 0.0, 1.0, ( dotNL + 1.0 ) * 0.5 );
  float toon = floor( difLight * 3.0 ) / 3.0;
  difLight = mix( difLight, toon, 0.35 );
  reflectedLight.directDiffuse += difLight * directLight.color * material.diffuseColor;
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * material.diffuseColor;
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;

const UNITY_SOFT_HALF_LAMBERT_PARS = /* glsl */ `
varying vec3 vViewPosition;
struct LambertMaterial {
  vec3 diffuseColor;
  float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
  float difLight = mix( dotNL, ( dotNL + 1.0 ) * 0.5, 0.55 );
  reflectedLight.directDiffuse += difLight * directLight.color * material.diffuseColor;
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * material.diffuseColor;
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;

function buildTerrainSplatUniforms(splat: Jyx2TerrainSplatMeta): {
  splatMaps: THREE.Texture[];
  layerMaps: THREE.Texture[];
  layerRepeats: THREE.Vector2[];
  layerCount: number;
} | null {
  if (!splat.splatUrls?.length || !splat.layers?.length) return null;

  const fallbackTile = splat.layers.find((l) => l && l.url)?.url;
  if (!fallbackTile) return null;

  const splatMaps: THREE.Texture[] = [
    loadTerrainSplatTexture(splat.splatUrls[0], true),
    loadTerrainSplatTexture(splat.splatUrls[1] ?? splat.splatUrls[0], true),
  ];

  const layerMaps: THREE.Texture[] = [];
  const layerRepeats: THREE.Vector2[] = [];
  const count = Math.min(8, splat.layers.length);

  for (let i = 0; i < 8; i++) {
    const l = i < count ? splat.layers[i] : null;
    if (l && l.url) {
      layerMaps.push(loadTerrainSplatTexture(l.url, false));
      layerRepeats.push(new THREE.Vector2(l.repeatX || 12, l.repeatY || 12));
    } else {
      layerMaps.push(loadTerrainSplatTexture(fallbackTile, false));
      layerRepeats.push(new THREE.Vector2(12, 12));
    }
  }

  return { splatMaps, layerMaps, layerRepeats, layerCount: count };
}

function patchUnityLambertMaterial(
  mat: THREE.MeshLambertMaterial,
  kind: 'lambert' | 'toon' | 'leaf',
  terrainSplat?: Jyx2TerrainSplatMeta | null
): void {
  const splatData = terrainSplat ? buildTerrainSplatUniforms(terrainSplat) : null;
  const cacheKey = splatData
    ? `jyx2:${kind}:terrain_${splatData.layerCount}`
    : `jyx2:${kind}`;

  mat.customProgramCacheKey = () => cacheKey;

  mat.onBeforeCompile = (shader) => {
    const pars =
      kind === 'toon'
        ? UNITY_HALF_LAMBERT_TOON_PARS
        : kind === 'leaf'
          ? UNITY_SOFT_HALF_LAMBERT_PARS
          : UNITY_LAMBERT_PARS;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_lambert_pars_fragment>',
      pars
    );

    if (splatData) {
      shader.uniforms.uSplat0 = { value: splatData.splatMaps[0] };
      shader.uniforms.uSplat1 = { value: splatData.splatMaps[1] };
      shader.uniforms.uLayer0 = { value: splatData.layerMaps[0] };
      shader.uniforms.uLayer1 = { value: splatData.layerMaps[1] };
      shader.uniforms.uLayer2 = { value: splatData.layerMaps[2] };
      shader.uniforms.uLayer3 = { value: splatData.layerMaps[3] };
      shader.uniforms.uLayer4 = { value: splatData.layerMaps[4] };
      shader.uniforms.uLayer5 = { value: splatData.layerMaps[5] };
      shader.uniforms.uLayer6 = { value: splatData.layerMaps[6] };
      shader.uniforms.uLayer7 = { value: splatData.layerMaps[7] };
      shader.uniforms.uRepeats = { value: splatData.layerRepeats };
      shader.uniforms.uLayerCount = { value: splatData.layerCount };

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
  if ( wSum > 0.01 ) {
    diffuseColor.rgb *= splatRgb / wSum;
  } else {
    diffuseColor *= texture2D( map, vMapUv );
  }
#endif
`
        );
    }
  };
}

function classifyShaderFromMaterial(
  srcMat: THREE.Material,
  fallbackShader: Jyx2ShaderKind
): Jyx2ShaderKind {
  const tag = (srcMat.userData?.jyx2Shader as string | undefined)?.toLowerCase();
  if (
    tag === 'additive' ||
    tag === 'grass' ||
    tag === 'leaf' ||
    tag === 'billboard' ||
    tag === 'water' ||
    tag === 'character' ||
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
  return fallbackShader;
}

export interface Jyx2MaterialOverrideOptions {
  defaultShader?: Jyx2ShaderKind;
  terrainSplat?: Jyx2TerrainSplatMeta | null;
  waterMaterialsOut?: THREE.Material[];
}

export function applyJyx2MaterialOverrides(
  root: THREE.Object3D,
  options: Jyx2MaterialOverrideOptions = {}
): void {
  const defaultShader = options.defaultShader ?? 'static';
  const convertedMap = new Map<THREE.Material, THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;

    const srcList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const nextList: THREE.Material[] = [];
    let meshCastShadow = true;
    let meshReceiveShadow = true;

    for (const rawMat of srcList) {
      if (!rawMat) continue;

      const kind = classifyShaderFromMaterial(rawMat, defaultShader);
      if (kind === 'additive') {
        meshCastShadow = false;
        meshReceiveShadow = false;
      } else if (kind === 'grass') {
        meshCastShadow = false;
        meshReceiveShadow = false;
      } else if (kind === 'billboard') {
        meshCastShadow = false;
        meshReceiveShadow = false;
      } else if (kind === 'leaf') {
        meshCastShadow = true;
        meshReceiveShadow = false;
      } else if (kind === 'water') {
        meshCastShadow = false;
        meshReceiveShadow = false;
      } else if (kind === 'terrain') {
        meshCastShadow = false;
        meshReceiveShadow = true;
      }

      const cached = convertedMap.get(rawMat);
      if (cached) {
        nextList.push(cached);
        continue;
      }

      const std = rawMat as THREE.MeshStandardMaterial;
      const map = std.map ?? null;
      const color = std.color ? std.color.clone() : new THREE.Color(0xffffff);
      const emissive = std.emissive ? std.emissive.clone() : new THREE.Color(0x000000);
      const emissiveMap = std.emissiveMap ?? null;
      const side = std.side ?? THREE.FrontSide;
      const opacity = std.opacity ?? 1;
      const transparent = Boolean(std.transparent);
      const alphaTest = std.alphaTest ?? 0;

      let replacement: THREE.Material;

      if (kind === 'additive') {
        replacement = new THREE.MeshBasicMaterial({
          name: std.name,
          map,
          color,
          side: THREE.DoubleSide,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          opacity: 0.78,
        });
      } else if (kind === 'grass') {
        replacement = new THREE.MeshBasicMaterial({
          name: std.name,
          map,
          color,
          side: THREE.DoubleSide,
          transparent: false,
          alphaTest: Math.max(0.35, alphaTest || 0.45),
        });
      } else if (kind === 'water') {
        const wm = new THREE.MeshPhongMaterial({
          name: std.name,
          map,
          color,
          shininess: 70,
          specular: new THREE.Color(0xb8e6ff),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: Math.max(0.72, opacity < 0.99 ? opacity : 0.8),
        });
        options.waterMaterialsOut?.push(wm);
        replacement = wm;
      } else if (kind === 'billboard') {
        const bm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive: new THREE.Color(0x282d20),
          side: THREE.DoubleSide,
          transparent: false,
          alphaTest: Math.max(0.42, alphaTest || 0.48),
        });
        patchUnityLambertMaterial(bm, 'leaf');
        replacement = bm;
      } else if (kind === 'leaf') {
        const lm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: 0.95,
          side: THREE.DoubleSide,
          transparent: false,
          alphaTest: Math.max(0.35, alphaTest || 0.45),
        });
        patchUnityLambertMaterial(lm, 'leaf');
        replacement = lm;
      } else if (kind === 'terrain') {
        const tm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          side: THREE.FrontSide,
        });
        patchUnityLambertMaterial(tm, 'lambert', options.terrainSplat);
        replacement = tm;
      } else {
        const isCutout = alphaTest > 0.01;
        const lm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: 0.95,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
        });
        patchUnityLambertMaterial(
          lm,
          kind === 'character' || kind === 'scenesuf' ? 'toon' : 'lambert'
        );
        replacement = lm;
      }

      replacement.userData = { ...rawMat.userData, jyx2Converted: kind };
      convertedMap.set(rawMat, replacement);
      rawMat.dispose();
      nextList.push(replacement);
    }

    mesh.castShadow = meshCastShadow;
    mesh.receiveShadow = meshReceiveShadow;
    mesh.material = Array.isArray(mesh.material) ? nextList : (nextList[0] ?? mesh.material);
  });
}
