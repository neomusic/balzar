import { describe, expect, test } from 'bun:test';
import {
  foldedCol,
  graphGutterWidth,
  hiddenLaneCount,
  isFolded,
  lanesThatFit,
  laneX,
  rowLaneCount,
} from '../../../../web/ui/repo/graph/CommitGraph';
import type { GraphRow } from '../../../../web/ui/repo/graph/layout';

describe('lane folding', () => {
  test('is a no-op at or below the cap', () => {
    for (let laneCount = 1; laneCount <= 10; laneCount++) {
      for (let col = 0; col < laneCount; col++) {
        expect(foldedCol(col, laneCount, 10)).toBe(col);
        expect(isFolded(col, laneCount, 10)).toBe(false);
      }
      expect(hiddenLaneCount(laneCount, 10)).toBe(0);
    }
  });

  test('folds every column at or beyond maxVisibleLanes - 1 onto the rail', () => {
    const laneCount = 19;
    const cap = 10;
    expect(foldedCol(8, laneCount, cap)).toBe(8);
    expect(isFolded(8, laneCount, cap)).toBe(false);
    expect(foldedCol(9, laneCount, cap)).toBe(9);
    expect(isFolded(9, laneCount, cap)).toBe(true);
    expect(foldedCol(18, laneCount, cap)).toBe(9);
    expect(isFolded(18, laneCount, cap)).toBe(true);
  });

  test('hiddenLaneCount counts how many original lanes share the rail', () => {
    expect(hiddenLaneCount(19, 10)).toBe(10);
    expect(hiddenLaneCount(11, 10)).toBe(2);
    expect(hiddenLaneCount(10, 10)).toBe(0);
  });

  test('gutter width is bounded by the cap regardless of how far laneCount grows past it', () => {
    expect(graphGutterWidth(Math.min(300, 10))).toBe(graphGutterWidth(10));
    expect(graphGutterWidth(10)).toBe(202);
  });

  test('laneX/graphGutterWidth are unchanged pure functions of column/count', () => {
    expect(laneX(0)).toBe(11);
    expect(laneX(9)).toBe(173);
    expect(graphGutterWidth(1)).toBe(40);
  });
});

describe('rowLaneCount', () => {
  const edges = (...cols: number[]) => cols.map((col) => ({ col, color: 'red' }));
  const row = (overrides: Partial<GraphRow>): GraphRow => ({
    col: 0,
    color: 'red',
    convergeFrom: [],
    divergeTo: [],
    passThrough: [],
    isMerge: false,
    isRoot: false,
    ...overrides,
  });

  test('ignores lanes that only exist elsewhere in the history', () => {
    expect(rowLaneCount(row({}), 6, 12)).toBe(2);
  });

  test('clears every lane the row draws, curves included', () => {
    expect(rowLaneCount(row({ col: 3 }), 6, 12)).toBe(4);
    expect(rowLaneCount(row({ passThrough: edges(1, 4) }), 6, 12)).toBe(5);
    expect(rowLaneCount(row({ divergeTo: edges(5) }), 6, 12)).toBe(6);
    expect(rowLaneCount(row({ convergeFrom: edges(2) }), 6, 12)).toBe(3);
  });

  test('stops at the shared rail when lanes are folded', () => {
    expect(rowLaneCount(row({ passThrough: edges(17) }), 18, 5)).toBe(5);
  });

  test('a single-lane history reserves a single lane', () => {
    expect(rowLaneCount(row({}), 1, 12)).toBe(1);
  });
});

describe('lanesThatFit', () => {
  test('lowers the configured cap in narrow panes and never exceeds it in wide ones', () => {
    expect(lanesThatFit(300, 12)).toBe(5);
    expect(lanesThatFit(450, 12)).toBe(8);
    expect(lanesThatFit(800, 12)).toBe(12);
  });

  test('keeps at least one real lane next to the rail', () => {
    expect(lanesThatFit(50, 12)).toBe(2);
  });
});
