import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_BUILD_MOD_KEYS,
  parseSelectedModKeys,
} from '../src/core/store/builtinModsMeta';
import { prepareBuiltinProjects } from './builtinModProjects';
import { buildModCatalog } from './modBundleUtils';

function parseCliFlag(args: string[], prefix: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === prefix && i + 1 < args.length) return args[i + 1];
    if (arg.startsWith(`${prefix}=`)) return arg.slice(prefix.length + 1);
  }
  return undefined;
}

function main(): void {
  const args = process.argv.slice(2);
  const publicDir = path.resolve(process.cwd(), 'public');
  const outPath = path.resolve(
    process.cwd(),
    parseCliFlag(args, '--out') ?? 'public/mods/catalog.json'
  );
  const selectedKeys = parseSelectedModKeys(
    parseCliFlag(args, '--mods') ?? process.env.JYX3_MODS,
    DEFAULT_BUILD_MOD_KEYS
  );
  prepareBuiltinProjects(publicDir, selectedKeys);
  const catalog = buildModCatalog({
    publicDir,
    selectedKeys,
    sourceId: parseCliFlag(args, '--source-id'),
    sourceName: parseCliFlag(args, '--name'),
    baseUrl: parseCliFlag(args, '--base-url'),
  });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(catalog, null, 2), 'utf-8');
  console.log(
    `[JYX3 Catalog] Generated ${outPath} with ${catalog.mods.length} MODs (${selectedKeys.join(', ')})`
  );
}

main();
