import type { RunResult } from './process';

export type GitErrorCode =
  | 'local-changes-overwritten'
  | 'untracked-overwritten'
  | 'not-fully-merged'
  | 'non-fast-forward'
  | 'stale-lease'
  | 'nothing-to-commit'
  | 'unrelated-histories'
  | 'branch-checked-out-elsewhere'
  | 'operation-in-progress'
  | 'unknown';

const RULES: readonly (readonly [RegExp, GitErrorCode])[] = [
  [/Your local changes to the following files would be overwritten/, 'local-changes-overwritten'],
  [/untracked working tree files would be overwritten/, 'untracked-overwritten'],
  [/is not fully merged/, 'not-fully-merged'],
  [/\(non-fast-forward\)|Updates were rejected because the tip/, 'non-fast-forward'],
  [/\(stale info\)/, 'stale-lease'],
  [/nothing to commit/, 'nothing-to-commit'],
  [/refusing to merge unrelated histories/, 'unrelated-histories'],
  [/is already (checked out|used by worktree) at/, 'branch-checked-out-elsewhere'],
  [/You have not concluded your merge|cherry-pick is already in progress|rebase-merge directory/, 'operation-in-progress'],
];

export class GitError extends Error {
  constructor(
    readonly args: readonly string[],
    readonly result: RunResult,
    readonly code: GitErrorCode,
  ) {
    super((result.stderr || result.stdout).trim() || `git ${args[0]} failed with code ${result.code}`);
  }
}

export const classifyGitError = (args: readonly string[], result: RunResult): GitError => {
  const text = `${result.stderr}\n${result.stdout}`;
  return new GitError(args, result, RULES.find(([pattern]) => pattern.test(text))?.[1] ?? 'unknown');
};
