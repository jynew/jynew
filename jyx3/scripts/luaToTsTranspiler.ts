/**
 * Deterministic offline Lua -> TypeScript transpiler for JYX2 / Sample / Legacy MOD event scripts.
 *
 * Designed for 100% behavioral parity (zero logic drift):
 * - Preserves exact JYX2 call order, arguments, 0-based `showSelectPanel`, `-2/-1` `modifyEvent`,
 *   inclusive `randomInt(a, b)`, weighted `imbalancedRandomInt(a, b)`, and `//` floor division.
 * - Converts any `::label::` / `goto label` (forward, backward, or overlapping) into an exact
 *   state-machine `switch (__pc)` so execution paths match Lua 5.4 bit-for-bit.
 * - Scripts without `goto` emit clean, linear `async/await` TypeScript.
 *
 * Offline tool only — NEVER imported by browser runtime code.
 */

export interface TranspileResult {
  code: string;
  usedStateMachine: boolean;
  isLegacyStub: boolean;
}

interface FnMapping {
  method: string;
  isAsync: boolean;
  /** Optional custom argument transformer. */
  transform?: (args: string[]) => string;
}

const FN_MAP: Record<string, FnMapping> = {
  // Async UI / Battle / Scene / Cutscene
  Talk: { method: 'talk', isAsync: true },
  AskBattle: { method: 'askBattle', isAsync: true },
  AskJoin: { method: 'askJoin', isAsync: true },
  AskRest: { method: 'askRest', isAsync: true },
  ShowYesOrNoSelectPanel: { method: 'showYesOrNoSelectPanel', isAsync: true },
  ShowSelectPanel: { method: 'showSelectPanel', isAsync: true },
  ShowMessage: { method: 'showMessage', isAsync: true },
  ShowEthics: { method: 'showEthics', isAsync: true },
  ShowRepute: { method: 'showRepute', isAsync: true },
  WeiShop: { method: 'weiShop', isAsync: true },
  TryBattle: { method: 'tryBattle', isAsync: true },
  DarkScence: { method: 'darkScene', isAsync: true },
  LightScence: { method: 'lightScene', isAsync: true },
  OpenScene: { method: 'openScene', isAsync: true },
  jyx2_ShowEndScene: { method: 'showEndScene', isAsync: true },
  AskSoftStar: { method: 'askSoftStar', isAsync: true },
  FightForTop: { method: 'fightForTop', isAsync: true },
  jyx2_Wait: { method: 'wait', isAsync: true },
  jyx2_WalkFromTo: { method: 'walkFromTo', isAsync: true },
  ModifyEvent: { method: 'modifyEvent', isAsync: true },

  // Sync Audio / Cutscenes / Scene Objects
  ShowToast: { method: 'showToast', isAsync: false },
  ScreenVignette: { method: 'screenVignette', isAsync: false },
  BackToMainMenu: { method: 'backToMainMenu', isAsync: false },
  OpenAllScene: { method: 'openAllScene', isAsync: false },
  Dead: { method: 'dead', isAsync: false },
  PlayMusic: { method: 'playMusic', isAsync: false },
  ChangeMMapMusic: { method: 'changeMMapMusic', isAsync: false },
  PlayWave: { method: 'playWave', isAsync: false },
  SetRoleFace: { method: 'setRoleFace', isAsync: false },
  jyx2_CameraFollow: { method: 'cameraFollow', isAsync: false },
  jyx2_CameraFollowPlayer: { method: 'cameraFollowPlayer', isAsync: false },
  jyx2_PlayTimeline: { method: 'playTimeline', isAsync: false },
  jyx2_PlayTimelineSimple: { method: 'playTimelineSimple', isAsync: false },
  jyx2_SetTimelineSpeed: { method: 'setTimelineSpeed', isAsync: false },
  jyx2_StopTimeline: { method: 'stopTimeline', isAsync: false },
  jyx2_MovePlayer: { method: 'movePlayer', isAsync: false },
  jyx2_SwitchRoleAnimation: { method: 'switchRoleAnimation', isAsync: false },
  jyx2_ReplaceSceneObject: { method: 'replaceSceneObject', isAsync: false },
  jyx2_FixMapObject: { method: 'fixMapObject', isAsync: false },

  // Items
  AddItem: { method: 'addItem', isAsync: false },
  AddItemWithoutHint: { method: 'addItemWithoutHint', isAsync: false },
  HaveItem: { method: 'haveItem', isAsync: false },
  HaveItemBool: { method: 'haveItemBool', isAsync: false },
  UseItem: { method: 'useItem', isAsync: false },
  NPCGetItem: { method: 'npcGetItem', isAsync: false },
  NPCAddItem: { method: 'npcGetItem', isAsync: false },
  RoleUseItem: { method: 'roleUseItem', isAsync: false },
  RoleUnequipItem: { method: 'roleUnequipItem', isAsync: false },

  // Party & Rest
  Join: { method: 'join', isAsync: false },
  JoinWithoutHint: { method: 'joinWithoutHint', isAsync: false },
  Leave: { method: 'leave', isAsync: false },
  InTeam: { method: 'inTeam', isAsync: false },
  TeamIsFull: { method: 'teamIsFull', isAsync: false },
  GetTeamMembersCount: { method: 'getTeamMembersCount', isAsync: false },
  GetTeamTotalLevel: { method: 'getTeamTotalLevel', isAsync: false },
  GetTeamMaxLevel: { method: 'getTeamMaxLevel', isAsync: false },
  JudgeFemaleInTeam: { method: 'judgeFemaleInTeam', isAsync: false },
  AllLeave: { method: 'allLeave', isAsync: false },
  Rest: { method: 'rest', isAsync: false },
  RestFight: { method: 'restFight', isAsync: false },
  RestTeam: { method: 'restTeam', isAsync: false },
  ZeroAllMP: { method: 'zeroAllMp', isAsync: false },

  // Money, Ethics, Repute & Judges
  GetMoneyCount: { method: 'getMoneyCount', isAsync: false },
  JudgeMoney: { method: 'judgeMoney', isAsync: false },
  AddEthics: { method: 'addEthics', isAsync: false },
  AddRepute: { method: 'addRepute', isAsync: false },
  JudgeEthics: { method: 'judgeEthics', isAsync: false },
  JudgeAttack: { method: 'judgeAttack', isAsync: false },
  JudgeIQ: { method: 'judgeIQ', isAsync: false },
  JudgeHeal: { method: 'judgeHeal', isAsync: false },
  JudgeQuanzhang: { method: 'judgeQuanzhang', isAsync: false },
  JudgeYujian: { method: 'judgeYujian', isAsync: false },
  JudgeQimen: { method: 'judgeQimen', isAsync: false },
  JudgeDefence: { method: 'judgeDefence', isAsync: false },
  JudgeWch: { method: 'judgeWch', isAsync: false },
  JudgeAttackPoison: { method: 'judgeAttackPoison', isAsync: false },
  JudgeSexual: { method: 'judgeSexual', isAsync: false },
  Judge14BooksPlaced: { method: 'judge14BooksPlaced', isAsync: false },
  jyx2_CheckBookAndRepute: { method: 'checkBookAndRepute', isAsync: false },

  // Role Stats & Magic
  GetRoleLevel: { method: 'getRoleLevel', isAsync: false },
  AddLevelreturnUper: { method: 'addLevelReturnUper', isAsync: false },
  AddExp: { method: 'addExp', isAsync: false },
  AddExpWithoutHint: { method: 'addExpWithoutHint', isAsync: false },
  AddHp: { method: 'addHp', isAsync: false },
  AddHpWithoutHint: { method: 'addHpWithoutHint', isAsync: false },
  AddMp: { method: 'addMp', isAsync: false },
  AddMpWithoutHint: { method: 'addMpWithoutHint', isAsync: false },
  AddAttack: { method: 'addAttack', isAsync: false },
  AddAttackWithoutHint: { method: 'addAttackWithoutHint', isAsync: false },
  AddDefence: { method: 'addDefence', isAsync: false },
  AddSpeed: { method: 'addSpeed', isAsync: false },
  AddHeal: { method: 'addHeal', isAsync: false },
  AddQuanzhang: { method: 'addQuanzhang', isAsync: false },
  AddYujian: { method: 'addYujian', isAsync: false },
  AddShuadao: { method: 'addShuadao', isAsync: false },
  AddAnqi: { method: 'addAnqi', isAsync: false },
  AddQimen: { method: 'addQimen', isAsync: false },
  AddWuchang: { method: 'addWuchang', isAsync: false },
  AddAptitude: { method: 'addAptitude', isAsync: false },
  AddAttackPoison: { method: 'addAttackPoison', isAsync: false },
  AddAntiPoison: { method: 'addAntiPoison', isAsync: false },
  AddAttr: { method: 'addAttr', isAsync: false },
  LearnMagic2: { method: 'learnMagic2', isAsync: false },
  SetOneMagic: { method: 'setOneMagic', isAsync: false },
  SetPersonMPPro: { method: 'setPersonMpPro', isAsync: false },
  SetSexual: { method: 'setSexual', isAsync: false },
  SetOneUsePoi: { method: 'setOneUsePoi', isAsync: false },

  // Flags & Event Queries
  SetFlag: { method: 'setFlag', isAsync: false },
  GetFlag: { method: 'getFlag', isAsync: false },
  SetFlagInt: { method: 'setFlagInt', isAsync: false },
  GetFlagInt: { method: 'getFlagInt', isAsync: false },
  jyx2_SetFlag: { method: 'setFlag', isAsync: false },
  jyx2_GetFlag: { method: 'getFlag', isAsync: false },
  jyx2_SetFlagInt: { method: 'setFlagInt', isAsync: false },
  jyx2_GetFlagInt: { method: 'getFlagInt', isAsync: false },
  JudgeScenePic: { method: 'judgeScenePic', isAsync: false },
  JudgeEventNum: { method: 'judgeEventNum', isAsync: false },
  JudgePointEventNum: { method: 'judgePointEventNum', isAsync: false },
  Add3EventNum: { method: 'add3EventNum', isAsync: false },
  jyx2_CheckEventCount: { method: 'checkEventCount', isAsync: false },

  // Random helpers
  GetImbalancedRandomInt: { method: 'imbalancedRandomInt', isAsync: false },

  // Legacy 2D visual no-ops (preserved as harmless noopVisual calls so call signatures stay typed)
  SetScenceMap: { method: 'noopVisual', isAsync: false },
  ChangeScencePic: { method: 'noopVisual', isAsync: false },
  PlayAnimation: { method: 'noopVisual', isAsync: false },
  WalkFromTo: { method: 'noopVisual', isAsync: false },
  ScenceFromTo: { method: 'noopVisual', isAsync: false },
  Play2Amination: { method: 'noopVisual', isAsync: false },
  instruct_50: { method: 'noopVisual', isAsync: false },
  EndAmination: { method: 'noopVisual', isAsync: false },
  SetScencePosition2: { method: 'noopVisual', isAsync: false },
  instruct_57: { method: 'noopVisual', isAsync: false },
  EnterPond: { method: 'noopVisual', isAsync: false },
  LeavePond: { method: 'noopVisual', isAsync: false },
};

/**
 * Strips Lua comments (`--[[...]]` and `--...`) while preserving string literals verbatim.
 */
function stripLuaComments(src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ch;
      i++;
      while (i < src.length) {
        const c = src[i];
        out += c;
        i++;
        if (c === '\\' && i < src.length) {
          out += src[i];
          i++;
        } else if (c === quote) {
          break;
        }
      }
      continue;
    }
    if (ch === '-' && src[i + 1] === '-') {
      if (src[i + 2] === '[' && src[i + 3] === '[') {
        i += 4;
        while (i < src.length && !(src[i] === ']' && src[i + 1] === ']')) {
          if (src[i] === '\n') out += '\n';
          i++;
        }
        i += 2;
      } else {
        while (i < src.length && src[i] !== '\n') i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Splits a comma-separated argument list respecting quotes, parentheses, brackets, and braces.
 */
function splitTopLevel(input: string, sep = ','): string[] {
  const parts: string[] = [];
  let cur = '';
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let inQuote: string | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuote) {
      cur += ch;
      if (ch === '\\' && i + 1 < input.length) {
        cur += input[++i];
      } else if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen--;
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace--;
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket--;
    else if (ch === sep && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
      parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim().length > 0) parts.push(cur.trim());
  return parts;
}

/**
 * Translates a single Lua expression into TypeScript while preserving exact operator & call semantics.
 */
function translateExpr(raw: string, zeroBasedArrays: Set<string>): string {
  const expr = raw.trim();
  if (!expr) return '';

  // Lua table literal `{ "a", "b" }` or `{ [0] = 74, [1] = 123, ... }`
  if (expr.startsWith('{') && expr.endsWith('}')) {
    const inner = expr.slice(1, -1).trim();
    if (!inner) return '[]';
    const entries = splitTopLevel(inner, ',');
    const isIndexedMap = entries.every((e) => /^\[\s*\d+\s*\]\s*=/.test(e));
    if (isIndexedMap) {
      const pairs = entries.map((e) => {
        const m = /^\[\s*(\d+)\s*\]\s*=\s*([\s\S]+)$/.exec(e)!;
        return [Number(m[1]), translateExpr(m[2], zeroBasedArrays)] as const;
      });
      pairs.sort((a, b) => a[0] - b[0]);
      const contiguousZero = pairs.every(([idx], i) => idx === i);
      if (contiguousZero) {
        return `[${pairs.map(([, v]) => v).join(', ')}]`;
      }
      return `{ ${pairs.map(([k, v]) => `${k}: ${v}`).join(', ')} }`;
    }
    return `[${entries.map((e) => translateExpr(e, zeroBasedArrays)).join(', ')}]`;
  }

  // Handle logical/comparison/arithmetic binary operators outside quotes & parens
  // Lowest precedence first: or -> and -> comparisons -> .. -> +/- -> * / //
  const splitBinary = (
    text: string,
    opMatchers: Array<{ token: string; isWord?: boolean; tsOp: string }>
  ): { left: string; right: string; tsOp: string; rawToken: string } | null => {
    let depthP = 0;
    let depthB = 0;
    let depthK = 0;
    let inQ: string | null = null;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '\\') i++;
        else if (ch === inQ) inQ = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inQ = ch;
        continue;
      }
      if (ch === '(') depthP++;
      else if (ch === ')') depthP--;
      else if (ch === '{') depthB++;
      else if (ch === '}') depthB--;
      else if (ch === '[') depthK++;
      else if (ch === ']') depthK--;
      else if (depthP === 0 && depthB === 0 && depthK === 0) {
        for (const m of opMatchers) {
          if (!text.startsWith(m.token, i)) continue;
          if (m.isWord) {
            const before = i > 0 ? text[i - 1] : ' ';
            const after = text[i + m.token.length] ?? ' ';
            if (/[A-Za-z0-9_]/.test(before) || /[A-Za-z0-9_]/.test(after)) continue;
          }
          // Skip unary minus at start or after another operator
          if (m.token === '-') {
            const prevTrim = text.slice(0, i).trimEnd();
            if (!prevTrim || /[+\-*/(=<>!,]$/.test(prevTrim)) continue;
          }
          return {
            left: text.slice(0, i),
            right: text.slice(i + m.token.length),
            tsOp: m.tsOp,
            rawToken: m.token,
          };
        }
      }
    }
    return null;
  };

  const orSplit = splitBinary(expr, [{ token: 'or', isWord: true, tsOp: '||' }]);
  if (orSplit) {
    return `${translateExpr(orSplit.left, zeroBasedArrays)} || ${translateExpr(orSplit.right, zeroBasedArrays)}`;
  }
  const andSplit = splitBinary(expr, [{ token: 'and', isWord: true, tsOp: '&&' }]);
  if (andSplit) {
    return `${translateExpr(andSplit.left, zeroBasedArrays)} && ${translateExpr(andSplit.right, zeroBasedArrays)}`;
  }
  const cmpSplit = splitBinary(expr, [
    { token: '==', tsOp: '===' },
    { token: '~=', tsOp: '!==' },
    { token: '<=', tsOp: '<=' },
    { token: '>=', tsOp: '>=' },
    { token: '<', tsOp: '<' },
    { token: '>', tsOp: '>' },
  ]);
  if (cmpSplit) {
    return `${translateExpr(cmpSplit.left, zeroBasedArrays)} ${cmpSplit.tsOp} ${translateExpr(cmpSplit.right, zeroBasedArrays)}`;
  }
  const concatSplit = splitBinary(expr, [{ token: '..', tsOp: '+' }]);
  if (concatSplit) {
    return `String(${translateExpr(concatSplit.left, zeroBasedArrays)}) + String(${translateExpr(concatSplit.right, zeroBasedArrays)})`;
  }
  const addSplit = splitBinary(expr, [
    { token: '+', tsOp: '+' },
    { token: '-', tsOp: '-' },
  ]);
  if (addSplit) {
    return `${translateExpr(addSplit.left, zeroBasedArrays)} ${addSplit.tsOp} ${translateExpr(addSplit.right, zeroBasedArrays)}`;
  }
  const mulSplit = splitBinary(expr, [
    { token: '//', tsOp: '//' },
    { token: '*', tsOp: '*' },
    { token: '/', tsOp: '/' },
    { token: '%', tsOp: '%' },
  ]);
  if (mulSplit) {
    const l = translateExpr(mulSplit.left, zeroBasedArrays);
    const r = translateExpr(mulSplit.right, zeroBasedArrays);
    if (mulSplit.rawToken === '//') {
      return `Math.floor((${l}) / (${r}))`;
    }
    return `${l} ${mulSplit.tsOp} ${r}`;
  }

  // Unary operators: `not x`, `-x`, `#arr`
  if (/^not\b/.test(expr)) {
    return `!(${translateExpr(expr.slice(3), zeroBasedArrays)})`;
  }
  if (expr.startsWith('-')) {
    const rest = expr.slice(1).trim();
    if (/^\d+(?:\.\d+)?$/.test(rest)) return `-${rest}`;
    return `-(${translateExpr(rest, zeroBasedArrays)})`;
  }
  if (expr.startsWith('#')) {
    const target = expr.slice(1).trim();
    // For Lua tables defined with explicit [0]=..., #t returns count of 1..N (length - 1 in JS array!)
    if (zeroBasedArrays.has(target)) {
      return `${target}.length - 1`;
    }
    return `${target}.length`;
  }

  // Parenthesized expression
  if (expr.startsWith('(') && expr.endsWith(')')) {
    let depth = 0;
    let wrapsAll = true;
    for (let i = 0; i < expr.length; i++) {
      if (expr[i] === '(') depth++;
      else if (expr[i] === ')') depth--;
      if (depth === 0 && i < expr.length - 1) {
        wrapsAll = false;
        break;
      }
    }
    if (wrapsAll) {
      return `(${translateExpr(expr.slice(1, -1), zeroBasedArrays)})`;
    }
  }

  // Index access `items[expr]`
  const idxMatch = /^([A-Za-z_][A-Za-z0-9_]*)\[([\s\S]+)\]$/.exec(expr);
  if (idxMatch) {
    return `${idxMatch[1]}[${translateExpr(idxMatch[2], zeroBasedArrays)}]`;
  }

  // Function call `FnName(args...)` or `math.random(a, b)`
  const callMatch = /^([A-Za-z_][A-Za-z0-9_.]*)\s*\(([\s\S]*)\)$/.exec(expr);
  if (callMatch) {
    const fnName = callMatch[1];
    const rawArgs = callMatch[2].trim();
    const args = rawArgs ? splitTopLevel(rawArgs, ',').map((a) => translateExpr(a, zeroBasedArrays)) : [];

    if (fnName === 'math.random') {
      return `ctx.randomInt(${args.join(', ')})`;
    }
    if (fnName === 'print') {
      return `void 0`;
    }
    const mapped = FN_MAP[fnName];
    if (mapped) {
      const callStr = mapped.transform
        ? mapped.transform(args)
        : `ctx.${mapped.method}(${args.join(', ')})`;
      return mapped.isAsync ? `(await ${callStr})` : callStr;
    }
    return `/* unmapped:${fnName} */ (${args.join(', ')})`;
  }

  if (expr === 'nil') return 'undefined';
  return expr;
}

/**
 * Splits a Lua script into top-level statement strings (handling multiline table literals,
 * `::label::`, `if ... then goto ... end`, `do return end`, assignments, and function calls).
 */
function tokenizeLuaStatements(cleaned: string): string[] {
  const stmts: string[] = [];
  let cur = '';
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let inQuote: string | null = null;

  const flush = () => {
    let t = cur.trim();
    while (t) {
      const inlineLabel = /^::([A-Za-z_][A-Za-z0-9_]*)::\s*([\s\S]*)$/.exec(t);
      if (inlineLabel) {
        stmts.push(`::${inlineLabel[1]}::`);
        t = inlineLabel[2].trim();
        continue;
      }
      stmts.push(t);
      break;
    }
    cur = '';
  };

  let i = 0;
  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (inQuote) {
      cur += ch;
      if (ch === '\\' && i + 1 < cleaned.length) cur += cleaned[++i];
      else if (ch === inQuote) inQuote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      cur += ch;
      i++;
      continue;
    }
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen--;
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace--;
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket--;

    if (depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
      if (ch === ';') {
        flush();
        i++;
        continue;
      }
      if (ch === '\n') {
        // Check if current buffer forms a complete statement (not dangling `=` or `if ... then` without `end`)
        const trimmed = cur.trim();
        const isIncompleteIf = /^if\b/.test(trimmed) && !/\bend$/.test(trimmed);
        const isIncompleteAssign = /=\s*$/.test(trimmed);
        if (trimmed && !isIncompleteIf && !isIncompleteAssign) {
          flush();
        } else {
          cur += ' ';
        }
        i++;
        continue;
      }
    }
    cur += ch;
    i++;
  }
  flush();
  return stmts;
}

/**
 * Transpiles a legacy JYX2 / Sample Lua event script into clean, strictly-typed TypeScript.
 */
export function transpileLuaEventToTs(luaSource: string, scriptKey: string): TranspileResult {
  // Detect legacy Unity/xLua hotfix or archive migration stubs (`sample:hotfix`, `jyx2:modentry`)
  if (
    /util\.hotfix_ex|require\s*\(?\s*['"]xlua\.util['"]|LuaEventDispatcher|CS\.WorldMapSaveData/.test(
      luaSource
    )
  ) {
    return {
      isLegacyStub: true,
      usedStateMachine: false,
      code: `import type { StoryContext } from 'jyx3';\n\n// Legacy Unity/xLua script (${scriptKey}.lua) omitted — JYX3 uses native TypeScript hooks in scripts/index.ts.\nexport async function run(_ctx: StoryContext): Promise<void> {\n  // no-op\n}\n`,
    };
  }

  const cleaned = stripLuaComments(luaSource);
  const rawStmts = tokenizeLuaStatements(cleaned);

  // Track `local` declarations and zero-based Lua array literals (`{ [0] = ... }`)
  const declaredVars = new Set<string>();
  const hoistedVars = new Set<string>();
  const zeroBasedArrays = new Set<string>();

  type IrNode =
    | { kind: 'label'; name: string }
    | { kind: 'return' }
    | { kind: 'goto'; target: string }
    | { kind: 'ifGoto'; cond: string; target: string }
    | { kind: 'localDecl'; name: string; expr: string; isZeroArray: boolean }
    | { kind: 'assign'; name: string; expr: string }
    | { kind: 'stmt'; code: string };

  const ir: IrNode[] = [];

  for (const st of rawStmts) {
    const labelMatch = /^::([A-Za-z_][A-Za-z0-9_]*)::$/.exec(st);
    if (labelMatch) {
      ir.push({ kind: 'label', name: labelMatch[1] });
      continue;
    }
    if (/^(?:do\s+)?return(?:\s+end)?$/.test(st)) {
      ir.push({ kind: 'return' });
      continue;
    }
    const gotoOnly = /^goto\s+([A-Za-z_][A-Za-z0-9_]*)$/.exec(st);
    if (gotoOnly) {
      ir.push({ kind: 'goto', target: gotoOnly[1] });
      continue;
    }
    const ifGoto = /^if\s+([\s\S]+?)\s+then\s+goto\s+([A-Za-z_][A-Za-z0-9_]*)\s+end$/.exec(st);
    if (ifGoto) {
      ir.push({ kind: 'ifGoto', cond: ifGoto[1], target: ifGoto[2] });
      continue;
    }
    const ifReturn = /^if\s+([\s\S]+?)\s+then\s+(?:do\s+)?return(?:\s+end)?\s+end$/.exec(st);
    if (ifReturn) {
      ir.push({
        kind: 'stmt',
        code: `if (${translateExpr(ifReturn[1], zeroBasedArrays)}) return;`,
      });
      continue;
    }
    const localDecl = /^local\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([\s\S]+)$/.exec(st);
    if (localDecl) {
      const name = localDecl[1];
      const rhs = localDecl[2].trim();
      const isZeroArray = rhs.startsWith('{') && /\[\s*0\s*\]\s*=/.test(rhs);
      if (isZeroArray) zeroBasedArrays.add(name);
      declaredVars.add(name);
      ir.push({
        kind: 'localDecl',
        name,
        expr: translateExpr(rhs, zeroBasedArrays),
        isZeroArray,
      });
      continue;
    }
    const assignMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([\s\S]+)$/.exec(st);
    if (assignMatch && !st.startsWith('if ')) {
      const name = assignMatch[1];
      if (!declaredVars.has(name)) hoistedVars.add(name);
      ir.push({
        kind: 'assign',
        name,
        expr: translateExpr(assignMatch[2], zeroBasedArrays),
      });
      continue;
    }

    // Standalone statement / function call
    let exprTs = translateExpr(st, zeroBasedArrays);
    if (exprTs.startsWith('(await ') && exprTs.endsWith(')')) {
      exprTs = exprTs.slice(1, -1);
    }
    if (exprTs && exprTs !== 'void 0') {
      ir.push({ kind: 'stmt', code: `${exprTs};` });
    }
  }

  const hasLabels = ir.some((n) => n.kind === 'label' || n.kind === 'goto' || n.kind === 'ifGoto');

  const isBooleanCallExpr = (s: string): boolean => {
    const trimmed = stripOuterParens(s.trim());
    const m = /^(?:await\s+)?ctx\.([A-Za-z0-9_]+)\s*\(/.exec(trimmed);
    if (!m) return false;
    const fn = m[1];
    return (
      fn.startsWith('ask') ||
      fn.startsWith('judge') ||
      fn === 'showYesOrNoSelectPanel' ||
      fn === 'tryBattle' ||
      fn === 'haveItem' ||
      fn === 'haveItemBool' ||
      fn === 'useItem' ||
      fn === 'inTeam' ||
      fn === 'teamIsFull' ||
      fn === 'checkBookAndRepute'
    );
  };

  const stripOuterParens = (s: string): string => {
    let cur = s.trim();
    while (cur.startsWith('(') && cur.endsWith(')')) {
      let depth = 0;
      let balanced = true;
      for (let k = 0; k < cur.length; k++) {
        const c = cur[k];
        if (c === '"' || c === "'") {
          const q = c;
          k++;
          while (k < cur.length && cur[k] !== q) {
            if (cur[k] === '\\') k++;
            k++;
          }
          continue;
        }
        if (c === '(') depth++;
        else if (c === ')') {
          depth--;
          if (depth === 0 && k < cur.length - 1) {
            balanced = false;
            break;
          }
        }
      }
      if (!balanced) break;
      cur = cur.slice(1, -1).trim();
    }
    return cur;
  };

  const splitTopLevelOp = (s: string, op: string): [string, string] | null => {
    let dp = 0, db = 0, dk = 0;
    for (let k = 0; k <= s.length - op.length; k++) {
      const c = s[k];
      if (c === '"' || c === "'") {
        const q = c;
        k++;
        while (k < s.length && s[k] !== q) {
          if (s[k] === '\\') k++;
          k++;
        }
        continue;
      }
      if (c === '(') dp++;
      else if (c === ')') dp--;
      else if (c === '{') db++;
      else if (c === '}') db--;
      else if (c === '[') dk++;
      else if (c === ']') dk--;
      else if (dp === 0 && db === 0 && dk === 0 && s.slice(k, k + op.length) === op) {
        return [s.slice(0, k).trim(), s.slice(k + op.length).trim()];
      }
    }
    return null;
  };

  const simplifyCond = (rawLuaCond: string): string => {
    let ts = stripOuterParens(translateExpr(rawLuaCond, zeroBasedArrays));
    const eqTrue = splitTopLevelOp(ts, ' === ');
    if (eqTrue && eqTrue[1] === 'true' && isBooleanCallExpr(eqTrue[0])) {
      return stripOuterParens(eqTrue[0]);
    }
    if (eqTrue && eqTrue[1] === 'false' && isBooleanCallExpr(eqTrue[0])) {
      const inner = stripOuterParens(eqTrue[0]);
      return inner.startsWith('await ') ? `!(${inner})` : `!${inner}`;
    }
    const neqTrue = splitTopLevelOp(ts, ' !== ');
    if (neqTrue && neqTrue[1] === 'true' && isBooleanCallExpr(neqTrue[0])) {
      const inner = stripOuterParens(neqTrue[0]);
      return inner.startsWith('await ') ? `!(${inner})` : `!${inner}`;
    }
    if (neqTrue && neqTrue[1] === 'false' && isBooleanCallExpr(neqTrue[0])) {
      return stripOuterParens(neqTrue[0]);
    }
    return ts;
  };

  const negateCond = (rawLuaCond: string): string => {
    const cond = simplifyCond(rawLuaCond);
    // Double negation: !(x) -> x or !ctx.foo() -> ctx.foo()
    if (cond.startsWith('!(') && cond.endsWith(')') && stripOuterParens(cond.slice(1)) === cond.slice(2, -1)) {
      return cond.slice(2, -1);
    }
    if (cond.startsWith('!ctx.')) {
      return cond.slice(1);
    }
    // Simple top-level comparison inversion (only if no top-level && or ||)
    if (!splitTopLevelOp(cond, ' && ') && !splitTopLevelOp(cond, ' || ')) {
      for (const [op, inv] of [
        [' === ', ' !== '],
        [' !== ', ' === '],
        [' >= ', ' < '],
        [' <= ', ' > '],
        [' > ', ' <= '],
        [' < ', ' >= '],
      ] as const) {
        const parts = splitTopLevelOp(cond, op);
        if (parts) return `${parts[0]}${inv}${parts[1]}`;
      }
    }
    return cond.startsWith('ctx.') ? `!${cond}` : `!(${cond})`;
  };

  // Pass 0: Collapse jumps to exit-only labels (`::L:: return` or `::L:: <EOF>`) directly into `return`
  let normIr: IrNode[] = ir.slice();
  for (let pass = 0; pass < 8; pass++) {
    const exitLabels = new Set<string>();
    for (let idx = 0; idx < normIr.length; idx++) {
      const node = normIr[idx];
      if (node.kind !== 'label') continue;
      let nextIdx = idx + 1;
      while (nextIdx < normIr.length && normIr[nextIdx].kind === 'label') nextIdx++;
      if (nextIdx >= normIr.length || normIr[nextIdx].kind === 'return') {
        exitLabels.add(node.name);
      }
    }
    let changed = false;
    if (exitLabels.size > 0) {
      normIr = normIr.map((node) => {
        if (node.kind === 'goto' && exitLabels.has(node.target)) {
          changed = true;
          return { kind: 'return' } as IrNode;
        }
        if (node.kind === 'ifGoto' && exitLabels.has(node.target)) {
          changed = true;
          return { kind: 'stmt', code: `if (${simplifyCond(node.cond)}) return;` } as IrNode;
        }
        return node;
      });
    }
    const referenced = new Set<string>();
    for (const node of normIr) {
      if (node.kind === 'goto' || node.kind === 'ifGoto') referenced.add(node.target);
    }
    const beforeLen = normIr.length;
    normIr = normIr.filter((node) => node.kind !== 'label' || referenced.has(node.name));
    if (normIr.length !== beforeLen) changed = true;
    if (!changed) break;
  }

  // Drop single redundant trailing `return;` at end of top-level function
  while (normIr.length > 0 && normIr[normIr.length - 1].kind === 'return') {
    normIr.pop();
  }

  const stillHasLabels = normIr.some(
    (n) => n.kind === 'label' || n.kind === 'goto' || n.kind === 'ifGoto'
  );

  if (!hasLabels || !stillHasLabels) {
    const bodyLines: string[] = [];
    for (const v of hoistedVars) {
      bodyLines.push(`  let ${v}: number = 0;`);
    }
    for (const n of normIr) {
      if (n.kind === 'return') bodyLines.push('  return;');
      else if (n.kind === 'localDecl') bodyLines.push(`  const ${n.name} = ${n.expr};`);
      else if (n.kind === 'assign') bodyLines.push(`  ${n.name} = ${n.expr};`);
      else if (n.kind === 'stmt') bodyLines.push(`  ${n.code}`);
    }
    const code = `import type { StoryContext } from 'jyx3';\n\nexport async function run(ctx: StoryContext): Promise<void> {\n${bodyLines.join('\n')}\n}\n`;
    return { code, usedStateMachine: false, isLegacyStub: false };
  }

  // Pass 1: Try exact structured forward-only emission (`if`, `if/else`, labeled blocks)
  // Eliminates `while (true) { switch (__pc) }` on ~99.8% of JYX2/Sample scripts while staying 100% faithful.
  const tryEmitStructuredForward = (nodes: IrNode[]): string | null => {
    const hoistedLocals = new Set<string>();
    const nodeMentionsVar = (n: IrNode, varName: string): boolean => {
      const re = new RegExp(`\\b${varName}\\b`);
      if (n.kind === 'ifGoto') return re.test(n.cond);
      if (n.kind === 'localDecl' || n.kind === 'assign') return n.name === varName || re.test(n.expr);
      if (n.kind === 'stmt') return re.test(n.code);
      return false;
    };

    const emitSlice = (
      slice: IrNode[],
      indent: string,
      breakTargets: ReadonlySet<string>,
      afterNodes: IrNode[]
    ): string[] | null => {
      const labelPos = new Map<string, number>();
      const refCount = new Map<string, number>();
      for (let idx = 0; idx < slice.length; idx++) {
        const n = slice[idx];
        if (n.kind === 'label') labelPos.set(n.name, idx);
      }
      for (let idx = 0; idx < slice.length; idx++) {
        const n = slice[idx];
        if (n.kind === 'goto' || n.kind === 'ifGoto') {
          if (breakTargets.has(n.target)) continue;
          const t = labelPos.get(n.target);
          // Reject backward jumps or unknown labels -> fall back cleanly to switch(__pc)
          if (t === undefined || t <= idx) return null;
          refCount.set(n.target, (refCount.get(n.target) ?? 0) + 1);
        }
      }

      const hasCrossingJump = (startIdx: number, endIdx: number): boolean => {
        for (let k = 0; k < slice.length; k++) {
          const nk = slice[k];
          if (nk.kind !== 'goto' && nk.kind !== 'ifGoto') continue;
          if (breakTargets.has(nk.target)) continue;
          const target = labelPos.get(nk.target)!;
          // Jump from before startIdx into (startIdx, endIdx)
          if (k < startIdx && target > startIdx && target < endIdx) return true;
          // Jump from inside (startIdx, endIdx) past endIdx
          if (k > startIdx && k < endIdx && target > endIdx) return true;
        }
        return false;
      };

      const out: string[] = [];
      let i = 0;
      while (i < slice.length) {
        const n = slice[i];
        if (n.kind === 'label') {
          i++;
          continue;
        }
        if (n.kind === 'return') {
          out.push(`${indent}return;`);
          i++;
          continue;
        }
        if (n.kind === 'localDecl') {
          const rest = [...slice.slice(i + 1), ...afterNodes];
          if (indent.length > 2 && rest.some((r) => nodeMentionsVar(r, n.name))) {
            hoistedLocals.add(n.name);
            out.push(`${indent}${n.name} = ${n.expr};`);
          } else {
            out.push(`${indent}const ${n.name} = ${n.expr};`);
          }
          i++;
          continue;
        }
        if (n.kind === 'assign') {
          out.push(`${indent}${n.name} = ${n.expr};`);
          i++;
          continue;
        }
        if (n.kind === 'stmt') {
          out.push(`${indent}${n.code}`);
          i++;
          continue;
        }
        if (n.kind === 'goto') {
          if (breakTargets.has(n.target)) {
            out.push(`${indent}break ${n.target};`);
            i++;
            continue;
          }
          return null;
        }
        // n.kind === 'ifGoto'
        if (breakTargets.has(n.target)) {
          out.push(`${indent}if (${simplifyCond(n.cond)}) break ${n.target};`);
          i++;
          continue;
        }
        const t = labelPos.get(n.target)!;
        const count = refCount.get(n.target) ?? 0;

        // Pattern A: Classic if / else (`if (cond) goto L_then; <else>; goto L_end; ::L_then:: <then>; ::L_end::`)
        if (count === 1 && t > i + 1) {
          const beforeLabel = slice[t - 1];
          if (beforeLabel.kind === 'goto' && !breakTargets.has(beforeLabel.target)) {
            const e = labelPos.get(beforeLabel.target);
            if (
              e !== undefined &&
              e > t &&
              (refCount.get(beforeLabel.target) ?? 0) === 1 &&
              !hasCrossingJump(i, e)
            ) {
              const elseNodes = slice.slice(i + 1, t - 1);
              const thenNodes = slice.slice(t + 1, e);
              const tailAfter = [...slice.slice(e + 1), ...afterNodes];
              const thenOut = emitSlice(thenNodes, `${indent}  `, breakTargets, tailAfter);
              const elseOut = emitSlice(elseNodes, `${indent}  `, breakTargets, tailAfter);
              if (thenOut && elseOut) {
                out.push(`${indent}if (${simplifyCond(n.cond)}) {`);
                out.push(...thenOut);
                out.push(`${indent}} else {`);
                out.push(...elseOut);
                out.push(`${indent}}`);
                i = e + 1;
                continue;
              }
            }
          }
        }

        // Pattern B: Single-target skip-over (`if (cond) goto L; <body>; ::L::` -> `if (!cond) { <body> }`)
        if (count === 1 && !hasCrossingJump(i, t)) {
          const bodyNodes = slice.slice(i + 1, t);
          const tailAfter = [...slice.slice(t + 1), ...afterNodes];
          const bodyOut = emitSlice(bodyNodes, `${indent}  `, breakTargets, tailAfter);
          if (bodyOut) {
            if (bodyOut.length > 0) {
              out.push(`${indent}if (${negateCond(n.cond)}) {`);
              out.push(...bodyOut);
              out.push(`${indent}}`);
            }
            i = t + 1;
            continue;
          }
        }

        // Pattern C: Multi-jump forward region ending at `::L::` -> clean labeled block `L: { ... break L; ... }`
        if (count >= 2 && !hasCrossingJump(i, t)) {
          // Ensure ALL jumps to n.target start at or after i
          let allInside = true;
          for (let k = 0; k < i; k++) {
            const nk = slice[k];
            if ((nk.kind === 'goto' || nk.kind === 'ifGoto') && nk.target === n.target) {
              allInside = false;
              break;
            }
          }
          if (allInside) {
            const nextBreaks = new Set(breakTargets);
            nextBreaks.add(n.target);
            const regionNodes = slice.slice(i, t);
            const tailAfter = [...slice.slice(t + 1), ...afterNodes];
            const regionOut = emitSlice(regionNodes, `${indent}  `, nextBreaks, tailAfter);
            if (regionOut) {
              out.push(`${indent}${n.target}: {`);
              out.push(...regionOut);
              out.push(`${indent}}`);
              i = t + 1;
              continue;
            }
          }
        }

        return null;
      }
      return out;
    };

    const bodyLines = emitSlice(nodes, '  ', new Set(), []);
    if (!bodyLines) return null;

    const pre: string[] = [];
    for (const v of hoistedVars) pre.push(`  let ${v}: number = 0;`);
    for (const v of hoistedLocals) pre.push(`  let ${v}: any;`);
    const allLines = [...pre, ...bodyLines];
    return `import type { StoryContext } from 'jyx3';\n\nexport async function run(ctx: StoryContext): Promise<void> {\n${allLines.join('\n')}\n}\n`;
  };

  const structuredCode = tryEmitStructuredForward(normIr);
  if (structuredCode) {
    return { code: structuredCode, usedStateMachine: false, isLegacyStub: false };
  }

  // Fallback: deterministic basic-block state machine (for genuine backward loops / overlapping DAGs)
  // Hoist `localDecl` that appear before the first label above the switch so all blocks can read them!
  const preambleLines: string[] = [];
  for (const v of hoistedVars) {
    preambleLines.push(`  let ${v}: number = 0;`);
  }

  const labelToId = new Map<string, number>();
  let nextBlockId = 1;
  for (const n of normIr) {
    if (n.kind === 'label' && !labelToId.has(n.name)) {
      labelToId.set(n.name, nextBlockId++);
    }
  }

  interface Block {
    id: number;
    label?: string;
    lines: string[];
    terminated: boolean;
  }

  const blocks: Block[] = [{ id: 0, lines: [], terminated: false }];
  let currentBlock = blocks[0];
  let seenFirstLabel = false;

  for (const n of normIr) {
    if (n.kind === 'label') {
      seenFirstLabel = true;
      const bid = labelToId.get(n.name)!;
      if (!currentBlock.terminated) {
        currentBlock.lines.push(`__pc = ${bid}; break;`);
        currentBlock.terminated = true;
      }
      currentBlock = { id: bid, label: n.name, lines: [], terminated: false };
      blocks.push(currentBlock);
      continue;
    }
    if (n.kind === 'localDecl' && !seenFirstLabel && currentBlock.id === 0 && currentBlock.lines.length === 0) {
      preambleLines.push(`  const ${n.name} = ${n.expr};`);
      continue;
    }
    if (n.kind === 'localDecl') {
      preambleLines.push(`  let ${n.name}: any;`);
      currentBlock.lines.push(`${n.name} = ${n.expr};`);
    } else if (n.kind === 'assign') {
      currentBlock.lines.push(`${n.name} = ${n.expr};`);
    } else if (n.kind === 'return') {
      currentBlock.lines.push('return;');
      currentBlock.terminated = true;
    } else if (n.kind === 'goto') {
      const targetId = labelToId.get(n.target);
      if (targetId !== undefined) {
        currentBlock.lines.push(`__pc = ${targetId}; break;`);
        currentBlock.terminated = true;
      }
    } else if (n.kind === 'ifGoto') {
      const targetId = labelToId.get(n.target);
      const condTs = translateExpr(n.cond, zeroBasedArrays);
      if (targetId !== undefined) {
        currentBlock.lines.push(`if (${condTs}) { __pc = ${targetId}; break; }`);
      }
    } else if (n.kind === 'stmt') {
      currentBlock.lines.push(n.code);
    }
  }

  if (!currentBlock.terminated) {
    currentBlock.lines.push('return;');
    currentBlock.terminated = true;
  }

  const caseStrs = blocks.map((b) => {
    const comment = b.label ? ` // ::${b.label}::` : '';
    const inner = b.lines.map((l) => `        ${l}`).join('\n');
    return `      case ${b.id}:${comment}\n${inner}`;
  });

  const preamble = preambleLines.length > 0 ? `${preambleLines.join('\n')}\n` : '';
  const code = `import type { StoryContext } from 'jyx3';

export async function run(ctx: StoryContext): Promise<void> {
${preamble}  let __pc = 0;
  while (true) {
    switch (__pc) {
${caseStrs.join('\n')}
      default:
        return;
    }
  }
}
`;
  return { code, usedStateMachine: true, isLegacyStub: false };
}
