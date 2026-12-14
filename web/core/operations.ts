import type { OperationOutcome } from '../shared/model';
import { classifyGitError } from './errors';
import { git, parseStatus, type GitContext } from './git';
import { native } from './native';
import type { RunResult } from './process';
import { parseOperation } from './repoState';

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
