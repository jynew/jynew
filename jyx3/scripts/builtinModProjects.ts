import fs from 'node:fs';
import path from 'node:path';
import { deserializeProjectFilesToMod } from '../src/core/mod/modProjectFormat';
import { validateMod } from '../src/core/mod/validateMod';
import { ModPackageSchema, type ModPackage } from '../src/core/schema/modSchema';
import { BUILTIN_MOD_DESCRIPTORS, type BuiltinModKey } from '../src/core/store/builtinModsMeta';
import { readProjectFromDisk } from './localWorkspaceServer';

// Only versioned first-party projects are eligible. Never enumerate the player's local-mods/.
const PROJECT_KEYS = ['autochess'] as const satisfies readonly BuiltinModKey[];
type ProjectKey = (typeof PROJECT_KEYS)[number];

export function readBuiltinProject(key: ProjectKey, root = process.cwd()): ModPackage {
  const desc = BUILTIN_MOD_DESCRIPTORS[key];
  const project = readProjectFromDisk(path.resolve(root, 'builtin-mods', desc.id));
  const assembled = deserializeProjectFilesToMod(project.files);
  if (!assembled.ok) throw new Error(`${desc.id}: ${assembled.error}`);
  const mod = ModPackageSchema.parse(assembled.mod);
  if (mod.meta.id !== desc.id || mod.meta.version !== desc.version || mod.meta.name !== desc.name) {
    throw new Error(`${desc.id}: MOD identity, name or version differs from builtinModsMeta.ts`);
  }
  const report = validateMod(mod);
  if (!report.valid) throw new Error(`${desc.id}: ${JSON.stringify(report.errors)}`);
  return mod;
}

// Regenerate from the checked-out revision, including when CI restores an older asset archive.
export function prepareBuiltinProjects(publicDir: string, selected: readonly BuiltinModKey[]): void {
  for (const key of PROJECT_KEYS) {
    if (!selected.includes(key)) continue;
    const { jsonFile } = BUILTIN_MOD_DESCRIPTORS[key];
    if (!jsonFile) throw new Error(`Missing output filename for ${key}`);
    const target = path.join(publicDir, 'mods', jsonFile);
    const data = JSON.stringify(readBuiltinProject(key, path.dirname(publicDir)));
    if (fs.existsSync(target) && fs.readFileSync(target, 'utf8') === data) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data, 'utf8');
  }
}
