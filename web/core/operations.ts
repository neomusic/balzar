import type { OperationInProgress, OperationOutcome } from '../shared/model';
import { classifyGitError } from './errors';
import { git, gitRaw, parseStatus, type GitContext } from './git';
import { native } from './native';
import type { RunResult } from './process';
import { parseOperation } from './repoState';

/** A finished squash only leaves a message behind, so it does not count as an operation to close first. */
export const assertIdle = async (gitDir: string): Promise<void> => {
  const operation = parseOperation(await native.readGitState(gitDir));
  if (operation && operation.kind !== 'squash') throw new Error(`Finish or abort the ${operation.kind} in progress first`);
};

/**
 * Runs a command that may stop half-way (merge, cherry-pick, revert, rebase, am). A non-zero exit
 * is not an error when the repository is now in an operation: that is a stop the user resolves
 * through the banner. Anything else is a real failure and is thrown, classified.
 */
export const runStateful = async (
  ctx: GitContext,
  gitDir: string,
  args: readonly string[],
  exec: () => Promise<RunResult>,
): Promise<OperationOutcome> => {
  const result = await exec();
  const [operation, status] = await Promise.all([
    native.readGitState(gitDir).then(parseOperation),
    git(ctx, ['status', '--porcelain=v2', '-z']).then(parseStatus),
  ]);
  if (operation && (result.code !== 0 || operation.kind !== 'squash')) {
    const conflicts = status.changes.filter((c) => c.conflict).map((c) => c.path);
    return { kind: 'stopped', operation, conflicts };
  }
  if (result.code !== 0) throw classifyGitError(args, result);
  return { kind: 'completed', output: `${result.stdout}${result.stderr}`.trim() };
};

/**
 * Closes the current step. For merge and squash that is a plain commit, which MERGE_HEAD turns into
 * the closing commit of the merge. For cherry-pick and revert an edited message is committed by hand
 * first, and `--continue` runs only if more steps are queued: after a lone one there is nothing left
 * to continue and Git would report an error.
 */
export const continueOperation = async (
  ctx: GitContext,
  gitDir: string,
  operation: OperationInProgress,
  message?: string,
): Promise<OperationOutcome> => {
  const commitArgs = ['commit', '--cleanup=strip', '-F', '-'];
  if (operation.kind === 'merge' || operation.kind === 'squash') {
    const input = message ?? operation.message ?? '';
    return runStateful(ctx, gitDir, commitArgs, () => gitRaw(ctx, commitArgs, { input }));
  }
  if ((operation.kind === 'cherry-pick' || operation.kind === 'revert') && message !== undefined && message !== operation.message) {
    const output = await git(ctx, commitArgs, { input: message });
    if (!('sequencer/todo' in (await native.readGitState(gitDir)))) return { kind: 'completed', output: output.trim() };
  }
  const args = [operation.kind, '--continue'];
  return runStateful(ctx, gitDir, args, () => gitRaw(ctx, args));
};
