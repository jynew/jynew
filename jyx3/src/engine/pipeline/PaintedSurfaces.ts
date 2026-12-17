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
vec3 paintGround(vec3 base, vec2 point) {
  vec3 brush = texture2D(uBrush, point * 0.173).rgb - 0.5;
  vec2 broad = texture2D(uBrush, point * 0.061 + vec2(0.4, 0.12)).rg - 0.5;
  float fleck = brush.r * 0.44 + brush.g * 0.28 + brush.b * 0.24 + broad.g * 0.19;
  float stroke = smoothstep(0.04, 0.12, brush.g + brush.b * 0.5 + broad.r * 0.4) - 0.39;
  float wash = broad.r * 0.58 + fleck * 0.85 + stroke * 0.16;
  float green = smoothstep(0.20, 0.65, (base.g - base.b) / max(base.g, 0.025))
      * smoothstep(-0.25, 0.025, (base.g - base.r) / max(base.g, 0.025) + fleck * 0.22);
  float ochre = smoothstep(0.13, 0.39, (base.r - base.b) / max(base.r, 0.04)) * (1. - green);
  vec3 jade = base.g * vec3(0.54, 1.24, 0.485) + vec3(0.002, 0.01, 0.002);
  jade += vec3(0.07, 0.099, -0.003) * wash;
  vec3 path = base * vec3(1.36, 1.34, 1.28) + vec3(0.019, 0.013, 0.007);
  vec3 color = mix(mix(base, path, ochre), max(jade, vec3(0.015)), green);
  return color * (1. + fleck * 0.46 + broad.r * 0.22 + stroke * (0.068 + ochre * 0.06));
}
`;

// Shift the lower canopy toward malachite. Pigments are selected per fragment
// to preserve autumn leaves, blossoms, bark and dark cutout branches.
export const paintedLeaves = /* glsl */ `
  vec3 leaf = diffuseColor.rgb;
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
  diffuseColor.rgb = mix(leaf, jadeLeaf * clamp(0.46 + leaf.g * 5.8, 0.48, 1.48), greenMask);
  diffuseColor.rgb = mix(diffuseColor.rgb, goldLeaf * (0.72 + leaf.g * 2.28), goldMask);
  diffuseColor.rgb += twig * mix(vec3(0.011, 0.016, 0.012), vec3(0.038, 0.026, 0.017), band);
`;

export const paintedGrass = /* glsl */ `
  vec3 c = diffuseColor.rgb;
  float greenMask = smoothstep(0.22, 0.62, (c.g - c.b) / max(0.018, c.g))
                  * smoothstep(-0.2, 0.08, (c.g - c.r) / max(0.018, c.g));
  vec3 blade = mix(vec3(0.012, 0.063, 0.046), vec3(0.117, 0.325, 0.103), vBladeTip);
  blade += vec3(0.28, 0.25, 0.023) * pow(vBladeTip, 5.);
  diffuseColor.rgb = mix(c * (0.96 + 0.38 * vBladeTip), blade * clamp(c.g * 6.2 + 0.48, 0.67, 1.41), greenMask);
`;
