import { beforeEach, describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { absoluteGitDir, git, gitRaw, type GitContext } from '../../web/core/git';
import { runStateful } from '../../web/core/operations';
import { applicationOrder, applyWithoutCommitting, cherryPickArgs, cherryPickOnto, missingFrom, revertArgs } from '../../web/core/pick';
import { previewReset } from '../../web/core/reset';
import type { PickOptions } from '../../web/shared/model';
import { makeRepo } from './harness';

let ctx: GitContext;
const sha: Record<string, string> = {};

const NONE: PickOptions = { recordOrigin: false, noCommit: false };
const out = async (...args: string[]) => (await git(ctx, args)).trim();
const write = (name: string, content: string) => writeFile(join(ctx.cwd, name), content);
const commit = async (name: string, content: string, message: string) => {
  await write(name, content);
  await git(ctx, ['add', name]);
  await git(ctx, ['commit', '-q', '-m', message]);
  sha[message] = await out('rev-parse', 'HEAD');
};
const run = async (args: string[]) => runStateful(ctx, await absoluteGitDir(ctx), args, () => gitRaw(ctx, args));
const subjects = async (range: string) => (await out('log', '--format=%s', range)).split('\n');

/** main <- base; topic adds one, two and a change that clashes with main. */
beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  await commit('f.txt', 'base\n', 'base');
  await git(ctx, ['checkout', '-q', '-b', 'topic']);
  await commit('1.txt', '1\n', 'one');
  await commit('2.txt', '2\n', 'two');
  await commit('f.txt', 'topic\n', 'clash');
  await git(ctx, ['checkout', '-q', 'main']);
  await commit('f.txt', 'main\n', 'main moves');
});

test('arguments: every option, and the parent only for merges', () => {
  expect(cherryPickArgs(['a', 'b'], { recordOrigin: true, noCommit: true, mainline: 1 })).toEqual([
    'cherry-pick',
    '-x',
    '--no-commit',
    '-m',
    '1',
    '--end-of-options',
    'a',
    'b',
  ]);
  expect(revertArgs(['a'], { ...NONE, recordOrigin: true })).toEqual(['revert', '--no-edit', '--end-of-options', 'a']);
});

test('picks go oldest first whatever order they are selected in, their common ancestor included', async () => {
  expect(await applicationOrder(ctx, [sha['clash']!, sha['one']!, sha['two']!])).toEqual([sha['one']!, sha['two']!, sha['clash']!]);
  const mixed = await applicationOrder(ctx, [sha['two']!, sha['main moves']!]);
  expect(mixed.sort()).toEqual([sha['two']!, sha['main moves']!].sort());
});

test('commits the branch already has are left out, and asking only for those is an error', async () => {
  expect(await missingFrom(ctx, 'main', [sha['one']!, sha['base']!])).toEqual([sha['one']!]);
  expect(missingFrom(ctx, 'main', [sha['base']!])).rejects.toThrow('main already has it');
});

test('a pick that turns out empty stops without conflicts', async () => {
  await commit('1.txt', '1\n', 'same as one');
  expect(await run(cherryPickArgs([sha['one']!], NONE))).toMatchObject({ kind: 'stopped', conflicts: [] });
});

describe('applying without committing', () => {
  test('stages the changes and opens no operation', async () => {
    await applyWithoutCommitting(ctx, cherryPickArgs([sha['one']!], { ...NONE, noCommit: true }));
    expect(await out('status', '--porcelain')).toBe('A  1.txt');
    expect(await out('log', '-1', '--format=%s')).toBe('main moves');
  });

  test('a conflict names the files and leaves no queue behind', async () => {
    const args = cherryPickArgs([sha['one']!, sha['clash']!], { ...NONE, noCommit: true });
    await expect(applyWithoutCommitting(ctx, args)).rejects.toThrow('conflict in f.txt');
    expect(existsSync(join(await absoluteGitDir(ctx), 'sequencer'))).toBe(false);
  });
});

describe('cherry-picking onto a branch that is not checked out', () => {
  const worktrees = async () => (await out('worktree', 'list')).split('\n').length;

  test('advances it and leaves the working copy alone', async () => {
    await git(ctx, ['branch', 'release', sha['base']!]);
    await write('f.txt', 'dirty\n');
    await write('untracked.txt', 'x\n');
    const before = await out('status', '--porcelain');
    const result = await cherryPickOnto(ctx, 'release', [sha['two']!, sha['one']!], { ...NONE, recordOrigin: true });
    expect(result.kind).toBe('completed');
    expect(await subjects('release')).toEqual(['two', 'one', 'base']);
    expect(await out('log', '-1', '--format=%b', 'release')).toContain(`cherry picked from commit ${sha['two']}`);
    expect(await out('status', '--porcelain')).toBe(before);
    expect(await out('rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    expect(await worktrees()).toBe(1);
  });

  test('a conflict undoes everything, earlier picks included', async () => {
    await git(ctx, ['branch', 'release', 'main']);
    expect(await cherryPickOnto(ctx, 'release', [sha['one']!, sha['clash']!], NONE)).toEqual({
      kind: 'needs-checkout',
      conflicts: ['f.txt'],
    });
    expect(await out('rev-parse', 'release')).toBe(await out('rev-parse', 'main'));
    expect(await worktrees()).toBe(1);
  });

  test('changes that are already there are reported as such', async () => {
    await git(ctx, ['checkout', '-q', '-b', 'release', 'main']);
    await commit('1.txt', '1\n', 'same as one');
    await git(ctx, ['checkout', '-q', 'main']);
    expect(cherryPickOnto(ctx, 'release', [sha['one']!], NONE)).rejects.toThrow('already contains these changes');
  });
});

describe('revert', () => {
  test('several commits revert newest first', async () => {
    await git(ctx, ['checkout', '-q', 'topic']);
    const order = (await applicationOrder(ctx, [sha['one']!, sha['two']!])).reverse();
    expect((await run(revertArgs(order, NONE))).kind).toBe('completed');
    expect(await subjects('-2')).toEqual(['Revert "one"', 'Revert "two"']);
  });

  test('a merge is reverted against the chosen parent', async () => {
    await git(ctx, ['checkout', '-q', '-b', 'side', sha['base']!]);
    await commit('side.txt', 's\n', 'side');
    await git(ctx, ['checkout', '-q', 'main']);
    await git(ctx, ['merge', '-q', '--no-edit', 'side']);
    expect((await run(revertArgs(['HEAD'], { ...NONE, mainline: 1 }))).kind).toBe('completed');
    expect(await out('diff', '--name-only', sha['main moves']!, 'HEAD')).toBe('');
  });

  test('a conflicting revert stops', async () => {
    await commit('f.txt', 'later\n', 'later');
    expect(await run(revertArgs([sha['main moves']!], NONE))).toMatchObject({
      kind: 'stopped',
      operation: { kind: 'revert' },
      conflicts: ['f.txt'],
    });
  });
});

describe('previewReset', () => {
  test('tells what leaves the branch and what nothing else would reach', async () => {
    await git(ctx, ['checkout', '-q', 'topic']);
    await git(ctx, ['tag', 'keep', sha['two']!]);
    const preview = await previewReset(ctx, 'topic', sha['base']!);
    expect(preview.removed.map((c) => c.subject)).toEqual(['clash', 'two', 'one']);
    expect(preview).toMatchObject({ relation: 'back', orphaned: 1, published: 0, target: sha['base']! });
  });

  test('recognises moving forward and staying put', async () => {
    await git(ctx, ['branch', 'behind', sha['base']!]);
    expect(await previewReset(ctx, 'behind', 'topic')).toMatchObject({ relation: 'forward', ahead: 3, removed: [] });
    expect(await previewReset(ctx, 'topic', 'topic')).toMatchObject({ relation: 'same' });
  });
});
