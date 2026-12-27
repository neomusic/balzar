import { beforeEach, describe, expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { GitError } from '../../web/core/errors';
import { absoluteGitDir, git, type GitContext } from '../../web/core/git';
import { previewSwitch, switchTo } from '../../web/core/switch';
import type { DirtyStrategy, SwitchTarget } from '../../web/shared/model';
import { makeRepo } from './harness';

let ctx: GitContext;
let first: string;

const write = (name: string, content: string) => writeFile(join(ctx.cwd, name), content);
const read = (name: string) => readFile(join(ctx.cwd, name), 'utf8');
const out = async (...args: string[]) => (await git(ctx, args)).trim();
const commit = async (name: string, content: string, message: string) => {
  await write(name, content);
  await git(ctx, ['add', name]);
  await git(ctx, ['commit', '-q', '-m', message]);
  return out('rev-parse', 'HEAD');
};
const go = async (target: SwitchTarget, strategy: DirtyStrategy = 'bring') => switchTo(ctx, await absoluteGitDir(ctx), target, strategy);
const failure = (action: Promise<unknown>) =>
  action.then(
    () => null,
    (error: unknown) => error,
  );
const headName = () => out('rev-parse', '--abbrev-ref', 'HEAD');

beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  await write('other.txt', 'same\n');
  await git(ctx, ['add', '.']);
  first = await commit('f.txt', 'one\n', 'first');
  await commit('f.txt', 'two\n', 'second');
});

describe('switchTo', () => {
  test('detaches on a commit and goes back to a branch', async () => {
    await go({ kind: 'commit', rev: first });
    expect(await headName()).toBe('HEAD');
    expect(await out('rev-parse', 'HEAD')).toBe(first);
    await go({ kind: 'branch', name: 'main' });
    expect(await headName()).toBe('main');
  });

  test('detaches on an annotated tag, even next to a file of the same name', async () => {
    await git(ctx, ['tag', '-a', 'v1', '-m', 'v1', first]);
    await write('v1', 'a file');
    await go({ kind: 'commit', rev: 'refs/tags/v1' });
    expect(await out('rev-parse', 'HEAD')).toBe(first);
  });

  test('checks out a branch that shares its name with a file', async () => {
    await git(ctx, ['branch', 'f.txt', first]);
    await go({ kind: 'branch', name: 'f.txt' });
    expect(await headName()).toBe('f.txt');
  });

  test('creates a tracking branch from a remote one', async () => {
    await git(ctx, ['remote', 'add', 'origin', ctx.cwd]);
    await git(ctx, ['branch', 'feat/x', first]);
    await git(ctx, ['fetch', '-q', 'origin']);
    await git(ctx, ['branch', '-D', 'feat/x']);
    await go({ kind: 'branch', name: 'origin/feat/x' });
    expect(await headName()).toBe('feat/x');
    expect(await out('rev-parse', '--abbrev-ref', '@{upstream}')).toBe('origin/feat/x');
  });

  test('bring carries compatible changes along', async () => {
    await write('other.txt', 'edited\n');
    await go({ kind: 'commit', rev: first });
    expect(await read('other.txt')).toBe('edited\n');
  });

  test('bring refuses conflicting changes and leaves them alone', async () => {
    await write('f.txt', 'mine\n');
    const error = await failure(go({ kind: 'commit', rev: first }));
    expect(error).toBeInstanceOf(GitError);
    expect((error as GitError).code).toBe('local-changes-overwritten');
    expect(await read('f.txt')).toBe('mine\n');
    expect(await headName()).toBe('main');
  });

  test('stash leaves a clean working copy and a named stash, untracked files included', async () => {
    await write('f.txt', 'mine\n');
    await write('new.txt', 'new\n');
    await go({ kind: 'commit', rev: first }, 'stash');
    expect(await out('status', '--porcelain')).toBe('');
    expect(await out('stash', 'list', '--format=%gs')).toBe(`On main: Balzar: before switching to ${first.slice(0, 7)}`);
  });

  test('a checkout that fails after stashing puts everything back, index included', async () => {
    await write('f.txt', 'staged\n');
    await git(ctx, ['add', 'f.txt']);
    await write('other.txt', 'unstaged\n');
    const before = await out('status', '--porcelain');
    await git(ctx, ['branch', 'busy', first]);
    const worktree = `${ctx.cwd}-worktree`;
    await git(ctx, ['worktree', 'add', '-q', worktree, 'busy']);
    try {
      const error = await failure(go({ kind: 'branch', name: 'busy' }, 'stash'));
      expect((error as GitError).code).toBe('branch-checked-out-elsewhere');
      expect(await out('status', '--porcelain')).toBe(before);
      expect(await out('stash', 'list')).toBe('');
    } finally {
      await git(ctx, ['worktree', 'remove', '--force', worktree]);
    }
  });

  test('an unknown or dash-prefixed revision fails before anything is stashed', async () => {
    await write('f.txt', 'mine\n');
    for (const rev of ['nope', '--all']) {
      expect(String(await failure(go({ kind: 'commit', rev }, 'stash')))).toContain('is not a branch, tag or commit');
    }
    expect(await out('stash', 'list')).toBe('');
    expect(await read('f.txt')).toBe('mine\n');
  });

  test('is refused while a merge is open', async () => {
    await git(ctx, ['checkout', '-q', '-b', 'side', first]);
    await commit('f.txt', 'side\n', 'side');
    await git(ctx, ['merge', 'main'], { allowFailure: true });
    expect(String(await failure(go({ kind: 'branch', name: 'main' })))).toContain('merge in progress');
  });
});

describe('previewSwitch', () => {
  test('a clean branch has nothing to ask about', async () => {
    expect(await previewSwitch(ctx)).toEqual({ dirty: false, orphaned: [], tags: [], previousBranch: null });
  });

  test('untracked files alone do not make it dirty', async () => {
    await write('new.txt', 'new\n');
    expect((await previewSwitch(ctx)).dirty).toBe(false);
    await write('f.txt', 'mine\n');
    expect((await previewSwitch(ctx)).dirty).toBe(true);
  });

  test('lists commits only a detached HEAD reaches, and the branch to go back to', async () => {
    await go({ kind: 'commit', rev: first });
    await commit('a.txt', 'a', 'orphan one');
    await commit('b.txt', 'b', 'orphan two');
    await git(ctx, ['tag', 'here', first]);
    const preview = await previewSwitch(ctx);
    expect(preview.orphaned.map((c) => c.subject)).toEqual(['orphan two', 'orphan one']);
    expect(preview.previousBranch).toBe('main');
    expect(preview.tags).toEqual([]);
  });

  test('names the tags at a detached HEAD', async () => {
    await git(ctx, ['tag', 'v1', first]);
    await go({ kind: 'commit', rev: first });
    expect((await previewSwitch(ctx)).tags).toEqual(['v1']);
  });

  test('offers no previous branch when the last stop was detached or has been deleted', async () => {
    await go({ kind: 'commit', rev: first });
    await go({ kind: 'commit', rev: 'main' });
    expect((await previewSwitch(ctx)).previousBranch).toBeNull();
    await git(ctx, ['checkout', '-q', '-b', 'gone']);
    await go({ kind: 'branch', name: 'main' });
    await git(ctx, ['branch', '-D', 'gone']);
    expect((await previewSwitch(ctx)).previousBranch).toBeNull();
  });
});
