/**
 * Pure Lua 5.4 lexical tokenizer & syntax highlighting classifier for the JYX3 Script Editor.
 * Zero DOM/React dependencies — safe for `src/core/` and Vitest unit tests.
 */

export type LuaTokenKind =
  | 'comment'
  | 'string'
  | 'keyword'
  | 'api'
  | 'builtin'
  | 'function'
  | 'label'
  | 'number'
  | 'operator'
  | 'identifier'
  | 'whitespace'
  | 'plain';

export interface LuaToken {
  kind: LuaTokenKind;
  text: string;
}

export const LUA_KEYWORDS = new Set<string>([
  'and',
  'break',
  'do',
  'else',
  'elseif',
  'end',
  'false',
  'for',
  'function',
  'goto',
  'if',
  'in',
  'local',
  'nil',
  'not',
  'or',
  'repeat',
  'return',
  'then',
  'true',
  'until',
  'while',
]);

export const LUA_BUILTINS = new Set<string>([
  'assert',
  'collectgarbage',
  'coroutine',
  'debug',
  'dofile',
  'error',
  'getmetatable',
  'io',
  'ipairs',
  'load',
  'loadfile',
  'math',
  'next',
  'os',
  'package',
  'pairs',
  'pcall',
  'print',
  'rawequal',
  'rawget',
  'rawlen',
  'rawset',
  'require',
  'select',
  'setmetatable',
  'string',
  'table',
  'tonumber',
  'tostring',
  'type',
  'utf8',
  'warn',
  'xpcall',
  '_G',
  '_VERSION',
  'self',
]);

/**
 * Built-in JYX2 / JYX3 global Lua API functions and namespaces exposed by `luaEventRunner.ts`.
 */
export const JYX_LUA_API_GLOBALS = new Set<string>([
  // Dialogue & UI
  'Talk',
  'AskBattle',
  'AskJoin',
  'AskRest',
  'ShowYesOrNoSelectPanel',
  'ShowSelectPanel',
  'ShowMessageSelectPanel',
  'ShowMessage',
  'ShowToast',
  'ShowEthics',
  'ShowRepute',
  'WeiShop',
  // Battle
  'TryBattle',
  'TryBattleWithConfig',
  'FightForTop',
  // Scene, Camera, Audio & Transitions
  'DarkScence',
  'DarkScene',
  'LightScence',
  'LightScene',
  'ScreenVignette',
  'OpenScene',
  'OpenAllScene',
  'BackToMainMenu',
  'PlayMusic',
  'ChangeMMapMusic',
  'PlayWave',
  'SetRoleFace',
  'SetScenceMap',
  'ChangeScencePic',
  'PlayAnimation',
  'WalkFromTo',
  'ScenceFromTo',
  'Play2Amination',
  'EndAmination',
  'SetScencePosition2',
  'EnterPond',
  'LeavePond',
  'instruct_50',
  'instruct_57',
  // Inventory
  'AddItem',
  'AddItemWithoutHint',
  'HaveItem',
  'UseItem',
  'NPCGetItem',
  'NPCAddItem',
  'RoleUseItem',
  'RoleUnequipItem',
  // Party & Rest
  'Join',
  'JoinWithoutHint',
  'Leave',
  'LeaveWithoutHint',
  'InTeam',
  'TeamIsFull',
  'GetTeamMembersCount',
  'GetTeamTotalLevel',
  'GetTeamMaxLevel',
  'JudgeFemaleInTeam',
  'AllLeave',
  'Rest',
  'RestTeam',
  'RestFight',
  'ZeroAllMP',
  // Stats, Economy & Attributes
  'GetMoneyCount',
  'JudgeMoney',
  'AddEthics',
  'AddRepute',
  'JudgeEthics',
  'JudgeAttack',
  'JudgeIQ',
  'JudgeHeal',
  'JudgeQuanzhang',
  'JudgeYujian',
  'JudgeQimen',
  'JudgeDefence',
  'JudgeWCH',
  'JudgeAttackPoison',
  'JudgeSexual',
  'GetRoleLevel',
  'AddExp',
  'AddExpWithoutHint',
  'AddLevelreturnUper',
  'AddHp',
  'AddHpWithoutHint',
  'AddMp',
  'AddMpWithoutHint',
  'AddAttack',
  'AddDefence',
  'AddSpeed',
  'AddHeal',
  'AddQuanzhang',
  'AddYujian',
  'AddShuadao',
  'AddAnqi',
  'AddQimen',
  'AddWuchang',
  'AddAptitude',
  'AddAttackPoison',
  'AddAntiPoison',
  'AddAttr',
  'LearnMagic2',
  'SetOneMagic',
  'SetPersonMPPro',
  'SetSexual',
  'SetOneUsePoi',
  // Flags & Events
  'SetFlag',
  'GetFlag',
  'SetFlagInt',
  'GetFlagInt',
  'ModifyEvent',
  'JudgeScenePic',
  'JudgeEventNum',
  'JudgePointEventNum',
  'Add3EventNum',
  'Judge14BooksPlaced',
  'AskSoftStar',
  'Dead',
  'GetCurrentGameMapid',
  'GetCurrentEventID',
  'GetImbalancedRandomInt',
  // Namespaces
  'jyx3',
  'scene_api',
  'Jyx2',
  'CS',
]);

function isAsciiDigit(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return c >= 48 && c <= 57;
}

function isHexDigit(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
}

function isIdentStart(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isAsciiDigit(ch);
}

/**
 * Checks if `code` starting at `pos` begins a Lua long bracket `[=*[` and returns
 * the number of `=` signs (or -1 if not a long bracket opener).
 */
function matchLongBracketOpen(code: string, pos: number): number {
  if (code[pos] !== '[') return -1;
  let i = pos + 1;
  while (i < code.length && code[i] === '=') {
    i++;
  }
  if (i < code.length && code[i] === '[') {
    return i - pos - 1;
  }
  return -1;
}

/**
 * Scans from the start of a long bracket (`pos` at opening `[`) through the matching
 * closing `]=*]` (or end-of-input if unclosed). Returns the end index (exclusive).
 */
function scanLongBracket(code: string, pos: number, eqCount: number): number {
  let i = pos + eqCount + 2; // skip `[` + `=`*eqCount + `[`
  const closeSeq = `]${'='.repeat(eqCount)}]`;
  const closeIdx = code.indexOf(closeSeq, i);
  if (closeIdx === -1) {
    return code.length;
  }
  return closeIdx + closeSeq.length;
}

/**
 * Scans a quoted string starting at `pos` (`"` or `'`). Stops at matching unescaped
 * quote or unescaped newline so incomplete lines don't swallow the rest of the file.
 */
function scanQuotedString(code: string, pos: number): number {
  const quote = code[pos];
  let i = pos + 1;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '\\') {
      // Escape sequence (including escaped newline `\\\r\n` or `\\\n`)
      i++;
      if (i < code.length) {
        if (code[i] === '\r' && code[i + 1] === '\n') {
          i += 2;
        } else {
          i++;
        }
      }
      continue;
    }
    if (ch === quote) {
      return i + 1;
    }
    if (ch === '\n' || ch === '\r') {
      return i;
    }
    i++;
  }
  return code.length;
}

/**
 * Scans a Lua numeric literal (decimal, float, scientific, or 0x hex).
 */
function scanNumber(code: string, pos: number): number {
  let i = pos;
  if (code[i] === '0' && (code[i + 1] === 'x' || code[i + 1] === 'X')) {
    i += 2;
    while (i < code.length && isHexDigit(code[i])) i++;
    if (code[i] === '.') {
      i++;
      while (i < code.length && isHexDigit(code[i])) i++;
    }
    if (code[i] === 'p' || code[i] === 'P') {
      i++;
      if (code[i] === '+' || code[i] === '-') i++;
      while (i < code.length && isAsciiDigit(code[i])) i++;
    }
    return i;
  }
  while (i < code.length && isAsciiDigit(code[i])) i++;
  if (code[i] === '.' && code[i + 1] !== '.') {
    i++;
    while (i < code.length && isAsciiDigit(code[i])) i++;
  }
  if (code[i] === 'e' || code[i] === 'E') {
    let j = i + 1;
    if (code[j] === '+' || code[j] === '-') j++;
    if (j < code.length && isAsciiDigit(code[j])) {
      i = j;
      while (i < code.length && isAsciiDigit(code[i])) i++;
    }
  }
  return i;
}

const MULTI_CHAR_OPERATORS = ['...', '..', '==', '~=', '<=', '>=', '//', '<<', '>>'];
const SINGLE_CHAR_OPERATORS = new Set<string>([
  '+',
  '-',
  '*',
  '/',
  '%',
  '^',
  '#',
  '&',
  '~',
  '|',
  '<',
  '>',
  '=',
  '(',
  ')',
  '{',
  '}',
  '[',
  ']',
  ';',
  ':',
  ',',
  '.',
]);

/**
 * Losslessly tokenizes Lua 5.4 source code into highlighted tokens.
 * Guarantee: `tokenizeLua(code).map((t) => t.text).join('') === code`.
 */
export function tokenizeLua(code: string): LuaToken[] {
  const tokens: LuaToken[] = [];
  const len = code.length;
  let i = 0;
  let prevNonWsText = '';

  const push = (kind: LuaTokenKind, text: string) => {
    if (!text) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.kind === kind && (kind === 'whitespace' || kind === 'plain')) {
      prev.text += text;
    } else {
      tokens.push({ kind, text });
    }
    if (kind !== 'whitespace' && kind !== 'comment') {
      prevNonWsText = text;
    }
  };

  while (i < len) {
    const ch = code[i];

    // 1. Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      const start = i;
      i++;
      while (
        i < len &&
        (code[i] === ' ' || code[i] === '\t' || code[i] === '\n' || code[i] === '\r')
      ) {
        i++;
      }
      push('whitespace', code.slice(start, i));
      continue;
    }

    // 2. Comments (`--` single line or `--[=[...]=]` long comment)
    if (ch === '-' && code[i + 1] === '-') {
      const start = i;
      const eqCount = matchLongBracketOpen(code, i + 2);
      if (eqCount >= 0) {
        i = scanLongBracket(code, i + 2, eqCount);
      } else {
        i += 2;
        while (i < len && code[i] !== '\n' && code[i] !== '\r') {
          i++;
        }
      }
      push('comment', code.slice(start, i));
      continue;
    }

    // 3. Quoted strings (`"..."` or `'...'`)
    if (ch === '"' || ch === "'") {
      const start = i;
      i = scanQuotedString(code, i);
      push('string', code.slice(start, i));
      continue;
    }

    // 4. Long bracket strings (`[[...]]` / `[=[...]=]`)
    if (ch === '[') {
      const eqCount = matchLongBracketOpen(code, i);
      if (eqCount >= 0) {
        const start = i;
        i = scanLongBracket(code, i, eqCount);
        push('string', code.slice(start, i));
        continue;
      }
    }

    // 5. Labels (`::name::`)
    if (ch === ':' && code[i + 1] === ':') {
      let j = i + 2;
      while (j < len && (code[j] === ' ' || code[j] === '\t')) j++;
      if (j < len && isIdentStart(code[j])) {
        while (j < len && isIdentPart(code[j])) j++;
        while (j < len && (code[j] === ' ' || code[j] === '\t')) j++;
        if (code[j] === ':' && code[j + 1] === ':') {
          const end = j + 2;
          push('label', code.slice(i, end));
          i = end;
          continue;
        }
      }
      push('operator', '::');
      i += 2;
      continue;
    }

    // 6. Numbers (including `.5`)
    if (isAsciiDigit(ch) || (ch === '.' && i + 1 < len && isAsciiDigit(code[i + 1]))) {
      const start = i;
      i = scanNumber(code, i);
      push('number', code.slice(start, i));
      continue;
    }

    // 7. Identifiers, Keywords, Builtins & JYX2/JYX3 Lua API Globals
    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < len && isIdentPart(code[i])) i++;
      const word = code.slice(start, i);

      // Peek ahead past horizontal spaces to see if this is a function call
      let look = i;
      while (look < len && (code[look] === ' ' || code[look] === '\t')) look++;
      const isCall = code[look] === '(';
      const isMemberAccess = prevNonWsText === '.' || prevNonWsText === ':';

      let kind: LuaTokenKind;
      if (LUA_KEYWORDS.has(word)) {
        kind = 'keyword';
      } else if (!isMemberAccess && (JYX_LUA_API_GLOBALS.has(word) || word.startsWith('jyx2_'))) {
        kind = 'api';
      } else if (!isMemberAccess && LUA_BUILTINS.has(word)) {
        kind = 'builtin';
      } else if (isCall) {
        kind = 'function';
      } else {
        kind = 'identifier';
      }

      push(kind, word);
      continue;
    }

    // 8. Multi-char operators
    let matchedMulti = '';
    for (const op of MULTI_CHAR_OPERATORS) {
      if (code.startsWith(op, i)) {
        matchedMulti = op;
        break;
      }
    }
    if (matchedMulti) {
      push('operator', matchedMulti);
      i += matchedMulti.length;
      continue;
    }

    // 9. Single-char operators & punctuation
    if (SINGLE_CHAR_OPERATORS.has(ch)) {
      push('operator', ch);
      i++;
      continue;
    }

    // 10. Any other character (e.g., stray unicode outside strings/comments)
    push('plain', ch);
    i++;
  }

  return tokens;
}

/**
 * Sorts Lua script keys naturally: numeric keys ascending first (`1`, `2`, `10`),
 * followed by named keys alphabetically (`init`, `npc_elder`, `quest_01`).
 */
export function sortLuaScriptKeys(keys: string[]): string[] {
  const isNumeric = (s: string) => /^-?\d+$/.test(s);
  return [...keys].sort((a, b) => {
    const aNum = isNumeric(a);
    const bNum = isNumeric(b);
    if (aNum && bNum) return Number(a) - Number(b);
    if (aNum) return -1;
    if (bNum) return 1;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  });
}
