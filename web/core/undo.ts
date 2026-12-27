import type { RepoStatus, UndoableAction } from '../shared/model';
import { git, parseStatus, type GitContext } from './git';
import { assertIdle } from './operations';
import { resolveRef } from './revisions';

const MAX_ENTRIES = 20;

/**
 * How HEAD goes back. `soft`, `mixed` and `keep` are the reset that restores it; `hard` also puts
 * back the uncommitted changes a hard reset threw away; `switch` checks out what was checked out before.
 */
type HeadUndo = 'soft' | 'mixed' | 'keep' | 'hard' | 'switch';

/** Files as they were in the working copy, held as a tree so that no ref or log ever shows them. */
export interface FilesSnapshot {
  tree: string;
  /** What the action left behind. */
  after: string;
  paths: string[];
}

interface Snapshot {
  branch: string | null;
  /** Empty before the first commit. */
  head: string;
  /** SHA to message, newest first. */
  stashes: ReadonlyMap<string, string>;
  branches: ReadonlyMap<string, { sha: string; upstream: string }>;
}

interface Entry extends UndoableAction {
  head: HeadUndo;
  before: Snapshot;
  after: Snapshot;
  /** A `git stash create` commit: its tree is the working copy, its second parent the index. */
  uncommitted: string;
  files: FilesSnapshot | null;
}

const takeSnapshot = async (ctx: GitContext): Promise<Snapshot> => {
  const [branch, head, stashList, refs] = await Promise.all([
    git(ctx, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFailure: true }),
    resolveRef(ctx, 'HEAD'),
    git(ctx, ['stash', 'list', '--format=%H %gs'], { allowFailure: true }),
    git(ctx, ['for-each-ref', '--format=%(refname:lstrip=2) %(objectname) %(upstream:short)', 'refs/heads']),
  ]);
  const branches = refs
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [name = '', sha = '', upstream = ''] = line.split(' ');
      return [name, { sha, upstream }] as const;
    });
  const stashes = stashList
    .split('\n')
    .filter(Boolean)
    .map((line) => [line.slice(0, line.indexOf(' ')), line.slice(line.indexOf(' ') + 1)] as const);
  return { branch: branch.trim() || null, head, stashes: new Map(stashes), branches: new Map(branches) };
};

/** Runs `use` on an empty index of its own, always the same one, for work the user's index must not notice. */
export const withScratchIndex = async <T>(ctx: GitContext, gitDir: string, use: (scratch: GitContext) => Promise<T>): Promise<T> => {
  const scratch: GitContext = { ...ctx, env: { ...ctx.env, GIT_INDEX_FILE: `${gitDir}/balzar-undo.index` } };
  await git(scratch, ['read-tree', '--empty']);
  return use(scratch);
};

/** Writes a stored blob to disk, line endings and filters applied, without the user's index noticing. */
export const checkoutBlob = (ctx: GitContext, gitDir: string, mode: string, blob: string, path: string): Promise<void> =>
  withScratchIndex(ctx, gitDir, async (scratch) => {
    await git(scratch, ['update-index', '--add', '--cacheinfo', `${mode},${blob},${path}`]);
    await git(scratch, ['checkout-index', '--force', '--', path]);
  });

/** The files' contents as a tree. Unlike `git add`, `update-index` takes ignored files and missing ones. */
const treeOf = (ctx: GitContext, gitDir: string, paths: readonly string[]): Promise<string> =>
  withScratchIndex(ctx, gitDir, async (scratch) => {
    if (paths.length) await git(scratch, ['update-index', '--add', '--remove', '--', ...paths]);
    return (await git(scratch, ['write-tree'])).trim();
  });

export const snapshotFiles = async (
  ctx: GitContext,
  gitDir: string,
  paths: string[],
  action: () => Promise<void>,
): Promise<FilesSnapshot> => {
  const tree = await treeOf(ctx, gitDir, paths);
  await action();
  return { tree, after: await treeOf(ctx, gitDir, paths), paths };
};

const movedBranches = ({ before, after }: Entry): string[] =>
  [...new Set([...before.branches.keys(), ...after.branches.keys()])].filter(
    (name) => before.branches.get(name)?.sha !== after.branches.get(name)?.sha,
  );

const missingFrom = (some: Snapshot, other: Snapshot) => [...some.stashes].filter(([sha]) => !other.stashes.has(sha));

const restoreHead = async (ctx: GitContext, { head, before, uncommitted }: Entry): Promise<void> => {
  if (head === 'switch') {
    await git(ctx, before.branch ? ['checkout', before.branch, '--'] : ['checkout', '--detach', before.head, '--']);
  } else if (!before.head) {
    await git(ctx, ['update-ref', '-d', 'HEAD']);
  } else if (head === 'hard' && uncommitted) {
    // Two trees, so that Git refuses to write over an untracked file; then the index alone.
    await git(ctx, ['read-tree', '-m', '-u', 'HEAD', `${uncommitted}^{tree}`]);
    await git(ctx, ['reset', '--soft', before.head]);
    await git(ctx, ['read-tree', `${uncommitted}^2^{tree}`]);
    await git(ctx, ['update-index', '-q', '--refresh'], { allowFailure: true });
  } else {
    await git(ctx, ['reset', '-q', `--${head === 'hard' ? 'keep' : head}`, before.head]);
  }
};

const restoreBranch = async (ctx: GitContext, name: string, { before, after }: Entry): Promise<void> => {
  const was = before.branches.get(name);
  const is = after.branches.get(name);
  if (!was) {
    await git(ctx, ['branch', '-D', '--', name]);
    return;
  }
  // The expected old value makes this fail, rather than overwrite, if the branch moves in between.
  await git(ctx, ['update-ref', `refs/heads/${name}`, was.sha, is?.sha ?? '0'.repeat(was.sha.length)]);
  if (!is && was.upstream) await git(ctx, ['branch', `--set-upstream-to=${was.upstream}`, name], { allowFailure: true });
};

const revert = async (ctx: GitContext, gitDir: string, entry: Entry): Promise<void> => {
  const { before, after, uncommitted, files } = entry;
  await assertIdle(gitDir);

  const now = await takeSnapshot(ctx);
  const moved = movedBranches(entry);
  const added = missingFrom(after, before);
  const dropped = missingFrom(before, after);
  const stashesMoved = added.length > 0 || dropped.length > 0;
  const untouched =
    now.head === after.head &&
    now.branch === after.branch &&
    moved.every((name) => now.branches.get(name)?.sha === after.branches.get(name)?.sha) &&
    (!stashesMoved || [...now.stashes.keys()].join() === [...after.stashes.keys()].join()) &&
    (!files || (await treeOf(ctx, gitDir, files.paths)) === files.after);
  if (!untouched) throw new Error(`The repository has changed since "${entry.label}", so it can no longer be undone`);
  if (uncommitted) {
    const status = parseStatus(await git(ctx, ['status', '--porcelain=v2', '-z', '--untracked-files=no']));
    if (status.changes.length) throw new Error('Commit or stash your changes first, because undoing this restores older ones');
  }

  const headMoved = before.head !== after.head || before.branch !== after.branch;
  if (headMoved || uncommitted) await restoreHead(ctx, entry);
  for (const name of moved) {
    const movedWithHead = headMoved && entry.head !== 'switch' && name === before.branch;
    if (!movedWithHead) await restoreBranch(ctx, name, entry);
  }
  if (added.length) await git(ctx, ['stash', 'pop', '--index']);
  for (const [sha, message] of dropped) await git(ctx, ['stash', 'store', '-m', message, sha]);
  if (files) await git(ctx, ['restore', `--source=${files.tree}`, '--worktree', '--', ...files.paths]);
};

/**
 * What Balzar did to each repository, newest last, kept in memory only. An entry compares the
 * repository before and after an action, so undoing covers whatever moved, and refuses as soon as
 * anything else has moved since.
 */
export const createUndoJournal = () => {
  const entries = new Map<string, Entry[]>();
  let nextId = 1;

  const push = (projectId: string, entry: Omit<Entry, 'id'>) => {
    entries.set(projectId, [...(entries.get(projectId) ?? []), { id: nextId++, ...entry }].slice(-MAX_ENTRIES));
  };

  return {
    /** Runs `action` and remembers how to undo it, unless it stopped half-way or changed nothing. */
    record: async <T>(projectId: string, ctx: GitContext, label: string, head: HeadUndo, action: () => Promise<T>): Promise<T> => {
      const before = await takeSnapshot(ctx);
      const uncommitted = head === 'hard' ? (await git(ctx, ['stash', 'create'], { allowFailure: true })).trim() : '';
      const result = await action();
      const stopped = typeof result === 'object' && result !== null && 'kind' in result && result.kind !== 'completed';
      if (stopped) return result;
      const entry = { label, head, before, after: await takeSnapshot(ctx), uncommitted, files: null };
      const { after } = entry;
      const changed =
        uncommitted ||
        before.head !== after.head ||
        before.branch !== after.branch ||
        missingFrom(before, after).length ||
        missingFrom(after, before).length ||
        movedBranches({ id: 0, ...entry }).length;
      if (changed) push(projectId, entry);
      return result;
    },

    recordFiles: async (projectId: string, ctx: GitContext, label: string, files: FilesSnapshot): Promise<void> => {
      const now = await takeSnapshot(ctx);
      push(projectId, { label, head: 'keep', before: now, after: now, uncommitted: '', files });
    },

    /** The action that can be undone right now, if any. */
    latest: (projectId: string, status: RepoStatus): UndoableAction | null => {
      const entry = entries.get(projectId)?.at(-1);
      if (!entry || entry.after.head !== (status.head ?? '') || entry.after.branch !== status.branch) return null;
      return { id: entry.id, label: entry.label };
    },

    undo: async (projectId: string, ctx: GitContext, gitDir: string): Promise<string> => {
      const entry = entries.get(projectId)?.at(-1);
      if (!entry) throw new Error('There is nothing to undo');
      await revert(ctx, gitDir, entry);
      entries.set(projectId, entries.get(projectId)!.slice(0, -1));
      return entry.label;
    },
  };
};
