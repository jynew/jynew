import * as THREE from 'three';

export type Jyx2ShaderKind =
  | 'lightbeam'
  | 'mktoon'
  | 'additive'
  | 'grass'
  | 'leaf'
  | 'billboard'
  | 'water'
  | 'character'
  | 'bigmap_items'
  | 'bigmap'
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
uniform float uSteps;
uniform float uToonEffect;
struct LambertMaterial {
  vec3 diffuseColor;
  float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
  float difLight = smoothstep( 0.0, 1.0, ( dotNL + 1.0 ) * 0.5 );
  float steps = max( 2.0, uSteps );
  float toon = floor( difLight * steps ) / steps;
  difLight = mix( difLight, toon, clamp( uToonEffect, 0.0, 1.0 ) );
  reflectedLight.directDiffuse += difLight * directLight.color * material.diffuseColor;
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * material.diffuseColor;
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;

const UNITY_MKTOON_PARS = /* glsl */ `
varying vec3 vViewPosition;
uniform float uLightThreshold;
uniform float uLightSmoothness;
uniform float uShadowIntensity;
uniform vec3 uShadowColor;
uniform vec3 uHighlightColor;
struct LambertMaterial {
  vec3 diffuseColor;
  float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float dotNL = max( 0.0, dot( geometryNormal, directLight.direction ) );
  float sm = max( 0.02, uLightSmoothness * 0.5 + 0.08 );
  float ramp = smoothstep( max( 0.0, uLightThreshold - sm ), min( 1.0, uLightThreshold + sm ), dotNL );
  vec3 hiCol = uHighlightColor * directLight.color;
  vec3 shCol = mix( hiCol, uShadowColor * 0.55 + vec3(0.08), clamp( uShadowIntensity, 0.0, 1.2 ) );
  vec3 diffTerm = mix( shCol, hiCol, ramp );
  reflectedLight.directDiffuse += diffTerm * material.diffuseColor;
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

interface CustomToonParams {
  steps?: number;
  toonEffect?: number;
  lightThreshold?: number;
  lightSmoothness?: number;
  shadowIntensity?: number;
  shadowColor?: string;
  highlightColor?: string;
}

function patchUnityLambertMaterial(
  mat: THREE.MeshLambertMaterial,
  kind: 'lambert' | 'toon' | 'mktoon' | 'leaf',
  terrainSplat?: Jyx2TerrainSplatMeta | null,
  params: CustomToonParams = {}
): void {
  const splatData = terrainSplat ? buildTerrainSplatUniforms(terrainSplat) : null;
  const cacheKey = splatData
    ? `jyx2:${kind}:terrain_${splatData.layerCount}`
    : `jyx2:${kind}`;

  mat.customProgramCacheKey = () => cacheKey;

  mat.onBeforeCompile = (shader) => {
    if (kind === 'toon') {
      shader.uniforms.uSteps = { value: params.steps ?? 3.0 };
      shader.uniforms.uToonEffect = { value: params.toonEffect ?? 0.45 };
    } else if (kind === 'mktoon') {
      shader.uniforms.uLightThreshold = { value: params.lightThreshold ?? 0.3 };
      shader.uniforms.uLightSmoothness = { value: params.lightSmoothness ?? 0.15 };
      shader.uniforms.uShadowIntensity = { value: params.shadowIntensity ?? 0.75 };
      shader.uniforms.uShadowColor = {
        value: new THREE.Color(params.shadowColor || '#23304d'),
      };
      shader.uniforms.uHighlightColor = {
        value: new THREE.Color(params.highlightColor || '#ffffff'),
      };
    }

    const pars =
      kind === 'toon'
        ? UNITY_HALF_LAMBERT_TOON_PARS
        : kind === 'mktoon'
          ? UNITY_MKTOON_PARS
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

/**
 * 1:1 port of Unity's Lightbeam/Lightbeam Detail shader:
 * MainTex packs beam falloff in .r and radial mask in .g (not RGB color!), tinted by _Color.
 */
function createLightbeamMaterial(
  srcMat: THREE.MeshStandardMaterial
): THREE.ShaderMaterial {
  const ud = srcMat.userData || {};
  const map = srcMat.map ?? null;
  if (map) {
    map.colorSpace = THREE.NoColorSpace;
    map.wrapS = THREE.ClampToEdgeWrapping;
    map.wrapT = THREE.ClampToEdgeWrapping;
    map.needsUpdate = true;
  }
  const tint = srcMat.color ? srcMat.color.clone() : new THREE.Color(0xf5e37d);
  const alpha = srcMat.opacity > 0.02 ? srcMat.opacity : 0.72;

  return new THREE.ShaderMaterial({
    name: srcMat.name,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uMap: { value: map },
      uHasMap: { value: map ? 1.0 : 0.0 },
      uColor: { value: tint },
      uAlpha: { value: alpha },
      uWidth: { value: Number(ud.lbWidth ?? 8.71) },
      uTweak: { value: Number(ud.lbTweak ?? 0.65) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFresnelFalloff;
      varying float vEyeDepth;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vEyeDepth = max(0.0, -mvPos.z);
        vec3 viewN = normalize(normalMatrix * normal);
        vec3 viewDir = normalize(-mvPos.xyz);
        vFresnelFalloff = abs(dot(viewN, viewDir));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform vec3 uColor;
      uniform float uAlpha;
      varying vec2 vUv;
      varying float vFresnelFalloff;
      varying float vEyeDepth;
      void main() {
        float beamAlpha = smoothstep(0.05, 0.85, vFresnelFalloff);
        if (uHasMap > 0.5) {
          vec4 m = texture2D(uMap, vUv);
          // R = beam horizontal/axial falloff, G = vertical/radial fade
          beamAlpha *= (0.35 + 0.65 * m.r) * m.g;
        }
        float vFade = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float nearFade = clamp(vEyeDepth * 0.2, 0.0, 1.0);
        float outA = clamp(uAlpha * beamAlpha * vFade * nearFade * 0.85, 0.0, 0.85);
        if (outA < 0.005) discard;
        gl_FragColor = vec4(uColor * 1.15, outA);
      }
    `,
  });
}

function createStylizedWaterMaterial(
  srcMat: THREE.MeshStandardMaterial
): THREE.ShaderMaterial {
  const ud = srcMat.userData || {};
  const map = srcMat.map ?? null;
  if (map) {
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.needsUpdate = true;
  }
  const deepCol = srcMat.color ? srcMat.color.clone() : new THREE.Color('#0d0ea2');
  const shallowCol = new THREE.Color(String(ud.waterShallowColor || '#3434fc'));

  return new THREE.ShaderMaterial({
    name: srcMat.name,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: map },
      uHasMap: { value: map ? 1.0 : 0.0 },
      uDeepColor: { value: deepCol },
      uShallowColor: { value: shallowCol },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float wave = 0.45;
        if (uHasMap > 0.5) {
          float n1 = texture2D(uMap, vUv * 24.0 + vec2(uTime * 0.035, uTime * 0.02)).r;
          float n2 = texture2D(uMap, vUv * 16.0 - vec2(uTime * 0.022, uTime * 0.03)).g;
          wave = 0.5 * (n1 + n2);
        } else {
          wave = 0.5 + 0.5 * sin(vUv.x * 80.0 + uTime * 1.4) * cos(vUv.y * 80.0 - uTime * 1.1);
        }
        vec3 col = mix(uDeepColor, uShallowColor, clamp(0.18 + wave * 0.36, 0.0, 0.65));
        col += vec3(0.08, 0.12, 0.2) * smoothstep(0.68, 0.92, wave);
        gl_FragColor = vec4(col, 0.96);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createOutlineMaterial(colorHex: string, width: number, isSkinned: boolean): THREE.ShaderMaterial {
  const col = new THREE.Color(colorHex || '#161210');
  // Unity StaticBakeObj often stores alpha=0 on dark outlines; keep subtle ink tone
  if (col.r + col.g + col.b < 0.05) col.setRGB(0.09, 0.07, 0.06);

  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: true,
    uniforms: {
      uOutlineColor: { value: col },
      uOutlineWidth: { value: width },
    },
    vertexShader: isSkinned
      ? /* glsl */ `
        #include <common>
        #include <skinning_pars_vertex>
        uniform float uOutlineWidth;
        void main() {
          #include <skinbase_vertex>
          #include <beginnormal_vertex>
          #include <skinnormal_vertex>
          #include <begin_vertex>
          #include <skinning_vertex>
          transformed += normalize(objectNormal) * uOutlineWidth;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
        }
      `
      : /* glsl */ `
        uniform float uOutlineWidth;
        void main() {
          vec3 extruded = position + normalize(normal) * uOutlineWidth;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
        }
      `,
    fragmentShader: /* glsl */ `
      uniform vec3 uOutlineColor;
      void main() {
        gl_FragColor = vec4(uOutlineColor, 1.0);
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
    tag === 'grass' ||
    tag === 'leaf' ||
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
  return fallbackShader;
}

export interface Jyx2MaterialOverrideOptions {
  defaultShader?: Jyx2ShaderKind;
  terrainSplat?: Jyx2TerrainSplatMeta | null;
  waterMaterialsOut?: THREE.Material[];
  enableOutlines?: boolean;
}

export function applyJyx2MaterialOverrides(
  root: THREE.Object3D,
  options: Jyx2MaterialOverrideOptions = {}
): void {
  const defaultShader = options.defaultShader ?? 'static';
  const enableOutlines = options.enableOutlines ?? true;
  const convertedMap = new Map<THREE.Material, THREE.Material>();
  const outlineTargets: Array<{ mesh: THREE.Mesh; width: number; color: string }> = [];

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material || mesh.userData?.isJyx2Outline) return;

    const srcList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const nextList: THREE.Material[] = [];
    let meshCastShadow = true;
    let meshReceiveShadow = true;
    let bestOutline: { width: number; color: string } | null = null;

    for (const rawMat of srcList) {
      if (!rawMat) continue;

      const kind = classifyShaderFromMaterial(rawMat, defaultShader);
      if (kind === 'lightbeam' || kind === 'additive' || kind === 'grass' || kind === 'billboard' || kind === 'water') {
        meshCastShadow = false;
        meshReceiveShadow = false;
      } else if (kind === 'leaf') {
        meshCastShadow = true;
        meshReceiveShadow = false;
      } else if (kind === 'terrain') {
        meshCastShadow = false;
        meshReceiveShadow = true;
      }

      const ud = rawMat.userData || {};
      const rawOw = Number(ud.outlineWidth ?? 0);
      if (
        enableOutlines &&
        !bestOutline &&
        (kind === 'character' ||
          kind === 'bigmap_items' ||
          kind === 'mktoon' ||
          (kind === 'static' && rawOw > 0.005)) &&
        rawOw > 0.001
      ) {
        const clamped =
          kind === 'character'
            ? Math.min(0.009, Math.max(0.004, rawOw * 0.55))
            : kind === 'bigmap_items'
              ? Math.min(0.024, Math.max(0.008, rawOw * 0.6))
              : kind === 'static'
                ? Math.min(0.012, Math.max(0.004, rawOw * 0.3))
                : Math.min(0.018, Math.max(0.005, rawOw * 0.45));
        bestOutline = { width: clamped, color: String(ud.outlineColor ?? '#1b1410') };
      } else if (enableOutlines && !bestOutline && kind === 'character') {
        bestOutline = { width: 0.005, color: '#1b1410' };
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

      if (kind === 'lightbeam') {
        replacement = createLightbeamMaterial(std);
      } else if (kind === 'additive') {
        replacement = new THREE.MeshBasicMaterial({
          name: std.name,
          map,
          color,
          side: THREE.DoubleSide,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          opacity: 0.72,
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
        if (Boolean(ud.waterUnlit) || std.name.toLowerCase().includes('water-jyx2')) {
          const sw = createStylizedWaterMaterial(std);
          options.waterMaterialsOut?.push(sw);
          replacement = sw;
        } else {
          const wm = new THREE.MeshPhongMaterial({
            name: std.name,
            map,
            color,
            emissive: color.clone().multiplyScalar(0.25),
            shininess: 72,
            specular: new THREE.Color(0xbce8ff),
            side: THREE.DoubleSide,
            transparent: true,
            opacity: Math.max(0.72, opacity < 0.99 ? opacity : 0.8),
          });
          options.waterMaterialsOut?.push(wm);
          replacement = wm;
        }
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
          emissiveIntensity: 0.85,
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
      } else if (kind === 'mktoon') {
        const isCutout = alphaTest > 0.01;
        const mm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: 0.85,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
        });
        patchUnityLambertMaterial(mm, 'mktoon', null, {
          lightThreshold: Number(ud.lightThreshold ?? 0.3),
          lightSmoothness: Number(ud.lightSmoothness ?? 0.12),
          shadowIntensity: Number(ud.shadowIntensity ?? 0.72),
          shadowColor: ud.shadowColor as string | undefined,
          highlightColor: ud.highlightColor as string | undefined,
        });
        replacement = mm;
      } else {
        const isCutout = alphaTest > 0.01;
        const useToon =
          kind === 'character' ||
          kind === 'bigmap_items' ||
          kind === 'bigmap' ||
          kind === 'scenesuf';
        const lm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: 0.9,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
        });
        patchUnityLambertMaterial(lm, useToon ? 'toon' : 'lambert', null, {
          steps: Number(ud.steps ?? 3.0),
          toonEffect: Number(ud.toonEffect ?? 0.45),
        });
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

    if (bestOutline && mesh.geometry && !transparentCheck(mesh.material)) {
      const posAttr = mesh.geometry.getAttribute('position');
      if (posAttr && posAttr.count <= 18000) {
        outlineTargets.push({ mesh, width: bestOutline.width, color: bestOutline.color });
      }
    }
  });

  // Attach Unity-style inverted-hull outline child meshes after traversal
  for (const t of outlineTargets) {
    const parent = t.mesh.parent;
    if (!parent) continue;
    const skinned = t.mesh as THREE.SkinnedMesh;
    const isSkinned = Boolean(skinned.isSkinnedMesh && skinned.skeleton);
    const mat = createOutlineMaterial(t.color, t.width, isSkinned);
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
    outObj.userData = { isJyx2Outline: true };
    parent.add(outObj);
  }
}

function transparentCheck(mat: THREE.Material | THREE.Material[]): boolean {
  const arr = Array.isArray(mat) ? mat : [mat];
  return arr.some((m) => m.transparent || m.alphaTest > 0.01);
}
