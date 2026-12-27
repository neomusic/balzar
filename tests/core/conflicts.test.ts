import { describe, expect, test } from 'bun:test';
import { conflictSides, parseLeftoverMarkers } from '../../web/core/conflicts';

test('leftover markers are told apart from whitespace warnings', () => {
  const raw = [
    'src/a b.ts:2: leftover conflict marker',
    'src/a b.ts:4: leftover conflict marker',
    'c.ts:9: trailing whitespace.',
    '+foo ',
    'd.ts:1: leftover conflict marker',
  ].join('\n');
  expect(parseLeftoverMarkers(raw)).toEqual(['src/a b.ts', 'd.ts']);
});

describe('conflictSides', () => {
  const names = { incoming: 'abc1234', onto: 'main' };

  test('a merge names the branch being merged', () => {
    expect(conflictSides({ kind: 'merge', message: "Merge branch 'feature/login'" }, 'main', names)).toEqual({
      ours: 'main',
      theirs: 'feature/login',
    });
    expect(conflictSides({ kind: 'merge', message: "Merge remote-tracking branch 'origin/x' into y" }, 'y', names).theirs).toBe('origin/x');
  });

  test('a pull tells the remote branch from the local one of the same name', () => {
    const message = "Merge branch 'main' of github.com:me/repo";
    expect(conflictSides({ kind: 'merge', message }, 'main', names)).toEqual({ ours: 'main', theirs: 'main from remote' });
  });

  test('in a rebase "theirs" is the user\'s own commit', () => {
    expect(conflictSides({ kind: 'rebase' }, null, names)).toEqual({ ours: 'main', theirs: 'your abc1234' });
  });

  test('cherry-pick, revert, and conflicts with no operation behind them', () => {
    expect(conflictSides({ kind: 'cherry-pick' }, 'main', names).theirs).toBe('abc1234');
    expect(conflictSides({ kind: 'revert' }, 'main', names).theirs).toBe('revert of abc1234');
    expect(conflictSides(null, 'main', { incoming: '', onto: '' }).theirs).toBe('incoming changes');
  });
});
