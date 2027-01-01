import type { GraphicsQuality } from './types';
import { initialQuality, mobileGraphicsDevice } from '../../core/store/graphicsQuality';
export { graphicsBackend, recommendedQuality } from '../../core/store/graphicsQuality';

// Two mobile DRS steps. Below this point prefer cheaper effects before
// reducing the drawing buffer further on a small screen.
export const MOBILE_DETAIL_SCALE = 0.84;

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

function shortViewportSide(): number {
  if (typeof window === 'undefined') return Infinity;
  return Math.min(window.innerWidth || Infinity, window.innerHeight || Infinity);
}

/** Keep the renderer, starting tier and asset caches on the same device budget. */
export function detectMobileBrowser(): boolean {
  return typeof navigator !== 'undefined' && mobileGraphicsDevice(navigator, shortViewportSide());
}

export function deviceQuality(): GraphicsQuality {
  return initialQuality(typeof navigator === 'undefined' ? undefined : navigator, shortViewportSide());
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

  sample(ms: number, quality: GraphicsQuality, mobile: boolean, resolutionScale = 1): GraphicsQuality {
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
    // A phone that can sustain a slower cadence at full resolution can stay
    // on medium. At the detail floor, prioritise a sharp, responsive low tier.
    const mobileBudget = resolutionScale <= MOBILE_DETAIL_SCALE ? 20 : 28;
    if (ms > (mobile ? mobileBudget : 21)) this.late++;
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
