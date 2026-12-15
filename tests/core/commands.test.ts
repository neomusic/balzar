import { expect, test } from 'bun:test';
import { checkMessage } from '../../web/shared/defaults';
import {GIT_DEFAULTS, EDITOR_DEFAULTS} from './../../web/config'
import { fetchArgs, pullArgs, pushArgs, stashApplyArgs, stashSaveArgs } from '../../web/core/commands';

test('defaults match the reference client: plain fetch, merge pull, branch-only push', () => {
  expect(fetchArgs(GIT_DEFAULTS)).toEqual(['fetch', '--progress']);
  expect(pullArgs(GIT_DEFAULTS)).toEqual(['pull', '--progress', '--no-rebase']);
  expect(pushArgs(GIT_DEFAULTS, 'main', true)).toEqual([['push', '--progress']]);
  expect(stashSaveArgs(GIT_DEFAULTS, '')).toEqual(['stash', 'push']);
  expect(stashApplyArgs(GIT_DEFAULTS, 2)).toEqual(['stash', 'apply', 'stash@{2}']);
});

test('enabled options add their flags', () => {
  const all = { ...GIT_DEFAULTS, fetchAllRemotes: true, fetchPrune: true, fetchAllTags: true, pullRebase: true, pushAllTags: true };
  expect(fetchArgs(all)).toEqual(['fetch', '--progress', '--all', '--prune', '--tags']);
  expect(pullArgs(all)).toContain('--rebase');
  expect(pushArgs(all, 'feature', false)).toEqual([
    ['push', '--progress', '--set-upstream', 'origin', 'feature'],
    ['push', '--progress', '--tags'],
  ]);
  expect(stashSaveArgs({ ...GIT_DEFAULTS, stashIncludeUntracked: true }, 'wip')).toEqual([
    'stash',
    'push',
    '--include-untracked',
    '-m',
    'wip',
  ]);
  expect(stashApplyArgs({ ...GIT_DEFAULTS, applyStashDelete: true }, 0)[1]).toBe('pop');
});

test('commit message limits are 50 for the subject and 72 for body lines', () => {
  const ok = checkMessage(`${'a'.repeat(50)}\n\n${'b'.repeat(72)}`, EDITOR_DEFAULTS);
  expect(ok).toEqual({ subjectLength: 50, subjectTooLong: false, longBodyLines: [] });
  const long = checkMessage(`${'a'.repeat(51)}\n\nshort\n${'b'.repeat(73)}`, EDITOR_DEFAULTS);
  expect(long.subjectTooLong).toBe(true);
  expect(long.longBodyLines).toEqual([4]);
});
