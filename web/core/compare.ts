import type { Commit, CompareRequest } from '../shared/model';
import { git, LOG_FORMAT, parseLog, type GitContext } from './git';
import { verifyCommit } from './revisions';

const COMMIT_LIMIT = 500;

/** Both names of a file that was renamed between the two sides, since a diff limited to one shows it as new. */
const pathsOf = async (ctx: GitContext, range: readonly string[], path: string): Promise<string[]> => {
  const fields = (await git(ctx, ['diff', '--name-status', '--find-renames', '-z', ...range, '--'])).split('\0');
  for (let i = 0; i < fields.length - 1;) {
    const renamed = /^[RC]/.test(fields[i]!);
    if (renamed && fields[i + 2] === path) return [fields[i + 1]!, path];
    i += renamed ? 3 : 2;
  }
  return [path];
};

export const compare = async (ctx: GitContext, { from, to, sinceDivergence, path }: CompareRequest): Promise<string> => {
  const base = await verifyCommit(ctx, from);
  const tip = to === null ? null : await verifyCommit(ctx, to);
  const range = tip === null ? [base] : sinceDivergence ? [`${base}...${tip}`] : [base, tip];
  const paths = path ? await pathsOf(ctx, range, path) : [];
  return git(ctx, ['diff', '--no-ext-diff', '--find-renames', ...range, '--', ...paths]);
};

/** The commits each side has and the other does not. */
export const compareCommits = async (ctx: GitContext, from: string, to: string): Promise<{ incoming: Commit[]; outgoing: Commit[] }> => {
  const [base, tip] = await Promise.all([verifyCommit(ctx, from), verifyCommit(ctx, to)]);
  const only = async (range: string) => parseLog(await git(ctx, ['log', `--format=${LOG_FORMAT}`, `-n${COMMIT_LIMIT}`, range, '--']));
  const [incoming, outgoing] = await Promise.all([only(`${base}..${tip}`), only(`${tip}..${base}`)]);
  return { incoming, outgoing };
};
