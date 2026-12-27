import { beforeEach, expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { absoluteGitDir, git, readOverview, type GitContext } from '../../web/core/git';
import { applyStash, branchFromStash, dropStash, renameStash, showStash, stashSaveArgs } from '../../web/core/stash';
import { createUndoJournal } from '../../web/core/undo';
import type { StashOptions } from '../../web/shared/model';
import { makeRepo } from './harness';

let ctx: GitContext;
const out = async (...args: string[]) => (await git(ctx, args)).trim();
const write = (name: string, content: string) => writeFile(join(ctx.cwd, name), content);
const save = (options: Partial<StashOptions> = {}) =>
  git(ctx, stashSaveArgs({ message: '', includeUntracked: false, keepIndex: false, ...options }));
const stashes = async () => (await readOverview(ctx, await absoluteGitDir(ctx))).stashes;

beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  await write('a.txt', 'a1\n');
  await write('b.txt', 'b1\n');
  await git(ctx, ['add', '.']);
  await git(ctx, ['commit', '-q', '-m', 'base']);
});

test('stashing some files leaves the others alone, new ones included', async () => {
  await write('a.txt', 'a2\n');
  await write('b.txt', 'b2\n');
  await write('new.txt', 'n\n');
  await save({ message: 'some', includeUntracked: true, paths: ['a.txt', 'new.txt'] });
  expect(await out('status', '--porcelain')).toBe('M b.txt');
  const [stash] = await stashes();
  expect(stash).toMatchObject({ message: 'On main: some', index: 0 });
  expect(Number.isNaN(Date.parse(stash!.date))).toBe(false);
  const diff = await showStash(ctx, stash!.sha, true);
  expect(diff).toContain('new.txt');
  expect(diff).not.toContain('b.txt');
});

test('a stash is found by its commit after others shifted it', async () => {
  await write('a.txt', 'first\n');
  await save({ message: 'first' });
  const first = (await stashes())[0]!;
  await write('b.txt', 'second\n');
  await save({ message: 'second' });
  await dropStash(ctx, first.sha);
  expect((await stashes()).map((s) => s.message)).toEqual(['On main: second']);
  await expect(dropStash(ctx, first.sha)).rejects.toThrow('no longer exists');
});

test('applying keeps what was staged staged', async () => {
  await write('a.txt', 'a2\n');
  await git(ctx, ['add', 'a.txt']);
  await write('b.txt', 'b2\n');
  await save();
  expect(await applyStash(ctx, (await stashes())[0]!.sha, true)).toEqual([]);
  expect(await git(ctx, ['status', '--porcelain'])).toBe('M  a.txt\n M b.txt\n');
  expect(await stashes()).toEqual([]);
});

test('a conflict names the files and keeps the stash, even when asked to delete it', async () => {
  await write('a.txt', 'stashed\n');
  await save();
  await write('a.txt', 'committed\n');
  await git(ctx, ['commit', '-q', '-am', 'clash']);
  expect(await applyStash(ctx, (await stashes())[0]!.sha, true)).toEqual(['a.txt']);
  expect(await stashes()).toHaveLength(1);
});

test('renaming keeps the contents, and a branch can start from a stash', async () => {
  await write('a.txt', 'a2\n');
  await save({ message: 'old' });
  const { sha } = (await stashes())[0]!;
  await renameStash(ctx, sha, 'better name');
  expect((await stashes())[0]).toMatchObject({ sha, message: 'better name' });
  await branchFromStash(ctx, sha, 'topic');
  expect(await out('branch', '--show-current')).toBe('topic');
  expect(await out('status', '--porcelain')).toBe('M a.txt');
});

test('a deleted stash can be brought back, wherever it was in the list', async () => {
  const journal = createUndoJournal();
  await write('a.txt', 'older\n');
  await save({ message: 'older' });
  await write('b.txt', 'newer\n');
  await save({ message: 'newer' });
  const [newer, older] = await stashes();
  await journal.record('p', ctx, 'Delete stash', 'keep', () => dropStash(ctx, older!.sha));
  await journal.undo('p', ctx, await absoluteGitDir(ctx));
  const back = await stashes();
  expect(back.map((s) => s.sha).sort()).toEqual([newer!.sha, older!.sha].sort());
  expect(back.find((s) => s.sha === older!.sha)!.message).toBe('On main: older');
});
