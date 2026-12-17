import * as THREE from 'three';

let shared: THREE.DataTexture | undefined;

/**
 * A seamless sheet of small painted marks, shared across landscapes.
 * R is short grass, G is taller tufts, B is gravel and A is fine grit.
 * Mid-grey is neutral, so filtering distant marks returns the base colour.
 */
export function getGroundDetail(): THREE.DataTexture {
  if (shared) return shared;
  const size = 512;
  const data = new Uint8Array(size * size * 4).fill(128);
  let seed = 7313;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // Scan a tapered stroke along its spine. Wrap the writes at all four
  // edges so blades, their dark roots and the stone facets tile together.
  function stroke(
    channel: number, x: number, y: number, angle: number, length: number,
    radius: number, value: number, bend: number, blade: boolean
  ) {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const colour = 128 + value * 125;
    for (let j = 0; j <= length; j += .65) {
      const t = j / length;
      const w = radius * (blade ? 1 - t * t : Math.min(1, .42 + t * 2, 2.46 - t * 2));
      const curve = bend * t * t;
      const cx = x + j * dx - curve * dy, cy = y + j * dy + curve * dx;
      const dye = blade ? .74 + .26 * t : 1;
      for (let k = -w; k <= w; k += .67) {
        const u = Math.floor(cx - k * dy) & (size - 1);
        const v = Math.floor(cy + k * dx) & (size - 1);
        const i = (v * size + u) * 4 + channel;
        const coverage = Math.min(1, w - Math.abs(k) + .42) * dye;
        data[i] += (colour - data[i]) * coverage;
      }
    }
  }

  for (let band = 0; band < 2; ++band) {
    const tall = band === 1;
    for (let i = 0; i < (tall ? 132 : 2070); ++i) {
      const x = random() * size, y = random() * size;
      const wind = -.84 + .73 * Math.sin(.06136 * x + .02454 * y) + (random() - .5) * 2.45;
      const length = (tall ? 18 : 10) * (.40 + random() * .89);
      const blades = tall ? 2 + Math.floor(random() * 5) : 1 + Math.floor(random() * 3);
      const spread = .15 + random() * .46;
      const light = .39 + random() * .55;
      for (let b = 0; b < blades; ++b) {
        const a = wind + (b - (blades - 1) * .5) * spread + random() * .37;
        const x0 = x + (random() - .5) * length * .77;
        const y0 = y + (random() - .5) * length * .46;
        const l = length * (.61 + random() * .59), r = (tall ? 1.75 : 1.2) * (.72 + random() * .68);
        const curve = (.36 - random()) * l * .35;
        stroke(band, x0, y0 + r, a, l, r * 1.15, -.85 * light, curve, true);
        stroke(band, x0, y0, a, l, r * .87, b === 0 && blades > 1 ? -.44 : light, curve, true);
      }
    }
  }
  for (let band = 2; band < 4; ++band) {
    const fine = band === 3;
    for (let i = 0; i < (fine ? 4850 : 194); ++i) {
      const x = random() * size, y = random() * size, a = random() * 2.4 - .8;
      const l = (fine ? 4.5 : 11) * (.36 + random()), r = l * (.12 + random() * .22);
      const shade = .36 + .58 * random();
      stroke(band, x, y + r * .68, a, l, r, -shade, 0, false);
      stroke(band, x, y - r * .5, a, l * .9, r * .72, shade, 0, false);
    }
  }
  shared = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  shared.name = 'Grass and gravel';
  shared.wrapS = shared.wrapT = THREE.RepeatWrapping;
  shared.magFilter = THREE.LinearFilter;
  shared.minFilter = THREE.LinearMipmapLinearFilter;
  shared.generateMipmaps = true;
  shared.needsUpdate = true;
  return shared;
}
