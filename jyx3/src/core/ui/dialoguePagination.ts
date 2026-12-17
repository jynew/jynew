/**
 * Pure, DOM-free dialogue pagination utility that splits long dialogue text
 * into fixed-capacity pages without breaking `<color=...>...</color>` rich-text tags
 * or overflowing a fixed-height dialogue box.
 */

export interface DialoguePaginationOptions {
  /** Maximum visual character columns (in full-width CJK units) per line. */
  maxColsPerLine: number;
  /** Maximum visible lines per page. */
  maxLines: number;
  /** Optional hard cap on total visual character units per page. */
  maxVisualChars?: number;
}

interface TextToken {
  kind: 'open-color' | 'close-color' | 'newline' | 'char';
  raw: string;
  width: number;
}

const OPEN_COLOR_RE = /^<color=[^>]+>/i;
const CLOSE_COLOR_RE = /^<\/color>/i;

const STRONG_PUNCT = new Set(['。', '！', '？', '!', '?', '…', '.']);
const SOFT_PUNCT = new Set(['，', '；', '、', ',', ';', '：', ':']);

/** Common English abbreviations whose trailing period does not end a sentence. */
const NON_TERMINAL_ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'jr', 'sr', 'prof', 'gen', 'capt', 'lt', 'col', 'sgt',
  'vs', 'etc', 'e.g', 'i.e', 'vol', 'approx',
]);

/**
 * True when a '.' token is not a sentence end: part of an ellipsis, a decimal number,
 * a dotted identifier ("jyx3.storage"), an initial ("J. R."), or a known abbreviation ("Mr.").
 */
function isNonTerminalPeriod(tokens: readonly TextToken[], i: number, cursor: number): boolean {
  const prevChar = i > cursor && tokens[i - 1].kind === 'char' ? tokens[i - 1].raw : '';
  const nextChar = i + 1 < tokens.length && tokens[i + 1].kind === 'char' ? tokens[i + 1].raw : '';
  if (prevChar === '.' || nextChar === '.') return true;
  if (/[0-9]/.test(prevChar) && /[0-9]/.test(nextChar)) return true;
  // Glued to the next word (no space): a dotted identifier, URL or "e.g".
  if (/[A-Za-z0-9_]/.test(nextChar)) return true;

  let word = '';
  for (let j = i - 1; j >= cursor; j--) {
    const prev = tokens[j];
    if (prev.kind !== 'char' || !/[A-Za-z.]/.test(prev.raw)) break;
    word = prev.raw + word;
  }
  if (!word) return false;
  if (/^[A-Z]$/.test(word)) return true;
  return NON_TERMINAL_ABBREVIATIONS.has(word.toLowerCase());
}

function charVisualWidth(ch: string): number {
  const code = ch.charCodeAt(0);
  // ASCII & half-width characters occupy roughly ~0.58 of a CJK full-width glyph
  if (code <= 0x007f) return 0.58;
  return 1.0;
}

function tokenizeDialogue(raw: string): TextToken[] {
  const tokens: TextToken[] = [];
  let i = 0;
  while (i < raw.length) {
    const slice = raw.slice(i);
    if (slice[0] === '<') {
      const openMatch = OPEN_COLOR_RE.exec(slice);
      if (openMatch) {
        tokens.push({ kind: 'open-color', raw: openMatch[0], width: 0 });
        i += openMatch[0].length;
        continue;
      }
      const closeMatch = CLOSE_COLOR_RE.exec(slice);
      if (closeMatch) {
        tokens.push({ kind: 'close-color', raw: closeMatch[0], width: 0 });
        i += closeMatch[0].length;
        continue;
      }
    }
    if (raw[i] === '\r') {
      i += 1;
      continue;
    }
    if (raw[i] === '\n') {
      tokens.push({ kind: 'newline', raw: '\n', width: 0 });
      i += 1;
      continue;
    }
    const cp = raw.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    tokens.push({ kind: 'char', raw: ch, width: charVisualWidth(ch) });
    i += ch.length;
  }
  return tokens;
}

function renderTokenSlice(
  tokens: TextToken[],
  start: number,
  end: number,
  initialColorStack: string[]
): { text: string; endColorStack: string[] } {
  const stack = [...initialColorStack];
  let out = stack.join('');
  for (let i = start; i < end; i++) {
    const tok = tokens[i];
    out += tok.raw;
    if (tok.kind === 'open-color') {
      stack.push(tok.raw);
    } else if (tok.kind === 'close-color' && stack.length > 0) {
      stack.pop();
    }
  }
  const endColorStack = [...stack];
  for (let i = 0; i < stack.length; i++) {
    out += '</color>';
  }
  return { text: out, endColorStack };
}

/**
 * Splits `raw` into pages that fit strictly within `maxColsPerLine × maxLines`
 * (and `maxVisualChars`), preferring natural Chinese/ASCII sentence boundaries.
 */
export function paginateDialogueText(
  raw: string,
  opts: DialoguePaginationOptions
): string[] {
  const cleaned = raw ?? '';
  if (!cleaned) return [''];

  const maxCols = Math.max(8, Math.floor(opts.maxColsPerLine));
  const maxLines = Math.max(1, Math.floor(opts.maxLines));
  const maxVisualChars = Math.max(
    maxCols,
    Math.floor(opts.maxVisualChars ?? maxCols * maxLines)
  );

  const tokens = tokenizeDialogue(cleaned);
  if (tokens.length === 0) return [''];

  const pages: string[] = [];
  let cursor = 0;
  let colorStack: string[] = [];

  while (cursor < tokens.length) {
    // Skip leading blank newlines and leading spaces on subsequent pages (preserve tags!)
    while (
      cursor < tokens.length &&
      pages.length > 0 &&
      (tokens[cursor].kind === 'newline' ||
        (tokens[cursor].kind === 'char' && tokens[cursor].raw === ' '))
    ) {
      cursor++;
    }
    if (cursor >= tokens.length) break;

    let line = 0;
    let col = 0;
    let visualChars = 0;
    let hardEnd = cursor;
    let lastStrongBreak = -1;
    let lastSoftBreak = -1;
    let lastSpaceBreak = -1;
    let lastNewlineBreak = -1;
    let overflowed = false;

    for (let i = cursor; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.kind === 'open-color' || tok.kind === 'close-color') {
        hardEnd = i + 1;
        continue;
      }
      if (tok.kind === 'newline') {
        if (line + 1 >= maxLines) {
          overflowed = true;
          lastNewlineBreak = i;
          break;
        }
        line += 1;
        col = 0;
        hardEnd = i + 1;
        if (visualChars >= maxVisualChars * 0.35) {
          lastNewlineBreak = i + 1;
        }
        continue;
      }

      const nextCol = col + tok.width;
      const nextVisual = visualChars + tok.width;
      let nextLine = line;
      let finalCol = nextCol;
      if (nextCol > maxCols) {
        nextLine += 1;
        finalCol = tok.width;
      }

      if (nextLine >= maxLines || nextVisual > maxVisualChars) {
        overflowed = true;
        break;
      }

      line = nextLine;
      col = finalCol;
      visualChars = nextVisual;
      hardEnd = i + 1;

      if (visualChars >= maxVisualChars * 0.38) {
        if (STRONG_PUNCT.has(tok.raw)) {
          if (!(tok.raw === '.' && isNonTerminalPeriod(tokens, i, cursor))) {
            // Include trailing closing quote/bracket if immediately following sentence punctuation
            let after = i + 1;
            if (
              after < tokens.length &&
              tokens[after].kind === 'char' &&
              '”」』》）】"\''.includes(tokens[after].raw)
            ) {
              after += 1;
            }
            lastStrongBreak = Math.min(after, tokens.length);
          }
        } else if (SOFT_PUNCT.has(tok.raw)) {
          lastSoftBreak = i + 1;
        } else if (tok.raw === ' ') {
          lastSpaceBreak = i + 1;
        }
      }
    }

    let splitAt = hardEnd;
    if (overflowed) {
      if (lastStrongBreak > cursor) {
        splitAt = lastStrongBreak;
      } else if (lastNewlineBreak > cursor) {
        splitAt = lastNewlineBreak;
      } else if (lastSoftBreak > cursor) {
        splitAt = lastSoftBreak;
      } else if (lastSpaceBreak > cursor) {
        splitAt = lastSpaceBreak;
      }
    }

    // Guarantee forward progress even for extreme narrow constraints
    if (splitAt <= cursor) {
      splitAt = Math.min(tokens.length, cursor + 1);
    }

    const { text, endColorStack } = renderTokenSlice(tokens, cursor, splitAt, colorStack);
    const trimmed = text.replace(/[\n ]+$/, '');
    if (trimmed.length > 0 || pages.length === 0) {
      pages.push(trimmed);
    }
    colorStack = endColorStack;
    cursor = splitAt;
  }

  return pages.length > 0 ? pages : [cleaned];
}
