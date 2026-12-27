import type { StashOptions } from '../shared/model';
import { classifyGitError } from './errors';
import { git, gitRaw, parseStatus, type GitContext } from './git';

export const stashSaveArgs = ({ message, includeUntracked, keepIndex, paths }: StashOptions): string[] => [
  'stash',
  'push',
  ...(includeUntracked ? ['--include-untracked'] : []),
  ...(keepIndex ? ['--keep-index'] : []),
  ...(message.trim() ? ['-m', message.trim()] : []),
  ...(paths?.length ? ['--', ...paths] : []),
];

/** Looked up right before each use: `stash@{n}` shifts whenever another stash comes or goes. */
const stashRef = async (ctx: GitContext, sha: string): Promise<string> => {
  const list = await git(ctx, ['stash', 'list', '--format=%H']);
  const index = list.split('\n').indexOf(sha);
  if (index < 0) throw new Error('This stash no longer exists');
  return `stash@{${index}}`;
};

export const dropStash = async (ctx: GitContext, sha: string): Promise<void> => {
  await git(ctx, ['stash', 'drop', '-q', await stashRef(ctx, sha)]);
};

/** Resolves to the files in conflict. Those keep the stash alive even when `drop` asks to delete it. */
export const applyStash = async (ctx: GitContext, sha: string, drop: boolean): Promise<string[]> => {
  const ref = await stashRef(ctx, sha);
  // With --index what was staged stays staged. Git refuses, changing nothing, when it cannot rebuild that.
  if ((await gitRaw(ctx, ['stash', 'apply', '--index', ref])).code !== 0) {
    const args = ['stash', 'apply', ref];
    const result = await gitRaw(ctx, args);
    if (result.code !== 0) {
      const { changes } = parseStatus(await git(ctx, ['status', '--porcelain=v2', '-z']));
      const conflicts = changes.filter((c) => c.conflict).map((c) => c.path);
      if (conflicts.length) return conflicts;
      throw classifyGitError(args, result);
    }
  }
  if (drop) await dropStash(ctx, sha);
  return [];
};

export const showStash = async (ctx: GitContext, sha: string, supportsUntracked: boolean): Promise<string> =>
  git(ctx, ['stash', 'show', '--patch', '--find-renames', ...(supportsUntracked ? ['--include-untracked'] : []), sha]);

/** Checks out a new branch where the stash was made, applies it there and deletes it. */
export const branchFromStash = async (ctx: GitContext, sha: string, name: string): Promise<void> => {
  await git(ctx, ['stash', 'branch', name, await stashRef(ctx, sha)]);
};

/** Git has no rename, so the same commit is stored again, which also moves it to the top. */
export const renameStash = async (ctx: GitContext, sha: string, message: string): Promise<void> => {
  await dropStash(ctx, sha);
  await git(ctx, ['stash', 'store', '-m', message, sha]);
};
