import { beforeEach, describe, expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { absoluteGitDir, git, gitRaw, type GitContext } from '../../web/core/git';
import { fastForwardBranch, mergeArgs, previewMerge } from '../../web/core/merge';
import { continueOperation, runStateful } from '../../web/core/operations';
import type { MergeOptions } from '../../web/shared/model';
import { makeRepo } from './harness';

let ctx: GitContext;

const out = async (...args: string[]) => (await git(ctx, args)).trim();
const commit = async (name: string, content: string, message: string) => {
  await writeFile(join(ctx.cwd, name), content);
  await git(ctx, ['add', name]);
  await git(ctx, ['commit', '-q', '-m', message]);
};
const merge = async (source: string, options: Partial<MergeOptions> = {}) => {
  const args = mergeArgs(source, { strategy: 'default', message: '', autostash: false, allowUnrelated: false, ...options });
  return runStateful(ctx, await absoluteGitDir(ctx), args, () => gitRaw(ctx, args));
};
const parents = async () => (await out('log', '-1', '--format=%P')).split(' ').length;

/** main and `clash` both change f.txt, `clean` adds a file, `ahead` sits on top of main. */
beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  await commit('f.txt', 'base\n', 'base');
  await git(ctx, ['checkout', '-q', '-b', 'clash']);
  await commit('f.txt', 'clash\n', 'clash');
  await git(ctx, ['checkout', '-q', '-b', 'clean', 'main']);
  await commit('new.txt', 'new\n', 'clean');
  await git(ctx, ['checkout', '-q', 'main']);
  await commit('f.txt', 'main\n', 'main');
  await git(ctx, ['checkout', '-q', '-b', 'ahead']);
  await commit('g.txt', 'g\n', 'ahead');
  await git(ctx, ['checkout', '-q', 'main']);
});

test('mergeArgs maps every strategy, and drops a message no commit would carry', () => {
  const base = { message: ' hi ', autostash: true, allowUnrelated: true };
  expect(mergeArgs('x', { ...base, strategy: 'default' })).toEqual([
    'merge',
    '--no-edit',
    '--autostash',
    '--allow-unrelated-histories',
    '-m',
    'hi',
    '--end-of-options',
    'x',
  ]);
  expect(mergeArgs('x', { ...base, strategy: 'no-ff' })).toContain('--no-ff');
  for (const strategy of ['ff-only', 'squash'] as const) {
    const args = mergeArgs('x', { ...base, strategy });
    expect(args).toContain(`--${strategy}`);
    expect(args).not.toContain('-m');
  }
});

describe('previewMerge', () => {
  test('tells every relation apart and leaves the repository alone', async () => {
    const before = await out('for-each-ref');
    expect(await previewMerge(ctx, 'ahead', 'main')).toMatchObject({ relation: 'fast-forward', incoming: 1, conflicts: [] });
    expect(await previewMerge(ctx, 'main', 'ahead')).toMatchObject({ relation: 'up-to-date', incoming: 0 });
    expect(await previewMerge(ctx, 'clean', 'main')).toMatchObject({ relation: 'diverged', conflicts: [] });
    expect(await previewMerge(ctx, 'clash', 'main')).toMatchObject({
      relation: 'diverged',
      conflicts: ['f.txt'],
      defaultMessage: "Merge branch 'clash'",
    });
    expect(await out('for-each-ref')).toBe(before);
    expect(await out('status', '--porcelain')).toBe('');
  });

  test('spots unrelated histories, a configured merge.ff and an unknown source', async () => {
    await git(ctx, ['config', 'merge.ff', 'only']);
    await git(ctx, ['checkout', '-q', '--orphan', 'other']);
    await git(ctx, ['commit', '-q', '-m', 'other root']);
    expect(await previewMerge(ctx, 'other', 'main')).toMatchObject({ relation: 'unrelated', configuredFf: 'only' });
    expect(previewMerge(ctx, 'nope', 'main')).rejects.toThrow('is not a branch, tag or commit');
    expect(previewMerge(ctx, '--all', 'main')).rejects.toThrow('is not a branch, tag or commit');
  });
});

describe('merging', () => {
  test('a diverged merge commits with two parents and the given message', async () => {
    expect((await merge('clean', { message: 'Bring clean in' })).kind).toBe('completed');
    expect(await parents()).toBe(2);
    expect(await out('log', '-1', '--format=%s')).toBe('Bring clean in');
  });

  test('no-ff makes a commit where the default would fast-forward', async () => {
    await merge('ahead', { strategy: 'no-ff' });
    expect(await parents()).toBe(2);
  });

  test('the predicted conflicts are the ones that happen', async () => {
    expect(await merge('clash')).toMatchObject({ kind: 'stopped', conflicts: ['f.txt'] });
  });

  test('a squash stages one change, whose message comes from Git', async () => {
    expect((await merge('clean', { strategy: 'squash' })).kind).toBe('completed');
    expect(await out('diff', '--cached', '--name-only')).toBe('new.txt');
    await continueOperation(ctx, await absoluteGitDir(ctx), { kind: 'squash' }, 'Squashed clean');
    expect(await parents()).toBe(1);
    expect(await out('log', '-1', '--format=%s')).toBe('Squashed clean');
  });

  test('autostash carries uncommitted changes across', async () => {
    await writeFile(join(ctx.cwd, 'f.txt'), 'dirty\n');
    await merge('clean', { autostash: true });
    expect(await out('status', '--porcelain')).toBe('M f.txt');
    expect(await out('stash', 'list')).toBe('');
  });
});

test('fastForwardBranch moves another branch only when it can fast-forward and is not checked out', async () => {
  await git(ctx, ['branch', 'behind', 'main']);
  await fastForwardBranch(ctx, 'behind', 'ahead');
  expect(await out('rev-parse', 'behind')).toBe(await out('rev-parse', 'ahead'));
  expect(fastForwardBranch(ctx, 'clash', 'clean')).rejects.toThrow();
  expect(fastForwardBranch(ctx, 'main', 'ahead')).rejects.toThrow();
});
