import { beforeEach, expect, test } from 'bun:test';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { git, type GitContext } from '../../web/core/git';
import { addWorktreeArgs, listWorktrees, lockWorktree, parseWorktrees, removeWorktree } from '../../web/core/worktrees';
import { makeRepo } from './harness';

let ctx: GitContext;
let path: string;
const out = async (cwd: string, ...args: string[]) => (await git({ ...ctx, cwd }, args)).trim();
const list = () => listWorktrees(ctx, true);
const added = async () => (await list()).find((w) => !w.main)!;

beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  await writeFile(join(ctx.cwd, 'a'), 'a\n');
  await git(ctx, ['add', '.']);
  await git(ctx, ['commit', '-q', '-m', 'one']);
  await git(ctx, ['branch', 'feature/x']);
  // Inside the repository's temporary folder, but ignored, so that the harness cleans it up.
  await writeFile(join(ctx.cwd, '.git/info/exclude'), 'linked*\n');
  path = join(await out(ctx.cwd, 'rev-parse', '--show-toplevel'), 'linked è');
});

test('lists the repository and its worktrees, without the ones Balzar makes for itself', async () => {
  await git(ctx, addWorktreeArgs(path, 'feature/x'));
  await git(ctx, ['worktree', 'add', '-q', '--detach', join(ctx.cwd, '.git/balzar/worktrees/tmp')]);
  const worktrees = await list();
  expect(worktrees.map((w) => [w.branch, w.main, w.missing])).toEqual([
    ['main', true, false],
    ['feature/x', false, false],
  ]);
  expect(worktrees[1]!.path).toBe(path);
  expect(await listWorktrees(ctx, false)).toEqual(worktrees);
});

test('can start a new branch from another', async () => {
  await git(ctx, addWorktreeArgs(path, 'hotfix', 'main'));
  expect(await out(path, 'branch', '--show-current')).toBe('hotfix');
});

test('removes a clean worktree and keeps its branch', async () => {
  await git(ctx, addWorktreeArgs(path, 'feature/x'));
  expect(await removeWorktree(ctx, await added(), false)).toBe('removed');
  expect(await list()).toHaveLength(1);
  expect(await out(ctx.cwd, 'branch', '--list', 'feature/x')).toBe('feature/x');
});

test('does not lose changes, or commits on no branch, unless told to', async () => {
  await git(ctx, addWorktreeArgs(path, 'feature/x'));
  await writeFile(join(path, 'new'), 'x\n');
  expect(await removeWorktree(ctx, await added(), false)).toBe('has-changes');
  await out(path, 'checkout', '-q', '--detach');
  await out(path, 'add', '.');
  await out(path, 'commit', '-q', '-m', 'detached');
  expect(await removeWorktree(ctx, await added(), false)).toBe('has-commits');
  expect(await list()).toHaveLength(2);
  expect(await removeWorktree(ctx, await added(), true)).toBe('removed');
  expect(await list()).toHaveLength(1);
});

test('locks, and forgets a worktree whose folder is gone', async () => {
  await git(ctx, addWorktreeArgs(path, 'feature/x'));
  await lockWorktree(ctx, path, true);
  expect((await added()).locked).toBe(true);
  await lockWorktree(ctx, path, false);
  await rm(path, { recursive: true });
  expect(await added()).toMatchObject({ locked: false, missing: true });
  expect(await removeWorktree(ctx, await added(), false)).toBe('removed');
  expect(await list()).toHaveLength(1);
});

test('a bare repository is not a worktree one can open', () => {
  expect(parseWorktrees('worktree /srv/a.git\0bare\0\0worktree /w\0HEAD abc\0detached\0\0', '\0')).toEqual([
    { path: '/w', head: 'abc', branch: null, main: false, locked: false, missing: false },
  ]);
});
