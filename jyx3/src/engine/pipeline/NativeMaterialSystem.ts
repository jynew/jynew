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
 * Patches MeshStandardMaterial with:
 * 1) Stylized Wuxia cel/wrap diffuse response while keeping Three.js PBR IBL + PCFSoft shadows
 * 2) Subtle Fresnel Rim lighting & battle HitFlash uniform
 * 3) Optional Vertex Wind-Sway for grass/leaves/billboard trees
 */
export function patchStylizedWuxiaPBR(
  mat: THREE.MeshStandardMaterial,
  opts: {
    wrap?: number;
    toonBlend?: number;
    toonSteps?: number;
    rimStrength?: number;
    rimPower?: number;
    rimColor?: string;
    windSway?: boolean;
    onUniforms?: (refs: NativeShaderUniformRef) => void;
  } = {}
): void {
  const wrap = opts.wrap ?? 0.35;
  const toonBlend = opts.toonBlend ?? 0.35;
  const toonSteps = opts.toonSteps ?? 3.0;
  const rimStrength = opts.rimStrength ?? 0.14;
  const rimPower = opts.rimPower ?? 3.2;
  const rimColor = opts.rimColor ?? '#d9efff';
  const windSway = Boolean(opts.windSway);

  mat.customProgramCacheKey = () =>
    `jyx3:pbr:${windSway ? 'wind' : 'still'}:${Math.round(toonSteps)}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uWindStrength = { value: 1.0 };
    shader.uniforms.uWrap = { value: wrap };
    shader.uniforms.uToonBlend = { value: toonBlend };
    shader.uniforms.uToonSteps = { value: toonSteps };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uRimPower = { value: rimPower };
    shader.uniforms.uRimColor = { value: new THREE.Color(rimColor) };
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
        '#include <lights_physical_pars_fragment>',
        THREE.ShaderChunk.lights_physical_pars_fragment
          .replace(
            'void RE_Direct_Physical(',
            /* glsl */ `
uniform float uWrap;
uniform float uToonBlend;
uniform float uToonSteps;
uniform float uRimStrength;
uniform float uRimPower;
uniform vec3 uRimColor;
uniform float uHitFlash;
uniform vec3 uHitFlashColor;
uniform float uHighlight;
void RE_Direct_Physical(`
          )
          .replace(
            'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
            /* glsl */ `
float rawDot = dot( geometryNormal, directLight.direction );
float halfLit = saturate( ( rawDot + uWrap ) / ( 1.0 + uWrap ) );
float banded = smoothstep( 0.08, 0.92, floor( halfLit * uToonSteps + 0.35 ) / uToonSteps );
float dotNL = mix( saturate( rawDot ), mix( halfLit, banded, uToonBlend ), 0.72 );
`
          )
      )
      .replace(
        'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;',
        /* glsl */ `
vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;
float jyxRim = pow( max( 0.0001, 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ) ), uRimPower );
outgoingLight += uRimColor * ( jyxRim * uRimStrength );
outgoingLight = mix( outgoingLight, vec3( 0.88, 0.22, 0.16 ) + outgoingLight * 0.4, uHighlight * 0.65 );
outgoingLight = mix( outgoingLight, uHitFlashColor * 1.45, uHitFlash );
outgoingLight = clamp( outgoingLight, vec3( 0.0 ), mix( vec3( 1.38 ), vec3( 1.75 ), step( 0.01, uHitFlash ) ) );
`
      );
  };
}

/**
 * Linear HDR Lightbeam/Lightbeam Detail port (ExitLight doorway beams).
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
          beamAlpha *= (0.35 + 0.65 * m.r) * m.g;
        }
        float vFade = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float nearFade = clamp(vEyeDepth * 0.2, 0.0, 1.0);
        float outA = clamp(uAlpha * beamAlpha * vFade * nearFade * 0.78, 0.0, 0.78);
        if (outA < 0.005) discard;
        // Linear HDR boost so UnrealBloomPass paints a soft golden halo
        gl_FragColor = vec4(uColor * 1.45, outA);
      }
    `,
  });
}

function createOutlineMaterial(
  colorHex: string,
  width: number,
  isSkinned: boolean
): THREE.ShaderMaterial {
  const col = new THREE.Color(colorHex || '#161210');
  if (col.r + col.g + col.b < 0.03) col.setRGB(0.04, 0.03, 0.025);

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
          transformed += normalize(objectNormal + vec3(0.0, 0.0001, 0.0)) * uOutlineWidth;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
        }
      `
      : /* glsl */ `
        uniform float uOutlineWidth;
        void main() {
          vec3 extruded = position + normalize(normal + vec3(0.0, 0.0001, 0.0)) * uOutlineWidth;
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
        const clamped =
          kind === 'character'
            ? Math.min(0.0085, Math.max(0.004, rawOw * 0.5))
            : kind === 'bigmap_items'
              ? Math.min(0.02, Math.max(0.008, rawOw * 0.55))
              : kind === 'static'
                ? Math.min(0.011, Math.max(0.004, rawOw * 0.28))
                : Math.min(0.015, Math.max(0.005, rawOw * 0.4));
        bestOutline = { width: clamped, color: String(ud.outlineColor ?? '#1b1410') };
      } else if (enableOutlines && !bestOutline && kind === 'character') {
        bestOutline = { width: 0.0048, color: '#1b1410' };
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
        const tm = new THREE.MeshStandardMaterial({
          name: std.name,
          map,
          color,
          roughness: 1.0,
          metalness: 0.0,
          side: THREE.FrontSide,
        });
        patchStylizedWuxiaPBR(tm, { wrap: 0.25, toonBlend: 0.14, rimStrength: 0.0 });
        replacement = tm;
      } else if (kind === 'grass' || kind === 'leaf' || kind === 'billboard') {
        const lm = new THREE.MeshStandardMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: 0.7,
          roughness: 1.0,
          metalness: 0.0,
          side: THREE.DoubleSide,
          transparent: false,
          alphaTest: Math.max(0.38, alphaTest || 0.45),
        });
        patchStylizedWuxiaPBR(lm, {
          wrap: 0.42,
          toonBlend: 0.2,
          rimStrength: 0.0,
          windSway: true,
          onUniforms: (refs) => options.onShaderCreated?.(lm, refs),
        });
        replacement = lm;
      } else {
        const isCutout = alphaTest > 0.01;
        const isChar = kind === 'character';
        const isToon =
          isChar || kind === 'mktoon' || kind === 'bigmap_items' || kind === 'bigmap';
        const pm = new THREE.MeshStandardMaterial({
          name: std.name,
          map,
          color,
          emissive,
          emissiveMap,
          emissiveIntensity: hasBrightEmission(emissive) ? 1.35 : 0.7,
          roughness: isChar ? 0.92 : 1.0,
          metalness: 0.0,
          side: isCutout ? THREE.DoubleSide : side,
          transparent: !isCutout && transparent,
          opacity,
          alphaTest: isCutout ? alphaTest : 0,
        });
        patchStylizedWuxiaPBR(pm, {
          wrap: isToon ? 0.34 : 0.22,
          toonBlend: isToon ? 0.32 : 0.14,
          toonSteps: Number(ud.steps ?? 3.0),
          rimStrength: isChar ? 0.05 : 0.0,
          rimPower: isChar ? 3.4 : 4.0,
          rimColor: '#fff0d4',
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

  root.updateMatrixWorld(true);
  const tmpScale = new THREE.Vector3();
  for (const t of outlineTargets) {
    const parent = t.mesh.parent;
    if (!parent) continue;
    t.mesh.getWorldScale(tmpScale);
    const avgScale = Math.max(0.01, (Math.abs(tmpScale.x) + Math.abs(tmpScale.y) + Math.abs(tmpScale.z)) / 3);
    const normalizedWidth = t.width / avgScale;
    const skinned = t.mesh as THREE.SkinnedMesh;
    const isSkinned = Boolean(skinned.isSkinnedMesh && skinned.skeleton);
    const mat = createOutlineMaterial(t.color, normalizedWidth, isSkinned);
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
