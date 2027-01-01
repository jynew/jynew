import type { GraphicsQuality } from '../core/store/graphicsQuality';

const KEY = 'jyx3_graphics_quality';

export function loadSavedQuality(): GraphicsQuality | undefined {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw === 'low' || raw === 'medium' || raw === 'high' || raw === 'extreme') return raw;
  } catch {
    // Private browsing can block access. Use automatic quality in that case.
  }
  return undefined;
}

export function saveQuality(quality: GraphicsQuality | 'auto'): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (quality === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, quality);
  } catch {
    // The current session can still apply the setting.
  }
}
