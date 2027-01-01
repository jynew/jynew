import type { GraphicsQuality } from './types';

export const GRAPHICS_LEVELS = ['low', 'medium', 'high', 'extreme'] as const;

export interface GraphicsProfile {
  /** Maximum drawing buffer. DOM overlays always use the device's native resolution. */
  width: number;
  height: number;
  pixelRatio: number;
  mobileRatio: number;
  anisotropy: number;
  shadowSize: number;
  samples: number;
  bloom: boolean;
  contactSamples: number;
  occlusionSamples: number;
  shaftSteps: number;
  particles: number;
  detail: number;
  pointLights: number;
  spotLights: number;
  customShadows: number;
}

export const GRAPHICS_PROFILES: Record<GraphicsQuality, GraphicsProfile> = {
  low: {
    width: 1280, height: 720, pixelRatio: 1, mobileRatio: 1, anisotropy: 1,
    shadowSize: 0, samples: 0, bloom: false, contactSamples: 0,
    occlusionSamples: 0, shaftSteps: 0,
    particles: 0.25, detail: 0, pointLights: 2, spotLights: 1, customShadows: 0,
  },
  medium: {
    width: 1600, height: 900, pixelRatio: 1.25, mobileRatio: 1.0, anisotropy: 4,
    shadowSize: 1024, samples: 0, bloom: false, contactSamples: 0,
    occlusionSamples: 8, shaftSteps: 0,
    particles: 0.5, detail: 0.35, pointLights: 4, spotLights: 2, customShadows: 1,
  },
  high: {
    width: 1920, height: 1080, pixelRatio: 1.5, mobileRatio: 1.5, anisotropy: 8,
    shadowSize: 2048, samples: 4, bloom: true, contactSamples: 6,
    occlusionSamples: 12, shaftSteps: 10,
    particles: 0.75, detail: 0.7, pointLights: 6, spotLights: 4, customShadows: 2,
  },
  extreme: {
    width: 1920, height: 1080, pixelRatio: 2, mobileRatio: 1.5, anisotropy: 16,
    shadowSize: 4096, samples: 4, bloom: true, contactSamples: 12,
    occlusionSamples: 20, shaftSteps: 18,
    particles: 1, detail: 1, pointLights: 10, spotLights: 6, customShadows: 2,
  },
};

export function recommendedQuality(mobile: boolean, cores?: number, memoryGB?: number): GraphicsQuality {
  if ((memoryGB && memoryGB <= 2) || (cores && cores <= 2)) return 'low';
  // Device Memory is rounded and often absent on WebKit. Avoid MSAA and
  // real-time shadows on small phones even if their CPU has many cores.
  if (mobile && ((!cores && !memoryGB) || (cores && cores <= 4) || (memoryGB && memoryGB <= 4))) return 'low';
  if (cores && cores <= 4 && memoryGB && memoryGB <= 4) return 'low';
  if (mobile || (memoryGB && memoryGB <= 4) || (cores && cores <= 4)) return 'medium';
  return 'high';
}

// Some devices expose desktop CPU counts despite software WebGL. Classify
// locally, after a context exists and before loading the first exploration map.
export function limitedGpu(maxTextureSize: number, renderer = ''): boolean {
  return (maxTextureSize > 0 && maxTextureSize <= 4096)
    || /SwiftShader|llvmpipe|softpipe|Microsoft Basic Render Driver|\bWARP\b/i.test(renderer);
}

export function deviceQuality(): GraphicsQuality {
  if (typeof navigator === 'undefined') return 'high';
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    || (navigator.maxTouchPoints > 1 && /Macintosh/i.test(navigator.userAgent));
  return recommendedQuality(mobile, navigator.hardwareConcurrency,
    (navigator as Navigator & { deviceMemory?: number }).deviceMemory);
}

/**
 * DRS handles short spikes first. Only step down after two consecutive
 * overloaded windows. Keep that level for this session to avoid repeated
 * shader compilation when crossing a room boundary.
 */
export class AdaptiveQuality {
  private warmup = 1800;
  private elapsed = 0;
  private late = 0;
  private frames = 0;
  private overloaded = false;

  sample(ms: number, quality: GraphicsQuality, mobile: boolean): GraphicsQuality {
    if (quality === 'low' || !Number.isFinite(ms) || ms <= 0 || ms >= 1000) return quality;
    // Repeated sub-4 FPS frames on a weak GPU still signal overload. Cap the
    // contribution from a single hitch so it cannot consume a whole window.
    ms = Math.min(ms, 250);
    if (this.warmup > 0) {
      this.warmup -= ms;
      return quality;
    }
    this.elapsed += ms;
    this.frames++;
    if (ms > (mobile ? 28 : 21)) this.late++;
    if (this.elapsed < 1500) return quality;
    const struggling = this.late >= this.frames * .35;
    const reduce = struggling && this.overloaded;
    this.overloaded = struggling && !reduce;
    this.frames = this.late = this.elapsed = 0;
    if (!reduce) return quality;
    this.warmup = 2500;
    return GRAPHICS_LEVELS[GRAPHICS_LEVELS.indexOf(quality) - 1];
  }
}
