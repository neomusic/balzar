import { describe, expect, test } from 'bun:test';
import type { DiffLine } from '../../../../web/ui/repo/diff/parseDiff';
import { isPair, pairLines, wordDiff } from '../../../../web/ui/repo/diff/wordDiff';

describe('wordDiff', () => {
  test('marks only the changed token as changed', () => {
    const { oldSpans, newSpans } = wordDiff('const x = 1', 'const x = 2');
    expect(oldSpans).toEqual([
      { text: 'const x = ', changed: false },
      { text: '1', changed: true },
    ]);
    expect(newSpans).toEqual([
      { text: 'const x = ', changed: false },
      { text: '2', changed: true },
    ]);
  });

  test('marks the whole line changed when nothing matches', () => {
    const { oldSpans, newSpans } = wordDiff('foo', 'bar');
    expect(oldSpans).toEqual([{ text: 'foo', changed: true }]);
    expect(newSpans).toEqual([{ text: 'bar', changed: true }]);
  });

  test('handles empty lines', () => {
    expect(wordDiff('', '')).toEqual({ oldSpans: [], newSpans: [] });
  });
});

describe('pairLines', () => {
  const line = (type: DiffLine['type'], text: string, extra: Partial<DiffLine> = {}): DiffLine => ({ type, text, ...extra });

  test('pairs equal-length del/add runs in order', () => {
    const lines: DiffLine[] = [
      line('del', 'a', { oldNo: 1 }),
      line('del', 'b', { oldNo: 2 }),
      line('add', 'A', { newNo: 1 }),
      line('add', 'B', { newNo: 2 }),
    ];

    const rows = pairLines(lines);

    expect(rows).toEqual([
      { del: lines[0], add: lines[2] },
      { del: lines[1], add: lines[3] },
    ]);
    expect(rows.every(isPair)).toBe(true);
  });

  test('leaves extra lines from the longer run unpaired', () => {
    const lines: DiffLine[] = [line('del', 'a', { oldNo: 1 }), line('add', 'A', { newNo: 1 }), line('add', 'B', { newNo: 2 })];

    const rows = pairLines(lines);

    expect(rows).toEqual([{ del: lines[0], add: lines[1] }, lines[2]]);
    expect(isPair(rows[0])).toBe(true);
    expect(isPair(rows[1])).toBe(false);
  });

  test('leaves extra del lines unpaired when the del run is longer', () => {
    const lines: DiffLine[] = [line('del', 'a', { oldNo: 1 }), line('del', 'b', { oldNo: 2 }), line('add', 'A', { newNo: 1 })];

    expect(pairLines(lines)).toEqual([{ del: lines[0], add: lines[2] }, lines[1]]);
  });

  test('passes context lines through untouched', () => {
    const lines: DiffLine[] = [line('context', 'same', { oldNo: 1, newNo: 1 })];
    expect(pairLines(lines)).toEqual([lines[0]]);
  });
});
