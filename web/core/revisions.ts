import { git, gitRaw, type GitContext } from './git';

/** The SHA a ref points at, or an empty string. */
export const resolveRef = async (ctx: GitContext, ref: string): Promise<string> =>
  (await git(ctx, ['rev-parse', '--verify', '-q', ref], { allowFailure: true })).trim();

/** `^{commit}` peels annotated tags. The dash check stands in for --end-of-options, which rev-parse mishandles before Git 2.30. */
export const verifyCommit = async (ctx: GitContext, rev: string): Promise<string> => {
  const sha = rev.startsWith('-') ? '' : await resolveRef(ctx, `${rev}^{commit}`);
  if (!sha) throw new Error(`"${rev}" is not a branch, tag or commit in this repository`);
  return sha;
};

export const isAncestor = async (ctx: GitContext, ancestor: string, descendant: string): Promise<boolean> =>
  (await gitRaw(ctx, ['merge-base', '--is-ancestor', ancestor, descendant])).code === 0;

/** Whether HEAD holds commits that would be out of reach once it moves elsewhere. */
export const hasUnreachableHead = async (ctx: GitContext): Promise<boolean> =>
  (await git(ctx, ['rev-list', '-n1', 'HEAD', '--not', '--branches', '--tags', '--remotes'])) !== '';
