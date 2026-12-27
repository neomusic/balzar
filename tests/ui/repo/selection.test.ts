import { describe, expect, test } from 'bun:test';
import type { Commit } from '../../../web/shared/model';
import {
  NO_SELECTION,
  extendTo,
  reconcile,
  selectAll,
  selectedIn,
  selectOne,
  toggle,
  type Selection,
} from '../../../web/ui/repo/selection';
import { visibleRows } from '../../../web/ui/repo/useVisibleRows';

const commit = (hash: string): Commit => ({
  hash,
  shortHash: hash,
  treeHash: 't',
  parents: [],
  authorName: 'Ada',
  authorEmail: 'ada@example.com',
  date: '2026-01-01T00:00:00Z',
  subject: hash,
  body: '',
  refs: [],
});

const list = ['a', 'b', 'c', 'd', 'e'].map(commit);
const [a, b, c, d, e] = list as [Commit, Commit, Commit, Commit, Commit];
const hashes = (selection: Selection) => selectedIn(selection, list).map((x) => x.hash);

describe('selection', () => {
  test('a range can go up or down, and always starts over from the anchor', () => {
    const down = extendTo(selectOne(b), d, list);
    expect(hashes(down)).toEqual(['b', 'c', 'd']);
    expect(hashes(extendTo(down, a, list))).toEqual(['a', 'b']);
  });

  test('toggling adds and removes in the order shown, but never leaves nothing selected', () => {
    const two = toggle(selectOne(d), b);
    expect(hashes(two)).toEqual(['b', 'd']);
    expect(hashes(toggle(two, b))).toEqual(['d']);
    expect(hashes(toggle(selectOne(d), d))).toEqual(['d']);
  });

  test('select all keeps the place the keyboard was at', () => {
    const all = selectAll(selectOne(c), list);
    expect(hashes(all)).toHaveLength(5);
    expect(all.focus).toBe('c');
  });

  test('a reload keeps what is still there, and falls back to the newest commit', () => {
    const some = extendTo(selectOne(b), c, list);
    expect(hashes(reconcile(some, [a, c, d]))).toEqual(['c']);
    expect(reconcile(some, [a, c, d]).anchor).toBe('c');
    expect(hashes(reconcile(some, [d, e]))).toEqual(['d']);
    expect(reconcile(some, [])).toBe(NO_SELECTION);
  });

  test('a commit missing from the list stays selected, last', () => {
    const found = commit('z');
    expect(hashes(toggle(selectOne(found), b))).toEqual(['b', 'z']);
  });
});

test('visibleRows covers the viewport and some rows around it', () => {
  expect(visibleRows(0, 560, 56)).toEqual({ start: 0, end: 20 });
  expect(visibleRows(5600, 560, 56)).toEqual({ start: 90, end: 120 });
  // The list can start below the top of the viewport, under a header.
  expect(visibleRows(-40, 560, 56)).toEqual({ start: 0, end: 20 });
});
