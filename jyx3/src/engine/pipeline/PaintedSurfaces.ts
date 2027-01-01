import * as THREE from 'three';

let brushTile: THREE.DataTexture | undefined;

/** One deterministic, mipmapped tile for broad washes, short dry strokes and
 * fine flecks. The three scales repeat independently and stay in world space. */
export function getBrushTile(): THREE.DataTexture {
  if (brushTile) return brushTile;
  const size = 256;
  const data = new Uint8Array(size * size * 4).fill(128);
  let seed = 16381;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let band = 0; band < 3; ++band) {
    const count = [200, 1700, 4200][band];
    for (let i = 0; i < count; ++i) {
      const cx = random() * size;
      const cy = random() * size;
      const width = [26, 10, 4][band] * (0.5 + random());
      const height = width * (0.22 + random() * 0.44);
      const skew = (random() - 0.5) * 0.95;
      const value = 24 + 210 * random();
      for (let x = -Math.floor(width); x <= width; x++) {
        const edge = height * (1 - Math.pow(Math.abs(x / width), 1.7));
        for (let y = -Math.floor(edge); y <= edge; y++) {
          const ix = Math.floor(cx + x) & (size - 1);
          const iy = Math.floor(cy + y + x * skew) & (size - 1);
          const j = (iy * size + ix) * 4 + band;
          data[j] += (value - data[j]) * (band === 0 ? 0.46 : 0.76);
        }
      }
    }
  }
  brushTile = new THREE.DataTexture(data, size, size);
  brushTile.name = 'Landscape brush strokes';
  brushTile.wrapS = brushTile.wrapT = THREE.RepeatWrapping;
  brushTile.magFilter = THREE.LinearFilter;
  brushTile.minFilter = THREE.LinearMipmapLinearFilter;
  brushTile.generateMipmaps = true;
  brushTile.needsUpdate = true;
  return brushTile;
}

// Weights are derived from the original albedo *before* lighting. Snow, paving
// and rock therefore keep their authored hue even in warm light or blue shade.
export const paintedGround = /* glsl */ `
uniform sampler2D uGroundDetail;
vec3 paintGround(vec3 base, vec2 point, float grassCover) {
  vec3 brush = texture2D(uBrush, point * 0.173).rgb - 0.5;
  vec2 broad = texture2D(uBrush, point * 0.061 + vec2(0.4, 0.12)).rg - 0.5;
  float fleck = brush.r * 0.44 + brush.g * 0.28 + brush.b * 0.24 + broad.g * 0.19;
  float stroke = smoothstep(0.04, 0.12, brush.g + brush.b * 0.5 + broad.r * 0.4) - 0.39;
  // Two non-aligned scales break the repeat. Keep gradients in world
  // space so continuous movement and zoom select the matching mip levels.
  vec4 marks = texture2D(uGroundDetail, point * .148 + broad * .004, -.22) * 2. - 1.;
  vec2 fineUv = mat2(.19, -.124, .124, .19) * point + vec2(.27, .06);
  vec4 fine = texture2D(uGroundDetail, fineUv, -.15) * 2. - 1.;
  float wash = broad.r * .53 + fleck * .64 + stroke * .09;
  float meadow = smoothstep(-.19, .22, broad.g + brush.r * .45);
  float blades = (marks.r * .84 + marks.g * .95) * (.39 + meadow)
               + (fine.r * .58 + fine.g * .68) * (1.14 - .68 * meadow);
  float grit = .66 * marks.a + .64 * fine.a;
  float chips = marks.b * (.44 + meadow) + fine.b * (1. - .64 * meadow);
  float green = smoothstep(0.20, 0.65, (base.g - base.b) / max(base.g, 0.025))
      * smoothstep(-0.25, 0.025, (base.g - base.r) / max(base.g, 0.025) + fleck * 0.22);
  if (grassCover >= 0.) {
    // Texture colour is ambiguous at a grass/earth junction. Use the
    // artist's weights, then chip that margin with the tips of the blades.
    float edge = 4. * grassCover * (1. - grassCover);
    green = clamp(grassCover + edge * (.19 * blades + .22 * brush.g + .31 * broad.r), 0., 1.);
  }
  float ochre = smoothstep(0.13, 0.39, (base.r - base.b) / max(base.r, 0.04)) * (1. - green);
  vec3 jade = base.g * vec3(.54, 1.24, .485) + vec3(.002, .01, .002);
  jade += vec3(.070, .099, -.003) * wash;
  jade *= 1. + clamp(.59 * blades + .09 * grit + .10 * chips, -.60, .76);
  jade += vec3(.038, .032, -.004) * max(0., blades);
  vec3 path = base * vec3(1.36, 1.34, 1.28) + vec3(0.019, 0.013, 0.007);
  vec3 mineral = mix(base, path, ochre);
  float relief = grit * (.105 + ochre * .18) + chips * (.12 + ochre * .34);
  mineral *= 1. + clamp(relief, -.48, .47);
  vec3 color = mix(mineral, max(jade, vec3(.009)), green);
  return color * (1. + fleck * .39 + broad.r * .19 + stroke * (.045 + ochre * .038));
}
`;

// Shift the lower canopy toward malachite. Pigments are selected per fragment
// to preserve autumn leaves, blossoms, bark and dark cutout branches.
// Respect material.color (`diffuse` uniform) by classifying the un-tinted texel
// and re-applying `diffuse` after repaletting so green tints remain faithful (#1581).
export const paintedLeaves = /* glsl */ `
  #ifdef JYX_SCENE_PALETTE
    // Stock scene palettes use the combined map and base colour for both masks.
    const vec3 jyxLeafTint = vec3(1.0);
  #else
    vec3 jyxLeafTint = max(diffuse, vec3(0.0));
  #endif
  vec3 leaf = diffuseColor.rgb / max(jyxLeafTint, vec3(0.001));
  float twig = 1. - smoothstep(0.012, 0.06, max(leaf.g, leaf.r));
  float greenMask = smoothstep(0.015, 0.22, (leaf.g - leaf.r) / max(0.04, leaf.g))
                  * smoothstep(0.08, 0.55, (leaf.g - leaf.b) / max(0.04, leaf.g));
  float goldMask = smoothstep(0.02, 0.27, (leaf.r - leaf.g) / max(0.055, leaf.r))
                 * smoothstep(0.23, 0.72, (leaf.g - leaf.b) / max(0.04, leaf.g))
                 * smoothstep(0.035, 0.13, leaf.g);
  vec2 uvPaint = (vJyxPaintPos.xz + vJyxPaintPos.y * vec2(0.47, 0.38)) * 0.241;
  vec3 pigment = texture2D(uBrush, uvPaint).rgb - 0.5;
  float relief = pigment.r * 1.2 + pigment.g * 0.62 + pigment.b * 0.38;
  float light = clamp(0.47 + relief + vJyxHeight * 0.53, 0., 1.);
  float band = smoothstep(0.24, 0.33, light) * 0.32 + smoothstep(0.53, 0.62, light) * 0.36
             + smoothstep(0.8, 0.86, light) * 0.32;
  vec3 jadeLeaf = mix(vec3(0.009, 0.064, 0.056), vec3(0.043, 0.23, 0.081), band);
  jadeLeaf += vec3(0.23, 0.18, 0.004) * pow(band, 5.);
  vec3 goldLeaf = mix(vec3(0.28, 0.104, 0.017), vec3(1.0, 0.56, 0.069), band);
  vec3 jyxLeafPainted = mix(leaf, jadeLeaf * clamp(0.46 + leaf.g * 5.8, 0.48, 1.48), greenMask);
  jyxLeafPainted = mix(jyxLeafPainted, goldLeaf * (0.72 + leaf.g * 2.28), goldMask);
  jyxLeafPainted += twig * mix(vec3(0.011, 0.016, 0.012), vec3(0.038, 0.026, 0.017), band);
  diffuseColor.rgb = jyxLeafPainted * jyxLeafTint;
`;

export const paintedGrass = /* glsl */ `
  vec3 c = diffuseColor.rgb;
  float greenMask = smoothstep(0.22, 0.62, (c.g - c.b) / max(0.018, c.g))
                  * smoothstep(-0.2, 0.08, (c.g - c.r) / max(0.018, c.g));
  vec3 blade = mix(vec3(0.012, 0.063, 0.046), vec3(0.117, 0.325, 0.103), vBladeTip);
  blade += vec3(0.28, 0.25, 0.023) * pow(vBladeTip, 5.);
  diffuseColor.rgb = mix(c * (0.96 + 0.38 * vBladeTip), blade * clamp(c.g * 6.2 + 0.48, 0.67, 1.41), greenMask);
`;
