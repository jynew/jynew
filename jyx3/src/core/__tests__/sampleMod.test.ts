import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import { validateMod } from '../mod/validateMod';

describe('Blank MOD template & built-in MOD package validation', () => {
  it('createBlankMod() passes ModPackageSchema and cross-reference validation with zero errors', () => {
    const blank = createBlankMod();
    const report = validateMod(blank);
    expect(report.errors).toEqual([]);
    expect(report.valid).toBe(true);
    expect(blank.scenes.length).toBeGreaterThanOrEqual(1);
    expect(blank.skills.length).toBeGreaterThanOrEqual(1);
  });

  it('catches dangling references in modified mod packages', () => {
    const broken = createBlankMod();
    broken.startSceneId = 'non_existent_scene';
    const report = validateMod(broken);
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.path === 'startSceneId')).toBe(true);
  });

  it('validates real built-in MOD JSON packages on disk when present', () => {
    for (const fileName of ['sample.json', 'roguelike.json', 'jyx2.json']) {
      const modPath = path.resolve(process.cwd(), 'public', 'mods', fileName);
      if (!fs.existsSync(modPath)) continue;
      const pkg = JSON.parse(fs.readFileSync(modPath, 'utf-8'));
      const report = validateMod(pkg);
      expect(report.errors, `${fileName} validation errors`).toEqual([]);
      expect(report.valid).toBe(true);
    }
  });
});
