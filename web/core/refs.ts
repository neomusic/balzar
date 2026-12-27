import type { DeleteBranchPreview, NewBranch, NewTag, RefKind } from '../shared/model';
import { git, gitRaw, LOG_FORMAT, parseLog, type GitContext } from './git';
import { resolveRef, verifyCommit } from './revisions';

const PREFIX: Record<RefKind, string> = { branch: 'refs/heads/', tag: 'refs/tags/' };

const exists = async (ctx: GitContext, ref: string): Promise<boolean> =>
  (await gitRaw(ctx, ['show-ref', '--verify', '--quiet', ref])).code === 0;

/** Why a new branch or tag cannot have this name; null when it can. */
export const nameProblem = async (ctx: GitContext, kind: RefKind, name: string): Promise<string | null> => {
  const ref = `${PREFIX[kind]}${name}`;
  // The dash is legal in a ref, but `git branch` and `git tag` refuse it.
  if (name.startsWith('-') || name === 'HEAD' || (await gitRaw(ctx, ['check-ref-format', ref])).code !== 0) {
    return `Git does not allow this ${kind} name`;
  }
  if (await exists(ctx, ref)) return `There is already a ${kind} with this name`;
  return null;
};

/** Starting from a remote branch sets it as the upstream. */
export const createBranch = async (ctx: GitContext, { name, start, checkout }: NewBranch): Promise<void> => {
  if (start) await verifyCommit(ctx, start);
  const tracks = !!start && !(await exists(ctx, `refs/heads/${start}`)) && (await exists(ctx, `refs/remotes/${start}`));
  const track = tracks ? '--track' : '--no-track';
  const from = start ? [start] : [];
  await git(ctx, checkout ? ['checkout', track, '-b', name, ...from] : ['branch', track, '--', name, ...from]);
};

export const renameBranch = async (ctx: GitContext, from: string, to: string): Promise<void> => {
  // Where file names ignore case, Git takes a change of case for a clash with the branch itself.
  const onlyCase = from !== to && from.toLowerCase() === to.toLowerCase();
  await git(ctx, ['branch', onlyCase ? '-M' : '-m', '--', from, to]);
};

export const setUpstream = async (ctx: GitContext, branch: string, upstream: string | null): Promise<void> => {
  await git(ctx, ['branch', upstream ? `--set-upstream-to=${upstream}` : '--unset-upstream', '--', branch]);
};

/** The commits that only these branches keep. */
const keptOnlyBy = async (ctx: GitContext, refs: readonly string[]) =>
  parseLog(await git(ctx, ['log', `--format=${LOG_FORMAT}`, ...refs, '--not', ...refs.map((ref) => `--exclude=${ref}`), '--all', '--']));

export const previewDeleteBranch = async (ctx: GitContext, name: string, remote: boolean): Promise<DeleteBranchPreview> => {
  if (remote) return { upstream: null, lost: await keptOnlyBy(ctx, [`refs/remotes/${name}`]), lostWithUpstream: [] };
  const ref = `refs/heads/${name}`;
  const upstreamRef = (await git(ctx, ['for-each-ref', '--format=%(upstream)', ref])).trim();
  // Still configured after the remote branch is gone.
  const upstream = upstreamRef.startsWith('refs/remotes/') && (await exists(ctx, upstreamRef)) ? upstreamRef : null;
  const [lost, lostWithUpstream] = await Promise.all([keptOnlyBy(ctx, [ref]), upstream ? keptOnlyBy(ctx, [ref, upstream]) : []]);
  return { upstream: upstream?.replace('refs/remotes/', '') ?? null, lost, lostWithUpstream };
};

/** `-D`, because the caller has already shown what would be lost. */
export const deleteBranch = async (ctx: GitContext, name: string): Promise<void> => {
  await git(ctx, ['branch', '-D', '--', name]);
};

/** Splits `origin/feature/x`. Remote names may contain slashes too, so the longest one that fits wins. */
export const splitRemoteBranch = async (ctx: GitContext, name: string): Promise<{ remote: string; branch: string }> => {
  const remotes = (await git(ctx, ['remote'])).split('\n').filter((remote) => remote && name.startsWith(`${remote}/`));
  const remote = remotes.sort((a, b) => b.length - a.length)[0];
  if (!remote) throw new Error(`No remote has a branch called ${name}`);
  return { remote, branch: name.slice(remote.length + 1) };
};

/** The lease keeps it from deleting work pushed after the last fetch. */
export const deleteRemoteBranchArgs = async (ctx: GitContext, remote: string, branch: string): Promise<string[]> => {
  const lease = await resolveRef(ctx, `refs/remotes/${remote}/${branch}`);
  return ['push', `--force-with-lease=refs/heads/${branch}:${lease}`, '--', remote, `:refs/heads/${branch}`];
};

/** Annotated when there is a message, and then signed if the identity signs. */
export const createTag = async (ctx: GitContext, { name, target, message }: NewTag): Promise<void> => {
  const sha = await verifyCommit(ctx, target);
  if (message.trim()) await git(ctx, ['tag', '-a', '--cleanup=whitespace', '-F', '-', '--', name, sha], { input: message });
  // With tag.gpgSign on, Git would ask for a message to sign.
  else await git(ctx, ['-c', 'tag.gpgSign=false', 'tag', '--', name, sha]);
};

export const deleteTag = async (ctx: GitContext, name: string): Promise<void> => {
  await git(ctx, ['tag', '-d', '--', name]);
};

export const pushTagArgs = (remote: string, name: string): string[] => ['push', '--', remote, `refs/tags/${name}`];

export const deleteRemoteTagArgs = (remote: string, name: string): string[] => ['push', '--', remote, `:refs/tags/${name}`];
