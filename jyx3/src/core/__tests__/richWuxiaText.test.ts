import { describe, expect, it } from 'vitest';
import { parseRichWuxiaRuns } from '../../ui/game/Ink';

describe('parseRichWuxiaRuns', () => {
  it('parses nested <color>, <size>, <b>, <i> tags cleanly', () => {
    const runs = parseRichWuxiaRuns('<color=#FFFF00><size=30>洞彻</size></color>普通<size=12><b>小字</b></size>');
    expect(runs).toEqual([
      { text: '洞彻', color: '#FFFF00', sizeEm: 1.25 },
      { text: '普通' },
      { text: '小字', sizeEm: 0.75, bold: true },
    ]);
  });

  it('clamps extreme <size> values and handles unclosed tags gracefully', () => {
    const runs = parseRichWuxiaRuns('<size=99><color=#ff0000>超大<i>斜体');
    expect(runs).toEqual([
      { text: '超大', color: '#ff0000', sizeEm: 1.5 },
      { text: '斜体', color: '#ff0000', sizeEm: 1.5, italic: true },
    ]);
  });
});
