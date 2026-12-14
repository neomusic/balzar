import { expect, test } from 'bun:test';
import { classifyGitError, type GitErrorCode } from '../../web/core/errors';
import type { RunResult } from '../../web/core/process';

const failed = (stderr: string, stdout = ''): RunResult => ({ code: 1, stdout, stderr });

const CASES: readonly [GitErrorCode, RunResult][] = [
  [
    'local-changes-overwritten',
    failed(
      'error: Your local changes to the following files would be overwritten by checkout:\n\tREADME.md\n' +
        'Please commit your changes or stash them before you switch branches.\nAborting',
    ),
  ],
  [
    'untracked-overwritten',
    failed(
      'error: The following untracked working tree files would be overwritten by merge:\n\tnotes.txt\n' +
        'Please move or remove them before you merge.\nAborting',
    ),
  ],
  [
    'not-fully-merged',
    failed("error: The branch 'feature' is not fully merged.\nIf you are sure you want to delete it, run 'git branch -D feature'."),
  ],
  [
    'non-fast-forward',
    failed(
      ' ! [rejected]        main -> main (non-fast-forward)\n' +
        "error: failed to push some refs to 'origin'\n" +
        'hint: Updates were rejected because the tip of your current branch is behind',
    ),
  ],
  ['stale-lease', failed(' ! [rejected]        main -> main (stale info)\n' + "error: failed to push some refs to 'origin'")],
  ['nothing-to-commit', failed('', 'On branch main\nnothing to commit, working tree clean')],
  ['unrelated-histories', failed('fatal: refusing to merge unrelated histories')],
  ['branch-checked-out-elsewhere', failed("fatal: 'feature' is already checked out at '/repos/other-worktree'")],
  [
    'operation-in-progress',
    failed('error: You have not concluded your merge (MERGE_HEAD exists).\nPlease, commit your changes before you merge.'),
  ],
];

for (const [code, result] of CASES) {
  test(`classifies "${code}"`, () => {
    expect(classifyGitError(['status'], result).code).toBe(code);
  });
}

test('falls back to "unknown" when nothing matches', () => {
  const error = classifyGitError(['status'], failed('fatal: not a git repository'));
  expect(error.code).toBe('unknown');
  expect(error.message).toBe('fatal: not a git repository');
});

test('falls back to a generic message when both streams are empty', () => {
  const error = classifyGitError(['status'], { code: 128, stdout: '', stderr: '' });
  expect(error.message).toBe('git status failed with code 128');
});
