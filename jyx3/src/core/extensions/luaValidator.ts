import { getSharedLuaFactory } from '../events/luaEventRunner';
import { JYX_LUA_API_GLOBALS, tokenizeLua, type LuaToken } from '../events/luaHighlight';
import type { ModPackage } from '../schema/modSchema';
import {
  classifyLuaScriptRole,
  isKnownCoreHook,
  resolveBootCoreScriptKeys,
  suggestClosestHookName,
} from './coreHookRegistry';
import type {
  CustomConsoleCommandMeta,
  CustomLuaApiMeta,
  ModExtensionDiagnostic,
  ModExtensionLogEntry,
  RegisteredHookSummary,
} from './coreHookTypes';
import {
  ModExtensionRuntime,
  parseLuaErrorLocation,
  resolveVirtualModuleKey,
} from './modExtensionRuntime';

interface PositionedToken extends LuaToken {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

const RESERVED_HOOK_PREFIXES = ['rpg.', 'battle.', 'bridge.', 'game.', 'console.', 'ui.'];
const BUILTIN_LUA_MODULES = new Set([
  'jyx3',
  'math',
  'string',
  'table',
  'utf8',
  'coroutine',
  'os',
  'package',
  '_G',
]);
const FORBIDDEN_GLOBALS = new Set(['io', 'debug', 'dofile', 'loadfile']);
const FORBIDDEN_OS_MEMBERS = new Set([
  'execute',
  'exit',
  'getenv',
  'remove',
  'rename',
  'setlocale',
  'tmpname',
]);

function tokenizeWithPositions(source: string): PositionedToken[] {
  const rawTokens = tokenizeLua(source);
  const out: PositionedToken[] = [];
  let line = 1;
  let col = 1;
  for (const tok of rawTokens) {
    const startLine = line;
    const startCol = col;
    for (let i = 0; i < tok.text.length; i++) {
      if (tok.text[i] === '\n') {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
    }
    if (tok.kind !== 'whitespace' && tok.kind !== 'comment') {
      out.push({
        ...tok,
        line: startLine,
        column: startCol,
        endLine: line,
        endColumn: col,
      });
    }
  }
  return out;
}

function unquoteLuaString(raw: string): string | null {
  if (raw.length >= 2 && ((raw[0] === '"' && raw[raw.length - 1] === '"') || (raw[0] === "'" && raw[raw.length - 1] === "'"))) {
    return raw
      .slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, '\\');
  }
  const longMatch = /^\[(=*)\[([\s\S]*)\]\1\]$/.exec(raw);
  if (longMatch) {
    return longMatch[2];
  }
  return null;
}

function findMatchingParen(tokens: PositionedToken[], openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i++) {
    const t = tokens[i].text;
    if (t === '(') depth++;
    else if (t === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return tokens.length - 1;
}

function extractMetaTableFromCall(
  tokens: PositionedToken[],
  callOpenIdx: number,
  callCloseIdx: number
): Partial<CustomLuaApiMeta> {
  // Scan top-level comma arguments inside jyx3.api.register(name, fn, metaTable)
  let depth = 0;
  let argIdx = 0;
  let metaStart = -1;
  for (let i = callOpenIdx + 1; i < callCloseIdx; i++) {
    const txt = tokens[i].text;
    if (txt === '(' || txt === '{' || txt === '[') {
      if (depth === 0 && argIdx === 2 && txt === '{') {
        metaStart = i;
        break;
      }
      depth++;
    } else if (txt === ')' || txt === '}' || txt === ']') {
      depth = Math.max(0, depth - 1);
    } else if (txt === ',' && depth === 0) {
      argIdx++;
    }
  }
  if (metaStart < 0) return {};

  // Find closing `}` of meta table
  let braceDepth = 0;
  let metaEnd = callCloseIdx;
  for (let i = metaStart; i < callCloseIdx; i++) {
    if (tokens[i].text === '{') braceDepth++;
    else if (tokens[i].text === '}') {
      braceDepth--;
      if (braceDepth === 0) {
        metaEnd = i;
        break;
      }
    }
  }

  const meta: Partial<CustomLuaApiMeta> = {};
  for (let i = metaStart + 1; i < metaEnd - 1; i++) {
    const k = tokens[i].text;
    if (tokens[i + 1]?.text !== '=') continue;
    const valTok = tokens[i + 2];
    if (!valTok) continue;
    if (k === 'signature' || k === 'detail' || k === 'doc' || k === 'snippet') {
      if (valTok.kind === 'string') {
        const s = unquoteLuaString(valTok.text);
        if (s !== null) meta[k] = s;
      }
    } else if (k === 'async' && (valTok.text === 'true' || valTok.text === 'false')) {
      meta.async = valTok.text === 'true';
    } else if (k === 'params' && valTok.text === '{') {
      const params: string[] = [];
      for (let j = i + 3; j < metaEnd; j++) {
        if (tokens[j].text === '}') break;
        if (tokens[j].kind === 'string') {
          const s = unquoteLuaString(tokens[j].text);
          if (s !== null) params.push(s);
        }
      }
      meta.params = params;
    }
  }
  return meta;
}

export interface StaticLuaAnalysisResult {
  diagnostics: ModExtensionDiagnostic[];
  extractedApis: CustomLuaApiMeta[];
  extractedHooks: Array<{ hookName: string; line: number; scriptKey: string }>;
}

/**
 * Fast synchronous static analysis for a single Lua script (zero WASM required).
 * Checks hook names, custom API declarations, virtual `require()` targets, sandbox rules,
 * and legacy JYX2 `util.hotfix_ex` migration hints.
 */
export function analyzeLuaScriptStatic(
  scriptKey: string,
  rawSource: string,
  allScripts: Record<string, string>,
  coreScripts?: readonly string[]
): StaticLuaAnalysisResult {
  const source = rawSource.replace(/^\uFEFF/, '');
  const tokens = tokenizeWithPositions(source);
  const diagnostics: ModExtensionDiagnostic[] = [];
  const extractedApis: CustomLuaApiMeta[] = [];
  const extractedHooks: Array<{ hookName: string; line: number; scriptKey: string }> = [];
  const role = classifyLuaScriptRole(scriptKey, coreScripts);

  const isPrevDotOrColon = (idx: number) =>
    idx > 0 && (tokens[idx - 1].text === '.' || tokens[idx - 1].text === ':');

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];

    // 1. Sandbox forbidden globals (`io`, `debug`, `dofile`, `loadfile`, `os.execute`, ...)
    if (!isPrevDotOrColon(i) && FORBIDDEN_GLOBALS.has(tok.text)) {
      // Skip local variable declarations like `local debug = ...`
      if (i > 0 && tokens[i - 1].text === 'local') continue;
      // Skip table key definitions like `{ debug = true }`
      if (tokens[i + 1]?.text === '=') continue;
      diagnostics.push({
        scriptKey,
        line: tok.line,
        column: tok.column,
        endLine: tok.endLine,
        endColumn: tok.endColumn,
        severity: 'error',
        code: 'JYX3_SANDBOX_FORBIDDEN',
        message: `沙盒环境禁止使用 "${tok.text}"（为保障跨平台与社区 MOD 安全已移除）`,
        source: 'jyx3-sandbox',
      });
      continue;
    }

    if (
      !isPrevDotOrColon(i) &&
      tok.text === 'os' &&
      tokens[i + 1]?.text === '.' &&
      tokens[i + 2] &&
      FORBIDDEN_OS_MEMBERS.has(tokens[i + 2].text)
    ) {
      const mem = tokens[i + 2];
      diagnostics.push({
        scriptKey,
        line: tok.line,
        column: tok.column,
        endLine: mem.endLine,
        endColumn: mem.endColumn,
        severity: 'error',
        code: 'JYX3_SANDBOX_FORBIDDEN',
        message: `沙盒环境禁止调用 os.${mem.text}（仅允许 os.clock / os.time / os.date / os.difftime）`,
        source: 'jyx3-sandbox',
      });
      continue;
    }

    // 2. Legacy JYX2 xLua hotfix detection (`util.hotfix_ex` / `xlua.hotfix`)
    if (
      (tok.text === 'hotfix_ex' || tok.text === 'hotfix') &&
      i > 0 &&
      tokens[i - 1].text === '.'
    ) {
      diagnostics.push({
        scriptKey,
        line: tok.line,
        column: tok.column,
        endLine: tok.endLine,
        endColumn: tok.endColumn,
        severity: 'warning',
        code: 'JYX2_LEGACY_HOTFIX',
        message:
          '检测到原版 JYX2 xLua 热更写法（util.hotfix_ex）。JYX3 不兼容 Unity/C# 热更，请改用 jyx3.hook("...", fn) 与 jyx3.api.register(...)（可使用 jyx2-hotfix-migration 技能辅助迁移）。',
        source: 'jyx3-hook',
      });
      continue;
    }

    // 3. `require("modName")` or `require 'modName'`
    if (!isPrevDotOrColon(i) && tok.text === 'require') {
      let argTok: PositionedToken | undefined;
      if (tokens[i + 1]?.text === '(' && tokens[i + 2]?.kind === 'string') {
        argTok = tokens[i + 2];
      } else if (tokens[i + 1]?.kind === 'string') {
        argTok = tokens[i + 1];
      }
      if (argTok) {
        const modName = unquoteLuaString(argTok.text);
        if (modName !== null) {
          if (modName === 'xlua.util' || modName === 'xlua') {
            diagnostics.push({
              scriptKey,
              line: argTok.line,
              column: argTok.column,
              endLine: argTok.endLine,
              endColumn: argTok.endColumn,
              severity: 'warning',
              code: 'JYX2_LEGACY_HOTFIX',
              message: `原版 xLua 模块 "${modName}" 在 JYX3 中不存在；核心扩展请直接使用全局 jyx3 或 require("jyx3")。`,
              source: 'jyx3-require',
            });
          } else if (
            !BUILTIN_LUA_MODULES.has(modName) &&
            !resolveVirtualModuleKey(modName, allScripts)
          ) {
            diagnostics.push({
              scriptKey,
              line: argTok.line,
              column: argTok.column,
              endLine: argTok.endLine,
              endColumn: argTok.endColumn,
              severity: 'error',
              code: 'JYX3_MISSING_MODULE',
              message: `未找到被 require 的模块 "${modName}"（请确认在 scripts/ 下已创建对应 .lua 文件）`,
              source: 'jyx3-require',
            });
          }
        }
      }
      continue;
    }

    // 4. `jyx3.hook("...", ...)` / `jyx3.on("...", ...)`
    if (
      !isPrevDotOrColon(i) &&
      tok.text === 'jyx3' &&
      tokens[i + 1]?.text === '.' &&
      (tokens[i + 2]?.text === 'hook' || tokens[i + 2]?.text === 'on') &&
      tokens[i + 3]?.text === '('
    ) {
      const methodTok = tokens[i + 2];
      const nameTok = tokens[i + 4];
      if (role === 'event') {
        diagnostics.push({
          scriptKey,
          line: tok.line,
          column: tok.column,
          endLine: methodTok.endLine,
          endColumn: methodTok.endColumn,
          severity: 'warning',
          code: 'JYX3_HOOK_IN_EVENT_SCRIPT',
          message:
            '当前脚本不是核心启动扩展：在普通剧情脚本中注册 jyx3.hook/on 仅在事件执行后才生效。建议移至 core/ 目录或标记为核心启动脚本。',
          source: 'jyx3-hook',
        });
      }
      if (nameTok?.kind === 'string') {
        const hookName = unquoteLuaString(nameTok.text);
        if (hookName !== null) {
          extractedHooks.push({ hookName, line: nameTok.line, scriptKey });
          if (!isKnownCoreHook(hookName)) {
            const suggestion = suggestClosestHookName(hookName);
            const isReservedPrefix = RESERVED_HOOK_PREFIXES.some((p) => hookName.startsWith(p));
            diagnostics.push({
              scriptKey,
              line: nameTok.line,
              column: nameTok.column,
              endLine: nameTok.endLine,
              endColumn: nameTok.endColumn,
              severity: isReservedPrefix ? 'error' : 'warning',
              code: 'JYX3_UNKNOWN_HOOK',
              message: suggestion
                ? `未知的核心 Hook "${hookName}"，是否想写 "${suggestion}"？`
                : `未知的核心 Hook "${hookName}"（引擎不会自动触发，请检查拼写）`,
              source: 'jyx3-hook',
            });
          }
        }
      }
      continue;
    }

    // 5. `jyx3.api.register("Name", fn, meta?)`
    if (
      !isPrevDotOrColon(i) &&
      tok.text === 'jyx3' &&
      tokens[i + 1]?.text === '.' &&
      tokens[i + 2]?.text === 'api' &&
      tokens[i + 3]?.text === '.' &&
      tokens[i + 4]?.text === 'register' &&
      tokens[i + 5]?.text === '('
    ) {
      const openParenIdx = i + 5;
      const closeParenIdx = findMatchingParen(tokens, openParenIdx);
      const nameTok = tokens[openParenIdx + 1];

      if (role === 'event') {
        diagnostics.push({
          scriptKey,
          line: tok.line,
          column: tok.column,
          endLine: tokens[i + 4].endLine,
          endColumn: tokens[i + 4].endColumn,
          severity: 'warning',
          code: 'JYX3_API_IN_EVENT_SCRIPT',
          message:
            '建议在 core/ 核心扩展脚本中调用 jyx3.api.register，以确保游戏启动后所有剧情脚本立即可用并获得编辑器补全。',
          source: 'jyx3-api',
        });
      }

      if (nameTok?.kind === 'string') {
        const apiName = unquoteLuaString(nameTok.text);
        if (apiName !== null) {
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(apiName)) {
            diagnostics.push({
              scriptKey,
              line: nameTok.line,
              column: nameTok.column,
              endLine: nameTok.endLine,
              endColumn: nameTok.endColumn,
              severity: 'error',
              code: 'JYX3_INVALID_API_NAME',
              message: `自定义 Lua API 名称 "${apiName}" 不合法（必须为 Lua 标识符，如 MyCustomApi）`,
              source: 'jyx3-api',
            });
          } else {
            if (JYX_LUA_API_GLOBALS.has(apiName)) {
              diagnostics.push({
                scriptKey,
                line: nameTok.line,
                column: nameTok.column,
                endLine: nameTok.endLine,
                endColumn: nameTok.endColumn,
                severity: 'warning',
                code: 'JYX3_SHADOW_BUILTIN_API',
                message: `自定义 API "${apiName}" 将覆盖引擎内置全局 API；若仅需拦截或增强原行为，推荐使用 jyx3.hook("bridge.xxx", ...)`,
                source: 'jyx3-api',
              });
            }
            const meta = extractMetaTableFromCall(tokens, openParenIdx, closeParenIdx);
            extractedApis.push({
              name: apiName,
              signature: meta.signature ?? `${apiName}(...)`,
              params: meta.params,
              detail: meta.detail ?? 'MOD 自定义 Lua API',
              doc: meta.doc,
              snippet: meta.snippet,
              async: meta.async,
              scriptKey,
              line: nameTok.line,
            });
          }
        }
      }
    }
  }

  return { diagnostics, extractedApis, extractedHooks };
}

/**
 * Synchronously extracts all custom Lua API declarations across a MOD's scripts
 * so Monaco IntelliSense updates immediately on edits without waiting for WASM.
 */
export function extractModCustomApisStatic(
  luaScripts: Record<string, string> | undefined,
  coreScripts?: readonly string[]
): CustomLuaApiMeta[] {
  if (!luaScripts) return [];
  const byName = new Map<string, CustomLuaApiMeta>();
  for (const [key, src] of Object.entries(luaScripts)) {
    const res = analyzeLuaScriptStatic(key, src, luaScripts, coreScripts);
    for (const api of res.extractedApis) {
      byName.set(api.name, api);
    }
  }
  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Synchronously runs static checks across all Lua scripts in a MOD (safe inside `validateMod()`).
 */
export function validateModLuaStatic(mod: ModPackage): {
  diagnostics: ModExtensionDiagnostic[];
  extractedApis: CustomLuaApiMeta[];
} {
  const luaScripts = mod.luaScripts ?? {};
  const diagnostics: ModExtensionDiagnostic[] = [];
  const apiOwners = new Map<string, { scriptKey: string; line: number }>();
  const extractedApis: CustomLuaApiMeta[] = [];

  for (const coreKey of mod.coreScripts ?? []) {
    if (!Object.prototype.hasOwnProperty.call(luaScripts, coreKey)) {
      diagnostics.push({
        scriptKey: coreKey,
        line: 1,
        column: 1,
        severity: 'error',
        code: 'JYX3_MISSING_CORE_SCRIPT',
        message: `mod.coreScripts 引用的核心启动脚本 "${coreKey}" 在 luaScripts 中不存在`,
        source: 'jyx3-hook',
      });
    }
  }

  for (const [key, src] of Object.entries(luaScripts)) {
    const res = analyzeLuaScriptStatic(key, src, luaScripts, mod.coreScripts);
    diagnostics.push(...res.diagnostics);
    for (const api of res.extractedApis) {
      const prev = apiOwners.get(api.name);
      if (prev && prev.scriptKey !== key) {
        diagnostics.push({
          scriptKey: key,
          line: api.line ?? 1,
          column: 1,
          severity: 'warning',
          code: 'JYX3_DUPLICATE_API',
          message: `自定义 Lua API "${api.name}" 与 scripts/${prev.scriptKey}.lua (第 ${prev.line} 行) 重名，后加载者将覆盖前者`,
          source: 'jyx3-api',
        });
      } else {
        apiOwners.set(api.name, { scriptKey: key, line: api.line ?? 1 });
      }
      extractedApis.push(api);
    }
  }

  return { diagnostics, extractedApis };
}

/**
 * Uses real Lua 5.4 (`wasmoon`) `load()` to compile-check scripts for genuine syntax errors.
 */
export async function checkLuaSyntaxBatch(
  scripts: Record<string, string>,
  onlyKeys?: readonly string[]
): Promise<ModExtensionDiagnostic[]> {
  const keys = onlyKeys
    ? onlyKeys.filter((k) => Object.prototype.hasOwnProperty.call(scripts, k))
    : Object.keys(scripts);
  if (keys.length === 0) return [];

  const factory = getSharedLuaFactory();
  const lua = await factory.createEngine({ openStandardLibs: true, enableProxy: false });
  const diagnostics: ModExtensionDiagnostic[] = [];
  try {
    await lua.doString(`
      function __jyx3_check_syntax(src, chunkName)
        local fn, err = load(src, chunkName, "t")
        if fn then return nil end
        return tostring(err)
      end
    `);
    const checkFn = lua.global.get('__jyx3_check_syntax') as (
      src: string,
      chunkName: string
    ) => string | null;

    for (const key of keys) {
      const src = (scripts[key] ?? '').replace(/^\uFEFF/, '');
      const err = checkFn(src, `@${key}.lua`);
      if (err) {
        const parsed = parseLuaErrorLocation(err, key);
        diagnostics.push({
          scriptKey: key,
          line: parsed.line,
          column: 1,
          severity: 'error',
          code: 'LUA_SYNTAX_ERROR',
          message: parsed.message,
          source: 'lua-syntax',
        });
      }
    }
  } finally {
    lua.global.close();
  }
  return diagnostics;
}

export interface LuaWorkspaceValidationReport {
  valid: boolean;
  diagnostics: ModExtensionDiagnostic[];
  diagnosticsByScript: Record<string, ModExtensionDiagnostic[]>;
  hooks: RegisteredHookSummary[];
  customApis: CustomLuaApiMeta[];
  consoleCommands: CustomConsoleCommandMeta[];
  bootScriptKeys: string[];
  logs: ModExtensionLogEntry[];
  durationMs: number;
}

/**
 * Complete Lua 5.4 + Core Extension validation pipeline:
 * 1. Static checks (hook names, custom API declarations, virtual `require()`, sandbox rules)
 * 2. Real Lua 5.4 bytecode compilation check via `wasmoon`
 * 3. Optional disposable sandbox dry-run boot of all core extension scripts (`core/*.lua` + `mod.coreScripts`)
 */
export async function validateModLuaWorkspace(
  mod: ModPackage,
  opts?: { dryRunCore?: boolean; onlyScriptKeys?: string[] }
): Promise<LuaWorkspaceValidationReport> {
  const t0 = Date.now();
  const luaScripts = mod.luaScripts ?? {};
  const bootScriptKeys = resolveBootCoreScriptKeys(luaScripts, mod.coreScripts);
  const targetKeys = opts?.onlyScriptKeys
    ? Array.from(new Set([...opts.onlyScriptKeys, ...bootScriptKeys]))
    : Object.keys(luaScripts);

  const diagnostics: ModExtensionDiagnostic[] = [];

  // 1. Static semantic analysis
  const staticRes = validateModLuaStatic(mod);
  const targetKeySet = new Set(targetKeys);
  for (const d of staticRes.diagnostics) {
    if (!opts?.onlyScriptKeys || targetKeySet.has(d.scriptKey)) {
      diagnostics.push(d);
    }
  }

  // 2. Real Lua 5.4 syntax compilation
  const syntaxDiags = await checkLuaSyntaxBatch(luaScripts, targetKeys);
  const syntaxErrorScripts = new Set(syntaxDiags.map((d) => d.scriptKey));
  diagnostics.push(...syntaxDiags);

  let hooks: RegisteredHookSummary[] = [];
  let runtimeApis: CustomLuaApiMeta[] = [];
  let consoleCommands: CustomConsoleCommandMeta[] = [];
  let logs: ModExtensionLogEntry[] = [];

  // 3. Sandboxed dry-run boot of core scripts (if enabled & any boot script exists)
  const shouldDryRun = opts?.dryRunCore !== false && bootScriptKeys.length > 0;
  if (shouldDryRun) {
    const bootableKeys = bootScriptKeys.filter((k) => !syntaxErrorScripts.has(k));
    if (bootableKeys.length > 0) {
      const rt = await ModExtensionRuntime.create(mod, undefined, {
        bootScriptKeys: bootableKeys,
        functionTimeoutMs: 1500,
      });
      try {
        hooks = rt.getRegisteredHooks();
        runtimeApis = rt.getRegisteredApis();
        consoleCommands = rt.getRegisteredConsoleCommands();
        logs = rt.getLogs();
        for (const err of rt.getLoadErrors()) {
          // Deduplicate unknown hook warnings already reported statically
          if (
            err.code === 'JYX3_UNKNOWN_HOOK' &&
            diagnostics.some(
              (d) =>
                d.scriptKey === err.scriptKey &&
                d.code === 'JYX3_UNKNOWN_HOOK'
            )
          ) {
            continue;
          }
          diagnostics.push(err);
        }
      } finally {
        rt.dispose();
      }
    }
  }

  // Merge static & runtime custom API metadata (runtime wins for evaluated dynamic metadata)
  const mergedApiMap = new Map<string, CustomLuaApiMeta>();
  for (const api of staticRes.extractedApis) mergedApiMap.set(api.name, api);
  for (const api of runtimeApis) {
    const prev = mergedApiMap.get(api.name);
    mergedApiMap.set(api.name, {
      ...prev,
      ...api,
      line: prev?.line,
    });
  }

  // Group diagnostics by scriptKey and sort by severity then line
  const sevRank = (s: ModExtensionDiagnostic['severity']) =>
    s === 'error' ? 0 : s === 'warning' ? 1 : 2;
  diagnostics.sort(
    (a, b) =>
      sevRank(a.severity) - sevRank(b.severity) ||
      a.scriptKey.localeCompare(b.scriptKey) ||
      a.line - b.line ||
      a.column - b.column
  );

  const diagnosticsByScript: Record<string, ModExtensionDiagnostic[]> = {};
  for (const d of diagnostics) {
    if (!diagnosticsByScript[d.scriptKey]) diagnosticsByScript[d.scriptKey] = [];
    diagnosticsByScript[d.scriptKey].push(d);
  }

  return {
    valid: !diagnostics.some((d) => d.severity === 'error'),
    diagnostics,
    diagnosticsByScript,
    hooks,
    customApis: Array.from(mergedApiMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    consoleCommands,
    bootScriptKeys,
    logs,
    durationMs: Date.now() - t0,
  };
}
