import * as THREE from 'three';
import { expressions, inkProfiles, type Expression, type InkProfile } from './inkProfiles';
import { clothLayout, fitCostume } from './Costume';
import { shadeCloth } from './CharacterOcclusion';

function paintPortrait(c: CanvasRenderingContext2D, expression: Expression) {
  const is = (...names: Expression[]) => names.includes(expression);
  const soft = is('soft', 'maiden', 'scholar', 'bright');
  const brow = is('young', 'maiden', 'elder', 'hero');
  const stern = is('firm', 'narrow', 'young', 'hero', 'mild', 'stoic');
  const old = is('old', 'elder', 'abbot');
  const fine = is('disciple', 'novice', 'stoic', 'narrow');
  const ink = '#24191b';
  const fill = (color: string, d: string) => {
    c.fillStyle = color;
    c.fill(new Path2D(d));
  };
  if (is('hero', 'maiden')) {
    const wash = c.createRadialGradient(64, 61, 6, 64, 61, 52);
    wash.addColorStop(0, '#f3b6882a');
    wash.addColorStop(1, '#f3b68800');
    c.fillStyle = wash;
    c.fillRect(0, 0, 128, 128);
  }
  for (const side of [-1, 1]) {
    c.save();
    c.translate(64 + 22 * side, 42);
    c.scale(side, 1);
    if (brow) {
      fill(old ? '#655952' : '#2d1b1b', soft ?
        'M-14 -8 Q-7 -16 6 -15 L16 -11 Q3 -14 -12 -7 Z' :
        'M-15 -9 Q-9 -14 6 -17 L18 -13 Q11 -13 5 -12 L-13 -5 Z');
    }
    const wide = is('bright', 'novice');
    c.scale(fine ? .87 : .96, wide ? 1.05 : soft ? .98 : old ? .67 : fine ? .74 : .85);
    c.rotate(soft ? (wide ? 0 : -.09) : is('mild', 'narrow') ? -.16 : stern ? -.1 : old ? .09 : .03);
    fill('#71312426', 'M-15 -3 Q-2 -13 16 -6 Q10 12 -15 5 Z');
    if (is('abbot')) {
      fill('#39221d', 'M-13 -2 Q0 4 14 -3 Q5 6 -6 4 Z');
    } else {
      fill(is('hero', 'young') ? '#c49d78' : '#ecd0b4', 'M-12 1 Q-2 -6 12 -2 Q9 6 1 5 Q-8 5 -12 1');
      c.save();
      c.scale(soft || wide || is('hero', 'young') ? 1 : .85, 1);
      fill(ink, 'M-6 -4 L5 -4 Q8 4 0 5 Q-8 5 -6 -4');
      fill('#764233', 'M-5 1 Q-1 4 4 1 Q1 7 -5 1');
      c.restore();
      fill(ink, soft ?
        'M-14 2 Q-7 -8 8 -6 L17 -8 L11 -2 Q-3 -3 -14 2 Z' :
        'M-13 0 Q-5 -6 8 -5 L14 -4 L11 -2 Q-2 -4 -13 1 Z');
      fill('#5d2e24a6', 'M3 5 Q10 3 12 -2 Q12 4 3 5');
    }
    c.restore();
  }
  if (soft || is('hero', 'firm', 'young', 'calm')) {
    fill(soft ? '#9a322b' : '#5b3027', is('bright', 'hero', 'calm') ?
      'M48 82 Q57 84 64 83 Q72 84 80 82 Q66 91 48 82' :
      'M49 85 Q64 82 79 85 Q64 88 49 85');
    if (soft) fill('#a04b4099', 'M57 87 Q64 89 71 87 Q64 93 57 87');
  }
}

let atlas: THREE.CanvasTexture | undefined;
function getPortraitAtlas() {
  if (atlas) return atlas;
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d');
  if (!c) return null;
  for (const [i, expression] of expressions.entries()) {
    c.save();
    c.translate(i % 4 * 128, Math.floor(i / 4) * 128);
    paintPortrait(c, expression);
    c.restore();
  }
  atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.flipY = false;
  return atlas;
}

/** Only use face landmarks on the exact skinned body for which they were drawn. */
export function characterInkProfile(mesh: THREE.Mesh, source: THREE.Material) {
  const pos = mesh.geometry?.getAttribute('position');
  if (!(mesh as THREE.SkinnedMesh).isSkinnedMesh || !pos || source.userData.jyx2Shader !== 'character') {
    return undefined;
  }
  const profile = inkProfiles[source.name + ':' + pos.count];
  if (!profile) return undefined;
  // Web releases use Meshopt's 16-bit exponential filter. Compare in model
  // units so the same tolerance works for both metre and centimetre meshes.
  const tolerance = Math.abs(profile[4]) * 0.01;
  return Math.abs(pos.getX(0) - profile[6]) <= tolerance &&
    Math.abs(pos.getY(pos.count >> 1) - profile[7]) <= tolerance &&
    Math.abs(pos.getZ(pos.count - 1) - profile[8]) <= tolerance ? profile : undefined;
}

/**
 * The shipped albedos often leave the eye sockets blank or share one solid
 * texel between the whole face and hands. Place small strokes in bind pose
 * before skinning and leave Lambert lighting, toon steps and outlines intact.
 */
export function addCharacterInk(
  geometry: THREE.BufferGeometry, mat: THREE.MeshLambertMaterial, profile: InkProfile
): THREE.BufferGeometry {
  const shaded = !mat.aoMap && !mat.vertexColors && shadeCloth(geometry, profile);
  if (shaded) mat.vertexColors = true;
  const [expression, x, y, z, dx, dy] = profile;
  const tile = expressions.indexOf(expression);
  const compile = mat.onBeforeCompile;
  const cacheKey = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => cacheKey + ':ink';
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    const portrait = getPortraitAtlas();
    if (!portrait) return;
    shader.uniforms.uPortrait = { value: portrait };
    shader.uniforms.uInkOrigin = { value: new THREE.Vector3(x, y, z) };
    shader.uniforms.uInkLayout = { value: new THREE.Vector4(1 / dx, 1 / dy, tile % 4, Math.floor(tile / 4)) };
    shader.uniforms.uCut = { value: clothLayout(mat.name) };
    const vary = 'varying vec4 vInk; uniform vec4 uInkLayout; uniform vec2 uCut;\n';
    shader.vertexShader = vary + 'uniform vec3 uInkOrigin;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
      vec3 paper = (uInkLayout.x < 0.0 ? vec3(position.x, position.z, -position.y) : position) - uInkOrigin;
      vInk = vec4(paper * vec3(abs(uInkLayout.x), uInkLayout.y, abs(uInkLayout.x)), step(uv.x, -15.));`);
    shader.fragmentShader = vary + 'uniform sampler2D uPortrait;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>', /* glsl */ `#include <map_fragment>
      vec3 pigment = diffuseColor.rgb / max(diffuse, vec3(.001));
      vec2 ratios = pigment.gb / max(pigment.rg, vec2(.01));
      float complexion = smoothstep(.13, .23, pigment.r)
        * smoothstep(.2, .31, ratios.x) * (1. - smoothstep(.74, .88, ratios.x))
        * smoothstep(.19, .32, ratios.y) * (1. - smoothstep(.80, .95, ratios.y));
      // Soften pure RGB dyes to cinnabar, jade and indigo. Preserve skin and neutral fabrics.
      vec3 dye = max(vec3(0.), diffuseColor.rgb - 3.2 * max(diffuseColor.gbr, diffuseColor.brg));
      diffuseColor.rgb += dye.r * vec3(-.18,.035,.026) + dye.g * vec3(.027,-.32,.20) + dye.b * vec3(.04,.15,-.43);
      // Work in bind pose. Fade each stitch before it becomes a subpixel
      // pattern. No view-dependent shine, no new texture or specular lobe.
      vec3 cloth = vInk.xyz * 36.667;
      cloth.y *= -abs(uInkLayout.x) / uInkLayout.y;
      float down = cloth.y;
      float across = cloth.x + .23 * cloth.z;
      float footprint = max(1., max(fwidth(down), fwidth(across)));
      // A few broad cool brush strokes in the dark hair, fixed to the mesh.
      float hair = (1. - smoothstep(.006, .029, dot(pigment, vec3(.27,.62,.11))))
        * (1. - smoothstep(75., 168., down));
      float lock = cos(.123 * (cloth.x + .31 * down) + .054 * cloth.z);
      diffuseColor.rgb += vec3(.007,.011,.018) * hair * (.76 + .24 * lock);
      float torso = smoothstep(148., 225., down) * (1. - smoothstep(1420., 1600., down));
      float head = (1. - smoothstep(93., 140., abs(cloth.x))) *
        (1. - smoothstep(175., 260., down)) * smoothstep(-85., -42., down);
      float arm = smoothstep(170., 245., abs(cloth.x)) * (1. - smoothstep(670., 850., down));
      float flesh = complexion * max(head, arm * .86);
      float fabric = torso * (1. - smoothstep(380., 550., abs(cloth.x))) * (1. - flesh);
      float weave = sin(.43 * across + .21 * down) * sin(.51 * down - .22 * across);
      float pleat = sin(.062 * across + sin(.019 * down)) + .55 * sin(.112 * across - .011 * down);
      diffuseColor.rgb *= 1. + fabric * (.059 * weave * (1. - smoothstep(3., 8., footprint))
                         + .053 * pleat * (1. - smoothstep(14., 36., footprint)));
      if (uCut.x > 0.) {
        float aa = min(14., .54 * footprint);
        float hem = uCut.y - down;
        float band = abs(down - uCut.x);
        float width = 1. - smoothstep(198., 249., abs(cloth.x));
        float stitch = 1. - smoothstep(1.6, 3.5 + aa, abs(band - 15.));
        float leaf = abs(fract(across / 48.) - .5) * 38. + abs(hem - 24.);
        float braid = 1. - smoothstep(1., 3. + aa, min(abs(leaf - 9.), abs(hem - 9.)));
        float edge = width * stitch * .57 + (uCut.y > 0. ? braid * .43 : 0.);
        float thread = edge * (1. - smoothstep(8., 28., footprint));
        vec3 trim = mix(vec3(.72,.40,.115), vec3(.29,.62,.58), smoothstep(.38,.74,diffuseColor.b));
        diffuseColor.rgb = mix(diffuseColor.rgb, trim, thread);
      }
      // Neutralize baked grey or orange casts before the toon light steps.
      float neutral = smoothstep(.25, .62, ratios.x);
      vec3 skin = mix(vec3(.79,.43,.27), vec3(.88,.56,.38), neutral);
      diffuseColor.rgb = mix(diffuseColor.rgb, skin, (.34 + .12 * neutral) * flesh);
      vec2 localUv = vec2(0.5, 42./128.) + vInk.xy * vec2(22./128., -42./128.);
      vec4 ink = texture2D(uPortrait, (localUv + uInkLayout.zw) / 4.);
      float inside = max(abs(localUv.x - .5), abs(localUv.y - .5));
      float cover = (1. - smoothstep(.37, .495, inside)) * smoothstep(0., .35, vInk.z)
        * smoothstep(.02, .11, diffuseColor.r);
      diffuseColor.rgb = mix(diffuseColor.rgb, ink.rgb * diffuse, ink.a * cover);
      if (vInk.w > .5) diffuseColor = vec4(1.); // Fitting pigment comes from vertex colour.`);
    // A small, warm diffuse bounce keeps the ink readable under eaves.
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', /* glsl */ `
      #include <aomap_fragment>
      vec3 bounce = diffuseColor.rgb * vec3(.51, .42, .38);
      reflectedLight.indirectDiffuse += flesh * max(vec3(0.), bounce -
        reflectedLight.directDiffuse - reflectedLight.indirectDiffuse);
    `);
    // The scene target is opaque. Its spare alpha carries the amount of contact
    // shading a painted surface can accept. Standalone transparent previews
    // keep their original alpha.
    if (renderer.getRenderTarget()?.texture.userData.sceneLighting) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
        #include <opaque_fragment>
        #ifdef OPAQUE
          gl_FragColor.a = mix(.70, .15, flesh);
        #endif
      `);
    }
  };
  return shaded ? fitCostume(geometry, mat.name, profile) : geometry;
}
