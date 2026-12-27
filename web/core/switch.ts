import type { DirtyStrategy, SwitchPreview, SwitchTarget } from '../shared/model';
import { describeTarget } from '../shared/switchTarget';
import { git, gitRaw, LOG_FORMAT, parseLog, parseStatus, type GitContext } from './git';
import { native } from './native';
import { parseOperation } from './repoState';

const resolve = async (ctx: GitContext, ref: string): Promise<string> =>
  (await git(ctx, ['rev-parse', '--verify', '-q', ref], { allowFailure: true })).trim();

export const previewSwitch = async (ctx: GitContext): Promise<SwitchPreview> => {
  const status = parseStatus(await git(ctx, ['status', '--porcelain=v2', '--branch', '-z']));
  const detached = status.detached && status.head !== null;
  const [orphaned, tags, previous] = await Promise.all([
    detached ? git(ctx, ['log', `--format=${LOG_FORMAT}`, 'HEAD', '--not', '--branches', '--tags', '--remotes']) : '',
    detached ? git(ctx, ['tag', '--points-at', 'HEAD']) : '',
    // Echoes "@{-1}" back when there is nothing to resolve, and a SHA or nothing when it was a detached HEAD.
    git(ctx, ['rev-parse', '--symbolic-full-name', '@{-1}'], { allowFailure: true }),
  ]);
  return {
    dirty: status.changes.some((c) => c.worktree !== 'untracked'),
    orphaned: parseLog(orphaned),
    tags: tags.split('\n').filter(Boolean),
    previousBranch: /^refs\/heads\/(.+)$/.exec(previous.trim())?.[1] ?? null,
  };
};

/** `^{commit}` peels annotated tags. The dash check stands in for --end-of-options, which rev-parse mishandles before Git 2.30. */
const verifyCommit = async (ctx: GitContext, rev: string): Promise<string> => {
  const sha = rev.startsWith('-') ? '' : await resolve(ctx, `${rev}^{commit}`);
  if (!sha) throw new Error(`"${rev}" is not a branch, tag or commit in this repository`);
  return sha;
};

/** The trailing `--` keeps a branch from being read as a file of the same name. */
const branchArgs = async (ctx: GitContext, name: string): Promise<string[]> => {
  if (await resolve(ctx, `refs/heads/${name}`)) return ['checkout', name, '--'];
  const local = name.slice(name.indexOf('/') + 1);
  if (await resolve(ctx, `refs/heads/${local}`)) return ['checkout', local, '--'];
  return ['checkout', '--track', `refs/remotes/${name}`];
};

export const switchTo = async (ctx: GitContext, gitDir: string, target: SwitchTarget, strategy: DirtyStrategy): Promise<void> => {
  const operation = parseOperation(await native.readGitState(gitDir));
  if (operation && operation.kind !== 'squash') throw new Error(`Finish or abort the ${operation.kind} in progress first`);

  // Resolved before stashing, so a bad target never touches the working copy.
  const args =
    target.kind === 'branch' ? await branchArgs(ctx, target.name) : ['checkout', '--detach', await verifyCommit(ctx, target.rev), '--'];

  let stash = '';
  if (strategy === 'stash') {
    const before = await resolve(ctx, 'refs/stash');
    await git(ctx, ['stash', 'push', '--include-untracked', '-m', `Balzar: before switching to ${describeTarget(target)}`]);
    const after = await resolve(ctx, 'refs/stash');
    if (after !== before) stash = after;
  }

  try {
    await git(ctx, args);
  } catch (error) {
    if (stash && (await gitRaw(ctx, ['stash', 'pop', '--index'])).code !== 0) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${reason}\n\nYour changes could not be put back and are still in the latest stash.`);
    }
    throw error;
  }
};
