import { beforeEach, describe, expect, test } from 'bun:test';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { markResolved, readConflictContext, resolutionArgs, unmergedPaths } from '../../web/core/conflicts';
import { absoluteGitDir, git, gitRaw, parseStatus, type GitContext } from '../../web/core/git';
import { native } from '../../web/core/native';
import { continueOperation } from '../../web/core/operations';
import { parseOperation } from '../../web/core/repoState';
import type { ConflictSide } from '../../web/shared/model';
import { parseDiff } from '../../web/ui/repo/diff/parseDiff';
import { makeRepo } from './harness';

let ctx: GitContext;

const write = (name: string, content: string) => writeFile(join(ctx.cwd, name), content);
const read = (name: string) => readFile(join(ctx.cwd, name), 'utf8').catch(() => null);
const out = async (...args: string[]) => (await git(ctx, args)).trim();
const status = async () => parseStatus(await git(ctx, ['status', '--porcelain=v2', '--branch', '-z']));
const operation = async () => parseOperation(await native.readGitState(await absoluteGitDir(ctx)));
const proceed = async (message?: string) => continueOperation(ctx, await absoluteGitDir(ctx), (await operation())!, message);
const commitAll = async (message: string) => {
  await git(ctx, ['add', '-A']);
  await git(ctx, ['commit', '-q', '-m', message]);
};

/** main and side disagree on edit.txt, and each deletes a file the other one edits. */
beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  for (const name of ['edit.txt', 'main-deletes.txt', 'side-deletes.txt']) await write(name, 'base\n');
  await commitAll('base');
  await git(ctx, ['checkout', '-q', '-b', 'side']);
  await write('edit.txt', 'side\n');
  await write('main-deletes.txt', 'side\n');
  await rm(join(ctx.cwd, 'side-deletes.txt'));
  await commitAll('side change');
  await git(ctx, ['checkout', '-q', 'main']);
  await write('edit.txt', 'main\n');
  await write('side-deletes.txt', 'main\n');
  await rm(join(ctx.cwd, 'main-deletes.txt'));
  await commitAll('main change');
});

const resolveAll = async (side: ConflictSide) => {
  for (const change of (await status()).changes) {
    if (change.conflict) for (const args of resolutionArgs(change.conflict, side, change.path)) await git(ctx, args);
  }
};

describe('taking one side of a merge', () => {
  const expected = {
    ours: { 'edit.txt': 'main\n', 'main-deletes.txt': null, 'side-deletes.txt': 'main\n' },
    theirs: { 'edit.txt': 'side\n', 'main-deletes.txt': 'side\n', 'side-deletes.txt': null },
  };

  for (const side of ['ours', 'theirs'] as const) {
    test(`${side} settles modified and deleted files, and the merge can be concluded`, async () => {
      await gitRaw(ctx, ['merge', 'side']);
      expect((await status()).changes.map((c) => c.conflict)).toEqual(['both-modified', 'deleted-by-us', 'deleted-by-them']);
      await resolveAll(side);
      for (const [name, content] of Object.entries(expected[side])) expect(await read(name)).toBe(content);
      expect((await proceed()).kind).toBe('completed');
      expect(await out('status', '--porcelain')).toBe('');
      expect((await out('log', '-1', '--format=%P')).split(' ')).toHaveLength(2);
    });
  }
});

test('markResolved refuses files with markers until forced, and accepts resolved ones', async () => {
  await gitRaw(ctx, ['merge', 'side']);
  expect(await markResolved(ctx, ['edit.txt'], false)).toEqual(['edit.txt']);
  expect(await unmergedPaths(ctx, ['edit.txt'])).toEqual(['edit.txt']);
  await write('edit.txt', 'both  \n');
  expect(await markResolved(ctx, ['edit.txt'], false)).toEqual([]);
  expect(await unmergedPaths(ctx, ['edit.txt'])).toEqual([]);

  await git(ctx, ['merge', '--abort']);
  await gitRaw(ctx, ['merge', 'side']);
  expect(await markResolved(ctx, ['edit.txt'], true)).toEqual([]);
  expect(await unmergedPaths(ctx, ['edit.txt'])).toEqual([]);
});

test('a rebase names its sides the right way round', async () => {
  const mine = (await out('rev-parse', 'main')).slice(0, 7);
  await gitRaw(ctx, ['rebase', 'side']);
  const context = await readConflictContext(ctx, await operation(), await status(), '');
  expect(context).toEqual({ ours: 'side', theirs: `your ${mine}`, mergeTool: null });
  await resolveAll('theirs');
  expect(await read('edit.txt')).toBe('main\n');
  expect((await proceed()).kind).toBe('completed');
});

test('terminal-only merge tools are not offered', async () => {
  await git(ctx, ['config', 'merge.tool', 'vimdiff']);
  expect((await readConflictContext(ctx, null, await status(), '')).mergeTool).toBeNull();
  await git(ctx, ['config', 'merge.tool', 'meld']);
  expect((await readConflictContext(ctx, null, await status(), '')).mergeTool).toBe('meld');
  expect((await readConflictContext(ctx, null, await status(), 'kdiff3')).mergeTool).toBe('kdiff3');
});

test('a lone cherry-pick finishes with an edited message', async () => {
  await gitRaw(ctx, ['cherry-pick', 'side']);
  await resolveAll('theirs');
  expect((await proceed('my message')).kind).toBe('completed');
  expect(await out('log', '-1', '--format=%s')).toBe('my message');
  expect(await operation()).toBeNull();
});

test('a cherry-pick with more commits queued goes on after an edited message', async () => {
  await git(ctx, ['checkout', '-q', 'side']);
  await write('later.txt', 'later\n');
  await commitAll('later change');
  await git(ctx, ['checkout', '-q', 'main']);
  await gitRaw(ctx, ['cherry-pick', 'side~1', 'side']);
  await resolveAll('theirs');
  expect((await proceed('my message')).kind).toBe('completed');
  expect((await out('log', '-2', '--format=%s')).split('\n')).toEqual(['later change', 'my message']);
});

test('the diff of an unmerged file is readable, markers included', async () => {
  await gitRaw(ctx, ['merge', 'side']);
  const [file] = parseDiff(await git(ctx, ['diff', '--', 'edit.txt']));
  expect(file?.path).toBe('edit.txt');
  expect(file?.hunks[0]?.lines.map((l) => [l.type, l.text])).toEqual([
    ['add', '<<<<<<< HEAD'],
    ['add', 'main'],
    ['add', '======='],
    ['add', 'side'],
    ['add', '>>>>>>> side'],
  ]);
});
