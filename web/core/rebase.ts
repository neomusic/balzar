import type { RebaseOptions, RebasePreview } from '../shared/model';
import { git, LOG_FORMAT, parseLog, type GitContext } from './git';
import { predictConflicts } from './merge';
import { isAncestor, verifyCommit } from './revisions';

/** Both switches are spelled out even when off, so `rebase.autoStash` and `rebase.updateRefs` cannot contradict the dialog. */
export const rebaseArgs = (onto: string, options: RebaseOptions, supportsUpdateRefs: boolean): string[] => [
  'rebase',
  options.autostash ? '--autostash' : '--no-autostash',
  ...(supportsUpdateRefs ? [options.updateRefs ? '--update-refs' : '--no-update-refs'] : []),
  ...(options.rebaseMerges ? ['--rebase-merges'] : []),
  '--end-of-options',
  onto,
];

const lines = (raw: string): string[] => raw.split('\n').filter(Boolean);

export const previewRebase = async (ctx: GitContext, onto: string, branch: string, supportsUpdateRefs: boolean): Promise<RebasePreview> => {
  await verifyCommit(ctx, onto);
  const range = `${onto}..${branch}`;
  const [log, unpublished, heads, fastForward, conflicts] = await Promise.all([
    git(ctx, ['log', `--format=${LOG_FORMAT}`, '--topo-order', range]),
    git(ctx, ['rev-list', range, '--not', '--remotes']),
    supportsUpdateRefs ? git(ctx, ['for-each-ref', '--format=%(objectname) %(refname:short)', 'refs/heads']) : '',
    isAncestor(ctx, branch, onto),
    predictConflicts(ctx, onto, branch),
  ]);
  const commits = parseLog(log);
  const local = new Set(lines(unpublished));
  const inRange = new Set(commits.map((c) => c.hash));
  const stackedBranches = lines(heads).flatMap((line) => {
    const space = line.indexOf(' ');
    const name = line.slice(space + 1);
    return inRange.has(line.slice(0, space)) && name !== branch ? [name] : [];
  });
  return {
    commits: commits.filter((c) => c.parents.length < 2),
    merges: commits.filter((c) => c.parents.length > 1).length,
    published: commits.filter((c) => !local.has(c.hash)).length,
    relation: fastForward ? 'fast-forward' : (await isAncestor(ctx, onto, branch)) ? 'up-to-date' : 'diverged',
    conflicts: fastForward ? [] : conflicts,
    stackedBranches,
  };
};
