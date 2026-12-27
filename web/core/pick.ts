import type { CherryPickResult, OperationOutcome, PickOptions } from '../shared/model';
import { classifyGitError } from './errors';
import { git, gitRaw, parseStatus, type GitContext } from './git';
import { isAncestor } from './revisions';

const commonArgs = (hashes: readonly string[], options: PickOptions): string[] => [
  ...(options.noCommit ? ['--no-commit'] : []),
  ...(options.mainline ? ['-m', String(options.mainline)] : []),
  '--end-of-options',
  ...hashes,
];

export const cherryPickArgs = (hashes: readonly string[], options: PickOptions): string[] => [
  'cherry-pick',
  ...(options.recordOrigin ? ['-x'] : []),
  ...commonArgs(hashes, options),
];

export const revertArgs = (hashes: readonly string[], options: PickOptions): string[] => [
  'revert',
  '--no-edit',
  ...commonArgs(hashes, options),
];

/**
 * Runs a `--no-commit` pick. Git opens no operation for these, so a conflict leaves nothing to
 * continue or abort, only files to resolve; `--quit` drops the queue it keeps for several commits.
 */
export const applyWithoutCommitting = async (ctx: GitContext, args: readonly string[]): Promise<OperationOutcome> => {
  const result = await gitRaw(ctx, args);
  if (result.code === 0) return { kind: 'completed', output: result.stdout.trim() };
  const conflicts = parseStatus(await git(ctx, ['status', '--porcelain=v2', '-z'])).changes.filter((c) => c.conflict);
  if (conflicts.length === 0) throw classifyGitError(args, result);
  await git(ctx, [args[0]!, '--quit'], { allowFailure: true });
  throw new Error(`The changes conflict in ${conflicts.map((c) => c.path).join(', ')}. Resolve them in the working copy.`);
};

/** Oldest first, following the graph rather than dates. Git applies commits in the order it is given them. */
export const applicationOrder = async (ctx: GitContext, hashes: readonly string[]): Promise<string[]> => {
  if (hashes.length < 2) return [...hashes];
  const wanted = new Set(hashes);
  const base = (await git(ctx, ['merge-base', '--octopus', ...hashes], { allowFailure: true })).trim();
  // The walk stops at the base's parents, since the base may itself be one of the picks.
  const raw = await git(ctx, ['rev-list', '--topo-order', '--reverse', ...hashes, ...(base ? ['--not', `${base}^@`] : [])]);
  return raw.split('\n').filter((hash) => wanted.has(hash));
};

/** The picks `branch` does not have yet, in application order. */
export const missingFrom = async (ctx: GitContext, branch: string, hashes: readonly string[]): Promise<string[]> => {
  const present = await Promise.all(hashes.map((hash) => isAncestor(ctx, hash, branch)));
  const missing = hashes.filter((_, i) => !present[i]);
  if (missing.length === 0) throw new Error(`Nothing to cherry-pick: ${branch} already has ${hashes.length === 1 ? 'it' : 'them'}`);
  return applicationOrder(ctx, missing);
};

const worktreesDir = async (ctx: GitContext): Promise<string> => {
  const dir = (await git(ctx, ['rev-parse', '--git-common-dir'])).trim();
  const absolute = /^([/\\]|[A-Za-z]:)/.test(dir) ? dir : `${ctx.cwd}/${dir}`;
  return `${absolute}/balzar/worktrees`;
};

/**
 * Cherry-picks onto a branch that is not checked out, in a throwaway worktree inside the git dir:
 * the user's working copy is never touched, and signing and hooks run as usual. On a conflict it
 * all rolls back, because a conflict can only be resolved where the user can see it.
 */
export const cherryPickOnto = async (
  ctx: GitContext,
  branch: string,
  hashes: readonly string[],
  options: PickOptions,
): Promise<CherryPickResult> => {
  const picks = await missingFrom(ctx, branch, hashes);
  const dir = `${await worktreesDir(ctx)}/${crypto.randomUUID()}`;
  const worktree: GitContext = { ...ctx, cwd: dir };
  // Without this, `worktree add` would download every LFS file of the branch.
  await git({ ...ctx, env: { ...ctx.env, GIT_LFS_SKIP_SMUDGE: '1' } }, ['worktree', 'add', '--quiet', dir, branch]);
  try {
    const args = cherryPickArgs(picks, { ...options, noCommit: false });
    const result = await gitRaw(worktree, args);
    if (result.code === 0) return { kind: 'completed', output: result.stdout.trim() };
    const status = parseStatus(await git(worktree, ['status', '--porcelain=v2', '-z']));
    const conflicts = status.changes.filter((c) => c.conflict).map((c) => c.path);
    await git(worktree, ['cherry-pick', '--abort'], { allowFailure: true });
    if (conflicts.length > 0) return { kind: 'needs-checkout', conflicts };
    if (/is now empty/.test(result.stderr)) throw new Error(`${branch} already contains these changes`);
    throw classifyGitError(args, result);
  } finally {
    await git(ctx, ['worktree', 'remove', '--force', dir], { allowFailure: true });
  }
};
