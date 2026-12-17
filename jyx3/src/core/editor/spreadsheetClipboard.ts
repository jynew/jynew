export type SpreadsheetCoerceKind =
  | 'id'
  | 'string'
  | 'number'
  | 'boolean'
  | 'enum'
  | 'ref'
  | 'stringList'
  | 'json'
  | 'summary'
  | 'avatar';

/**
 * Parses Excel / Google Sheets / WPS tab-separated clipboard text into a 2D string matrix,
 * properly handling RFC-4180 quoted cells containing tabs, quotes, or embedded newlines.
 */
export function parseTsvClipboard(raw: string): string[][] {
  if (!raw) return [];
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
    } else if (ch === '\t') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  // Push trailing cell unless it's a single empty line caused by trailing newline from Excel
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  while (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') {
    rows.pop();
  }
  return rows;
}

/**
 * Formats a 2D value matrix into Excel/WPS-compatible TSV text.
 */
export function formatTsvClipboard(matrix: ReadonlyArray<ReadonlyArray<unknown>>): string {
  return matrix
    .map((row) =>
      row
        .map((val) => {
          let str = '';
          if (val === undefined || val === null) str = '';
          else if (Array.isArray(val)) str = val.join(', ');
          else if (typeof val === 'object') str = JSON.stringify(val);
          else str = String(val);

          if (/[\t\n\r"]/.test(str)) {
            return `"${str.replace(/"/g, '""')}"`;
          }
          return str;
        })
        .join('\t')
    )
    .join('\n');
}

/**
 * Coerces a pasted or edited cell value according to column schema kind & optional bounds/choices.
 */
export function coerceSpreadsheetValue(
  kind: SpreadsheetCoerceKind,
  raw: unknown,
  opts?: {
    min?: number;
    max?: number;
    options?: ReadonlyArray<{ value: string; label: string }>;
  }
): unknown {
  switch (kind) {
    case 'number': {
      const cleaned = typeof raw === 'string' ? raw.replace(/,/g, '').trim() : raw;
      const n = typeof cleaned === 'number' ? cleaned : Number(cleaned);
      let out = Number.isFinite(n) ? n : 0;
      if (opts?.min !== undefined) out = Math.max(opts.min, out);
      if (opts?.max !== undefined) out = Math.min(opts.max, out);
      return out;
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return raw;
      const s = String(raw ?? '').trim().toLowerCase();
      return s === 'true' || s === '1' || s === 'yes' || s === 'y' || s === '是' || s === '✓';
    }
    case 'enum':
    case 'ref': {
      const s = String(raw ?? '').trim();
      if (!s) return '';
      const options = opts?.options ?? [];
      const exact = options.find((o) => o.value === s);
      if (exact) return exact.value;
      const byLabel = options.find(
        (o) =>
          o.label === s ||
          o.label.toLowerCase() === s.toLowerCase() ||
          o.label.startsWith(`${s} (`)
      );
      return byLabel ? byLabel.value : s;
    }
    case 'stringList': {
      if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
      return String(raw ?? '')
        .split(/[,，;；\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    case 'json': {
      if (typeof raw !== 'string') return raw;
      const trimmed = raw.trim();
      if (!trimmed) return null;
      try {
        return JSON.parse(trimmed);
      } catch {
        return raw;
      }
    }
    case 'id':
    case 'string':
    default:
      return raw === undefined || raw === null ? '' : String(raw);
  }
}
