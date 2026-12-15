import { describe, expect, it } from 'vitest';
import {
  computeBasePixelRatio,
  computeNextDrsScale,
  DRS_MAX_SCALE,
  DRS_MIN_SCALE,
} from '../core/EngineCore';

describe('Adaptive DRS & Mobile Pixel Ratio Budgets', () => {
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
});
