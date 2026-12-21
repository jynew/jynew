import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/**
 * Generates `src/sdk/generatedSdkDts.ts` directly from the real TypeScript SDK sources
 * (`src/sdk/*.ts`, `src/core/extensions/coreHookTypes.ts`, `src/core/presets/classicWuxia/battleEngine.ts`,
 * and Zod-inferred schema types via the TypeScript TypeChecker).
 *
 * Single Source of Truth — zero hand-duplicated type definitions.
 * Run via: `pnpm run generate:sdk-dts`
 */

const ROOT = path.resolve(import.meta.dirname, '..');

const INTERNAL_DECL_NAMES = new Set([
  'createStoryContext',
  'StoryContextHookBridge',
  'StoryBridgeHost',
  'toLuaArray',
  'CoreHookInvoker',
  'ModExtensionHostAdapter',
  'CoreHookSpec',
  'CoreHookCategory',
  'ModExtensionDiagnostic',
  'ModExtensionLogEntry',
  'RegisteredHookSummary',
  'BattleCoverHookCtx',
]);

const ZOD_EXPANDED_TYPES = [
  'RoleSkillInstance',
  'RoleInstance',
  'InventoryEntry',
  'CharacterDef',
  'SkillDef',
  'ItemDef',
  'BattleDef',
  'ShopDef',
  'SceneDef',
  'BattleGridConfig',
  'CustomFieldType',
  'CustomFieldDef',
  'CustomTableRow',
  'CustomTableDef',
  'ModRules',
  'BuffStats',
  'BuffDef',
] as const;

const BATTLE_INTERFACE_NAMES = new Set(['GridCoord', 'CombatPopup', 'BattleUnit', 'BattleState', 'BattleUnitPatch']);
const BUFF_DECL_NAMES = new Set(['BuffBearer', 'ApplyBuffOptions', 'BuffStatTotals', 'BuffTickOutcome', 'BuffBadge']);

function stripImportsAndInternalDecls(dtsContent: string, allowedNames?: Set<string>): string {
  const sf = ts.createSourceFile('virtual.d.ts', dtsContent, ts.ScriptTarget.ESNext, true);
  const printer = ts.createPrinter({ removeComments: false });
  const parts: string[] = [];

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) continue;

    let name: string | undefined;
    if (
      ts.isInterfaceDeclaration(stmt) ||
      ts.isTypeAliasDeclaration(stmt) ||
      ts.isFunctionDeclaration(stmt) ||
      ts.isClassDeclaration(stmt) ||
      ts.isEnumDeclaration(stmt)
    ) {
      name = stmt.name?.text;
    } else if (ts.isVariableStatement(stmt)) {
      const first = stmt.declarationList.declarations[0];
      if (first && ts.isIdentifier(first.name)) name = first.name.text;
    }

    if (name && INTERNAL_DECL_NAMES.has(name)) continue;
    if (allowedNames && (!name || !allowedNames.has(name))) continue;

    let printed = printer.printNode(ts.EmitHint.Unspecified, stmt, sf);
    // Inside `declare module 'jyx3' { ... }`, nested `declare` modifiers are invalid
    printed = printed.replace(/^export\s+declare\s+/m, 'export ');
    parts.push(printed);
  }
  return parts.join('\n\n');
}

function generateSdkDts(): string {
  const entryFiles = [
    path.join(ROOT, 'src/sdk/index.ts'),
    path.join(ROOT, 'src/sdk/types.ts'),
    path.join(ROOT, 'src/sdk/hooks.ts'),
    path.join(ROOT, 'src/sdk/story.ts'),
    path.join(ROOT, 'src/core/extensions/coreHookTypes.ts'),
    path.join(ROOT, 'src/core/presets/classicWuxia/battleEngine.ts'),
    path.join(ROOT, 'src/core/battle/battleBuffs.ts'),
    path.join(ROOT, 'src/core/schema/saveSchema.ts'),
    path.join(ROOT, 'src/core/schema/modSchema.ts'),
  ];

  const program = ts.createProgram(entryFiles, {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    declaration: true,
    emitDeclarationOnly: true,
    skipLibCheck: true,
    esModuleInterop: true,
  });

  const emitted = new Map<string, string>();
  program.emit(undefined, (fileName, text) => {
    emitted.set(path.resolve(fileName).toLowerCase(), text);
  });

  const checker = program.getTypeChecker();
  const findExportedType = (relFile: string, typeName: string): string => {
    const sf = program.getSourceFile(path.join(ROOT, relFile));
    if (!sf) throw new Error(`Missing source file: ${relFile}`);
    const sym = checker.getSymbolAtLocation(sf);
    const exports = sym ? checker.getExportsOfModule(sym) : [];
    const target = exports.find((e) => e.getName() === typeName);
    if (!target) throw new Error(`Missing exported type ${typeName} in ${relFile}`);
    const t = checker.getDeclaredTypeOfSymbol(target);
    return checker.typeToString(
      t,
      undefined,
      ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias
    );
  };

  // 1. Expand Zod-inferred schema types directly via TypeChecker (zero Zod dependency in jyx3.d.ts)
  const domainTypeDefs: string[] = [];
  const typeSources: Record<(typeof ZOD_EXPANDED_TYPES)[number], string> = {
    RoleSkillInstance: 'src/core/schema/saveSchema.ts',
    RoleInstance: 'src/core/schema/saveSchema.ts',
    InventoryEntry: 'src/core/schema/saveSchema.ts',
    CharacterDef: 'src/core/schema/modSchema.ts',
    SkillDef: 'src/core/schema/modSchema.ts',
    ItemDef: 'src/core/schema/modSchema.ts',
    BattleDef: 'src/core/schema/modSchema.ts',
    ShopDef: 'src/core/schema/modSchema.ts',
    SceneDef: 'src/core/schema/modSchema.ts',
    BattleGridConfig: 'src/core/schema/modSchema.ts',
    CustomFieldType: 'src/core/schema/modSchema.ts',
    CustomFieldDef: 'src/core/schema/modSchema.ts',
    CustomTableRow: 'src/core/schema/modSchema.ts',
    CustomTableDef: 'src/core/schema/modSchema.ts',
    ModRules: 'src/core/schema/modSchema.ts',
    BuffStats: 'src/core/schema/modSchema.ts',
    BuffDef: 'src/core/schema/modSchema.ts',
  };

  for (const typeName of ZOD_EXPANDED_TYPES) {
    const body = findExportedType(typeSources[typeName], typeName);
    domainTypeDefs.push(`export type ${typeName} = ${body};`);
  }

  // ModMeta & lightweight ModPackage alias
  const modMetaBody = findExportedType('src/core/schema/modSchema.ts', 'ModMeta');
  domainTypeDefs.push(`export type ModMeta = ${modMetaBody};`);
  domainTypeDefs.push(`export interface ModPackage { meta: ModMeta; [extra: string]: unknown; }`);

  // 2. Collect real emitted declarations from battleEngine, coreHookTypes, story, hooks, index
  const getEmitted = (relPath: string): string => {
    const key = path.resolve(ROOT, relPath).toLowerCase();
    const text = emitted.get(key);
    if (!text) throw new Error(`Expected emitted .d.ts for ${relPath}`);
    return text;
  };

  const sections = [
    domainTypeDefs.join('\n\n'),
    stripImportsAndInternalDecls(
      getEmitted('src/core/presets/classicWuxia/battleEngine.d.ts'),
      BATTLE_INTERFACE_NAMES
    ),
    stripImportsAndInternalDecls(getEmitted('src/core/battle/battleBuffs.d.ts'), BUFF_DECL_NAMES),
    stripImportsAndInternalDecls(getEmitted('src/core/extensions/coreHookTypes.d.ts')),
    `export type CustomApiMeta = CustomLuaApiMeta;`,
    stripImportsAndInternalDecls(getEmitted('src/sdk/story.d.ts')),
    stripImportsAndInternalDecls(getEmitted('src/sdk/hooks.d.ts')),
    stripImportsAndInternalDecls(getEmitted('src/sdk/index.d.ts')),
    `export const jyx3: Jyx3Sdk;\nexport default jyx3;`,
  ];

  const indentedBody = sections
    .filter(Boolean)
    .join('\n\n')
    .split('\n')
    .map((line) => (line.length > 0 ? `  ${line}` : ''))
    .join('\n');

  return [
    `// Auto-generated from JYX3 TypeScript SDK sources via \`pnpm run generate:sdk-dts\`.`,
    `// Do NOT edit manually — edit \`src/sdk/*.ts\` instead.`,
    ``,
    `declare module 'jyx3' {`,
    indentedBody,
    `}`,
    ``,
    `declare module '@jyx3/sdk' {`,
    `  export * from 'jyx3';`,
    `  export { default } from 'jyx3';`,
    `}`,
    ``,
  ].join('\n');
}

const DEFAULT_MOD_TSCONFIG = `${JSON.stringify(
  {
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      lib: ['ES2022'],
      types: [],
      paths: {
        jyx3: ['./.jyx3/jyx3.d.ts'],
        '@jyx3/sdk': ['./.jyx3/jyx3.d.ts'],
      },
    },
    include: ['scripts/**/*.ts', '.jyx3/jyx3.d.ts'],
  },
  null,
  2
)}\n`;

const sdkDts = generateSdkDts();
const outPath = path.resolve(ROOT, 'src/sdk/generatedSdkDts.ts');
const fileContent = `// AUTO-GENERATED by \`pnpm run generate:sdk-dts\`. Do NOT edit manually.
export const JYX3_SDK_DTS: string = ${JSON.stringify(sdkDts)};
export const DEFAULT_MOD_TSCONFIG_JSON: string = ${JSON.stringify(DEFAULT_MOD_TSCONFIG)};
`;

fs.writeFileSync(outPath, fileContent, 'utf8');
console.log(`Generated ${outPath} (${sdkDts.length} chars) from real SDK sources.`);
