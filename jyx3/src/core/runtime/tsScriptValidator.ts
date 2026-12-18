import { transform } from 'sucrase';
import {
  CORE_HOOK_NAMES,
  isKnownCoreHook,
  suggestClosestHookName,
} from '../extensions/coreHookRegistry';
import type {
  CustomConsoleCommandMeta,
  CustomLuaApiMeta,
  ModExtensionDiagnostic,
  ModExtensionLogEntry,
  RegisteredHookSummary,
} from '../extensions/coreHookTypes';
import type { ModPackage } from '../schema/modSchema';
import { resolveModEntryScriptKey } from './triggerResolver';
import { ENGINE_OVERRIDE_NAMES, isEngineOverrideName, suggestClosestName } from './engineOverrides';
import { resolveVirtualImportPath, TsModRuntime } from './tsModRuntime';
import { t } from '../i18n';

export interface TsWorkspaceValidationReport {
  valid: boolean;
  entryScriptKey: string | null;
  bootScriptKeys: string[];
  diagnostics: ModExtensionDiagnostic[];
  hooks: RegisteredHookSummary[];
  customApis: CustomLuaApiMeta[];
  consoleCommands: CustomConsoleCommandMeta[];
  logs: ModExtensionLogEntry[];
}

function getLineColFromIndex(src: string, index: number): { line: number; column: number } {
  const safe = Math.max(0, Math.min(index, src.length));
  const prefix = src.slice(0, safe);
  const lines = prefix.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

/**
 * Synchronously extracts `jyx3.api.register("Name", ...)` declarations from TS scripts
 * for instant Monaco completions and UI inspection.
 */
export function extractModCustomApisStaticTs(
  scripts: Record<string, string> | undefined
): CustomLuaApiMeta[] {
  if (!scripts) return [];
  const found = new Map<string, CustomLuaApiMeta>();
  const re =
    /\.api\.register\s*\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*,[^,)]+(?:,\s*(?:['"]([^'"]+)['"]|\{([\s\S]{0,400}?)\}))?\s*\)/g;
  for (const [scriptKey, src] of Object.entries(scripts)) {
    if (!src) continue;
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(src)) !== null) {
      const name = m[1];
      const strDetail = m[2];
      const metaBlock = m[3] ?? '';
      const sigMatch = /signature\s*:\s*['"]([^'"]+)['"]/.exec(metaBlock);
      const detailMatch = /detail\s*:\s*['"]([^'"]+)['"]/.exec(metaBlock);
      const docMatch = /doc\s*:\s*['"]([^'"]+)['"]/.exec(metaBlock);
      const pos = getLineColFromIndex(src, m.index);
      found.set(name, {
        name,
        signature: sigMatch?.[1] ?? `${name}()`,
        detail: strDetail ?? detailMatch?.[1],
        doc: docMatch?.[1],
        scriptKey,
        line: pos.line,
      });
    }
  }
  return Array.from(found.values());
}

/**
 * Synchronous static + `sucrase` TypeScript syntax validation across all `mod.scripts`.
 * Safe to run inside both browser React components and pure Node CLI tools.
 */
export function validateModTsStatic(mod: ModPackage): ModExtensionDiagnostic[] {
  const scripts = mod.scripts ?? {};
  const diagnostics: ModExtensionDiagnostic[] = [];
  const entryKey = resolveModEntryScriptKey(mod);
  const hasEngine = Boolean(mod.meta?.permissions?.includes('engine'));

  if (mod.entryScript && entryKey && typeof scripts[entryKey] !== 'string') {
    diagnostics.push({
      scriptKey: entryKey,
      line: 1,
      column: 1,
      severity: 'error',
      code: 'JYX3_MISSING_ENTRY_SCRIPT',
      message: t('配置的入口脚本 "scripts/{entryKey}.ts" 不存在。', { entryKey }),
      source: 'jyx3-runtime',
    });
  }

  for (const [scriptKey, source] of Object.entries(scripts)) {
    // 1. Real TypeScript syntax check via sucrase
    try {
      transform(source, {
        transforms: ['typescript', 'imports'],
        disableESTransforms: true,
        filePath: `scripts/${scriptKey}.ts`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const locMatch = /\((\d+):(\d+)\)/.exec(msg);
      diagnostics.push({
        scriptKey,
        line: locMatch ? Number(locMatch[1]) : 1,
        column: locMatch ? Number(locMatch[2]) + 1 : 1,
        severity: 'error',
        code: 'TS_SYNTAX_ERROR',
        message: msg.replace(/\s*\(\d+:\d+\)\s*$/, ''),
        source: 'ts-syntax',
      });
    }

    // 2. Validate relative / module imports
    const importRe = /(?:^|\n)\s*import\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
    let im: RegExpExecArray | null;
    while ((im = importRe.exec(source)) !== null) {
      const spec = im[1];
      if (spec === 'jyx3' || spec === '@jyx3/sdk') continue;
      const resolved = resolveVirtualImportPath(scriptKey, spec, scripts);
      if (!resolved) {
        const pos = getLineColFromIndex(source, im.index);
        diagnostics.push({
          scriptKey,
          line: pos.line,
          column: pos.column,
          severity: 'error',
          code: 'JYX3_MISSING_MODULE',
          message: t('无法解析模块导入 "{spec}"，请确认对应的 scripts/*.ts 文件存在。', { spec }),
          source: 'jyx3-require',
        });
      }
    }

    // 3. Validate hook names in `.hook("...")` / `.on("...")`
    const hookRe = /\.(hook|on)\s*\(\s*['"]([^'"]+)['"]/g;
    let hm: RegExpExecArray | null;
    while ((hm = hookRe.exec(source)) !== null) {
      const hookName = hm[2];
      if (!isKnownCoreHook(hookName)) {
        const pos = getLineColFromIndex(source, hm.index);
        const suggestion = suggestClosestHookName(hookName);
        diagnostics.push({
          scriptKey,
          line: pos.line,
          column: pos.column,
          severity: 'error',
          code: 'JYX3_UNKNOWN_HOOK',
          message: suggestion
            ? t('未知核心 Hook "{hookName}"，你是否想写 "{suggestion}"？', { hookName, suggestion })
            : t('未知核心 Hook "{hookName}"（官方支持 {CORE_HOOK_NAMESCount} 个标准 Hook）。', { hookName, CORE_HOOK_NAMESCount: CORE_HOOK_NAMES.length }),
          source: 'jyx3-hook',
        });
      }
    }

    // 4. Engine API: requires the `engine` permission; override names must be whitelisted.
    const engineRe = /\bjyx3\.engine\b|\bsdk\.engine\b|\.engine\s*\.\s*(override|modules|stores|renderer|host|fs)\b/g;
    let em: RegExpExecArray | null;
    let reportedEngineUse = false;
    while ((em = engineRe.exec(source)) !== null) {
      if (hasEngine || reportedEngineUse) break;
      reportedEngineUse = true;
      const pos = getLineColFromIndex(source, em.index);
      diagnostics.push({
        scriptKey,
        line: pos.line,
        column: pos.column,
        severity: 'error',
        code: 'JYX3_ENGINE_NOT_PERMITTED',
        message: t('使用 jyx3.engine 需要在 meta.permissions 中声明 "engine"，并由玩家授权。'),
        source: 'jyx3-engine',
      });
    }
    const overrideRe = /\.override\s*\(\s*['"]([^'"]+)['"]/g;
    let om: RegExpExecArray | null;
    while ((om = overrideRe.exec(source)) !== null) {
      const name = om[1];
      if (isEngineOverrideName(name)) continue;
      const pos = getLineColFromIndex(source, om.index);
      const suggestion = suggestClosestName(name, ENGINE_OVERRIDE_NAMES);
      diagnostics.push({
        scriptKey,
        line: pos.line,
        column: pos.column,
        severity: 'error',
        code: 'JYX3_UNKNOWN_ENGINE_OVERRIDE',
        message: suggestion
          ? t('未知的引擎覆写 "{name}"，你是否想写 "{suggestion}"？', { name, suggestion })
          : t('未知的引擎覆写 "{name}"（共开放 {count} 个可覆写函数）。', { name, count: ENGINE_OVERRIDE_NAMES.length }),
        source: 'jyx3-engine',
      });
    }

    // 5. Warn on browser/host escape attempts (sandbox hygiene)
    const sandboxRe = /\b(window|document|__TAURI__|__TAURI_INTERNALS__|localStorage|sessionStorage|eval|XMLHttpRequest|WebSocket)\b/g;
    let sm: RegExpExecArray | null;
    while ((sm = sandboxRe.exec(source)) !== null) {
      const lineStart = source.lastIndexOf('\n', sm.index) + 1;
      const linePrefix = source.slice(lineStart, sm.index);
      if (linePrefix.trimStart().startsWith('//') || linePrefix.trimStart().startsWith('*')) {
        continue;
      }
      const pos = getLineColFromIndex(source, sm.index);
      diagnostics.push({
        scriptKey,
        line: pos.line,
        column: pos.column,
        severity: 'warning',
        code: 'JYX3_SANDBOX_GLOBAL',
        message: hasEngine
          ? t('全局对象 "{val}" 在 MOD 运行时中被遮蔽。引擎级 MOD 请改用 jyx3.engine.host。', { val: sm[1] })
          : t('全局对象 "{val}" 在 MOD 运行时中被遮蔽。请使用 jyx3.storage / jyx3.ui / jyx3.state 等官方 SDK。', { val: sm[1] }),
        source: 'jyx3-sandbox',
      });
    }
  }

  return diagnostics;
}

/**
 * Full async validation of a MOD's TypeScript workspace:
 * 1. Static + `sucrase` syntax, import, hook-name, and sandbox checks
 * 2. Optional disposable dry-run boot of `TsModRuntime` to verify runtime initialization
 *    and collect live registered Hooks, Custom APIs, Console Commands, and boot logs.
 */
export async function validateModTsWorkspace(
  mod: ModPackage,
  options?: { dryRunEntry?: boolean }
): Promise<TsWorkspaceValidationReport> {
  const diagnostics = validateModTsStatic(mod);
  const entryKey = resolveModEntryScriptKey(mod);
  let hooks: RegisteredHookSummary[] = [];
  let customApis: CustomLuaApiMeta[] = extractModCustomApisStaticTs(mod.scripts);
  let consoleCommands: CustomConsoleCommandMeta[] = [];
  let logs: ModExtensionLogEntry[] = [];
  let bootScriptKeys: string[] = [];

  const hasFatalSyntaxErr = diagnostics.some(
    (d) =>
      d.severity === 'error' &&
      (d.code === 'TS_SYNTAX_ERROR' || d.code === 'JYX3_MISSING_MODULE') &&
      (entryKey ? d.scriptKey === entryKey || !d.scriptKey.startsWith('events/') : false)
  );

  if (options?.dryRunEntry !== false && entryKey && !hasFatalSyntaxErr) {
    let rt: TsModRuntime | null = null;
    try {
      rt = await TsModRuntime.create(mod, undefined, {
        // Dry run: expose `jyx3.engine` to MODs that declare it, without touching the live
        // override registry or any host bindings.
        grantedPermissions: mod.meta?.permissions ?? [],
        engineDryRun: true,
      });
      bootScriptKeys = rt.getBootedScripts();
      hooks = rt.getRegisteredHooks();
      const liveApis = rt.getCustomApis();
      if (liveApis.length > 0) {
        const merged = new Map<string, CustomLuaApiMeta>();
        for (const a of customApis) merged.set(a.name, a);
        for (const a of liveApis) merged.set(a.name, a);
        customApis = Array.from(merged.values());
      }
      consoleCommands = rt.getConsoleCommands();
      logs = rt.getLogs();
      for (const entry of logs) {
        if (entry.level === 'error') {
          diagnostics.push({
            scriptKey: entry.scriptKey ?? entryKey,
            line: 1,
            column: 1,
            severity: 'error',
            code: 'JYX3_RUNTIME_ERROR',
            message: entry.message,
            source: 'jyx3-runtime',
          });
        }
      }
    } catch (err) {
      diagnostics.push({
        scriptKey: entryKey,
        line: 1,
        column: 1,
        severity: 'error',
        code: 'JYX3_RUNTIME_ERROR',
        message: err instanceof Error ? err.message : String(err),
        source: 'jyx3-runtime',
      });
    } finally {
      rt?.dispose();
    }
  }

  return {
    valid: !diagnostics.some((d) => d.severity === 'error'),
    entryScriptKey: entryKey,
    bootScriptKeys,
    diagnostics,
    hooks,
    customApis,
    consoleCommands,
    logs,
  };
}
