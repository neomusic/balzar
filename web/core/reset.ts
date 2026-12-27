import type { ResetPreview } from '../shared/model';
import { git, LOG_FORMAT, parseLog, type GitContext } from './git';
import { isAncestor, verifyCommit } from './revisions';

const countLines = (raw: string): number => raw.split('\n').filter(Boolean).length;

export const previewReset = async (ctx: GitContext, branch: string, target: string): Promise<ResetPreview> => {
  const sha = await verifyCommit(ctx, target);
  const range = `${sha}..${branch}`;
  const [log, refs, unpublished, forward, ahead] = await Promise.all([
    git(ctx, ['log', `--format=${LOG_FORMAT}`, range]),
    git(ctx, ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/tags', 'refs/remotes']),
    git(ctx, ['rev-list', range, '--not', '--remotes']),
    isAncestor(ctx, branch, sha),
    git(ctx, ['rev-list', '--count', `${branch}..${sha}`]),
  ]);
  const removed = parseLog(log);
  const others = refs.split('\n').filter((ref) => ref && ref !== `refs/heads/${branch}`);
  // Through stdin, because a repository can have more refs than a command line can hold.
  const input = [branch, `^${sha}`, ...others.map((ref) => `^${ref}`)].join('\n');
  const orphaned = removed.length ? countLines(await git(ctx, ['rev-list', '--stdin'], { input })) : 0;
  return {
    target: sha,
    removed,
    orphaned,
    published: removed.length - countLines(unpublished),
    relation: removed.length > 0 ? 'back' : forward && sha !== (await verifyCommit(ctx, branch)) ? 'forward' : 'same',
    ahead: Number(ahead.trim()),
  };
};
