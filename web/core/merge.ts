import type { MergeOptions, MergePreview } from '../shared/model';
import { git, gitRaw, type GitContext } from './git';

export const mergeArgs = (source: string, options: MergeOptions): string[] => {
  const message = options.message.trim();
  const takesMessage = options.strategy === 'default' || options.strategy === 'no-ff';
  return [
    'merge',
    '--no-edit',
    ...(options.strategy === 'default' ? [] : [`--${options.strategy}`]),
    ...(options.autostash ? ['--autostash'] : []),
    ...(options.allowUnrelated ? ['--allow-unrelated-histories'] : []),
    ...(message && takesMessage ? ['-m', message] : []),
    '--end-of-options',
    source,
  ];
};

/** `merge-tree --write-tree` does the real merge in memory: 0 is clean, 1 conflicts. Git before 2.38 rejects the flag. */
const predictConflicts = async (ctx: GitContext, into: string, source: string): Promise<string[] | null> => {
  const result = await gitRaw(ctx, ['merge-tree', '--write-tree', '--name-only', '--no-messages', into, source]);
  if (result.code === 0) return [];
  if (result.code !== 1) return null;
  const [_tree, ...paths] = result.stdout.split('\n').filter(Boolean);
  return paths;
};

const describeSource = async (ctx: GitContext, source: string): Promise<string> => {
  const full = (await git(ctx, ['rev-parse', '--symbolic-full-name', source], { allowFailure: true })).trim();
  if (full.startsWith('refs/heads/')) return `branch '${source}'`;
  if (full.startsWith('refs/remotes/')) return `remote-tracking branch '${source}'`;
  if (full.startsWith('refs/tags/')) return `tag '${source}'`;
  return `commit '${source}'`;
};

export const previewMerge = async (ctx: GitContext, source: string, into: string): Promise<MergePreview> => {
  const known = !source.startsWith('-') && (await gitRaw(ctx, ['rev-parse', '--verify', '-q', `${source}^{commit}`])).code === 0;
  if (!known) throw new Error(`"${source}" is not a branch, tag or commit in this repository`);

  const isAncestor = async (a: string, b: string) => (await gitRaw(ctx, ['merge-base', '--is-ancestor', a, b])).code === 0;
  const [base, count, configured, name] = await Promise.all([
    git(ctx, ['merge-base', into, source], { allowFailure: true }),
    git(ctx, ['rev-list', '--count', `${into}..${source}`]),
    git(ctx, ['config', '--get', 'merge.ff'], { allowFailure: true }),
    describeSource(ctx, source),
  ]);
  const ff = configured.trim().toLowerCase();
  const common = {
    incoming: Number(count.trim()),
    defaultMessage: `Merge ${name}`,
    configuredFf: ff === 'only' ? ('only' as const) : ['false', 'no', 'off', '0'].includes(ff) ? ('never' as const) : null,
  };

  if (!base.trim()) return { ...common, relation: 'unrelated', conflicts: null };
  if (await isAncestor(source, into)) return { ...common, relation: 'up-to-date', conflicts: [] };
  if (await isAncestor(into, source)) return { ...common, relation: 'fast-forward', conflicts: [] };
  return { ...common, relation: 'diverged', conflicts: await predictConflicts(ctx, into, source) };
};

/** Moves a branch that is not checked out; Git refuses anything but a fast-forward, and a branch open in any worktree. */
export const fastForwardBranch = async (ctx: GitContext, branch: string, source: string): Promise<void> => {
  await git(ctx, ['fetch', '.', `${source}:refs/heads/${branch}`]);
};
