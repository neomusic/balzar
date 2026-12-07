import { describe, expect, test } from 'bun:test';
import { layoutGraph, type GraphCommitInput } from '../../../../web/ui/repo/graph/layout';

const PALETTE = ['red', 'green', 'blue', 'yellow'];
const c = (id: string, ...parentIds: string[]): GraphCommitInput => ({ id, parentIds });

describe('layoutGraph', () => {
  test('a linear chain stays in a single lane', () => {
    const { rows, laneCount } = layoutGraph([c('A', 'B'), c('B', 'C'), c('C')], PALETTE);
    expect(rows.map((r) => r.col)).toEqual([0, 0, 0]);
    expect(rows.every((r) => r.color === 'red')).toBe(true);
    expect(rows.every((r) => r.passThrough.length === 0)).toBe(true);
    expect(rows[2]).toMatchObject({ isRoot: true, isMerge: false });
    expect(laneCount).toBe(1);
  });

  test('a merge opens a second lane and a shared ancestor converges it back', () => {
    // A merges B (mainline) and C (feature); both end at D.
    const { rows, laneCount } = layoutGraph([c('A', 'B', 'C'), c('B', 'D'), c('C', 'D'), c('D')], PALETTE);
    const [rowA, rowB, rowC, rowD] = rows;

    expect(rowA).toMatchObject({ col: 0, color: 'red', isMerge: true });
    expect(rowA!.divergeTo).toEqual([{ col: 1, color: 'green' }]);

    expect(rowB).toMatchObject({ col: 0, color: 'red' });
    expect(rowB!.passThrough).toEqual([{ col: 1, color: 'green' }]);

    expect(rowC).toMatchObject({ col: 1, color: 'green' });
    expect(rowC!.passThrough).toEqual([{ col: 0, color: 'red' }]);

    expect(rowD).toMatchObject({ col: 0, color: 'red', isRoot: true });
    expect(rowD!.convergeFrom).toEqual([{ col: 1, color: 'green' }]);

    expect(laneCount).toBe(2);
  });

  test('a freed lane is reused by an unrelated later branch with a fresh color', () => {
    const { rows } = layoutGraph(
      [c('A', 'B', 'C'), c('B', 'D'), c('C', 'D'), c('D', 'X', 'Y'), c('X'), c('Y')],
      PALETTE,
    );
    const rowD = rows[3]!;
    // D both converges the freed-up feature lane (col 1) and immediately reopens
    // it for its own second parent Y — that reused column must get a brand new
    // color, not the retired lane's old one.
    expect(rowD.convergeFrom).toEqual([{ col: 1, color: 'green' }]);
    expect(rowD.divergeTo).toEqual([{ col: 1, color: 'blue' }]);
  });

  test('a brand-new lane that is itself a merge does not hand its own column to its second parent', () => {
    // Nothing above A points to it (as if HEAD itself were a freshly-made merge commit).
    const { rows } = layoutGraph([c('A', 'B', 'C'), c('B'), c('C')], PALETTE);
    const [rowA] = rows;
    expect(rowA!.col).toBe(0);
    expect(rowA!.divergeTo).toEqual([{ col: 1, color: 'green' }]);
    expect(rowA!.divergeTo[0]!.col).not.toBe(rowA!.col);
  });

  test('throws on an empty palette instead of silently producing an unstyled graph', () => {
    expect(() => layoutGraph([c('A')], [])).toThrow();
  });
});
