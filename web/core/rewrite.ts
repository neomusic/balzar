import type { RewriteEntry, RewriteRange } from '../shared/model';
import { git, type GitContext } from './git';
import type { Env } from './native';
import { describeRange } from './rebase';
import { isAncestor, resolveRef, verifyCommit } from './revisions';

/** The steps travel in an environment variable, and Windows gives all of them 32 KB together. */
const MAX_COMMITS = 150;

const parentOf = (ctx: GitContext, hash: string): Promise<string> => resolveRef(ctx, `${hash}^`);

/** The commits from `from` to HEAD, as long as they are a straight line. */
export const readRewriteRange = async (ctx: GitContext, from: string, supportsUpdateRefs: boolean): Promise<RewriteRange> => {
  const [first, branch] = await Promise.all([
    verifyCommit(ctx, from),
    git(ctx, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFailure: true }),
  ]);
  if (!(await isAncestor(ctx, first, 'HEAD'))) throw new Error(`${first.slice(0, 7)} is not part of the current branch`);
  const base = await parentOf(ctx, first);
  const range = await describeRange(ctx, base ? `${base}..HEAD` : 'HEAD', branch.trim(), supportsUpdateRefs);
  if (range.merges) throw new Error('There is a merge commit after this one, and history can only be edited in a straight line');
  if (range.commits.length > MAX_COMMITS) throw new Error(`Only the last ${MAX_COMMITS} commits can be edited`);
  return { commits: range.commits.reverse(), published: range.published, stackedBranches: range.stackedBranches };
};

/**
 * The todo list for `git rebase -i`. A message is kept as a blob until the step that uses it, since
 * the rebase may stop, and be resumed, long before it gets there.
 */
export const renderTodo = (
  entries: readonly RewriteEntry[],
  messageBlobs: ReadonlyMap<string, string>,
  branches: ReadonlyMap<string, readonly string[]>,
): string => {
  const lines: string[] = [];
  let blob: string | undefined;
  let moved: string[] = [];
  const closeGroup = () => {
    // `--only` with no paths changes the message alone. The hooks ran when the commit was made.
    if (blob) {
      lines.push(`exec git cat-file blob ${blob} | git commit --amend --only --no-verify --allow-empty --quiet --cleanup=whitespace -F -`);
    }
    lines.push(...moved.map((name) => `update-ref refs/heads/${name}`));
    blob = undefined;
    moved = [];
  };
  for (const { hash, action } of entries) {
    if (action === 'pick' || action === 'edit') {
      closeGroup();
      blob = messageBlobs.get(hash);
    }
    lines.push(`${action} ${hash}`);
    moved.push(...(branches.get(hash) ?? []));
  }
  closeGroup();
  return `${lines.join('\n')}\n`;
};

const check = (entries: readonly RewriteEntry[], commits: RewriteRange['commits'], base: string): void => {
  const known = new Set(commits.map((c) => c.hash));
  const same =
    entries.length === known.size && new Set(entries.map((e) => e.hash)).size === known.size && entries.every((e) => known.has(e.hash));
  if (!same) throw new Error('The branch has changed in the meantime. Start again from its current commits.');
  const first = entries.find((e) => e.action !== 'drop');
  if (!first && !base) throw new Error('At least one commit has to stay');
  if (first?.action === 'fixup') throw new Error('The first commit has none before it to be squashed into');
};

const branchTips = async (ctx: GitContext, names: readonly string[]): Promise<Map<string, string[]>> => {
  const tips = new Map<string, string[]>();
  for (const name of names) {
    const hash = await resolveRef(ctx, `refs/heads/${name}`);
    tips.set(hash, [...(tips.get(hash) ?? []), name]);
  }
  return tips;
};

/**
 * Prepares `git rebase -i` with these steps, oldest first. Git runs its sequence editor through a
 * shell, on Windows too, so a function is enough to hand the list over.
 */
export const rewriteCommand = async (
  ctx: GitContext,
  entries: readonly RewriteEntry[],
  options: { autostash: boolean; updateRefs: boolean },
  supportsUpdateRefs: boolean,
): Promise<{ args: string[]; env: Env }> => {
  // The range is as long as the list, whatever order that is now in.
  const recent = await git(ctx, ['rev-list', '--topo-order', `--max-count=${entries.length}`, 'HEAD']);
  const first = recent.trim().split('\n').at(-1)!;
  const range = await readRewriteRange(ctx, first, supportsUpdateRefs);
  const base = await parentOf(ctx, first);
  check(entries, range.commits, base);

  const blobs = new Map<string, string>();
  for (const { hash, message } of entries) {
    if (message !== undefined) blobs.set(hash, (await git(ctx, ['hash-object', '-w', '--stdin'], { input: message })).trim());
  }
  const updateRefs = options.updateRefs && supportsUpdateRefs;
  const todo = renderTodo(entries, blobs, await branchTips(ctx, updateRefs ? range.stackedBranches : []));
  return {
    args: [
      'rebase',
      '--interactive',
      '--no-autosquash',
      // Otherwise Continue would go past a message that could not be written, say because signing failed.
      '--reschedule-failed-exec',
      options.autostash ? '--autostash' : '--no-autostash',
      ...(supportsUpdateRefs ? [updateRefs ? '--update-refs' : '--no-update-refs'] : []),
      ...(base ? ['--end-of-options', base] : ['--root']),
    ],
    env: { BALZAR_TODO: todo, GIT_SEQUENCE_EDITOR: `f() { printf '%s' "$BALZAR_TODO" >"$1"; }; f` },
  };
};
