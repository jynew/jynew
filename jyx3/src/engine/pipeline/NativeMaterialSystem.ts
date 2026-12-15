import * as THREE from 'three';
import type { Jyx2TerrainSplatMeta } from '../core/types';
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

export interface NativeShaderUniformRef {
  uTime?: { value: number };
  uWindStrength?: { value: number };
  uHitFlash?: { value: number };
  uHitFlashColor?: { value: THREE.Color };
  uHighlight?: { value: number };
}

export interface NativeMaterialOptions {
  defaultShader?: Jyx2ShaderKind;
  terrainSplat?: Jyx2TerrainSplatMeta | null;
  waterSystem?: NativeWaterSystem;
  isWorldMap?: boolean;
  enableOutlines?: boolean;
  onShaderCreated?: (mat: THREE.Material, refs: NativeShaderUniformRef) => void;
}

export interface MaterialAnimationContext {
  windMaterials: Array<{ uTime: { value: number }; uWindStrength: { value: number } }>;
  clear: () => void;
  update: (elapsed: number, windStrength: number) => void;
}

export function createMaterialAnimationContext(): MaterialAnimationContext {
  const windMaterials: MaterialAnimationContext['windMaterials'] = [];
  return {
    windMaterials,
    clear() {
      windMaterials.length = 0;
    },
    update(elapsed: number, windStrength: number) {
      for (const w of windMaterials) {
        w.uTime.value = elapsed;
        w.uWindStrength.value = windStrength;
      }
    },
  };
}

/**
 * Patches MeshLambertMaterial with:
 * 1) Smooth zero-specular Wuxia wrapped diffuse response (no harsh floor bands or GGX sheen)
 * 2) Clean brightness calibration matching MKToon / Unity Character shaders
 * 3) Target red highlight, battle hit-flash, & optional wind-sway for grass/leaves
 */
export function patchStylizedWuxiaLambert(
  mat: THREE.MeshLambertMaterial,
  opts: {
    wrap?: number;
    brightness?: number;
    windSway?: boolean;
    onUniforms?: (refs: NativeShaderUniformRef) => void;
  } = {}
): void {
  const wrap = opts.wrap ?? 0.25;
  const brightness = opts.brightness ?? 0.92;
  const windSway = Boolean(opts.windSway);

  mat.customProgramCacheKey = () =>
    `jyx3:lambert:${windSway ? 'wind' : 'still'}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uWindStrength = { value: 1.0 };
    shader.uniforms.uWrap = { value: wrap };
    shader.uniforms.uBrightness = { value: brightness };
    shader.uniforms.uHitFlash = { value: 0.0 };
    shader.uniforms.uHitFlashColor = { value: new THREE.Color('#fff0c0') };
    shader.uniforms.uHighlight = { value: 0.0 };
    mat.userData._uHighlight = shader.uniforms.uHighlight;

    opts.onUniforms?.({
      uTime: shader.uniforms.uTime,
      uWindStrength: shader.uniforms.uWindStrength,
      uHitFlash: shader.uniforms.uHitFlash,
      uHitFlashColor: shader.uniforms.uHitFlashColor,
      uHighlight: shader.uniforms.uHighlight,
    });

    if (windSway) {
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
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <lights_lambert_pars_fragment>',
        THREE.ShaderChunk.lights_lambert_pars_fragment
          .replace(
            'void RE_Direct_Lambert(',
            /* glsl */ `
uniform float uWrap;
uniform float uBrightness;
uniform float uHitFlash;
uniform vec3 uHitFlashColor;
uniform float uHighlight;
void RE_Direct_Lambert(`
          )
          .replace(
            'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
            /* glsl */ `
float rawDot = dot( geometryNormal, directLight.direction );
float dotNL = mix( saturate( rawDot ), saturate( ( rawDot + uWrap ) / ( 1.0 + uWrap ) ), 0.58 );
`
          )
      )
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        /* glsl */ `
vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
outgoingLight *= uBrightness;
outgoingLight = mix( outgoingLight, vec3( 0.85, 0.22, 0.16 ) + outgoingLight * 0.35, uHighlight * 0.65 );
outgoingLight = mix( outgoingLight, uHitFlashColor * 1.35, uHitFlash );
`
      );
  };
}

export const patchStylizedWuxiaPBR = patchStylizedWuxiaLambert;

/**
 * Soft sunlit doorway lightbeam shader (ExitLight / LB_WuMingGu) without harsh HDR glare.
 */
function createLightbeamMaterial(srcMat: THREE.MeshStandardMaterial): THREE.ShaderMaterial {
  const map = srcMat.map ?? null;
  if (map) {
    map.colorSpace = THREE.NoColorSpace;
    map.wrapS = THREE.ClampToEdgeWrapping;
    map.wrapT = THREE.ClampToEdgeWrapping;
    map.needsUpdate = true;
  }
  const tint = srcMat.color ? srcMat.color.clone() : new THREE.Color(0xf5e37d);
  const alpha = srcMat.opacity > 0.02 ? srcMat.opacity : 0.65;

  return new THREE.ShaderMaterial({
    name: srcMat.name,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uMap: { value: map },
      uHasMap: { value: map ? 1.0 : 0.0 },
      uColor: { value: tint },
      uAlpha: { value: alpha },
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
        float beamAlpha = smoothstep(0.08, 0.88, vFresnelFalloff);
        if (uHasMap > 0.5) {
          vec4 m = texture2D(uMap, vUv);
          beamAlpha *= (0.35 + 0.65 * m.r) * m.g;
        }
        float vFade = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.28, vUv.y);
        float nearFade = clamp(vEyeDepth * 0.2, 0.0, 1.0);
        float outA = clamp(uAlpha * beamAlpha * vFade * nearFade * 0.42, 0.0, 0.36);
        if (outA < 0.005) discard;
        gl_FragColor = vec4(uColor * 0.88, outA);
      }
    `,
  });
}

/**
 * 1:1 port of MKToonOutlineOnlyBase.cginc clip-space NDC extrusion on MeshBasicMaterial
 * (works uniformly across any mesh scale, plus full SkinnedMesh bone deformation & scene fog).
 */
function createOutlineMaterial(
  colorHex: string,
  ndcWidth: number
): THREE.MeshBasicMaterial {
  const col = new THREE.Color(colorHex || '#161210');
  if (col.r + col.g + col.b < 0.03) col.setRGB(0.04, 0.03, 0.025);

  const mat = new THREE.MeshBasicMaterial({
    color: col,
    side: THREE.BackSide,
    depthWrite: true,
    fog: true,
  });
  mat.customProgramCacheKey = () => `jyx3:outline_ndc`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutlineNDC = { value: ndcWidth };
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
float jyxOutLen = length( jyxOutClipN );
if ( jyxOutLen > 0.0001 ) {
  gl_Position.xy += ( jyxOutClipN / jyxOutLen ) * uOutlineNDC * gl_Position.w;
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

/**
 * Upgrades imported Unity / GLTF / FBX materials to the Three.js Native Wuxia PBR+Cel pipeline.
 */
export function applyNativeWuxiaMaterials(
  root: THREE.Object3D,
  options: NativeMaterialOptions = {}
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
      if (
        kind === 'lightbeam' ||
        kind === 'additive' ||
        kind === 'grass' ||
        kind === 'billboard' ||
        kind === 'water'
      ) {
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
        const ndcWidth =
          kind === 'character'
            ? 0.0024
            : kind === 'bigmap_items'
              ? 0.0022
              : kind === 'mktoon'
                ? 0.0017
                : 0.0015;
        bestOutline = { width: ndcWidth, color: String(ud.outlineColor ?? '#1b1410') };
      } else if (enableOutlines && !bestOutline && kind === 'character') {
        bestOutline = { width: 0.0024, color: '#1b1410' };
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
          color: color.clone().multiplyScalar(1.35),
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
        });
        options.waterSystem?.register(wm);
        replacement = wm;
      } else if (kind === 'terrain') {
        const tm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          side: THREE.FrontSide,
        });
        patchStylizedWuxiaLambert(tm, { wrap: 0.22, brightness: 0.94 });
        replacement = tm;
      } else if (kind === 'grass' || kind === 'leaf' || kind === 'billboard') {
        const lm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: 0.55,
          side: THREE.DoubleSide,
          transparent: false,
          alphaTest: Math.max(0.38, alphaTest || 0.45),
        });
        patchStylizedWuxiaLambert(lm, {
          wrap: 0.38,
          brightness: 0.94,
          windSway: true,
          onUniforms: (refs) => options.onShaderCreated?.(lm, refs),
        });
        replacement = lm;
      } else {
        const isCutout = alphaTest > 0.01;
        const isChar = kind === 'character';
        const isMkToon = kind === 'mktoon' || kind === 'bigmap_items' || kind === 'bigmap';
        const pm = new THREE.MeshLambertMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: hasBrightEmission(emissive) ? 1.1 : 0.55,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
        });
        patchStylizedWuxiaLambert(pm, {
          wrap: isChar || isMkToon ? 0.28 : 0.2,
          brightness: isMkToon ? 0.88 : 0.94,
          onUniforms: (refs) => options.onShaderCreated?.(pm, refs),
        });
        replacement = pm;
      }

      replacement.userData = { ...rawMat.userData, jyx2Converted: kind };
      convertedMap.set(rawMat, replacement);
      rawMat.dispose();
      nextList.push(replacement);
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
    outObj.userData = { isJyx2Outline: true };
    parent.add(outObj);
  }
}

function hasBrightEmission(em: THREE.Color): boolean {
  return em.r + em.g + em.b > 0.35;
}
