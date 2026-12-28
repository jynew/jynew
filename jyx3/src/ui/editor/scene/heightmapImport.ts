/**
 * Browser-side custom heightmap image importer & contour preview generator for the
 * terrain sculpting brush (#1551).
 */

import {
  evaluateTerrainBrushProfile,
  type TerrainBrushPreset,
  type TerrainBrushProfileOptions,
  type TerrainHeightmapMask,
} from '../../../core/editor/terrainBrush';

const PRESET_STORAGE_KEY = 'jyx3_terrain_brush_presets_v1';

/**
 * Loads a user-picked PNG/JPG/WebP image file and converts it into a normalized
 * `size x size` grayscale `TerrainHeightmapMask` (`0..1`).
 */
export async function importHeightmapImageFile(
  file: File,
  targetSize = 64
): Promise<TerrainHeightmapMask> {
  const size = Math.max(16, Math.min(128, Math.round(targetSize)));
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode heightmap image'));
      el.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const raw = new Float32Array(size * size);
    let minV = 1;
    let maxV = 0;
    for (let i = 0; i < size * size; i++) {
      const r = data[i * 4] / 255;
      const g = data[i * 4 + 1] / 255;
      const b = data[i * 4 + 2] / 255;
      const a = data[i * 4 + 3] / 255;
      const luma = (0.299 * r + 0.587 * g + 0.114 * b) * a;
      raw[i] = luma;
      if (luma < minV) minV = luma;
      if (luma > maxV) maxV = luma;
    }

    const span = maxV - minV;
    const values: number[] = new Array(size * size);
    for (let i = 0; i < raw.length; i++) {
      const norm = span > 1e-4 ? (raw[i] - minV) / span : raw[i];
      values[i] = Number(Math.max(0, Math.min(1, norm)).toFixed(3));
    }

    const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 28) || '自定义高度图';
    const mask: TerrainHeightmapMask = {
      id: `hm_${Date.now().toString(36)}`,
      name: cleanName,
      size,
      values,
    };
    mask.previewDataUrl = renderTerrainBrushPreviewDataUrl(
      { shape: 'custom', customMask: mask },
      64
    );
    return mask;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Renders a 2D contour-shaded preview of any terrain brush profile to a Canvas or Data URL.
 */
export function drawTerrainBrushProfileToCanvas(
  canvas: HTMLCanvasElement,
  opts: TerrainBrushProfileOptions,
  accentHex = '#f59e0b'
): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const img = ctx.createImageData(w, h);
  const data = img.data;
  const hex = accentHex.replace('#', '');
  const ar = parseInt(hex.slice(0, 2), 16) || 245;
  const ag = parseInt(hex.slice(2, 4), 16) || 158;
  const ab = parseInt(hex.slice(4, 6), 16) || 11;

  const aspect = Math.max(0.25, Math.min(3.0, opts.aspect ?? 1));
  const span = Math.max(1, aspect);

  for (let py = 0; py < h; py++) {
    const nz = ((py / Math.max(1, h - 1)) * 2 - 1) * span;
    for (let px = 0; px < w; px++) {
      const nx = ((px / Math.max(1, w - 1)) * 2 - 1) * span;
      const v = evaluateTerrainBrushProfile(nx, nz, opts);
      const idx = (py * w + px) * 4;
      if (v <= 0.008) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }
      // Subtle contour bands every 0.2 height
      const band = Math.abs(((v * 5) % 1) - 0.5);
      const contourBoost = band < 0.065 ? 0.35 : 0;
      const bright = 0.4 + 0.6 * v + contourBoost;
      data[idx] = Math.min(255, Math.round(ar * bright + contourBoost * 160));
      data[idx + 1] = Math.min(255, Math.round(ag * bright + contourBoost * 160));
      data[idx + 2] = Math.min(255, Math.round(ab * bright + contourBoost * 160));
      data[idx + 3] = Math.min(235, Math.round((0.18 + 0.72 * v + contourBoost * 0.5) * 255));
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function renderTerrainBrushPreviewDataUrl(
  opts: TerrainBrushProfileOptions,
  size = 64,
  accentHex = '#f59e0b'
): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  drawTerrainBrushProfileToCanvas(canvas, opts, accentHex);
  return canvas.toDataURL('image/png');
}

export function loadSavedTerrainBrushPresets(): TerrainBrushPreset[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is TerrainBrushPreset =>
        Boolean(p && typeof p === 'object' && typeof p.id === 'string' && typeof p.name === 'string')
    );
  } catch {
    return [];
  }
}

export function saveCustomTerrainBrushPresets(presets: TerrainBrushPreset[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const compact = presets.slice(0, 24).map((p) => ({
      ...p,
      builtin: false,
      customMask: p.customMask
        ? {
            id: p.customMask.id,
            name: p.customMask.name,
            size: p.customMask.size,
            values: p.customMask.values,
          }
        : undefined,
    }));
    window.localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors
  }
}
