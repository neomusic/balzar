import type { ForcePushPreview, GitBehaviour, PushTo } from '../shared/model';
import { git, LOG_FORMAT, parseLog, type GitContext } from './git';
import { resolveRef } from './revisions';

interface PushTarget {
  remote: string;
  /** What the branch is called there. */
  remoteBranch: string;
  hasUpstream: boolean;
}

const config = async (ctx: GitContext, key: string): Promise<string> =>
  (await git(ctx, ['config', '--get', key], { allowFailure: true })).trim();

const currentBranch = async (ctx: GitContext): Promise<string> =>
  (await git(ctx, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFailure: true })).trim();

const upstreamOf = async (ctx: GitContext, branch: string): Promise<PushTarget | null> => {
  const [remote, merge] = await Promise.all([config(ctx, `branch.${branch}.remote`), config(ctx, `branch.${branch}.merge`)]);
  // A branch that tracks another local one has "." for a remote.
  if (!remote || remote === '.' || !merge) return null;
  return { remote, remoteBranch: merge.replace(/^refs\/heads\//, ''), hasUpstream: true };
};

/** The current branch's remote, or the one Git would push to, or the only one there is; null when nothing decides. */
export const defaultRemote = async (ctx: GitContext): Promise<string | null> => {
  const branch = await currentBranch(ctx);
  const upstream = branch ? await upstreamOf(ctx, branch) : null;
  if (upstream) return upstream.remote;
  const [preferred, list] = await Promise.all([config(ctx, 'remote.pushDefault'), git(ctx, ['remote'])]);
  const remotes = list.split('\n').filter(Boolean);
  if (remotes.includes(preferred)) return preferred;
  if (remotes.includes('origin')) return 'origin';
  return remotes.length === 1 ? remotes[0]! : null;
};

export const pushTarget = async (ctx: GitContext, branch: string): Promise<PushTarget> => {
  const upstream = await upstreamOf(ctx, branch);
  if (upstream) return upstream;
  const remote = await defaultRemote(ctx);
  if (!remote) throw new Error('Balzar cannot tell which remote to push to. Add one, or set remote.pushDefault if there are several.');
  return { remote, remoteBranch: branch, hasUpstream: false };
};

/**
 * `lease` is the commit the remote branch is expected to be at, which turns the push into a forced
 * one that the server refuses if anyone has pushed there since. A plain `--force` is never used.
 */
export const pushArgs = (behaviour: GitBehaviour, branch: string, target: PushTarget, lease?: string): string[][] => {
  const destination = `refs/heads/${target.remoteBranch}`;
  const push = [
    'push',
    '--progress',
    ...(target.hasUpstream ? [] : ['--set-upstream']),
    ...(lease ? [`--force-with-lease=${destination}:${lease}`] : []),
    '--',
    target.remote,
    `refs/heads/${branch}:${destination}`,
  ];
  return behaviour.pushAllTags ? [push, ['push', '--progress', '--tags', '--', target.remote]] : [push];
};

/** To a chosen place rather than the upstream. Never forced. */
export const pushToArgs = ({ branch, remote, remoteBranch, setUpstream }: PushTo): string[] => [
  'push',
  '--progress',
  ...(setUpstream ? ['--set-upstream'] : []),
  '--',
  remote,
  `refs/heads/${branch}:refs/heads/${remoteBranch}`,
];

/** What a forced push of the current branch would throw away on the remote, as of the last fetch. */
export const previewForcePush = async (ctx: GitContext): Promise<ForcePushPreview> => {
  const branch = await currentBranch(ctx);
  const target = branch ? await upstreamOf(ctx, branch) : null;
  const lease = target ? await resolveRef(ctx, `refs/remotes/${target.remote}/${target.remoteBranch}`) : '';
  if (!target || !lease) throw new Error('This branch is not on a remote yet, so there is nothing to overwrite');
  const overwritten = parseLog(await git(ctx, ['log', `--format=${LOG_FORMAT}`, `HEAD..${lease}`]));
  return { branch, remote: target.remote, remoteBranch: target.remoteBranch, lease, overwritten };
};
