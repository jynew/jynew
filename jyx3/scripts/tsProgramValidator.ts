import path from 'node:path';
import ts from 'typescript';
import type { ModExtensionDiagnostic } from '../src/core/extensions/coreHookTypes';
import { generateCustomTablesDtsAugmentation } from '../src/core/editor/customTables';
import type { ModPackage } from '../src/core/schema/modSchema';
import { JYX3_SDK_DTS } from '../src/sdk/generatedSdkDts';

/**
 * Runs the real TypeScript compiler (`strict: true`) in-memory against all `mod.scripts`
 * using the generated `jyx3.d.ts` ambient declaration.
 *
 * Node/CLI/Vitest only — NEVER imported by browser runtime code.
 */
export function typecheckModScriptsStrict(
  mod: Pick<ModPackage, 'scripts' | 'customTables'>
): ModExtensionDiagnostic[] {
  const scripts = mod.scripts ?? {};
  const scriptKeys = Object.keys(scripts);
  if (scriptKeys.length === 0) return [];

  const root = path.resolve('/jyx3-virtual-mod').replace(/\\/g, '/');
  const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase();

  const filesByLower = new Map<string, string>();
  const dirsByLower = new Set<string>();
  const rootNames: string[] = [];

  const registerFile = (absPosix: string, content: string, isRoot = true) => {
    const key = norm(absPosix);
    filesByLower.set(key, content);
    if (isRoot) rootNames.push(absPosix);
    let cur = path.posix.dirname(key);
    while (cur && !dirsByLower.has(cur)) {
      dirsByLower.add(cur);
      const parent = path.posix.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  };

  const dtsPath = `${root}/.jyx3/jyx3.d.ts`;
  const customDts = generateCustomTablesDtsAugmentation(mod.customTables);
  registerFile(dtsPath, customDts ? `${JYX3_SDK_DTS}\n${customDts}\n` : JYX3_SDK_DTS, true);
  for (const key of scriptKeys) {
    registerFile(`${root}/scripts/${key}.ts`, scripts[key] ?? '', true);
  }

  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    paths: { jyx3: [dtsPath] },
    baseUrl: root,
  };

  const defaultHost = ts.createCompilerHost(options);
  const host: ts.CompilerHost = {
    ...defaultHost,
    fileExists: (f) => filesByLower.has(norm(f)) || defaultHost.fileExists(f),
    directoryExists: (d) =>
      dirsByLower.has(norm(d)) || (defaultHost.directoryExists?.(d) ?? false),
    readFile: (f) => filesByLower.get(norm(f)) ?? defaultHost.readFile(f),
    getSourceFile: (f, lang) => {
      const k = norm(f);
      if (filesByLower.has(k)) {
        return ts.createSourceFile(f, filesByLower.get(k)!, lang, true);
      }
      return defaultHost.getSourceFile(f, lang);
    },
  };

  const program = ts.createProgram(rootNames, options, host);
  const preEmit = ts.getPreEmitDiagnostics(program);
  const scriptsPrefix = `${norm(root)}/scripts/`;

  const out: ModExtensionDiagnostic[] = [];
  for (const d of preEmit) {
    const fileName = d.file?.fileName ? d.file.fileName.replace(/\\/g, '/') : '';
    const lowerFile = fileName.toLowerCase();
    let scriptKey = 'index';
    if (lowerFile.startsWith(scriptsPrefix) && lowerFile.endsWith('.ts')) {
      scriptKey = fileName.slice(scriptsPrefix.length, -3);
    }
    const loc =
      d.file && d.start !== undefined
        ? d.file.getLineAndCharacterOfPosition(d.start)
        : { line: 0, character: 0 };
    const severity: ModExtensionDiagnostic['severity'] =
      d.category === ts.DiagnosticCategory.Error
        ? 'error'
        : d.category === ts.DiagnosticCategory.Warning
          ? 'warning'
          : 'info';
    out.push({
      scriptKey,
      line: loc.line + 1,
      column: loc.character + 1,
      severity,
      code: `TS${d.code}`,
      message: ts.flattenDiagnosticMessageText(d.messageText, ' '),
      source: 'ts-type',
    });
  }
  return out;
}
