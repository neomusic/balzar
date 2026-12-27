import { git, parseStatus, type GitContext } from './git';
import { snapshotFiles, type FilesSnapshot } from './undo';

/** Throws away unstaged changes, and returns what the files held. */
export const discardChanges = async (ctx: GitContext, gitDir: string, paths: readonly string[]): Promise<FilesSnapshot> => {
  const status = parseStatus(await git(ctx, ['status', '--porcelain=v2', '-z', '--untracked-files=all', '--', ...paths]));
  // What is in a submodule is up to that repository.
  const changes = status.changes.filter((c) => c.worktree !== 'unmodified' && !c.submodule);
  const untracked = changes.filter((c) => c.worktree === 'untracked').map((c) => c.path);
  const tracked = changes.filter((c) => c.worktree !== 'untracked').map((c) => c.path);

  return snapshotFiles(ctx, gitDir, [...tracked, ...untracked], async () => {
    // Apart, because `checkout` does nothing at all when one of the paths is untracked.
    if (tracked.length) await git(ctx, ['checkout', '--', ...tracked]);
    if (untracked.length) await git(ctx, ['clean', '-f', '-q', '--', ...untracked]);
  });
};
