import * as THREE from 'three';
import {
  isLocalModAssetPath,
  resolveModAssetUrlAsync,
  resolveModAssetUrlSync,
} from '../assets/assetResolver';
import type { SceneTheme } from '../core/schema/modSchema';
import { withBasePath } from '../platform/basePath';
import { trackPendingAsset } from './core/AssetCache';

let cachedToonGradient: THREE.DataTexture | null = null;
const cachedTerrain = new Map<string, THREE.CanvasTexture>();
let cachedTerrainPaintAtlas: THREE.CanvasTexture | null = null;
let cachedTerrainPaintAtlasCanvas: HTMLCanvasElement | null = null;
let cachedSkyTex: THREE.CanvasTexture | null = null;

export function getToonGradientMap(): THREE.DataTexture {
  if (cachedToonGradient) return cachedToonGradient;
  // 4-step cel-shading ramp for authentic wuxia toon rendering
  const data = new Uint8Array([
    95, 95, 95, 255,
    145, 145, 145, 255,
    205, 205, 205, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  cachedToonGradient = tex;
  return tex;
}

export function getTerrainTexture(theme: SceneTheme): THREE.CanvasTexture {
  const existing = cachedTerrain.get(theme);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const palettes: Record<SceneTheme, { base: string; a: string; b: string; flagstone?: boolean }> = {
    village: { base: '#556b49', a: '#495e3d', b: '#687d59' },
    bamboo: { base: '#3d5e42', a: '#2f4b34', b: '#4e7150' },
    manor: { base: '#5f6368', a: '#4f5358', b: '#71757a', flagstone: true },
    world: { base: '#5c724c', a: '#4a603d', b: '#78895e' },
    altar: { base: '#362a42', a: '#292033', b: '#473857', flagstone: true },
    snow: { base: '#d9e4ec', a: '#c3d2de', b: '#eef5f9' },
    night_inn: { base: '#5e4b3c', a: '#4b3b2e', b: '#6e5846', flagstone: true },
  };
  const pal = palettes[theme] ?? palettes.village;

  ctx.fillStyle = pal.base;
  ctx.fillRect(0, 0, 512, 512);

  if (pal.flagstone) {
    ctx.strokeStyle = pal.a;
    ctx.lineWidth = 3;
    for (let y = 0; y < 512; y += 64) {
      const offset = (y / 64) % 2 === 0 ? 0 : 32;
      for (let x = -32; x < 512; x += 64) {
        ctx.fillStyle = (x + y) % 128 === 0 ? pal.b : pal.base;
        ctx.fillRect(x + offset + 2, y + 2, 60, 60);
        ctx.strokeRect(x + offset, y, 64, 64);
      }
    }
  } else {
    // Non-periodic deterministic PRNG + 3x3 toroidal wrapping avoids diagonal lattice stripes (#1574).
    let seed = 2166136261;
    for (let i = 0; i < theme.length; i++) {
      seed ^= theme.charCodeAt(i);
      seed = Math.imul(seed, 16777619) >>> 0;
    }
    const rand = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const S = 512;
    for (let i = 0; i < 900; i++) {
      const cx = rand() * S;
      const cy = rand() * S;
      const r = 7 + rand() * 22;
      const rx = r * (1.05 + rand() * 0.65);
      const ry = r * (0.45 + rand() * 0.45);
      const rot = rand() * Math.PI * 2;
      const maxExtent = Math.max(rx, ry) + 2;
      ctx.fillStyle = rand() < 0.5 ? pal.a : pal.b;
      ctx.globalAlpha = 0.16 + rand() * 0.16;
      const xOffsets = cx - maxExtent < 0 ? [0, S] : cx + maxExtent > S ? [0, -S] : [0];
      const yOffsets = cy - maxExtent < 0 ? [0, S] : cy + maxExtent > S ? [0, -S] : [0];
      for (const ox of xOffsets) {
        for (const oy of yOffsets) {
          ctx.beginPath();
          ctx.ellipse(cx + ox, cy + oy, rx, ry, rot, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(theme === 'world' ? 14 : 8, theme === 'world' ? 14 : 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedTerrain.set(theme, tex);
  return tex;
}

export function getSkyHorizonTexture(theme: SceneTheme): THREE.CanvasTexture {
  if (cachedSkyTex && theme !== 'snow' && theme !== 'altar') return cachedSkyTex;

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  if (theme === 'altar') {
    grad.addColorStop(0, '#0f0917');
    grad.addColorStop(0.55, '#2b1b3d');
    grad.addColorStop(1, '#1a1126');
  } else if (theme === 'snow') {
    grad.addColorStop(0, '#5a768a');
    grad.addColorStop(0.55, '#9ab2c2');
    grad.addColorStop(1, '#cbd8e1');
  } else {
    grad.addColorStop(0, '#1e3547');
    grad.addColorStop(0.45, '#5b7e8c');
    grad.addColorStop(0.75, '#b8c9c4');
    grad.addColorStop(1, '#708476');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Layered distant ink-wash mountain peaks
  const drawMountainLayer = (baseY: number, amp: number, color: string, freq: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 512);
    for (let x = 0; x <= 1024; x += 16) {
      const n =
        Math.sin(x * freq) * amp +
        Math.sin(x * freq * 2.3 + 1.4) * (amp * 0.45) +
        Math.cos(x * freq * 0.5) * (amp * 0.35);
      ctx.lineTo(x, baseY - Math.abs(n));
    }
    ctx.lineTo(1024, 512);
    ctx.closePath();
    ctx.fill();
  };

  drawMountainLayer(365, 95, theme === 'altar' ? '#241733' : 'rgba(56, 79, 88, 0.55)', 0.012);
  drawMountainLayer(405, 65, theme === 'altar' ? '#1c1129' : 'rgba(38, 56, 62, 0.78)', 0.019);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (theme !== 'snow' && theme !== 'altar') cachedSkyTex = tex;
  return tex;
}

/**
 * Generates a cached 1024x1024 (4 cols x 4 rows of 256x256 seamless tiles)
 * texture atlas for up to 14 terrain brush surface layers (6 built-in + 8 custom):
 *   Row 0: (0,0)=grass, (1,0)=dirt, (2,0)=stone, (3,0)=sand
 *   Row 1: (0,1)=rock,  (1,1)=snow, (2,1)=custom0, (3,1)=custom1
 *   Row 2: (0..3,2)=custom2..custom5
 *   Row 3: (0..1,3)=custom6..custom7
 * Uses a single sampler so it stays well within WebGL's 16-sampler limit even
 * on JYX2 8-layer splat terrains.
 */
export function getTerrainPaintAtlasTexture(): THREE.CanvasTexture {
  if (cachedTerrainPaintAtlas) return cachedTerrainPaintAtlas;

  const tile = 256;
  const canvas = document.createElement('canvas');
  canvas.width = tile * 4; // 1024
  canvas.height = tile * 4; // 1024
  const ctx = canvas.getContext('2d')!;

  const hash = (n: number) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  // Helper: draw callback clipped to tile (col, row) with toroidal wrap across 256x256 edges
  const paintTile = (
    col: number,
    row: number,
    baseColor: string,
    drawFn: (wrapDraw: (fn: (dx: number, dy: number) => void) => void) => void
  ) => {
    const ox = col * tile;
    const oy = row * tile;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, tile, tile);
    ctx.clip();
    ctx.fillStyle = baseColor;
    ctx.fillRect(ox, oy, tile, tile);

    const wrapDraw = (fn: (dx: number, dy: number) => void) => {
      for (let wy = -1; wy <= 1; wy++) {
        for (let wx = -1; wx <= 1; wx++) {
          fn(ox + wx * tile, oy + wy * tile);
        }
      }
    };
    drawFn(wrapDraw);
    ctx.restore();
  };

  // (0,0) 青草地 grass
  paintTile(0, 0, '#4d7343', (wrap) => {
    for (let i = 0; i < 420; i++) {
      const x = hash(i * 3 + 1) * tile;
      const y = hash(i * 3 + 2) * tile;
      const r = 5 + hash(i * 3 + 3) * 18;
      const col = i % 3 === 0 ? '#3e6136' : i % 3 === 1 ? '#5f874f' : '#6c9255';
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.32;
      wrap((ox, oy) => {
        ctx.beginPath();
        ctx.ellipse(ox + x, oy + y, r * 1.3, r * 0.65, hash(i) * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    // Fine grass blades
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 260; i++) {
      const x = hash(i * 7 + 11) * tile;
      const y = hash(i * 7 + 13) * tile;
      const h = 4 + hash(i * 7 + 17) * 7;
      ctx.strokeStyle = i % 2 === 0 ? '#79a15d' : '#35522d';
      ctx.globalAlpha = 0.48;
      wrap((ox, oy) => {
        ctx.beginPath();
        ctx.moveTo(ox + x, oy + y);
        ctx.lineTo(ox + x + (hash(i) - 0.5) * 4, oy + y - h);
        ctx.stroke();
      });
    }
    ctx.globalAlpha = 1;
  });

  // (1,0) 黄土路 dirt
  paintTile(1, 0, '#8d6d49', (wrap) => {
    for (let i = 0; i < 460; i++) {
      const x = hash(i * 5 + 101) * tile;
      const y = hash(i * 5 + 103) * tile;
      const r = 4 + hash(i * 5 + 107) * 16;
      ctx.fillStyle = i % 3 === 0 ? '#785a3a' : i % 3 === 1 ? '#a18058' : '#6a4e32';
      ctx.globalAlpha = 0.28;
      wrap((ox, oy) => {
        ctx.beginPath();
        ctx.ellipse(ox + x, oy + y, r * 1.5, r * 0.75, hash(i + 20) * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    // Fine pebbles
    for (let i = 0; i < 200; i++) {
      const x = hash(i * 11 + 211) * tile;
      const y = hash(i * 11 + 213) * tile;
      const r = 1.2 + hash(i * 11 + 217) * 2.6;
      ctx.fillStyle = i % 2 === 0 ? '#b7986e' : '#57402a';
      ctx.globalAlpha = 0.55;
      wrap((ox, oy) => {
        ctx.beginPath();
        ctx.arc(ox + x, oy + y, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    ctx.globalAlpha = 1;
  });

  // (2,0) 青石板 stone
  paintTile(2, 0, '#5f6870', (wrap) => {
    const ox = 2 * tile;
    const oy = 0;
    const rows = 4;
    const rowH = tile / rows;
    for (let r = 0; r < rows; r++) {
      const cols = 4;
      const colW = tile / cols;
      const stagger = r % 2 === 1 ? colW * 0.5 : 0;
      for (let c = -1; c <= cols; c++) {
        const bx = ox + c * colW + stagger;
        const by = oy + r * rowH;
        const shade = hash(r * 31 + c * 17 + 7);
        ctx.fillStyle =
          shade < 0.33 ? '#69737b' : shade < 0.66 ? '#768089' : '#5b646c';
        ctx.fillRect(bx + 2, by + 2, colW - 4, rowH - 4);
        // Subtle bevel highlight
        ctx.strokeStyle = 'rgba(210, 222, 232, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx + 3, by + 3, colW - 6, rowH - 6);
        // Dark mortar joint
        ctx.strokeStyle = '#383f45';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(bx, by, colW, rowH);
      }
    }
    // Weathered stone speckles & subtle moss along seams
    for (let i = 0; i < 160; i++) {
      const x = hash(i * 13 + 301) * tile;
      const y = hash(i * 13 + 307) * tile;
      ctx.fillStyle = i % 5 === 0 ? '#4e6346' : i % 2 === 0 ? '#8a949c' : '#464e55';
      ctx.globalAlpha = 0.25;
      wrap((wx, wy) => {
        ctx.beginPath();
        ctx.arc(wx + x, wy + y, 1.5 + hash(i) * 4, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    ctx.globalAlpha = 1;
  });

  // (3,0) 河滩沙 sand
  paintTile(3, 0, '#ccb17e', (wrap) => {
    // Wind ripple bands
    ctx.lineWidth = 6;
    for (let i = 0; i < 16; i++) {
      const baseY = (i / 16) * tile;
      ctx.strokeStyle = i % 2 === 0 ? '#d8bf8e' : '#ba9e6b';
      ctx.globalAlpha = 0.35;
      wrap((ox, oy) => {
        ctx.beginPath();
        for (let x = 0; x <= tile; x += 16) {
          const y = baseY + Math.sin((x / tile) * Math.PI * 2 + i * 0.9) * 5;
          if (x === 0) ctx.moveTo(ox + x, oy + y);
          else ctx.lineTo(ox + x, oy + y);
        }
        ctx.stroke();
      });
    }
    // Sand grains
    for (let i = 0; i < 360; i++) {
      const x = hash(i * 7 + 401) * tile;
      const y = hash(i * 7 + 409) * tile;
      ctx.fillStyle = i % 2 === 0 ? '#e6d3a7' : '#a88c5b';
      ctx.globalAlpha = 0.42;
      wrap((ox, oy) => {
        ctx.fillRect(ox + x, oy + y, 2, 2);
      });
    }
    ctx.globalAlpha = 1;
  });

  // (0,1) 山岩碎石 rock
  paintTile(0, 1, '#58544f', (wrap) => {
    for (let i = 0; i < 190; i++) {
      const x = hash(i * 9 + 501) * tile;
      const y = hash(i * 9 + 503) * tile;
      const w = 10 + hash(i * 9 + 509) * 26;
      const h = 6 + hash(i * 9 + 511) * 16;
      const ang = (hash(i + 50) - 0.5) * 0.7;
      ctx.fillStyle =
        i % 3 === 0 ? '#45413d' : i % 3 === 1 ? '#6e6963' : '#5f5b54';
      ctx.globalAlpha = 0.52;
      wrap((ox, oy) => {
        ctx.save();
        ctx.translate(ox + x, oy + y);
        ctx.rotate(ang);
        ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
        ctx.restore();
      });
    }
    // Cracks & stone ridges
    ctx.strokeStyle = '#312e2b';
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < 65; i++) {
      const x = hash(i * 5 + 601) * tile;
      const y = hash(i * 5 + 607) * tile;
      const len = 12 + hash(i * 5 + 613) * 24;
      const ang = (hash(i + 88) - 0.5) * 0.8;
      wrap((ox, oy) => {
        ctx.beginPath();
        ctx.moveTo(ox + x, oy + y);
        ctx.lineTo(ox + x + Math.cos(ang) * len, oy + y + Math.sin(ang) * len);
        ctx.stroke();
      });
    }
    ctx.globalAlpha = 1;
  });

  // (1,1) 积雪 snow
  paintTile(1, 1, '#dde8f0', (wrap) => {
    for (let i = 0; i < 340; i++) {
      const x = hash(i * 7 + 701) * tile;
      const y = hash(i * 7 + 709) * tile;
      const r = 8 + hash(i * 7 + 719) * 26;
      ctx.fillStyle = i % 2 === 0 ? '#c4d5e3' : '#f2f7fb';
      ctx.globalAlpha = 0.34;
      wrap((ox, oy) => {
        ctx.beginPath();
        ctx.ellipse(ox + x, oy + y, r * 1.4, r * 0.8, hash(i) * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    // Crisp snow sparkles
    for (let i = 0; i < 180; i++) {
      const x = hash(i * 11 + 801) * tile;
      const y = hash(i * 11 + 809) * tile;
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.65;
      wrap((ox, oy) => {
        ctx.fillRect(ox + x, oy + y, 2, 2);
      });
    }
    ctx.globalAlpha = 1;
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedTerrainPaintAtlasCanvas = canvas;
  cachedTerrainPaintAtlas = tex;
  return tex;
}

/**
 * Creates a cloned 1024x1024 (4x4) terrain paint atlas with custom image URLs
 * asynchronously composited into any specified slot (`0..13`), keeping total
 * GPU samplers unchanged.
 */
export function createCustomTerrainPaintAtlasTexture(
  slotTextureUrls: Array<string | undefined>
): { texture: THREE.CanvasTexture; dispose: () => void } {
  // Ensure base procedural atlas canvas exists
  getTerrainPaintAtlasTexture();
  const tile = 256;
  const canvas = document.createElement('canvas');
  canvas.width = tile * 4;
  canvas.height = tile * 4;
  const ctx = canvas.getContext('2d')!;
  if (cachedTerrainPaintAtlasCanvas) {
    ctx.drawImage(cachedTerrainPaintAtlasCanvas, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  let disposed = false;

  if (typeof Image !== 'undefined') {
    for (let slot = 0; slot < Math.min(14, slotTextureUrls.length); slot++) {
      const rawUrl = slotTextureUrls[slot]?.trim();
      if (!rawUrl) continue;
      const col = slot % 4;
      const row = Math.floor(slot / 4);
      trackPendingAsset(
        (async () => {
          try {
            const sync = resolveModAssetUrlSync(rawUrl);
            const resolved = isLocalModAssetPath(sync)
              ? await resolveModAssetUrlAsync(rawUrl)
              : sync;
            const finalUrl = withBasePath(resolved);
            if (disposed) return;
            const img = await new Promise<HTMLImageElement | null>((resolve) => {
              const im = new Image();
              im.crossOrigin = 'anonymous';
              im.onload = () => resolve(im);
              im.onerror = () => resolve(null);
              im.src = finalUrl;
            });
            if (disposed || !img || img.naturalWidth === 0) return;
            ctx.clearRect(col * tile, row * tile, tile, tile);
            ctx.drawImage(img, col * tile, row * tile, tile, tile);
            texture.needsUpdate = true;
          } catch {
            // Keep procedural fallback tile if image fails to load.
          }
        })()
      );
    }
  }

  return {
    texture,
    dispose: () => {
      disposed = true;
      texture.dispose();
    },
  };
}
