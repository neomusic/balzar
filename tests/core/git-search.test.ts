import { describe, expect, test } from 'bun:test';
import { applySearchFilters, isTruncatedResult, NATIVE_FETCH_CAP, searchHistoryArgs, SEARCH_LIMIT } from '../../web/core/git';
import type { Commit } from '../../web/shared/model';

const commit = (overrides: Partial<Commit>): Commit => ({
  hash: 'h',
  shortHash: 'h',
  treeHash: 't',
  parents: [],
  authorName: 'A',
  authorEmail: 'a@example.com',
  date: '2024-06-15T12:00:00+00:00',
  subject: 's',
  body: '',
  refs: [],
  ...overrides,
});

describe('searchHistoryArgs', () => {
  test('always requests the full format, the search limit, date order, and literal case-insensitive matching', () => {
    const args = searchHistoryArgs({});
    expect(args).toEqual([
      'log',
      `--format=${['%H', '%h', '%T', '%P', '%an', '%ae', '%aI', '%s', '%b', '%D'].join('%x1f')}%x1e`,
      `-n${NATIVE_FETCH_CAP}`,
      '--date-order',
      '--fixed-strings',
      '--regexp-ignore-case',
      '--all',
      '--',
    ]);
  });

  test('adds --author only when an author pattern is given', () => {
    const args = searchHistoryArgs({ author: 'mario' });
    expect(args).toContain('--author=mario');
  });

  test('adds --grep only when a message pattern is given', () => {
    const args = searchHistoryArgs({ message: 'push retry' });
    expect(args).toContain('--grep=push retry');
  });

  test('uses the given ref instead of --all when one is set', () => {
    const args = searchHistoryArgs({ ref: 'origin/main' });
    expect(args.slice(-2)).toEqual(['origin/main', '--']);
    expect(args).not.toContain('--all');
  });

  test('combines author, message and ref together', () => {
    const args = searchHistoryArgs({ author: 'mario', message: 'fix', ref: 'main' });
    expect(args).toContain('--author=mario');
    expect(args).toContain('--grep=fix');
    expect(args.slice(-2)).toEqual(['main', '--']);
  });
});

describe('isTruncatedResult', () => {
  test('is false when neither the native fetch nor the display cap was hit', () => {
    const raw = Array.from({ length: 10 }, () => commit({}));
    expect(isTruncatedResult(raw, raw)).toBe(false);
  });

  test('is true when the native fetch itself hit its cap, even if the filtered result is small', () => {
    const raw = Array.from({ length: NATIVE_FETCH_CAP }, () => commit({}));
    const filtered = raw.slice(0, 3);
    expect(isTruncatedResult(raw, filtered)).toBe(true);
  });

  test('is true when the filtered result exceeds the display cap on its own', () => {
    const raw = Array.from({ length: SEARCH_LIMIT + 10 }, () => commit({}));
    expect(isTruncatedResult(raw, raw)).toBe(true);
  });

  test('is false when the filtered result is exactly at the display cap, not over it', () => {
    const raw = Array.from({ length: SEARCH_LIMIT }, () => commit({}));
    expect(isTruncatedResult(raw, raw)).toBe(false);
  });
});

describe('applySearchFilters', () => {
  // Spaced 2+ weeks apart, well clear of the dateFrom/dateTo boundaries used
  // below (2024-06-10 / 2024-06-20) by 5+ days on both sides — any local
  // timezone the test runs in (UTC-12 to UTC+14) shifts a bare yyyy-mm-dd
  // boundary by at most ~14 hours, nowhere near enough to cross into the
  // next fixture date and flip a result. A boundary a few hours from a
  // fixture date would make this test's pass/fail depend on the runner's
  // timezone.
  const commits = [
    commit({ hash: 'abc123', date: '2024-06-01T12:00:00+00:00' }),
    commit({ hash: 'abcdef', date: '2024-06-15T12:00:00+00:00' }),
    commit({ hash: 'zzz999', date: '2024-06-30T12:00:00+00:00' }),
  ];

  test('with no criteria, returns everything unchanged', () => {
    expect(applySearchFilters(commits, {})).toEqual(commits);
  });

  test('filters by case-insensitive hash prefix', () => {
    const result = applySearchFilters(commits, { hash: 'ABC' });
    expect(result.map((c) => c.hash)).toEqual(['abc123', 'abcdef']);
  });

  test('filters by dateFrom, inclusive of that whole local day', () => {
    const result = applySearchFilters(commits, { dateFrom: '2024-06-10' });
    expect(result.map((c) => c.hash)).toEqual(['abcdef', 'zzz999']);
  });

  test('filters by dateTo, inclusive of that whole local day', () => {
    const result = applySearchFilters(commits, { dateTo: '2024-06-20' });
    expect(result.map((c) => c.hash)).toEqual(['abc123', 'abcdef']);
  });

  test('combines hash and date range with AND', () => {
    const result = applySearchFilters(commits, { hash: 'abc', dateFrom: '2024-06-10' });
    expect(result.map((c) => c.hash)).toEqual(['abcdef']);
  });
});
