import { describe, expect, it } from 'vitest';
import { validateMod } from '../mod/validateMod';
import { SAMPLE_MOD } from '../../data/sampleMod';

describe('SAMPLE_MOD integrity & schema validation', () => {
  it('passes ModPackageSchema and cross-reference validation with zero errors', () => {
    const report = validateMod(SAMPLE_MOD);
    expect(report.errors).toEqual([]);
    expect(report.valid).toBe(true);
    expect(SAMPLE_MOD.scenes.length).toBeGreaterThanOrEqual(5);
    expect(SAMPLE_MOD.skills.length).toBeGreaterThanOrEqual(10);
  });

  it('catches dangling references in modified mod packages', () => {
    const broken = structuredClone(SAMPLE_MOD);
    broken.startSceneId = 'non_existent_scene';
    const report = validateMod(broken);
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.path === 'startSceneId')).toBe(true);
  });
});
