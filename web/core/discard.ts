import { git, parseStatus, type GitContext } from './git';
import type { FilesSnapshot } from './undo';

/**
 * Throws away unstaged changes, and returns what the files held. The copy goes through an index of
 * its own, reused every time, because the user's must not notice.
 */
export const discardChanges = async (ctx: GitContext, gitDir: string, paths: readonly string[]): Promise<FilesSnapshot> => {
  const status = parseStatus(await git(ctx, ['status', '--porcelain=v2', '-z', '--untracked-files=all', '--', ...paths]));
  const changes = status.changes.filter((c) => c.worktree !== 'unmodified');
  const untracked = changes.filter((c) => c.worktree === 'untracked').map((c) => c.path);
  const tracked = changes.filter((c) => c.worktree !== 'untracked').map((c) => c.path);
  const present = changes.filter((c) => c.worktree !== 'deleted').map((c) => c.path);

  const scratch: GitContext = { ...ctx, env: { ...ctx.env, GIT_INDEX_FILE: `${gitDir}/balzar-undo.index` } };
  await git(scratch, ['read-tree', '--empty']);
  if (present.length) await git(scratch, ['add', '--force', '--', ...present]);
  const tree = (await git(scratch, ['write-tree'])).trim();

  // Apart, because `checkout` does nothing at all when one of the paths is untracked.
  if (tracked.length) await git(ctx, ['checkout', '--', ...tracked]);
  if (untracked.length) await git(ctx, ['clean', '-f', '-q', '--', ...untracked]);
  return { tree, paths: [...tracked, ...untracked] };
};
