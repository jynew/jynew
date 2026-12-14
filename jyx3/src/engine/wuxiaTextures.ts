import * as THREE from 'three';
import type { SceneTheme } from '../core/schema/modSchema';

let cachedToonGradient: THREE.DataTexture | null = null;
const cachedTerrain = new Map<string, THREE.CanvasTexture>();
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
    // Painterly brush strokes for grass / earth / snow
    for (let i = 0; i < 650; i++) {
      const x = ((i * 73) % 512);
      const y = ((i * 137) % 512);
      const r = 8 + (i % 24);
      ctx.fillStyle = i % 2 === 0 ? pal.a : pal.b;
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.4, r * 0.7, (i % 6) * 0.5, 0, Math.PI * 2);
      ctx.fill();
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
