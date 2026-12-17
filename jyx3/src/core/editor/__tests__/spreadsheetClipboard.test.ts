import { describe, expect, it } from 'vitest';
import {
  coerceSpreadsheetValue,
  formatTsvClipboard,
  parseTsvClipboard,
} from '../spreadsheetClipboard';

describe('spreadsheetClipboard', () => {
  it('parses Excel TSV with CRLF, trailing newline, and quoted multiline cells', () => {
    const raw = 'jianxin\t剑心通明\t60\r\n"xixue"\t"嗜血\n战意"\t70\r\n';
    expect(parseTsvClipboard(raw)).toEqual([
      ['jianxin', '剑心通明', '60'],
      ['xixue', '嗜血\n战意', '70'],
    ]);
  });

  it('formats 2D matrix into Excel-safe TSV', () => {
    const tsv = formatTsvClipboard([
      ['jianxin', 60, ['暴击+22%', '会心倍伤']],
      ['note', 'line1\nline2', { a: 1 }],
    ]);
    expect(tsv).toBe('jianxin\t60\t暴击+22%, 会心倍伤\nnote\t"line1\nline2"\t"{""a"":1}"');
  });

  it('coerces numbers, booleans, refs by label, stringLists, and JSON', () => {
    expect(coerceSpreadsheetValue('number', '1,250', { min: 0, max: 999 })).toBe(999);
    expect(coerceSpreadsheetValue('boolean', '是')).toBe(true);
    expect(coerceSpreadsheetValue('boolean', 'false')).toBe(false);
    expect(
      coerceSpreadsheetValue('ref', '银两', {
        options: [
          { value: '174', label: '银两 (174)' },
          { value: '1', label: '伤药 (1)' },
        ],
      })
    ).toBe('174');
    expect(coerceSpreadsheetValue('stringList', '暴击+22%, 会心倍伤')).toEqual([
      '暴击+22%',
      '会心倍伤',
    ]);
    expect(coerceSpreadsheetValue('json', '{"power":2}')).toEqual({ power: 2 });
  });
});
