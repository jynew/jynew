import { describe, expect, it } from 'vitest';
import {
  capPixelRatioToMaxResolution,
  computeBasePixelRatio,
  computeNextDrsScale,
  DRS_MAX_SCALE,
  EngineCore,
  DRS_MIN_SCALE,
  MAX_RENDER_HEIGHT,
  MAX_RENDER_WIDTH,
} from '../core/EngineCore';

describe('Adaptive DRS & Mobile Pixel Ratio Budgets', () => {
  it('preserves automatic phone detail while leaving headroom to rescue very slow frames', () => {
    // Exercise the real rolling window and cooldowns without creating a WebGL context.
    const state = {
      quality: 'low', mobileFlag: true, drsEnabled: true, drsScale: 1,
      automaticBudget: true, frameRateMode: 'steady60', frameTimeWindow: [],
      frameWindowSum: 0, lowLoadStreak: 0, cooldownFrames: 0,
      applyPixelRatioAndResize: () => {},
    };
    const feed = (ms: number, frames: number) => {
      for (let i = 0; i < frames; i++) EngineCore.prototype.recordFrameTime.call(state as unknown as EngineCore, ms);
      return state.drsScale;
    };
    expect(feed(21, 600)).toBe(0.84);
    expect(feed(40, 220)).toBe(0.6);
    expect(feed(21, 540)).toBe(0.84);
    expect(feed(16.6, 1800)).toBe(1);
    state.quality = 'medium';
    expect(feed(22, 600)).toBe(.84);
    expect(feed(16.6, 1800)).toBe(1);
    state.automaticBudget = false;
    expect(feed(21, 600)).toBe(0.6);
    state.automaticBudget = true;
    state.frameRateMode = 'high_refresh';
    expect(feed(17, 600)).toBe(0.6);
  });

  it('steps down DRS scale under budget overrun and clamps at DRS_MIN_SCALE', () => {
    let scale = 1.0;
    scale = computeNextDrsScale(scale, 16.2, 'steady60');
    expect(scale).toBeCloseTo(0.94, 3);

    for (let i = 0; i < 10; i++) {
      scale = computeNextDrsScale(scale, 18.0, 'steady60');
    }
    expect(scale).toBe(DRS_MIN_SCALE);
  });

  it('recovers DRS scale gradually when frame time has headroom and caps at DRS_MAX_SCALE', () => {
    let scale = 0.8;
    scale = computeNextDrsScale(scale, 7.0, 'steady60');
    expect(scale).toBeCloseTo(0.83, 3);

    scale = computeNextDrsScale(0.99, 5.0, 'high_refresh');
    expect(scale).toBe(DRS_MAX_SCALE);
  });

  it('keeps high_refresh target tighter than steady60', () => {
    // 11.0ms fits steady60 (budget 13.8ms) without downscaling, but triggers downscale on high_refresh (budget 9.2ms)
    expect(computeNextDrsScale(1.0, 11.0, 'steady60')).toBe(1.0);
    expect(computeNextDrsScale(1.0, 11.0, 'high_refresh')).toBeLessThan(1.0);
  });

  it('computes sane mobile vs desktop base pixel ratios without burning 2K+ fill rate', () => {
    expect(computeBasePixelRatio('high', true, 'steady60')).toBeLessThanOrEqual(1.5);
    expect(computeBasePixelRatio('extreme', true, 'high_refresh')).toBeLessThanOrEqual(1.18);
  });

  it('caps effective pixel ratio so drawing buffer never exceeds 1920x1080 across displays', () => {
    const cases: Array<[number, number, number]> = [
      [1920, 1080, 2.0],
      [2560, 1440, 1.5],
      [3840, 2160, 2.0],
      [2560, 1080, 2.0],
      [1280, 800, 2.0],
      [1280, 720, 1.0],
      [412, 900, 3.0],
    ];
    for (const [w, h, desiredPr] of cases) {
      const capped = capPixelRatioToMaxResolution(w, h, desiredPr);
      expect(Math.floor(w * capped)).toBeLessThanOrEqual(MAX_RENDER_WIDTH);
      expect(Math.floor(h * capped)).toBeLessThanOrEqual(MAX_RENDER_HEIGHT);
      expect(capped).toBeLessThanOrEqual(desiredPr);
    }

    // Standard 1080p desktop keeps crisp 1920x1080 (never upscales on DPR 2.0)
    expect(capPixelRatioToMaxResolution(1920, 1080, 2.0)).toBe(1.0);
    // 4K display downscales pixelRatio to 0.5 -> exactly 1920x1080 buffer
    expect(capPixelRatioToMaxResolution(3840, 2160, 2.0)).toBe(0.5);
    // 720p display retains DPR 1.5 without exceeding 1920x1080
    expect(capPixelRatioToMaxResolution(1280, 720, 1.5)).toBe(1.5);
  });
});
