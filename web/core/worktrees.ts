import type { RemoveWorktreeResult, Worktree } from '../shared/model';
import { git, type GitContext } from './git';
import { native } from './native';

/** Where cherry-picks onto other branches happen, for a moment and out of sight. */
const TEMPORARY = /[\\/]balzar[\\/]worktrees[\\/]/;

/** The first one is the repository's own folder, unless it is bare and there is nothing to open. */
export const parseWorktrees = (raw: string, separator: string): Worktree[] =>
  raw
    .split(separator + separator)
    .map((block, i) => {
      const fields = new Map(
        block
          .split(separator)
          .filter(Boolean)
          .map((line) => {
            const space = line.indexOf(' ');
            return space < 0 ? ([line, ''] as const) : ([line.slice(0, space), line.slice(space + 1)] as const);
          }),
      );
      return {
        path: fields.get('worktree') ?? '',
        head: fields.get('HEAD') ?? '',
        branch: fields.get('branch')?.replace(/^refs\/heads\//, '') ?? null,
        main: i === 0,
        locked: fields.has('locked'),
        missing: fields.has('prunable'),
        bare: fields.has('bare'),
      };
    })
    .filter((w) => w.path && !w.bare && !TEMPORARY.test(w.path))
    .map(({ bare: _bare, ...worktree }) => worktree);

/** Before Git 2.36 the list is only told apart by newlines. */
export const listWorktrees = async (ctx: GitContext, supportsNul: boolean): Promise<Worktree[]> =>
  parseWorktrees(await git(ctx, ['worktree', 'list', '--porcelain', ...(supportsNul ? ['-z'] : [])]), supportsNul ? '\0' : '\n');

export const addWorktreeArgs = (path: string, branch: string, start?: string): string[] => [
  'worktree',
  'add',
  ...(start === undefined ? [] : ['-b', branch]),
  '--',
  path,
  start ?? branch,
];

/** What removing it would lose for good; ignored files do not count, as for Git. */
const contentsOf = async (ctx: GitContext, { path, branch }: Worktree): Promise<RemoveWorktreeResult> => {
  const inside = { ...ctx, cwd: path };
  if (await git(inside, ['status', '--porcelain'])) return 'has-changes';
  if (branch) return 'removed';
  // Its reflog goes with it, and with that the only way back to these commits.
  const unreachable = await git(inside, ['rev-list', '-n1', 'HEAD', '--not', '--branches', '--tags', '--remotes']);
  return unreachable ? 'has-commits' : 'removed';
};

/** Unless forced, leaves alone a worktree with something in it that exists nowhere else, and says what. */
export const removeWorktree = async (ctx: GitContext, worktree: Worktree, force: boolean): Promise<RemoveWorktreeResult> => {
  if (!force && (await native.pathExists(worktree.path))) {
    const found = await contentsOf(ctx, worktree);
    if (found !== 'removed') return found;
  }
  // Git asks for --force even for a clean one when it has submodules.
  await git(ctx, ['worktree', 'remove', '--force', '--', worktree.path]);
  return 'removed';
};

export const lockWorktree = async (ctx: GitContext, path: string, locked: boolean): Promise<void> => {
  await git(ctx, ['worktree', locked ? 'lock' : 'unlock', '--', path]);
};
