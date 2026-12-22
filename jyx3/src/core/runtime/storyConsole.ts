import type { StoryContext } from '../../sdk/story';

/**
 * Console access to the classic story instructions (`AddItem(10,1)`, `Join(36)`,
 * `jyx2_ReplaceSceneObject("", "NPC/某人", 0)`), as the original game's console ran them through Lua.
 */
export interface StoryConsoleCall {
  name: string;
  args: Array<string | number | boolean | undefined>;
}

/** Names the original spells differently (kept typos included). */
const ALIASES: Record<string, string> = {
  darkscence: 'darkscene',
  lightscence: 'lightscene',
};

/** Instructions that already did nothing in the original remake; accepted so old notes still run. */
const RETIRED = new Set([
  'setscencemap', 'setscenemap', 'setscenceposition2', 'setsceneposition2', 'scencefromto', 'scenefromto',
  'playanimation', 'changescencepic', 'changescenepic', 'play2amination', 'play2animation', 'endamination', 'endanimation',
]);

/** Members of `StoryContext` that are not instructions. */
const NOT_INSTRUCTIONS = new Set(['callapi', 'noopvisual', 'sceneapi']);

const parseArg = (raw: string): string | number | boolean | undefined => {
  const s = raw.trim();
  const quoted = /^(["'])(.*)\1$/s.exec(s);
  if (quoted) return quoted[2];
  if (/^[+-]?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === '' || s === 'nil' || s === 'null') return undefined;
  return s;
};

/** Splits on `separator` outside quotes; `null` when a quote never closes. */
function splitArgs(text: string, separator: RegExp): string[] | null {
  const out: string[] = [];
  let cur = '';
  let quote = '';
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = '';
      cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (separator.test(ch)) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (quote) return null;
  out.push(cur);
  return out;
}

/** `Name(a, b)` or `Name a b`; full-width brackets, commas and quotes are accepted. */
export function parseStoryConsoleCall(raw: string): StoryConsoleCall | null {
  const text = raw
    .trim()
    .replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[，]/g, ',').replace(/[“”]/g, '"').replace(/;$/, '');
  const call = /^([A-Za-z_]\w*)\s*\((.*)\)$/s.exec(text);
  if (call) {
    if (!call[2].trim()) return { name: call[1], args: [] };
    const parts = splitArgs(call[2], /,/);
    return parts && { name: call[1], args: parts.map(parseArg) };
  }
  const words = splitArgs(text, /\s/)?.filter(Boolean);
  if (!words?.length || !/^[A-Za-z_]\w*$/.test(words[0])) return null;
  return { name: words[0], args: words.slice(1).map(parseArg) };
}

const normalizeName = (name: string) => {
  const key = name.toLowerCase().replace(/^jyx2_/, '');
  return ALIASES[key] ?? key;
};

export type StoryConsoleTarget = { kind: 'call'; run: () => unknown } | { kind: 'retired' } | null;

/** The story API method a console call names (case-insensitive, `jyx2_` prefix optional). */
export function resolveStoryConsoleCall(ctx: StoryContext, call: StoryConsoleCall): StoryConsoleTarget {
  const key = normalizeName(call.name);
  if (RETIRED.has(key)) return { kind: 'retired' };
  if (NOT_INSTRUCTIONS.has(key)) return null;
  const table = ctx as unknown as Record<string, unknown>;
  const method = Object.keys(table).find((k) => k.toLowerCase() === key);
  // Getters (`sceneId`, …) are read by name only after the match, and are never functions.
  const fn = method ? table[method] : undefined;
  if (typeof fn !== 'function') return null;
  // The original passes ids here; the story API takes an optional prompt text instead.
  const args = /^ask(battle|join|rest)$/.test(key) ? call.args.filter((a) => typeof a === 'string') : call.args;
  return { kind: 'call', run: () => (fn as (...a: unknown[]) => unknown)(...args) };
}
