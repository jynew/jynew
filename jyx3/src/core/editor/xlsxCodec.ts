/**
 * Zero-dependency OOXML (.xlsx) workbook reader & writer built on top of `zipArchive.ts`.
 *
 * - Writing: Generates standards-compliant SpreadsheetML (Excel / WPS / LibreOffice / openpyxl
 *   compatible) with styled frozen header row, inline strings, native numbers/booleans, and
 *   auto-sized columns.
 * - Reading: Unzips both STORE & DEFLATE `.xlsx` files, resolves `sharedStrings.xml` (including
 *   rich-text `<r><t>` runs), maps `workbook.xml` + `_rels/workbook.xml.rels`, and preserves
 *   exact column indices via Excel cell references (`A1`, `AA2`, ...) so blank header cells
 *   (developer comment columns) never shift neighboring columns!
 */

import { createZipArchive, readZipArchive, type ZipEntryInput } from './zipArchive';

export type XlsxCellValue = string | number | boolean | null | undefined;

export interface XlsxSheetInput {
  /** Worksheet tab name (sanitized to <= 31 chars, invalid Excel chars removed). */
  name: string;
  /** Row-major 2D matrix; row 0 is styled as header and frozen. */
  rows: ReadonlyArray<ReadonlyArray<XlsxCellValue>>;
}

export interface XlsxSheetOutput {
  name: string;
  /** Row-major 2D string matrix; missing sparse cells are filled with `""`. */
  rows: string[][];
}

const textDecoder = new TextDecoder('utf-8');

function escapeXml(str: string): string {
  // Strip XML 1.0 illegal control chars except \t \n \r
  return str
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(str: string): string {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function sanitizeExcelSheetName(raw: string, fallback = 'Sheet1'): string {
  const cleaned = raw.replace(/[\\/*?:[\]]/g, '_').trim();
  const truncated = cleaned.slice(0, 31).trim();
  return truncated || fallback;
}

export function colIndexToExcelLetters(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function excelLettersToColIndex(letters: string): number {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    const code = upper.charCodeAt(i);
    if (code < 65 || code > 90) break;
    idx = idx * 26 + (code - 64);
  }
  return Math.max(0, idx - 1);
}

function parseCellRefColIndex(ref: string): number | null {
  const m = /^([A-Za-z]+)\d+$/.exec(ref.trim());
  if (!m) return null;
  return excelLettersToColIndex(m[1]);
}

function parseCellRefRowIndex(ref: string): number | null {
  const m = /^[A-Za-z]+(\d+)$/.exec(ref.trim());
  if (!m) return null;
  return Math.max(0, parseInt(m[1], 10) - 1);
}

function visualWidth(str: string): number {
  let w = 0;
  for (let i = 0; i < str.length; i++) {
    w += str.charCodeAt(i) > 0x7f ? 2 : 1;
  }
  return w;
}

function buildWorksheetXml(rows: ReadonlyArray<ReadonlyArray<XlsxCellValue>>): string {
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const colWidths = new Array<number>(maxCols).fill(10);
  const sampleLimit = Math.min(rows.length, 200);
  for (let r = 0; r < sampleLimit; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const val = row[c];
      if (val === null || val === undefined) continue;
      const firstLine = String(val).split(/\r?\n/)[0] ?? '';
      const w = Math.min(48, Math.max(10, visualWidth(firstLine) + 3));
      if (w > colWidths[c]) colWidths[c] = w;
    }
  }

  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
  ];

  if (rows.length > 1) {
    parts.push(
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    );
  } else {
    parts.push('<sheetViews><sheetView workbookViewId="0"/></sheetViews>');
  }

  if (maxCols > 0) {
    parts.push('<cols>');
    for (let c = 0; c < maxCols; c++) {
      parts.push(`<col min="${c + 1}" max="${c + 1}" width="${colWidths[c]}" customWidth="1"/>`);
    }
    parts.push('</cols>');
  }

  parts.push('<sheetData>');
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const rowNum = r + 1;
    const isHeader = r === 0;
    const styleAttr = isHeader ? ' s="1"' : '';
    parts.push(`<row r="${rowNum}">`);
    for (let c = 0; c < row.length; c++) {
      const raw = row[c];
      if (raw === null || raw === undefined || raw === '') continue;
      const ref = `${colIndexToExcelLetters(c)}${rowNum}`;
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        parts.push(`<c r="${ref}"${styleAttr}><v>${raw}</v></c>`);
      } else if (typeof raw === 'boolean') {
        parts.push(`<c r="${ref}" t="b"${styleAttr}><v>${raw ? 1 : 0}</v></c>`);
      } else {
        const text = String(raw);
        const preserve = /^\s|\s$|\n|\r/.test(text) ? ' xml:space="preserve"' : '';
        parts.push(`<c r="${ref}" t="inlineStr"${styleAttr}><is><t${preserve}>${escapeXml(text)}</t></is></c>`);
      }
    }
    parts.push('</row>');
  }
  parts.push('</sheetData>');
  parts.push('</worksheet>');
  return parts.join('');
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF1F2937"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFDE68A"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1">
    <border><left/><right/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

/**
 * Creates a standards-compliant `.xlsx` workbook binary from one or more sheets.
 */
export function createXlsxWorkbook(sheets: ReadonlyArray<XlsxSheetInput>): Uint8Array {
  const safeSheets = sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [] }];
  const usedNames = new Set<string>();
  const normalized = safeSheets.map((s, idx) => {
    let name = sanitizeExcelSheetName(s.name, `Sheet${idx + 1}`);
    let seq = 2;
    while (usedNames.has(name.toLowerCase())) {
      const suffix = `_${seq++}`;
      name = `${name.slice(0, 31 - suffix.length)}${suffix}`;
    }
    usedNames.add(name.toLowerCase());
    return { name, rows: s.rows };
  });

  const sheetOverrides = normalized
    .map(
      (_s, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookSheetsXml = normalized
    .map(
      (s, i) =>
        `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    )
    .join('');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${workbookSheetsXml}</sheets>
</workbook>`;

  const workbookRelsList = [
    ...normalized.map(
      (_s, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    ),
    `<Relationship Id="rId${normalized.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  ].join('');

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${workbookRelsList}</Relationships>`;

  const entries: ZipEntryInput[] = [
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
    { name: 'xl/styles.xml', data: STYLES_XML },
    ...normalized.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: buildWorksheetXml(s.rows),
    })),
  ];

  return createZipArchive(entries);
}

function readXmlAttr(tag: string, attrName: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const m = re.exec(tag);
  if (!m) return undefined;
  return unescapeXml(m[1] ?? m[2] ?? '');
}

function extractInlineText(innerXml: string): string {
  // Strip Excel IME phonetic guides (<rPh>...</rPh>) so CJK furigana/pinyin annotations are never concatenated into text.
  const withoutPhonetic = innerXml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '');
  const parts: string[] = [];
  const tRe = /<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g;
  let m: RegExpExecArray | null;
  while ((m = tRe.exec(withoutPhonetic)) !== null) {
    parts.push(unescapeXml(m[1]));
  }
  return parts.join('');
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRe = /<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml)) !== null) {
    strings.push(extractInlineText(m[1]));
  }
  return strings;
}

function parseWorksheetXml(xml: string, sharedStrings: ReadonlyArray<string>): string[][] {
  const rowMap = new Map<number, string[]>();
  let maxRow = -1;
  let maxCol = 0;

  const rowRe = /<(?:\w+:)?row(\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?row>/g;
  let rowMatch: RegExpExecArray | null;
  let sequentialRow = 0;

  while ((rowMatch = rowRe.exec(xml)) !== null) {
    const rowAttrs = rowMatch[1] ?? '';
    const rowBody = rowMatch[2] ?? '';
    const rAttr = readXmlAttr(rowAttrs, 'r');
    const rowIdx = rAttr ? Math.max(0, parseInt(rAttr, 10) - 1) : sequentialRow;
    sequentialRow = rowIdx + 1;

    const cells: string[] = rowMap.get(rowIdx) ?? [];
    let sequentialCol = 0;

    // Match both self-closing `<c .../>` and `<c ...>...</c>`
    const cellRe = /<(?:\w+:)?c(\s[^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRe.exec(rowBody)) !== null) {
      const attrs = cellMatch[1] ?? '';
      const body = cellMatch[2] ?? '';
      const ref = readXmlAttr(attrs, 'r');
      const colIdx = ref ? (parseCellRefColIndex(ref) ?? sequentialCol) : sequentialCol;
      const cellRowIdx = ref ? parseCellRefRowIndex(ref) : null;
      const targetRow = cellRowIdx ?? rowIdx;
      sequentialCol = colIdx + 1;

      const cellType = readXmlAttr(attrs, 't') ?? '';
      let val = '';
      if (cellType === 'inlineStr') {
        val = extractInlineText(body);
      } else {
        const vMatch = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body);
        const rawV = vMatch ? unescapeXml(vMatch[1]) : '';
        if (cellType === 's') {
          const sIdx = parseInt(rawV, 10);
          val = Number.isFinite(sIdx) ? (sharedStrings[sIdx] ?? '') : '';
        } else if (cellType === 'b') {
          val = rawV === '1' || rawV.toLowerCase() === 'true' ? 'true' : 'false';
        } else if (cellType === 'e') {
          val = '';
        } else {
          val = rawV;
        }
      }

      const rowArr = targetRow === rowIdx ? cells : (rowMap.get(targetRow) ?? []);
      while (rowArr.length <= colIdx) rowArr.push('');
      rowArr[colIdx] = val;
      if (targetRow !== rowIdx) rowMap.set(targetRow, rowArr);
      if (colIdx + 1 > maxCol) maxCol = colIdx + 1;
      if (targetRow > maxRow) maxRow = targetRow;
    }

    if (cells.length > 0) {
      rowMap.set(rowIdx, cells);
      if (rowIdx > maxRow) maxRow = rowIdx;
    }
  }

  if (maxRow < 0 || maxCol === 0) return [];

  const matrix: string[][] = [];
  for (let r = 0; r <= maxRow; r++) {
    const row = rowMap.get(r) ?? [];
    const padded = new Array<string>(maxCol).fill('');
    for (let c = 0; c < Math.min(row.length, maxCol); c++) {
      padded[c] = row[c] ?? '';
    }
    matrix.push(padded);
  }

  // Trim trailing completely blank rows
  while (matrix.length > 0 && matrix[matrix.length - 1].every((c) => c.trim() === '')) {
    matrix.pop();
  }
  return matrix;
}

/**
 * Parses an `.xlsx` binary (supports STORE & DEFLATE, sharedStrings & inlineStr, multi-sheet)
 * into clean string matrices per worksheet.
 */
export async function parseXlsxWorkbook(bytes: Uint8Array): Promise<XlsxSheetOutput[]> {
  const entries = await readZipArchive(bytes);
  const byPath = new Map<string, Uint8Array>();
  for (const e of entries) {
    byPath.set(e.name.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase(), e.data);
  }

  const readText = (p: string): string | null => {
    const data = byPath.get(p.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase());
    return data ? textDecoder.decode(data) : null;
  };

  const sharedStringsXml = readText('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsXml ? parseSharedStrings(sharedStringsXml) : [];

  const workbookXml = readText('xl/workbook.xml');
  const relsXml = readText('xl/_rels/workbook.xml.rels');

  const relTargets = new Map<string, string>();
  if (relsXml) {
    const relRe = /<(?:\w+:)?Relationship\s([^>]*?)\/?>/g;
    let m: RegExpExecArray | null;
    while ((m = relRe.exec(relsXml)) !== null) {
      const id = readXmlAttr(m[1], 'Id');
      const target = readXmlAttr(m[1], 'Target');
      if (id && target) {
        const norm = target.startsWith('/')
          ? target.slice(1)
          : target.startsWith('xl/')
            ? target
            : `xl/${target.replace(/^\.\//, '')}`;
        relTargets.set(id, norm);
      }
    }
  }

  const sheets: XlsxSheetOutput[] = [];
  if (workbookXml) {
    const sheetRe = /<(?:\w+:)?sheet\s([^>]*?)\/?>/g;
    let m: RegExpExecArray | null;
    let idx = 1;
    while ((m = sheetRe.exec(workbookXml)) !== null) {
      const name = readXmlAttr(m[1], 'name') || `Sheet${idx}`;
      const rId = readXmlAttr(m[1], 'r:id') ?? readXmlAttr(m[1], 'id');
      const targetPath = (rId && relTargets.get(rId)) || `xl/worksheets/sheet${idx}.xml`;
      const sheetXml = readText(targetPath);
      if (sheetXml) {
        sheets.push({ name, rows: parseWorksheetXml(sheetXml, sharedStrings) });
      }
      idx++;
    }
  }

  if (sheets.length === 0) {
    // Fallback: scan xl/worksheets/sheet*.xml directly
    const sheetEntries = entries
      .filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    sheetEntries.forEach((entry, idx) => {
      const xml = textDecoder.decode(entry.data);
      sheets.push({ name: `Sheet${idx + 1}`, rows: parseWorksheetXml(xml, sharedStrings) });
    });
  }

  return sheets;
}
