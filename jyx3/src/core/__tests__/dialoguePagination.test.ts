import { describe, expect, it } from 'vitest';
import { paginateDialogueText } from '../ui/dialoguePagination';

describe('paginateDialogueText (fixed-height dialogue box splitting)', () => {
  it('keeps short single-page dialogue intact', () => {
    const pages = paginateDialogueText('少侠请留步，前方正是南贤居。', {
      maxColsPerLine: 34,
      maxLines: 2,
      maxVisualChars: 68,
    });
    expect(pages).toEqual(['少侠请留步，前方正是南贤居。']);
  });

  it('splits dense multi-sentence dialogue cleanly at Chinese sentence boundaries', () => {
    const longText =
      '不过我还是给你一点提示。游戏中有一个很重要的人，你必须先找到他。这个人懂的东西非常的多，你找到他后，就可以明了到游戏的大概及其目的了。而且也唯有先找到他，游戏中的许多场景才会打开，让你可以进入。在此之前，你所能去的地方只有客栈以及他家和这儿。所以你得赶快找到他。';
    const pages = paginateDialogueText(longText, {
      maxColsPerLine: 34,
      maxLines: 2,
      maxVisualChars: 72,
    });
    expect(pages.length).toBeGreaterThanOrEqual(2);
    // Every page respects the visual budget and preserves all characters without loss
    for (const p of pages) {
      expect(p.length).toBeLessThanOrEqual(74);
    }
    expect(pages.join('')).toBe(longText);
    // First page ends cleanly on sentence punctuation
    expect(pages[0].endsWith('。')).toBe(true);
  });

  it('splits multi-line text with explicit newlines so it never exceeds maxLines', () => {
    const text = '第一行对白\n第二行对白\n第三行对白\n第四行对白';
    const pages = paginateDialogueText(text, {
      maxColsPerLine: 30,
      maxLines: 2,
      maxVisualChars: 60,
    });
    expect(pages).toEqual(['第一行对白\n第二行对白', '第三行对白\n第四行对白']);
  });

  it('preserves and re-opens <color=...> rich-text tags across page boundaries', () => {
    const text =
      '前辈笑道：<color=#c9392a>江湖之中卧虎藏龙，若想集齐十四本天书，务必勤修内功与招式，切不可掉以轻心。</color>说完便转身离去。';
    const pages = paginateDialogueText(text, {
      maxColsPerLine: 20,
      maxLines: 2,
      maxVisualChars: 36,
    });
    expect(pages.length).toBeGreaterThanOrEqual(2);
    // Every page must have balanced <color=...> / </color> tags
    for (const p of pages) {
      const opens = (p.match(/<color=[^>]+>/g) ?? []).length;
      const closes = (p.match(/<\/color>/g) ?? []).length;
      expect(opens).toBe(closes);
    }
  });

  it('splits English dialogue at sentence and word boundaries without cutting words in half', () => {
    const enText =
      'Welcome to Nameless Valley, young hero. Everyone trapped here must prove their mettle in tactical trials before earning a chance to escape.';
    const pages = paginateDialogueText(enText, {
      maxColsPerLine: 26,
      maxLines: 2,
      maxVisualChars: 48,
    });
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages[0].endsWith('.')).toBe(true);
    expect(pages.every((p) => !p.startsWith(' ') && !p.endsWith(' '))).toBe(true);
    // No mid-word splits across pages
    expect(pages.join(' ').replace(/\s+/g, ' ')).toBe(enText);
  });

  it('does not treat abbreviations, initials or dotted identifiers as sentence ends', () => {
    const enText =
      'Go and ask Mr. Wang near the inn about it. Then check jyx3.storage and J. R. notes before you continue onward.';
    const pages = paginateDialogueText(enText, {
      maxColsPerLine: 26,
      maxLines: 2,
      maxVisualChars: 48,
    });
    for (const page of pages) {
      expect(page.endsWith('Mr.')).toBe(false);
      expect(page.endsWith('jyx3.')).toBe(false);
      expect(page.endsWith(' J.') || page.endsWith(' R.')).toBe(false);
    }
    expect(pages.join(' ').replace(/\s+/g, ' ')).toBe(enText);
  });
});

