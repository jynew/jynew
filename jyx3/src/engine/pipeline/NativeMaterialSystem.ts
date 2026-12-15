import * as THREE from 'three';
import { loadCachedTexture } from '../core/AssetCache';
import type { Jyx2TerrainSplatMeta, VisualStyle } from '../core/types';
import { createNativeWaterMaterial, NativeWaterSystem } from './NativeWaterSystem';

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

export type StylizedShadingMode = 'mktoon' | 'cartoon' | 'lambert';

export interface NativeShaderUniformRef {
  uTime?: { value: number };
  uWindStrength?: { value: number };
  uHitFlash?: { value: number };
  uHitFlashColor?: { value: THREE.Color };
  uHighlight?: { value: number };
  uPlayerPos?: { value: THREE.Vector3 };
  uSunDir?: { value: THREE.Vector3 };
}

export interface NativeMaterialOptions {
  defaultShader?: Jyx2ShaderKind;
  terrainSplat?: Jyx2TerrainSplatMeta | null;
  waterSystem?: NativeWaterSystem;
  isWorldMap?: boolean;
  enableOutlines?: boolean;
  maxAnisotropy?: number;
  visualStyle?: VisualStyle;
  onShaderCreated?: (mat: THREE.Material, refs: NativeShaderUniformRef) => void;
}

export interface MaterialAnimationContext {
  windMaterials: Array<{ uTime: { value: number }; uWindStrength: { value: number } }>;
  timeMaterials: Array<{ uTime: { value: number } }>;
  dissolveMaterials: Array<{ uPlayerPos: { value: THREE.Vector3 } }>;
  sunMaterials: Array<{ uSunDir: { value: THREE.Vector3 } }>;
  clear: () => void;
  update: (
    elapsed: number,
    windStrength: number,
    playerPos?: THREE.Vector3,
    sunDir?: THREE.Vector3
  ) => void;
}

export function createMaterialAnimationContext(): MaterialAnimationContext {
  const windMaterials: MaterialAnimationContext['windMaterials'] = [];
  const timeMaterials: MaterialAnimationContext['timeMaterials'] = [];
  const dissolveMaterials: MaterialAnimationContext['dissolveMaterials'] = [];
  const sunMaterials: MaterialAnimationContext['sunMaterials'] = [];
  return {
    windMaterials,
    timeMaterials,
    dissolveMaterials,
    sunMaterials,
    clear() {
      windMaterials.length = 0;
      timeMaterials.length = 0;
      dissolveMaterials.length = 0;
      sunMaterials.length = 0;
    },
    update(
      elapsed: number,
      windStrength: number,
      playerPos?: THREE.Vector3,
      sunDir?: THREE.Vector3
    ) {
      for (const w of windMaterials) {
        w.uTime.value = elapsed;
        w.uWindStrength.value = windStrength;
      }
      for (const t of timeMaterials) {
        t.uTime.value = elapsed;
      }
      if (playerPos) {
        for (const d of dissolveMaterials) {
          d.uPlayerPos.value.copy(playerPos);
        }
      }
      if (sunDir) {
        for (const s of sunMaterials) {
          s.uSunDir.value.copy(sunDir).normalize();
        }
      }
    },
  };
}

export interface PbrSemanticProfile {
  category:
    | 'metal_blade'
    | 'wood_lacquer'
    | 'stone_tile'
    | 'snow_ice'
    | 'emissive'
    | 'foliage'
    | 'character'
    | 'architect';
  roughness: number;
  metalness: number;
  envMapIntensity: number;
  microBump: number;
  cavityAo: number;
  translucency: number;
  sssWrap: number;
  anisoSheen: number;
  rimStrength: number;
  emissiveBoost: number;
}

export function inferPbrProfile(
  matName: string,
  kind: Jyx2ShaderKind,
  emissive: THREE.Color
): PbrSemanticProfile {
  const n = (matName || '').toLowerCase();
  if (kind === 'character') {
    return {
      category: 'character',
      roughness: 0.62,
      metalness: 0.05,
      envMapIntensity: 0.68,
      microBump: 0.14,
      cavityAo: 0.14,
      translucency: 0,
      sssWrap: 0.34,
      anisoSheen: 0.28,
      rimStrength: 0.42,
      emissiveBoost: hasBrightEmission(emissive) ? 1.55 : 0.12,
    };
  }
  if (kind === 'leaf' || kind === 'grass' || kind === 'billboard') {
    return {
      category: 'foliage',
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.38,
      microBump: 0.1,
      cavityAo: 0.1,
      translucency: kind === 'billboard' ? 0.32 : 0.45,
      sssWrap: 0,
      anisoSheen: 0,
      rimStrength: 0.12,
      emissiveBoost: 0.08,
    };
  }
  if (
    hasBrightEmission(emissive) ||
    /(lantern|deng|torch|huoba|fire|flame|lamp|candle|glow|crystal|light|book)/i.test(n)
  ) {
    return {
      category: 'emissive',
      roughness: 0.34,
      metalness: 0.12,
      envMapIntensity: 0.9,
      microBump: 0.12,
      cavityAo: 0.12,
      translucency: 0,
      sssWrap: 0,
      anisoSheen: 0,
      rimStrength: 0.18,
      emissiveBoost: hasBrightEmission(emissive) ? 1.85 : 0.45,
    };
  }
  if (/(iron|metal|steel|sword|blade|weapon|door|langan|bronze|copper|gold|bell|ding|armou?r)/i.test(n)) {
    return {
      category: 'metal_blade',
      roughness: 0.3,
      metalness: 0.84,
      envMapIntensity: 1.2,
      microBump: 0.16,
      cavityAo: 0.18,
      translucency: 0,
      sssWrap: 0,
      anisoSheen: 0.15,
      rimStrength: 0.2,
      emissiveBoost: 0.08,
    };
  }
  if (/(snow|ice|frost|bing|xue)/i.test(n)) {
    return {
      category: 'snow_ice',
      roughness: 0.4,
      metalness: 0.04,
      envMapIntensity: 0.88,
      microBump: 0.14,
      cavityAo: 0.08,
      translucency: 0,
      sssWrap: 0.16,
      anisoSheen: 0,
      rimStrength: 0.18,
      emissiveBoost: 0.08,
    };
  }
  if (/(box|sark|wood|bamboo|zhu|table|chair|bed|desk|cabinet|chest|boat|roof|beam|pillar|mu)/i.test(n)) {
    return {
      category: 'wood_lacquer',
      roughness: 0.48,
      metalness: 0.05,
      envMapIntensity: 0.78,
      microBump: 0.24,
      cavityAo: 0.16,
      translucency: 0,
      sssWrap: 0,
      anisoSheen: 0,
      rimStrength: 0.1,
      emissiveBoost: 0.08,
    };
  }
  if (/(stone|rock|cliff|brick|tile|wall|floor|ground|road|stair|shan|shi)/i.test(n)) {
    return {
      category: 'stone_tile',
      roughness: 0.76,
      metalness: 0.03,
      envMapIntensity: 0.56,
      microBump: 0.34,
      cavityAo: 0.22,
      translucency: 0,
      sssWrap: 0,
      anisoSheen: 0,
      rimStrength: 0.06,
      emissiveBoost: 0.05,
    };
  }
  return {
    category: 'architect',
    roughness: 0.64,
    metalness: 0.05,
    envMapIntensity: 0.65,
    microBump: 0.22,
    cavityAo: 0.16,
    translucency: 0,
    sssWrap: 0,
    anisoSheen: 0,
    rimStrength: kind === 'bigmap_items' ? 0.18 : 0.08,
    emissiveBoost: 0.08,
  };
}

export interface StylizedWuxiaOpts {
  mode?: StylizedShadingMode;
  wrap?: number;
  brightness?: number;
  windSway?: boolean;
  playerBend?: boolean;
  cylindricalBillboard?: boolean;
  normalLift?: number;
  lightThreshold?: number;
  lightSmoothness?: number;
  shadowIntensity?: number;
  shadowColor?: string;
  highlightColor?: string;
  steps?: number;
  toonEffect?: number;
  rimStrength?: number;
  dissolve?: boolean;
  dissolveWorkDistance?: number;
  dissolveRatio?: number;
  onUniforms?: (refs: NativeShaderUniformRef) => void;
}

const MKTOON_DIR_LOOP_TARGET = `#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif`;

const MKTOON_DIR_LOOP_REPLACEMENT = `#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	int jyxDirIdx = 0;
	float jyxAtten = 1.0;
	float jyxHalfNdotL = 0.0;
	float jyxThresh = 0.65;
	float jyxSmooth = 0.01;
	float jyxToon = 1.0;
	vec3 jyxLit = vec3( 1.0 );
	float jyxMask = 1.0;
	vec3 jyxShad = vec3( 0.0 );
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		jyxAtten = 1.0;
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		jyxAtten = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		jyxHalfNdotL = max( 0.0, dot( geometryNormal, directLight.direction ) * 0.5 + 0.5 );
		jyxThresh = uLightThreshold * 0.5 + 0.5;
		jyxSmooth = max( 0.008, uLightSmoothness * 0.25 );
		jyxToon = smoothstep( jyxThresh - jyxSmooth, jyxThresh + jyxSmooth, jyxHalfNdotL );
		jyxLit = uHighlightColor * directLight.color;
		if ( jyxDirIdx == 0 ) {
			jyxMask = jyxToon * jyxAtten;
			jyxShad = mix( jyxLit, uShadowColor, uShadowIntensity );
			reflectedLight.directDiffuse += material.diffuseColor * mix( jyxShad, jyxLit, jyxMask );
		} else {
			reflectedLight.directDiffuse += material.diffuseColor * ( jyxLit * ( mix( 0.28, 1.0, jyxToon ) * jyxAtten * 0.85 ) );
		}
		jyxDirIdx ++;
	}
	#pragma unroll_loop_end
#endif`;

const BAYER_DISSOLVE_PARS = /* glsl */ `
varying vec3 vJyxDissolveWorldPos;
uniform vec3 uPlayerPos;
uniform float uDissolveWorkDist;
uniform float uDissolveRatio;
float jyxBayer4x4( vec2 p ) {
  int x = int( mod( p.x, 4.0 ) );
  int y = int( mod( p.y, 4.0 ) );
  int idx = x + y * 4;
  if ( idx == 0 ) return 0.0625;
  if ( idx == 1 ) return 0.5625;
  if ( idx == 2 ) return 0.1875;
  if ( idx == 3 ) return 0.6875;
  if ( idx == 4 ) return 0.8125;
  if ( idx == 5 ) return 0.3125;
  if ( idx == 6 ) return 0.9375;
  if ( idx == 7 ) return 0.4375;
  if ( idx == 8 ) return 0.2500;
  if ( idx == 9 ) return 0.7500;
  if ( idx == 10 ) return 0.1250;
  if ( idx == 11 ) return 0.6250;
  if ( idx == 12 ) return 1.0000;
  if ( idx == 13 ) return 0.5000;
  if ( idx == 14 ) return 0.8750;
  return 0.3750;
}
`;

const BAYER_DISSOLVE_CLIP = /* glsl */ `
if ( uPlayerPos.y > -500.0 ) {
  vec3 jyxTargetPos = uPlayerPos + vec3( 0.0, 0.9, 0.0 );
  vec3 jyxRay = jyxTargetPos - cameraPosition;
  float jyxRayLen = length( jyxRay );
  if ( jyxRayLen > 0.6 ) {
    vec3 jyxDir = jyxRay / jyxRayLen;
    vec3 jyxToFrag = vJyxDissolveWorldPos - cameraPosition;
    float jyxProj = dot( jyxToFrag, jyxDir );
    if ( jyxProj > 0.35 && jyxProj < jyxRayLen - 0.15 ) {
      float jyxPerp = length( jyxToFrag - jyxDir * jyxProj );
      if ( jyxPerp < uDissolveWorkDist ) {
        float jyxKeep = smoothstep( 0.0, uDissolveWorkDist, jyxPerp );
        jyxKeep = mix( 1.0 - uDissolveRatio, 1.0, jyxKeep );
        if ( jyxKeep < jyxBayer4x4( gl_FragCoord.xy ) ) discard;
      }
    }
  }
}
`;

/**
 * Patches MeshStandardMaterial for Next-Gen AA Modern Guofeng PBR + Stylized look:
 * - Tangent-free derivative micro-normals when external normalMap is absent
 * - Micro-cavity AO & roughness micro-variation
 * - Warm Skin SSS, Silk/Hair Sheen, and Sun-Sky Rim Light for characters
 * - Sunlit foliage forward-scatter translucency & interactive player grass bending
 * - Golden Fresnel hover/interact highlight & 4x4 Bayer camera-occlusion dissolve
 */
export function patchNextGenWuxiaPBR(
  mat: THREE.MeshStandardMaterial,
  opts: {
    profile: PbrSemanticProfile;
    windSway?: boolean;
    playerBend?: boolean;
    cylindricalBillboard?: boolean;
    normalLift?: number;
    dissolve?: boolean;
    dissolveWorkDistance?: number;
    dissolveRatio?: number;
    onUniforms?: (refs: NativeShaderUniformRef) => void;
  }
): void {
  const { profile } = opts;
  const windSway = Boolean(opts.windSway);
  const playerBend = Boolean(opts.playerBend);
  const cylindricalBillboard = Boolean(opts.cylindricalBillboard);
  const normalLift = THREE.MathUtils.clamp(opts.normalLift ?? 0, 0, 0.96);
  const dissolve = Boolean(opts.dissolve);
  const dissolveWorkDist = Math.max(0.5, opts.dissolveWorkDistance ?? 2.2);
  const dissolveRatio = THREE.MathUtils.clamp(opts.dissolveRatio ?? 0.65, 0.05, 0.95);
  const hasExternalNormal = Boolean(mat.normalMap);

  mat.customProgramCacheKey = () =>
    `jyx3:nextgen:pbr:v2:${profile.category}:${cylindricalBillboard ? 'billboard' : windSway ? 'wind' : 'mesh'}:${playerBend ? 'bend' : 'nb'}:${normalLift > 0.01 ? 'nl' : 'sn'}:${dissolve ? 'dis' : 'opq'}:${hasExternalNormal ? 'nmap' : 'mbump'}:${mat.userData?.jyx3CanopyShadow ? 'can' : 'ncan'}`;

  const lowerMatName = (mat.name || '').toLowerCase();
  const isWettableSurf =
    !cylindricalBillboard &&
    profile.category !== 'character' &&
    (/stone|tile|brick|floor|slate|ground|courtyard|road|step|rock|cliff|wall|bridge/.test(lowerMatName) ||
      profile.category === 'stone_tile' ||
      profile.category === 'architect');
  const isWoodSurf =
    !cylindricalBillboard &&
    profile.category !== 'character' &&
    (/wood|timber|pillar|beam|bamboo|plank|door|chair|table|desk|cabinet|fence|eave|roof/.test(lowerMatName) ||
      profile.category === 'wood_lacquer');
  const isSnowSurf =
    /snow|ice|frost|glacier/.test(lowerMatName) || profile.category === 'snow_ice';
  const hasCanopyShadow = Boolean(mat.userData?.jyx3CanopyShadow);

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uWindStrength = { value: 1.0 };
    shader.uniforms.uPlayerPos = { value: new THREE.Vector3(0, -999, 0) };
    shader.uniforms.uSunDir = { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() };
    shader.uniforms.uMicroBump = { value: hasExternalNormal ? 0.0 : profile.microBump };
    shader.uniforms.uCavityAo = { value: Math.min(0.28, profile.cavityAo) };
    shader.uniforms.uTranslucency = { value: profile.translucency };
    shader.uniforms.uSssWrap = { value: profile.category === 'character' ? Math.max(profile.sssWrap, 0.24) : profile.sssWrap };
    shader.uniforms.uAnisoSheen = { value: profile.anisoSheen };
    shader.uniforms.uRimStrength = { value: profile.category === 'character' ? Math.max(profile.rimStrength, 0.32) : profile.rimStrength };
    shader.uniforms.uNormalLift = { value: normalLift };
    shader.uniforms.uWetnessPatch = { value: isWettableSurf ? (hasCanopyShadow ? 0.52 : 0.28) : 0.0 };
    shader.uniforms.uWoodGrain = { value: isWoodSurf ? 0.36 : 0.0 };
    shader.uniforms.uSnowSparkle = { value: isSnowSurf ? 0.88 : 0.0 };
    shader.uniforms.uCanopyShadow = { value: hasCanopyShadow ? 1.0 : 0.0 };
    shader.uniforms.uHitFlash = { value: 0.0 };
    shader.uniforms.uHitFlashColor = { value: new THREE.Color('#fff0c0') };
    shader.uniforms.uHighlight = { value: 0.0 };
    shader.uniforms.uDissolveWorkDist = { value: dissolveWorkDist };
    shader.uniforms.uDissolveRatio = { value: dissolveRatio };
    mat.userData._uHighlight = shader.uniforms.uHighlight;

    opts.onUniforms?.({
      uTime: shader.uniforms.uTime,
      uWindStrength: shader.uniforms.uWindStrength,
      uHitFlash: shader.uniforms.uHitFlash,
      uHitFlashColor: shader.uniforms.uHitFlashColor,
      uHighlight: shader.uniforms.uHighlight,
      uSunDir: shader.uniforms.uSunDir,
      ...(dissolve || playerBend ? { uPlayerPos: shader.uniforms.uPlayerPos } : {}),
    });

    if (cylindricalBillboard) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
#include <common>
uniform float uTime;
uniform float uWindStrength;
varying vec3 vJyxWorldPos;
`
        )
        .replace(
          '#include <normal_vertex>',
          /* glsl */ `
#ifndef FLAT_SHADED
  vNormal = normalize( vec3( 0.0, 0.55, 0.835 ) );
#endif
`
        )
        .replace(
          '#include <project_vertex>',
          /* glsl */ `
#ifdef USE_INSTANCING
  mat4 jyxBillModel = modelMatrix * instanceMatrix;
#else
  mat4 jyxBillModel = modelMatrix;
#endif
vec3 jyxBillOrigin = ( jyxBillModel * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
float jyxBillSx = length( jyxBillModel[0].xyz );
float jyxBillSy = length( jyxBillModel[1].xyz );
float jyxBillSz = length( jyxBillModel[2].xyz );
vec3 jyxCamRight = vec3( viewMatrix[0][0], 0.0, viewMatrix[2][0] );
float jyxRightLen = length( jyxCamRight );
jyxCamRight = jyxRightLen > 0.0001 ? jyxCamRight / jyxRightLen : vec3( 1.0, 0.0, 0.0 );
vec3 jyxCamUp = vec3( 0.0, 1.0, 0.0 );
vec3 jyxCamFwd = normalize( cross( jyxCamRight, jyxCamUp ) );
float jyxBillPhase = uTime * 1.45 + jyxBillOrigin.x * 0.35 + jyxBillOrigin.z * 0.31;
float jyxBillSway = sin( jyxBillPhase ) * clamp( max( 0.0, transformed.y ) * 0.045, 0.0, 0.14 ) * uWindStrength;
vec3 jyxBillWorld = jyxBillOrigin
  + jyxCamRight * ( ( transformed.x + jyxBillSway ) * jyxBillSx )
  + jyxCamUp * ( transformed.y * jyxBillSy )
  + jyxCamFwd * ( transformed.z * jyxBillSz );
vJyxWorldPos = jyxBillWorld;
vec4 mvPosition = viewMatrix * vec4( jyxBillWorld, 1.0 );
gl_Position = projectionMatrix * mvPosition;
`
        );
    } else {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
#include <common>
uniform float uTime;
uniform float uWindStrength;
uniform vec3 uPlayerPos;
varying vec3 vJyxWorldPos;
${dissolve ? 'varying vec3 vJyxDissolveWorldPos;' : ''}
`
        )
        .replace(
          '#include <project_vertex>',
          /* glsl */ `
${
  windSway
    ? /* glsl */ `
#ifdef USE_INSTANCING
  vec4 jyxWindW = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
#else
  vec4 jyxWindW = modelMatrix * vec4( transformed, 1.0 );
#endif
float jyxWPhase = uTime * 1.85 + jyxWindW.x * 0.55 + jyxWindW.z * 0.49;
float jyxWAmp = clamp( max( 0.0, transformed.y ) * 0.075, 0.0, 0.22 ) * uWindStrength;
transformed.x += sin( jyxWPhase ) * jyxWAmp;
transformed.z += cos( jyxWPhase * 0.82 ) * jyxWAmp * 0.72;
`
    : ''
}
#include <project_vertex>
#ifdef USE_INSTANCING
  vec4 jyxWorldAfter = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
#else
  vec4 jyxWorldAfter = modelMatrix * vec4( transformed, 1.0 );
#endif
${
  playerBend
    ? /* glsl */ `
if ( uPlayerPos.y > -500.0 ) {
  vec2 jyxToBlade = jyxWorldAfter.xz - uPlayerPos.xz;
  float jyxDistP = length( jyxToBlade );
  if ( jyxDistP < 1.55 && jyxDistP > 0.01 ) {
    float jyxPush = pow( 1.0 - jyxDistP / 1.55, 1.6 ) * clamp( max( 0.0, transformed.y ) * 1.3, 0.0, 0.45 );
    vec2 jyxPushDir = jyxToBlade / jyxDistP;
    jyxWorldAfter.x += jyxPushDir.x * jyxPush;
    jyxWorldAfter.z += jyxPushDir.y * jyxPush;
    jyxWorldAfter.y -= jyxPush * 0.22;
    mvPosition = viewMatrix * jyxWorldAfter;
    gl_Position = projectionMatrix * mvPosition;
  }
}
`
    : ''
}
vJyxWorldPos = jyxWorldAfter.xyz;
${dissolve ? 'vJyxDissolveWorldPos = vJyxWorldPos;' : ''}
`
        );
    }

    let frag = shader.fragmentShader.replace(
      '#include <common>',
      /* glsl */ `
#include <common>
uniform float uTime;
uniform float uMicroBump;
uniform float uCavityAo;
uniform float uTranslucency;
uniform float uSssWrap;
uniform float uAnisoSheen;
uniform float uRimStrength;
uniform float uNormalLift;
uniform float uHitFlash;
uniform vec3 uHitFlashColor;
uniform float uHighlight;
uniform vec3 uSunDir;
varying vec3 vJyxWorldPos;
${dissolve ? BAYER_DISSOLVE_PARS : ''}
`
    );

    if (dissolve) {
      frag = frag.replace(
        '#include <clipping_planes_fragment>',
        /* glsl */ `
#include <clipping_planes_fragment>
${BAYER_DISSOLVE_CLIP}
`
      );
    }

    frag = frag
      .replace(
        '#include <dithering_pars_fragment>',
        /* glsl */ `
#include <dithering_pars_fragment>
uniform float uWetnessPatch;
uniform float uWoodGrain;
uniform float uSnowSparkle;
uniform float uCanopyShadow;
`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
#include <roughnessmap_fragment>
float jyxSurfLuma = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
roughnessFactor = clamp( roughnessFactor * mix( 0.80, 1.18, 1.0 - jyxSurfLuma ), 0.12, 0.98 );
if ( uCavityAo > 0.001 ) {
  diffuseColor.rgb *= mix( 1.0 - uCavityAo, 1.0, smoothstep( 0.05, 0.38, jyxSurfLuma ) );
}
mat3 jyxV3 = mat3( viewMatrix );
vec3 jyxRelV = -vViewPosition;
vec3 jyxWorldPos = cameraPosition + vec3(
  dot( jyxV3[ 0 ], jyxRelV ),
  dot( jyxV3[ 1 ], jyxRelV ),
  dot( jyxV3[ 2 ], jyxRelV )
);
#ifdef FLAT_SHADED
vec3 jyxFaceN = normalize( cross( dFdx( jyxRelV ), dFdy( jyxRelV ) ) + vec3( 0.0, 0.0, 0.0001 ) );
vec3 jyxWorldN = normalize( vec3(
  dot( jyxV3[ 0 ], jyxFaceN ),
  dot( jyxV3[ 1 ], jyxFaceN ),
  dot( jyxV3[ 2 ], jyxFaceN )
) + vec3( 0.0, 0.0001, 0.0 ) );
#else
vec3 jyxWorldN = normalize( vec3(
  dot( jyxV3[ 0 ], vNormal ),
  dot( jyxV3[ 1 ], vNormal ),
  dot( jyxV3[ 2 ], vNormal )
) + vec3( 0.0, 0.0001, 0.0 ) );
#endif
float jyxMacro1 = sin( dot( jyxWorldPos.xz, vec2( 0.37, 0.29 ) ) + cos( jyxWorldPos.z * 0.24 ) );
float jyxMacro2 = sin( dot( jyxWorldPos.xz, vec2( -0.58, 0.71 ) ) + jyxMacro1 * 0.85 );
float jyxMacroNoise = 0.5 + 0.25 * jyxMacro1 + 0.25 * jyxMacro2;
float jyxMicro1 = sin( dot( jyxWorldPos.xz + jyxWorldPos.yy * 0.65, vec2( 16.4, 11.2 ) ) );
float jyxMicro2 = sin( dot( jyxWorldPos.xz + jyxWorldPos.yy * 0.45, vec2( -27.8, 21.9 ) ) + jyxMicro1 * 0.7 );
float jyxMicroNoise = 0.5 + 0.25 * jyxMicro1 + 0.25 * jyxMicro2;
if ( uWetnessPatch > 0.01 ) {
  float jyxUp = smoothstep( 0.48, 0.88, jyxWorldN.y );
  float jyxWet = smoothstep( 0.50, 0.76, jyxMacroNoise + ( jyxMicroNoise - 0.5 ) * 0.14 ) * jyxUp * uWetnessPatch;
  roughnessFactor = mix( roughnessFactor, 0.16, clamp( jyxWet * 1.15, 0.0, 0.85 ) );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.88, 0.90, 0.92 ), jyxWet * 0.65 );
  diffuseColor.rgb *= mix( 0.94, 1.06, jyxMicroNoise );
}
if ( uWoodGrain > 0.01 ) {
  float jyxGrain = 0.5 + 0.5 * sin( jyxWorldPos.y * 4.2 + jyxWorldPos.x * 24.0 + jyxWorldPos.z * 21.0 + jyxMacroNoise * 3.4 );
  diffuseColor.rgb *= mix( 0.90, 1.09, jyxGrain * uWoodGrain + ( 1.0 - uWoodGrain ) * 0.5 );
  roughnessFactor = clamp( roughnessFactor * mix( 0.86, 1.14, jyxGrain ), 0.18, 0.96 );
}
if ( uCanopyShadow > 0.5 ) {
  float jyxDrift = uTime * 0.24;
  float jyxLeaf1 = sin( dot( jyxWorldPos.xz + vec2( jyxDrift * 0.45, jyxDrift * 0.28 ), vec2( 0.74, -0.52 ) ) );
  float jyxLeaf2 = cos( dot( jyxWorldPos.xz - vec2( jyxDrift * 0.32, -jyxDrift * 0.40 ), vec2( -0.49, 0.81 ) ) + jyxLeaf1 * 0.9 );
  float jyxCanopy = smoothstep( -0.35, 0.65, 0.5 * ( jyxLeaf1 + jyxLeaf2 ) );
  float jyxCanopyUp = smoothstep( 0.25, 0.78, jyxWorldN.y );
  diffuseColor.rgb *= mix( 1.0, mix( 0.84, 1.06, jyxCanopy ), jyxCanopyUp );
}
`
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
#include <normal_fragment_maps>
if ( uMicroBump > 0.001 ) {
  float jyxCamDist = length( vViewPosition );
  float jyxBumpFade = 1.0 - smoothstep( 9.0, 26.0, jyxCamDist );
  if ( jyxBumpFade > 0.01 ) {
    vec3 jyxSigX = dFdx( -vViewPosition );
    vec3 jyxSigY = dFdy( -vViewPosition );
    vec3 jyxR1 = cross( jyxSigY, normal );
    vec3 jyxR2 = cross( normal, jyxSigX );
    float jyxDet = dot( jyxSigX, jyxR1 );
    float jyxSign = jyxDet < 0.0 ? -1.0 : 1.0;
    vec3 jyxGrad = jyxSign * ( dFdx( jyxSurfLuma ) * jyxR1 + dFdy( jyxSurfLuma ) * jyxR2 );
    normal = normalize( abs( jyxDet ) * normal - ( uMicroBump * jyxBumpFade * 0.42 ) * jyxGrad );
  }
}
`
      );

    if (normalLift > 0.01) {
      frag = frag.replace(
        '#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace(
          'vec3 geometryNormal = normal;',
          'vec3 jyxWorldUpView = normalize( vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] ) );\nvec3 geometryNormal = normalize( mix( normal, jyxWorldUpView, uNormalLift ) );'
        )
      );
    }

    frag = frag.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
vec3 jyxViewDir = normalize( vViewPosition );
vec3 jyxSunView = normalize( ( viewMatrix * vec4( uSunDir, 0.0 ) ).xyz );
float jyxNdotV = clamp( dot( normal, jyxViewDir ), 0.0, 1.0 );
if ( uSnowSparkle > 0.01 ) {
  float jyxGlintHash = fract( sin( dot( floor( jyxWorldPos.xz * 22.0 ) + floor( jyxWorldPos.yy * 22.0 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  float jyxViewSpec = pow( clamp( dot( reflect( -jyxSunView, normal ), jyxViewDir ), 0.0, 1.0 ), 18.0 );
  float jyxGlint = step( 0.91, jyxGlintHash ) * smoothstep( 0.35, 0.85, jyxWorldN.y ) * ( 0.28 + 1.45 * jyxViewSpec );
  outgoingLight += vec3( 1.10, 1.04, 0.94 ) * ( jyxGlint * uSnowSparkle * 0.55 );
  outgoingLight += vec3( 0.12, 0.20, 0.32 ) * pow( 1.0 - jyxNdotV, 2.2 ) * 0.22;
}

// Warm Skin SSS wrap for character faces/hands & snow subsurface soften
if ( uSssWrap > 0.001 ) {
  float jyxBackNL = clamp( dot( normal, jyxSunView ) * 0.5 + 0.5, 0.0, 1.0 );
  outgoingLight += diffuseColor.rgb * vec3( 1.0, 0.44, 0.28 ) * ( smoothstep( 0.15, 0.72, jyxBackNL ) * ( 1.0 - smoothstep( 0.45, 0.95, jyxBackNL ) ) * uSssWrap );
}

// Anisotropic hair / silk sheen highlight band
if ( uAnisoSheen > 0.001 ) {
  vec3 jyxH = normalize( jyxSunView + jyxViewDir );
  vec3 jyxAnisoT = normalize( cross( vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] ), normal ) + vec3( 0.0001 ) );
  float jyxTdotH = dot( jyxAnisoT, jyxH );
  float jyxSheen = pow( max( 0.0, 1.0 - jyxTdotH * jyxTdotH ), 18.0 ) * clamp( dot( normal, jyxSunView ) + 0.25, 0.0, 1.0 );
  outgoingLight += mix( diffuseColor.rgb, vec3( 1.0, 0.96, 0.88 ), 0.45 ) * ( jyxSheen * uAnisoSheen );
}

// Sunlit foliage forward-scatter translucency
if ( uTranslucency > 0.001 ) {
  float jyxTrans = pow( clamp( dot( jyxViewDir, jyxSunView ), 0.0, 1.0 ), 3.0 );
  outgoingLight += diffuseColor.rgb * vec3( 1.15, 1.25, 0.72 ) * ( jyxTrans * uTranslucency );
}

// Directional Fresnel silhouette rim light
if ( uRimStrength > 0.001 ) {
  float jyxFresnel = pow( 1.0 - jyxNdotV, 3.4 );
  float jyxSunBias = clamp( dot( normal, jyxSunView ) * 0.5 + 0.65, 0.2, 1.0 );
  outgoingLight += mix( diffuseColor.rgb * 1.15, vec3( 0.92, 0.95, 1.0 ), 0.4 ) * ( jyxFresnel * jyxSunBias * uRimStrength );
}

// Next-gen animated warm-gold Fresnel interact highlight (crisp silhouette rim without blowing out textures)
if ( uHighlight > 0.005 ) {
  float jyxPulse = 0.84 + 0.16 * sin( uTime * 5.0 );
  float jyxGoldRim = pow( 1.0 - jyxNdotV, 2.4 );
  vec3 jyxGoldCol = vec3( 1.02, 0.78, 0.26 ) * jyxPulse;
  outgoingLight += jyxGoldCol * ( 0.04 + 0.64 * jyxGoldRim ) * uHighlight;
}

// Hit flash pulse
outgoingLight = mix( outgoingLight, uHitFlashColor * 1.35, uHitFlash );

#include <opaque_fragment>
`
    );

    shader.fragmentShader = frag;
  };
}

/**
 * Patches MeshLambertMaterial to match Classic Unity JYX2 shaders 1:1.
 */
export function patchStylizedWuxiaLambert(
  mat: THREE.MeshLambertMaterial,
  opts: StylizedWuxiaOpts = {}
): void {
  const mode: StylizedShadingMode = opts.mode ?? 'lambert';
  const wrap = opts.wrap ?? 0.08;
  const brightness = opts.brightness ?? (mode === 'mktoon' ? 0.75 : 0.94);
  const windSway = Boolean(opts.windSway);
  const cylindricalBillboard = Boolean(opts.cylindricalBillboard);
  const normalLift = THREE.MathUtils.clamp(opts.normalLift ?? 0, 0, 0.98);
  const lightThreshold = opts.lightThreshold ?? 0.3;
  const lightSmoothness = opts.lightSmoothness ?? 0.029;
  const shadowIntensity = opts.shadowIntensity ?? 0.8;
  const shadowColor = new THREE.Color(opts.shadowColor || '#00124D');
  const highlightColor = new THREE.Color(opts.highlightColor || '#FFFFFF');
  const steps = Math.max(1, opts.steps ?? 3);
  const toonEffect = THREE.MathUtils.clamp(opts.toonEffect ?? 0.5, 0, 1);
  const rimStrength = opts.rimStrength ?? 0;
  const dissolve = Boolean(opts.dissolve);
  const dissolveWorkDist = Math.max(0.5, opts.dissolveWorkDistance ?? 2.2);
  const dissolveRatio = THREE.MathUtils.clamp(opts.dissolveRatio ?? 0.65, 0.05, 0.95);

  mat.customProgramCacheKey = () =>
    `jyx3:v5:${mode}:${cylindricalBillboard ? 'billboard' : 'mesh'}:${windSway ? 'wind' : 'still'}:${normalLift > 0.01 ? 'foliage' : 'solid'}:${dissolve ? 'dissolve' : 'opaque'}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uWindStrength = { value: 1.0 };
    shader.uniforms.uWrap = { value: wrap };
    shader.uniforms.uBrightness = { value: brightness };
    shader.uniforms.uNormalLift = { value: normalLift };
    shader.uniforms.uHitFlash = { value: 0.0 };
    shader.uniforms.uHitFlashColor = { value: new THREE.Color('#fff0c0') };
    shader.uniforms.uHighlight = { value: 0.0 };
    shader.uniforms.uLightThreshold = { value: lightThreshold };
    shader.uniforms.uLightSmoothness = { value: lightSmoothness };
    shader.uniforms.uShadowIntensity = { value: shadowIntensity };
    shader.uniforms.uShadowColor = { value: shadowColor };
    shader.uniforms.uHighlightColor = { value: highlightColor };
    shader.uniforms.uSteps = { value: steps };
    shader.uniforms.uToonEffect = { value: toonEffect };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uPlayerPos = { value: new THREE.Vector3(0, -999, 0) };
    shader.uniforms.uDissolveWorkDist = { value: dissolveWorkDist };
    shader.uniforms.uDissolveRatio = { value: dissolveRatio };
    mat.userData._uHighlight = shader.uniforms.uHighlight;

    opts.onUniforms?.({
      uTime: shader.uniforms.uTime,
      uWindStrength: shader.uniforms.uWindStrength,
      uHitFlash: shader.uniforms.uHitFlash,
      uHitFlashColor: shader.uniforms.uHitFlashColor,
      uHighlight: shader.uniforms.uHighlight,
      ...(dissolve ? { uPlayerPos: shader.uniforms.uPlayerPos } : {}),
    });

    if (cylindricalBillboard) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
#include <common>
uniform float uTime;
uniform float uWindStrength;
`
        )
        .replace(
          '#include <normal_vertex>',
          /* glsl */ `
#ifndef FLAT_SHADED
  vNormal = normalize( vec3( 0.0, 0.55, 0.835 ) );
#endif
`
        )
        .replace(
          '#include <project_vertex>',
          /* glsl */ `
#ifdef USE_INSTANCING
  mat4 jyxBillModel = modelMatrix * instanceMatrix;
#else
  mat4 jyxBillModel = modelMatrix;
#endif
vec3 jyxBillOrigin = ( jyxBillModel * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
float jyxBillSx = length( jyxBillModel[0].xyz );
float jyxBillSy = length( jyxBillModel[1].xyz );
float jyxBillSz = length( jyxBillModel[2].xyz );
vec3 jyxCamRight = vec3( viewMatrix[0][0], 0.0, viewMatrix[2][0] );
float jyxRightLen = length( jyxCamRight );
jyxCamRight = jyxRightLen > 0.0001 ? jyxCamRight / jyxRightLen : vec3( 1.0, 0.0, 0.0 );
vec3 jyxCamUp = vec3( 0.0, 1.0, 0.0 );
vec3 jyxCamFwd = normalize( cross( jyxCamRight, jyxCamUp ) );
float jyxBillPhase = uTime * 1.45 + jyxBillOrigin.x * 0.35 + jyxBillOrigin.z * 0.31;
float jyxBillSway = sin( jyxBillPhase ) * clamp( max( 0.0, transformed.y ) * 0.045, 0.0, 0.14 ) * uWindStrength;
vec3 jyxBillWorld = jyxBillOrigin
  + jyxCamRight * ( ( transformed.x + jyxBillSway ) * jyxBillSx )
  + jyxCamUp * ( transformed.y * jyxBillSy )
  + jyxCamFwd * ( transformed.z * jyxBillSz );
vec4 mvPosition = viewMatrix * vec4( jyxBillWorld, 1.0 );
gl_Position = projectionMatrix * mvPosition;
`
        );
    } else if (windSway) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
#include <common>
uniform float uTime;
uniform float uWindStrength;
`
        )
        .replace(
          '#include <project_vertex>',
          /* glsl */ `
vec4 jyxWindW = modelMatrix * vec4( transformed, 1.0 );
float jyxPhase = uTime * 1.7 + jyxWindW.x * 0.42 + jyxWindW.z * 0.37;
float jyxAmp = clamp( max(0.0, transformed.y) * 0.065, 0.0, 0.18 ) * uWindStrength;
transformed.x += sin( jyxPhase ) * jyxAmp;
transformed.z += cos( jyxPhase * 0.85 ) * jyxAmp * 0.7;
#include <project_vertex>
`
        );
    } else if (dissolve) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
#include <common>
varying vec3 vJyxDissolveWorldPos;
`
        )
        .replace(
          '#include <project_vertex>',
          /* glsl */ `
#include <project_vertex>
#ifdef USE_INSTANCING
  vJyxDissolveWorldPos = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
#else
  vJyxDissolveWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
#endif
`
        );
    }

    let lambertPars = THREE.ShaderChunk.lights_lambert_pars_fragment
      .replace(
        'void RE_Direct_Lambert(',
        /* glsl */ `
uniform float uWrap;
uniform float uBrightness;
uniform float uNormalLift;
uniform float uHitFlash;
uniform vec3 uHitFlashColor;
uniform float uHighlight;
uniform float uLightThreshold;
uniform float uLightSmoothness;
uniform float uShadowIntensity;
uniform vec3 uShadowColor;
uniform vec3 uHighlightColor;
uniform float uSteps;
uniform float uToonEffect;
uniform float uRimStrength;
void RE_Direct_Lambert(`
      )
      .replace(
        'reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
        'reflectedLight.indirectDiffuse += irradiance * material.diffuseColor;'
      );

    if (mode === 'cartoon') {
      lambertPars = lambertPars.replace(
        `	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );`,
        /* glsl */ `	float jyxRawNL = max( 0.0, dot( geometryNormal, directLight.direction ) );
	float jyxDif = ( jyxRawNL + 1.0 ) * 0.5;
	jyxDif = smoothstep( 0.0, 1.0, jyxDif );
	float jyxToonStep = floor( jyxDif * uSteps ) / max( 1.0, uSteps );
	jyxDif = mix( jyxDif, jyxToonStep, uToonEffect );
	reflectedLight.directDiffuse += ( jyxDif * directLight.color ) * material.diffuseColor;`
      );
    } else if (mode === 'mktoon') {
      lambertPars = lambertPars.replace(
        `	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );`,
        `	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	reflectedLight.directDiffuse += ( dotNL * directLight.color ) * material.diffuseColor;`
      );
    } else {
      lambertPars = lambertPars.replace(
        `	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );`,
        `	float jyxRawNL = dot( geometryNormal, directLight.direction );
	float dotNL = mix( saturate( jyxRawNL ), saturate( ( jyxRawNL + uWrap ) / ( 1.0 + uWrap ) ), 0.35 );
	reflectedLight.directDiffuse += ( dotNL * directLight.color ) * material.diffuseColor;`
      );
    }

    let frag = shader.fragmentShader.replace(
      '#include <lights_lambert_pars_fragment>',
      lambertPars
    );

    if (dissolve) {
      frag = frag
        .replace(
          '#include <common>',
          /* glsl */ `
#include <common>
${BAYER_DISSOLVE_PARS}
`
        )
        .replace(
          '#include <clipping_planes_fragment>',
          /* glsl */ `
#include <clipping_planes_fragment>
${BAYER_DISSOLVE_CLIP}
`
        );
    }

    if (mode === 'mktoon') {
      const lightsBegin = THREE.ShaderChunk.lights_fragment_begin.replace(
        MKTOON_DIR_LOOP_TARGET,
        MKTOON_DIR_LOOP_REPLACEMENT
      );
      frag = frag.replace('#include <lights_fragment_begin>', lightsBegin);
    } else if (normalLift > 0.01) {
      frag = frag.replace(
        '#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace(
          'vec3 geometryNormal = normal;',
          'vec3 jyxWorldUpView = normalize( vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] ) );\nvec3 geometryNormal = normalize( mix( normal, jyxWorldUpView, uNormalLift ) );'
        )
      );
    }

    frag = frag.replace(
      'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
      /* glsl */ `
vec3 outgoingLight = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * uBrightness + totalEmissiveRadiance;
if ( uRimStrength > 0.001 ) {
  float jyxRim = pow( clamp( 1.0 - max( 0.0, dot( geometryNormal, geometryViewDir ) ), 0.0, 1.0 ), 3.2 );
  outgoingLight += diffuseColor.rgb * jyxRim * uRimStrength;
}
outgoingLight = mix( outgoingLight, vec3( 0.85, 0.22, 0.16 ) + outgoingLight * 0.35, uHighlight * 0.65 );
outgoingLight = mix( outgoingLight, uHitFlashColor * 1.25, uHitFlash );
`
    );

    shader.fragmentShader = frag;
  };
}

export const patchStylizedWuxiaPBR = patchStylizedWuxiaLambert;

let cachedLightbeamDetailTex: THREE.Texture | null = null;
function getLightbeamDetailTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  if (!cachedLightbeamDetailTex) {
    cachedLightbeamDetailTex = loadCachedTexture('/assets/jyx2-vfx/Lightbeam_Cloud_Alpha.png');
    cachedLightbeamDetailTex.wrapS = THREE.RepeatWrapping;
    cachedLightbeamDetailTex.wrapT = THREE.RepeatWrapping;
    cachedLightbeamDetailTex.colorSpace = THREE.SRGBColorSpace;
    cachedLightbeamDetailTex.needsUpdate = true;
  }
  return cachedLightbeamDetailTex;
}

function createLightbeamMaterial(
  srcMat: THREE.MeshStandardMaterial,
  onUniforms?: (refs: NativeShaderUniformRef) => void,
  opts?: { topFaceOnly?: boolean }
): THREE.ShaderMaterial {
  const ud = srcMat.userData || {};
  const map = srcMat.map ?? null;
  if (map) {
    map.colorSpace = THREE.NoColorSpace;
    map.wrapS = THREE.ClampToEdgeWrapping;
    map.wrapT = THREE.ClampToEdgeWrapping;
    map.needsUpdate = true;
  }
  const detailMap = getLightbeamDetailTexture();
  const tint = srcMat.color ? srcMat.color.clone() : new THREE.Color(0.958, 0.89, 0.487);
  const alpha = srcMat.opacity > 0.02 ? srcMat.opacity : 0.7569;
  const width = Math.max(0.1, Number(ud.lbWidth ?? 7.46));
  const tweak = Number(ud.lbTweak ?? 7.85);
  const detailContrast = THREE.MathUtils.clamp(Number(ud.lbDetailContrast ?? 1.0), 0, 1);
  const detailScale = new THREE.Vector2(
    Number(ud.lbDetailScaleX ?? 3.0),
    Number(ud.lbDetailScaleY ?? 0.0)
  );
  const detailAnim = new THREE.Vector2(
    Number(ud.lbDetailAnimX ?? 0.0),
    Number(ud.lbDetailAnimY ?? 1.5)
  );
  const uTime = { value: 0 };
  onUniforms?.({ uTime });

  return new THREE.ShaderMaterial({
    name: srcMat.name,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uMap: { value: map },
      uHasMap: { value: map ? 1.0 : 0.0 },
      uDetailMap: { value: detailMap },
      uHasDetail: { value: detailMap ? 1.0 : 0.0 },
      uColor: { value: tint },
      uAlpha: { value: alpha },
      uWidth: { value: width },
      uTweak: { value: tweak },
      uDetailContrast: { value: detailContrast },
      uDetailScale: { value: detailScale },
      uDetailAnim: { value: detailAnim },
      uTopFaceOnly: { value: opts?.topFaceOnly ? 1.0 : 0.0 },
      uTime,
    },
    vertexShader: /* glsl */ `
      uniform float uWidth;
      uniform float uTweak;
      uniform vec2 uDetailScale;
      uniform vec2 uDetailAnim;
      uniform float uTime;
      varying vec2 vFalloffUV1;
      varying vec2 vFalloffUV2;
      varying vec2 vDetailUv;
      varying float vEyeDepth;
      varying float vWorldNormalY;
      void main() {
        vec3 jyxN = normalize( normal );
        vWorldNormalY = normalize( mat3( modelMatrix ) * jyxN ).y;
        vec3 jyxRefUp = abs( jyxN.y ) < 0.99 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
        vec3 jyxT = normalize( cross( jyxRefUp, jyxN ) );
        vec3 jyxB = cross( jyxN, jyxT );
        vec3 jyxDeltaW = cameraPosition - ( modelMatrix * vec4( position, 1.0 ) ).xyz;
        vec3 jyxObjView = vec3(
          dot( jyxDeltaW, modelMatrix[0].xyz ) / max( 1e-6, dot( modelMatrix[0].xyz, modelMatrix[0].xyz ) ),
          dot( jyxDeltaW, modelMatrix[1].xyz ) / max( 1e-6, dot( modelMatrix[1].xyz, modelMatrix[1].xyz ) ),
          dot( jyxDeltaW, modelMatrix[2].xyz ) / max( 1e-6, dot( modelMatrix[2].xyz, modelMatrix[2].xyz ) )
        );
        vec3 jyxObjViewDir = normalize( jyxObjView );
        vec3 jyxRef = vec3( dot( jyxT, jyxObjViewDir ), dot( jyxB, jyxObjViewDir ), dot( jyxN, jyxObjViewDir ) );
        float jyxZ = sqrt( max( 0.0001, ( jyxRef.z + uTweak ) * uWidth ) );
        float jyxFx = ( jyxRef.x / jyxZ ) + 0.5;
        float jyxFy = ( jyxRef.y / jyxZ ) + 0.5;
        vFalloffUV1 = vec2( jyxFx, uv.y );
        vFalloffUV2 = vec2( jyxFx, jyxFy );
        vDetailUv = vec2( uv.x * uDetailScale.x, uv.y * uDetailScale.y ) + uDetailAnim * ( uTime * 0.05 );
        vec4 mvPos = modelViewMatrix * vec4( position, 1.0 );
        vEyeDepth = max( 0.0, -mvPos.z );
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform sampler2D uDetailMap;
      uniform float uHasDetail;
      uniform vec3 uColor;
      uniform float uAlpha;
      uniform float uDetailContrast;
      uniform float uTopFaceOnly;
      varying vec2 vFalloffUV1;
      varying vec2 vFalloffUV2;
      varying vec2 vDetailUv;
      varying float vEyeDepth;
      varying float vWorldNormalY;
      void main() {
        if ( uTopFaceOnly > 0.5 && vWorldNormalY < 0.45 ) discard;
        float falloff1 = uHasMap > 0.5 ? texture2D( uMap, vFalloffUV1 ).r : 1.0;
        float falloff2 = uHasMap > 0.5 ? texture2D( uMap, vFalloffUV2 ).g : 1.0;
        vec4 col = vec4( uColor * 1.35, clamp( uAlpha * falloff1 * falloff2, 0.0, 1.0 ) );
        if ( uHasDetail > 0.5 ) {
          vec4 det = texture2D( uDetailMap, vDetailUv );
          det = mix( vec4( 1.0 ), det, uDetailContrast );
          col *= det;
        }
        if ( uTopFaceOnly > 0.5 ) {
          col.a *= smoothstep( 0.45, 0.72, vWorldNormalY );
        }
        col.a *= clamp( vEyeDepth * 0.2, 0.0, 1.0 );
        if ( col.a < 0.004 ) discard;
        gl_FragColor = col;
      }
    `,
  });
}

export function createOutlineMaterial(
  colorHex: string,
  ndcWidth: number
): THREE.MeshBasicMaterial {
  const col = new THREE.Color(colorHex || '#161210');
  if (col.r + col.g + col.b < 0.02) col.setRGB(0.025, 0.02, 0.018);

  const mat = new THREE.MeshBasicMaterial({
    color: col,
    side: THREE.BackSide,
    depthWrite: true,
    fog: true,
  });
  mat.userData._baseOutlineNDC = ndcWidth;
  mat.userData._targetOutlineNDC = ndcWidth;
  mat.customProgramCacheKey = () => `jyx3:outline_ndc_v2`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutlineNDC = {
      value: Number(mat.userData._targetOutlineNDC ?? ndcWidth),
    };
    mat.userData._uOutlineNDC = shader.uniforms.uOutlineNDC;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
#include <common>
uniform float uOutlineNDC;
`
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
#include <project_vertex>
#ifdef USE_SKINNING
  vec3 jyxOutViewN = normalize( normalMatrix * objectNormal + vec3( 0.0, 0.0, 0.0001 ) );
#else
  vec3 jyxOutViewN = normalize( normalMatrix * normal + vec3( 0.0, 0.0, 0.0001 ) );
#endif
vec2 jyxOutClipN = ( projectionMatrix * vec4( jyxOutViewN, 0.0 ) ).xy;
float jyxAspect = projectionMatrix[1][1] / max( 0.0001, projectionMatrix[0][0] );
vec2 jyxAspectN = vec2( jyxOutClipN.x * jyxAspect, jyxOutClipN.y );
float jyxOutLen = length( jyxAspectN );
if ( jyxOutLen > 0.0001 ) {
  vec2 jyxUnit = jyxAspectN / jyxOutLen;
  gl_Position.xy += vec2( jyxUnit.x / jyxAspect, jyxUnit.y ) * uOutlineNDC * gl_Position.w;
}
`
      );
  };
  return mat;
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

function isMaterialTransparent(mat: THREE.Material | THREE.Material[]): boolean {
  const arr = Array.isArray(mat) ? mat : [mat];
  return arr.some((m) => m.transparent || m.alphaTest > 0.01);
}

function applyTextureAnisotropy(tex: THREE.Texture | null | undefined, aniso: number): void {
  if (!tex || !tex.image) return;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
}

/**
 * Updates anisotropic filtering across all loaded textures in a scene subtree when quality changes.
 */
export function updateSceneTexturesAnisotropy(root: THREE.Object3D, aniso: number): void {
  const seen = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const anyMat = mat as THREE.MeshStandardMaterial;
      for (const tex of [anyMat.map, anyMat.emissiveMap, anyMat.normalMap, anyMat.roughnessMap]) {
        if (tex && tex.image && !seen.has(tex)) {
          seen.add(tex);
          tex.anisotropy = aniso;
          tex.needsUpdate = true;
        }
      }
      const uniforms = (mat as THREE.ShaderMaterial).uniforms;
      if (uniforms) {
        for (const u of Object.values(uniforms)) {
          if (u?.value instanceof THREE.Texture && u.value.image && !seen.has(u.value)) {
            seen.add(u.value);
            u.value.anisotropy = aniso;
            u.value.needsUpdate = true;
          }
        }
      }
    }
  });
}

/**
 * Upgrades imported Unity / GLTF / FBX materials to either Next-Gen AA Guofeng PBR or Classic 1:1 JYX2 shading.
 */
export function applyNativeWuxiaMaterials(
  root: THREE.Object3D,
  options: NativeMaterialOptions = {}
): void {
  const defaultShader = options.defaultShader ?? 'static';
  const visualStyle: VisualStyle = options.visualStyle ?? 'nextgen_aa';
  const isNextGen = visualStyle === 'nextgen_aa';
  // Next-Gen AA replaces heavy static black outline geometry duplication with PBR + silhouette rim light
  const enableOutlines = options.enableOutlines ?? !isNextGen;
  const maxAnisotropy = Math.max(1, options.maxAnisotropy ?? 8);
  const convertedMap = new Map<THREE.Material, THREE.Material>();
  const slabLightbeamMap = new Map<THREE.Material, THREE.Material>();
  const disposedSrc = new Set<THREE.Material>();
  const outlineTargets: Array<{ mesh: THREE.Mesh; width: number; color: string }> = [];

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material || mesh.userData?.isJyx2Outline) return;

    const srcList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (
      srcList.length === 1 &&
      srcList[0]?.name === 'DefaultJyx2Mat' &&
      /^cube(\s*\(\d+\))?$/i.test((mesh.name || '').trim())
    ) {
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return;
    }

    const nextList: THREE.Material[] = [];
    let meshCastShadow = true;
    let meshReceiveShadow = true;
    let bestOutline: { width: number; color: string } | null = null;
    let hasWater = false;

    for (const rawMat of srcList) {
      if (!rawMat) continue;

      const kind = classifyShaderFromMaterial(rawMat, defaultShader);
      if (kind === 'water') hasWater = true;
      const isExitSlab =
        kind === 'lightbeam' &&
        (/exitlight/i.test(mesh.name || '') ||
          /exitlight/i.test(mesh.parent?.name || '') ||
          /lb_wuminggu/i.test(rawMat.name || ''));
      if (
        kind === 'lightbeam' ||
        kind === 'additive' ||
        kind === 'grass' ||
        kind === 'billboard' ||
        kind === 'water'
      ) {
        meshCastShadow = false;
        meshReceiveShadow = false;
        if (kind === 'lightbeam') {
          mesh.renderOrder = 6;
          mesh.userData.isJyx2Lightbeam = true;
        }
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
        const ndcWidth =
          kind === 'character'
            ? THREE.MathUtils.clamp(rawOw * 0.2, 0.0018, 0.0024)
            : kind === 'bigmap_items'
              ? 0.0018
              : kind === 'mktoon'
                ? THREE.MathUtils.clamp(rawOw * 0.042, 0.0011, 0.0022)
                : THREE.MathUtils.clamp(rawOw * 0.036, 0.001, 0.0018);
        bestOutline = { width: ndcWidth, color: String(ud.outlineColor ?? '#1b1410') };
      } else if (enableOutlines && !bestOutline && kind === 'character') {
        bestOutline = { width: 0.0021, color: '#1b1410' };
      }

      const targetCache = isExitSlab ? slabLightbeamMap : convertedMap;
      const cached = targetCache.get(rawMat);
      if (cached) {
        nextList.push(cached);
        continue;
      }

      const std = rawMat as THREE.MeshStandardMaterial;
      const map = std.map ?? null;
      const emissiveMap = std.emissiveMap ?? null;
      const normalMap = std.normalMap ?? null;
      const roughnessMap = std.roughnessMap ?? null;
      const metalnessMap = std.metalnessMap ?? null;
      const aoMap = std.aoMap ?? null;
      applyTextureAnisotropy(map, maxAnisotropy);
      applyTextureAnisotropy(emissiveMap, maxAnisotropy);
      applyTextureAnisotropy(normalMap, maxAnisotropy);
      applyTextureAnisotropy(roughnessMap, maxAnisotropy);

      const color = std.color ? std.color.clone() : new THREE.Color(0xffffff);
      const emissive = std.emissive ? std.emissive.clone() : new THREE.Color(0x000000);
      const side = std.side ?? THREE.FrontSide;
      const opacity = std.opacity ?? 1;
      const transparent = Boolean(std.transparent);
      const alphaTest = std.alphaTest ?? 0;

      let replacement: THREE.Material;

      if (kind === 'lightbeam') {
        let lbRefs: NativeShaderUniformRef | undefined;
        replacement = createLightbeamMaterial(
          std,
          (refs) => {
            lbRefs = refs;
          },
          { topFaceOnly: isExitSlab }
        );
        if (lbRefs) options.onShaderCreated?.(replacement, lbRefs);
      } else if (kind === 'additive') {
        replacement = new THREE.MeshBasicMaterial({
          name: std.name,
          map,
          color: color.clone().multiplyScalar(isNextGen ? 1.55 : 1.35),
          side: THREE.DoubleSide,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          opacity: 0.72,
        });
      } else if (kind === 'water') {
        const wm = createNativeWaterMaterial({
          name: std.name,
          deepColor: color,
          shallowColor: ud.waterShallowColor ? String(ud.waterShallowColor) : undefined,
          isWorldMap: options.isWorldMap || std.name.toLowerCase().includes('water-jyx2'),
          map,
          visualStyle,
        });
        options.waterSystem?.register(wm);
        replacement = wm;
      } else if (kind === 'terrain') {
        const tm = isNextGen
          ? new THREE.MeshStandardMaterial({
              name: std.name,
              map,
              color,
              roughness: 0.84,
              metalness: 0.02,
              envMapIntensity: 0.5,
              side: THREE.FrontSide,
            })
          : new THREE.MeshLambertMaterial({
              name: std.name,
              map,
              color,
              side: THREE.FrontSide,
            });
        if (!isNextGen) {
          patchStylizedWuxiaLambert(tm as THREE.MeshLambertMaterial, {
            mode: 'lambert',
            wrap: 0.08,
            brightness: 0.96,
          });
        }
        replacement = tm;
      } else if (isNextGen) {
        // Next-Gen AA: Modern Guofeng PBR + Stylized Hybrid Material
        const isCutout = alphaTest > 0.01;
        const isFoliage = kind === 'grass' || kind === 'leaf' || kind === 'billboard';
        const isBillboard = kind === 'billboard';
        const isGrass = kind === 'grass';
        const profile = inferPbrProfile(std.name, kind, emissive);

        const pbr = new THREE.MeshStandardMaterial({
          name: std.name,
          map,
          color,
          emissive: hasBrightEmission(emissive)
            ? emissive
            : profile.category === 'character'
              ? new THREE.Color(0x000000)
              : emissive,
          emissiveMap,
          emissiveIntensity: profile.emissiveBoost,
          normalMap,
          roughnessMap,
          metalnessMap,
          aoMap,
          roughness: roughnessMap ? (std.roughness ?? 1.0) : profile.roughness,
          metalness: metalnessMap ? (std.metalness ?? 1.0) : profile.metalness,
          envMapIntensity: profile.envMapIntensity,
          side: isFoliage || isCutout ? THREE.DoubleSide : side,
          transparent: !isFoliage && !isCutout && transparent,
          opacity,
          alphaTest: isFoliage
            ? isBillboard
              ? Math.max(0.42, alphaTest || 0.45)
              : Math.max(0.36, alphaTest || 0.44)
            : isCutout
              ? alphaTest
              : 0,
        });

        pbr.userData.jyx3CanopyShadow =
          !options.isWorldMap && !isFoliage && profile.category !== 'character';

        patchNextGenWuxiaPBR(pbr, {
          profile,
          windSway: isFoliage,
          playerBend: isGrass,
          cylindricalBillboard: isBillboard,
          normalLift: isBillboard ? 0.85 : isGrass ? 0.78 : kind === 'leaf' ? 0.42 : 0,
          dissolve: Boolean(ud.jyx2Dissolve),
          dissolveWorkDistance: ud.dissolveWorkDist !== undefined ? Number(ud.dissolveWorkDist) : undefined,
          dissolveRatio: ud.dissolveRatio !== undefined ? Number(ud.dissolveRatio) : undefined,
          onUniforms: (refs) => options.onShaderCreated?.(pbr, refs),
        });
        replacement = pbr;
      } else if (kind === 'grass' || kind === 'leaf' || kind === 'billboard') {
        const isBillboard = kind === 'billboard';
        const isGrass = kind === 'grass';
        const lm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: 0.45,
          side: THREE.DoubleSide,
          transparent: false,
          alphaTest: isBillboard ? Math.max(0.42, alphaTest || 0.45) : Math.max(0.36, alphaTest || 0.44),
        });
        patchStylizedWuxiaLambert(lm, {
          mode: 'lambert',
          wrap: isBillboard ? 0.55 : isGrass ? 0.45 : 0.3,
          brightness: isBillboard ? 1.04 : isGrass ? 1.02 : 0.98,
          normalLift: isBillboard ? 0.85 : isGrass ? 0.8 : 0.44,
          cylindricalBillboard: isBillboard,
          windSway: true,
          onUniforms: (refs) => options.onShaderCreated?.(lm, refs),
        });
        replacement = lm;
      } else if (kind === 'mktoon') {
        const isCutout = alphaTest > 0.01;
        const mkm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: hasBrightEmission(emissive) ? 1.15 : 0.45,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
        });
        patchStylizedWuxiaLambert(mkm, {
          mode: 'mktoon',
          lightThreshold: ud.lightThreshold !== undefined ? Number(ud.lightThreshold) : 0.3,
          lightSmoothness: ud.lightSmoothness !== undefined ? Number(ud.lightSmoothness) : 0.029,
          shadowIntensity: ud.shadowIntensity !== undefined ? Number(ud.shadowIntensity) : 0.8,
          shadowColor: ud.shadowColor ? String(ud.shadowColor) : '#00124D',
          highlightColor: ud.highlightColor ? String(ud.highlightColor) : '#FFFFFF',
          brightness: 0.78,
          dissolve: Boolean(ud.jyx2Dissolve),
          dissolveWorkDistance: ud.dissolveWorkDist !== undefined ? Number(ud.dissolveWorkDist) : undefined,
          dissolveRatio: ud.dissolveRatio !== undefined ? Number(ud.dissolveRatio) : undefined,
          onUniforms: (refs) => options.onShaderCreated?.(mkm, refs),
        });
        replacement = mkm;
      } else if (kind === 'character' || kind === 'bigmap_items' || kind === 'scenesuf') {
        const isCutout = alphaTest > 0.01;
        const cm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: hasBrightEmission(emissive) ? 1.15 : 0.48,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
        });
        patchStylizedWuxiaLambert(cm, {
          mode: 'cartoon',
          steps: ud.steps !== undefined ? Number(ud.steps) : 3,
          toonEffect: ud.toonEffect !== undefined ? Number(ud.toonEffect) : 0.5,
          brightness: kind === 'character' ? 0.96 : 0.92,
          rimStrength: kind === 'character' ? 0.14 : 0.04,
          dissolve: Boolean(ud.jyx2Dissolve),
          dissolveWorkDistance: ud.dissolveWorkDist !== undefined ? Number(ud.dissolveWorkDist) : undefined,
          dissolveRatio: ud.dissolveRatio !== undefined ? Number(ud.dissolveRatio) : undefined,
          onUniforms: (refs) => options.onShaderCreated?.(cm, refs),
        });
        replacement = cm;
      } else {
        const isCutout = alphaTest > 0.01;
        const pm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: hasBrightEmission(emissive) ? 1.15 : 0.5,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
        });
        patchStylizedWuxiaLambert(pm, {
          mode: 'lambert',
          wrap: 0.1,
          brightness: 0.96,
          dissolve: Boolean(ud.jyx2Dissolve),
          dissolveWorkDistance: ud.dissolveWorkDist !== undefined ? Number(ud.dissolveWorkDist) : undefined,
          dissolveRatio: ud.dissolveRatio !== undefined ? Number(ud.dissolveRatio) : undefined,
          onUniforms: (refs) => options.onShaderCreated?.(pm, refs),
        });
        replacement = pm;
      }

      replacement.userData = {
        ...rawMat.userData,
        jyx2Converted: kind,
        ...(replacement.userData || {}),
      };
      targetCache.set(rawMat, replacement);
      if (!disposedSrc.has(rawMat)) {
        disposedSrc.add(rawMat);
        rawMat.dispose();
      }
      nextList.push(replacement);
    }

    if (hasWater) {
      mesh.userData.isNativeWater = true;
    }
    mesh.castShadow = meshCastShadow;
    mesh.receiveShadow = meshReceiveShadow;
    mesh.material = Array.isArray(mesh.material) ? nextList : (nextList[0] ?? mesh.material);

    if (bestOutline && mesh.geometry && !isMaterialTransparent(mesh.material)) {
      const posAttr = mesh.geometry.getAttribute('position');
      if (posAttr && posAttr.count <= 18000) {
        outlineTargets.push({ mesh, width: bestOutline.width, color: bestOutline.color });
      }
    }
  });

  for (const t of outlineTargets) {
    const parent = t.mesh.parent;
    if (!parent) continue;
    const skinned = t.mesh as THREE.SkinnedMesh;
    const isSkinned = Boolean(skinned.isSkinnedMesh && skinned.skeleton);
    const mat = createOutlineMaterial(t.color, t.width);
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
    outObj.userData = { isJyx2Outline: true, outlineForUuid: t.mesh.uuid };
    t.mesh.userData._jyx2OutlineMesh = outObj;
    parent.add(outObj);
  }
}

function hasBrightEmission(em: THREE.Color): boolean {
  return em.r + em.g + em.b > 0.35;
}
