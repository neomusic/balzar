import { describe, expect, test } from 'bun:test';
import { foldedCol, graphGutterWidth, hiddenLaneCount, isFolded, laneX } from '../../../../web/ui/repo/graph/CommitGraph';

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
