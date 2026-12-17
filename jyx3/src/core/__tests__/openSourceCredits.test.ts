import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OPEN_SOURCE_CREDITS } from '../meta/openSourceCredits';

describe('Open-source component attribution policy (AGENTS.md)', () => {
  const jyx3Root = process.cwd();
  const repoRoot = path.resolve(jyx3Root, '..');

  it('attributes every runtime and build dependency in jyx3/package.json inside OPEN_SOURCE_CREDITS', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(jyx3Root, 'package.json'), 'utf8')
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    const registeredPackages = new Set(OPEN_SOURCE_CREDITS.flatMap((c) => c.packages));
    const allDeps = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}).filter((name) => !name.startsWith('@types/')),
    ];

    const missing = allDeps.filter((dep) => !registeredPackages.has(dep));
    expect(missing).toEqual([]);
  });

  it('documents every credited open-source component in both root README.md and jyx3/README.md', () => {
    const rootReadme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
    const jyx3Readme = fs.readFileSync(path.join(jyx3Root, 'README.md'), 'utf8');

    for (const credit of OPEN_SOURCE_CREDITS) {
      expect(
        rootReadme.includes(credit.name),
        `Root README.md must credit open-source component "${credit.name}"`
      ).toBe(true);
      expect(
        jyx3Readme.includes(credit.name),
        `jyx3/README.md must credit open-source component "${credit.name}"`
      ).toBe(true);
    }
  });
});
