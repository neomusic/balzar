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

export const describeRange = async (ctx: GitContext, range: string, branch: string, supportsUpdateRefs: boolean) => {
  const [log, unpublished, heads] = await Promise.all([
    git(ctx, ['log', `--format=${LOG_FORMAT}`, '--topo-order', range]),
    git(ctx, ['rev-list', range, '--not', '--remotes']),
    supportsUpdateRefs ? git(ctx, ['for-each-ref', '--format=%(objectname) %(refname:lstrip=2)', 'refs/heads']) : '',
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
    stackedBranches,
  };
};

export const previewRebase = async (ctx: GitContext, onto: string, branch: string, supportsUpdateRefs: boolean): Promise<RebasePreview> => {
  await verifyCommit(ctx, onto);
  const [range, fastForward, conflicts] = await Promise.all([
    describeRange(ctx, `${onto}..${branch}`, branch, supportsUpdateRefs),
    isAncestor(ctx, branch, onto),
    predictConflicts(ctx, onto, branch),
  ]);
  return {
    ...range,
    relation: fastForward ? 'fast-forward' : (await isAncestor(ctx, onto, branch)) ? 'up-to-date' : 'diverged',
    conflicts: fastForward ? [] : conflicts,
  };
};
