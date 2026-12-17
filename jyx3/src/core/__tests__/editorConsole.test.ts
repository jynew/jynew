import { describe, expect, it } from 'vitest';
import {
  appendConsoleEntry,
  countConsoleLevels,
  filterAndCollapseConsoleEntries,
  type EditorLogEntry,
} from '../editor/editorConsole';

function mk(
  id: string,
  level: EditorLogEntry['level'],
  source: EditorLogEntry['source'],
  message: string,
  timestamp = 1000
): EditorLogEntry {
  return { id, level, source, message, timestamp };
}

describe('Unity-style Editor Console Log Engine', () => {
  it('caps ring buffer cleanly and computes level counters', () => {
    let list: EditorLogEntry[] = [];
    for (let i = 0; i < 6; i++) {
      list = appendConsoleEntry(list, mk(`e${i}`, 'info', 'Editor', `msg ${i}`, 1000 + i), 4);
    }
    expect(list.map((e) => e.id)).toEqual(['e2', 'e3', 'e4', 'e5']);

    list = appendConsoleEntry(list, mk('w1', 'warn', 'Engine', 'warn text', 2000), 10);
    list = appendConsoleEntry(list, mk('err1', 'error', 'Assets', 'failed url', 3000), 10);
    expect(countConsoleLevels(list)).toEqual({ info: 4, warn: 1, error: 1, total: 6 });
  });

  it('filters by level, source, and query and collapses duplicate entries accurately', () => {
    const entries: EditorLogEntry[] = [
      mk('1', 'info', 'Scene', '场景加载完成', 1000),
      mk('2', 'warn', 'Engine', 'Shader fallback', 1100),
      mk('3', 'warn', 'Engine', 'Shader fallback', 1200),
      mk('4', 'error', 'Assets', 'Model 404', 1300),
    ];

    const collapsed = filterAndCollapseConsoleEntries(
      entries,
      { showInfo: true, showWarn: true, showError: true, query: '', source: 'ALL' },
      true
    );
    expect(collapsed).toHaveLength(3);
    const warnRow = collapsed.find((r) => r.entry.level === 'warn');
    expect(warnRow?.count).toBe(2);
    expect(warnRow?.lastTimestamp).toBe(1200);

    const onlyErrors = filterAndCollapseConsoleEntries(
      entries,
      { showInfo: false, showWarn: false, showError: true, query: '404', source: 'Assets' },
      false
    );
    expect(onlyErrors).toHaveLength(1);
    expect(onlyErrors[0].entry.id).toBe('4');
  });
});
