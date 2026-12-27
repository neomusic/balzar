import { beforeEach, describe, expect, test } from 'bun:test';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { absoluteGitDir, git, gitRaw, type GitContext } from '../../web/core/git';
import { runStateful } from '../../web/core/operations';
import { previewRebase, rebaseArgs } from '../../web/core/rebase';
import type { RebaseOptions } from '../../web/shared/model';
import { makeRepo } from './harness';

let ctx: GitContext;

const out = async (...args: string[]) => (await git(ctx, args)).trim();
const commit = async (name: string, content: string, message: string) => {
  await writeFile(join(ctx.cwd, name), content);
  await git(ctx, ['add', name]);
  await git(ctx, ['commit', '-q', '-m', message]);
};
const OFF: RebaseOptions = { autostash: false, updateRefs: false, rebaseMerges: false };
const rebase = async (onto: string, options: Partial<RebaseOptions> = {}) => {
  const args = rebaseArgs(onto, { ...OFF, ...options }, true);
  return runStateful(ctx, await absoluteGitDir(ctx), args, () => gitRaw(ctx, args));
};

/** topic is two commits off base, with `stacked` on the first of them; main has moved on. */
beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  await commit('f.txt', 'base\n', 'base');
  await git(ctx, ['checkout', '-q', '-b', 'topic']);
  await commit('a.txt', 'a\n', 'topic one');
  await git(ctx, ['branch', 'stacked']);
  await commit('b.txt', 'b\n', 'topic two');
  await git(ctx, ['checkout', '-q', 'main']);
  await commit('f.txt', 'main\n', 'main moves');
  await git(ctx, ['checkout', '-q', 'topic']);
});

test('rebaseArgs states its switches even when they are off', () => {
  expect(rebaseArgs('main', OFF, true)).toEqual(['rebase', '--no-autostash', '--no-update-refs', '--end-of-options', 'main']);
  expect(rebaseArgs('main', { autostash: true, updateRefs: true, rebaseMerges: true }, false)).toEqual([
    'rebase',
    '--autostash',
    '--rebase-merges',
    '--end-of-options',
    'main',
  ]);
});

describe('previewRebase', () => {
  test('lists what is rewritten and the branches stacked on it', async () => {
    const preview = await previewRebase(ctx, 'main', 'topic', true);
    expect(preview.commits.map((c) => c.subject)).toEqual(['topic two', 'topic one']);
    expect(preview).toMatchObject({ relation: 'diverged', merges: 0, published: 0, conflicts: [], stackedBranches: ['stacked'] });
  });

  test('counts the commits already on a remote', async () => {
    const remote = `${ctx.cwd}-remote`;
    try {
      await git(ctx, ['init', '-q', '--bare', remote]);
      await git(ctx, ['remote', 'add', 'origin', remote]);
      await git(ctx, ['push', '-q', 'origin', 'stacked:topic']);
      await git(ctx, ['fetch', '-q', 'origin']);
      expect((await previewRebase(ctx, 'main', 'topic', true)).published).toBe(1);
    } finally {
      await rm(remote, { recursive: true, force: true });
    }
  });

  test('tells when there is nothing to do or only a fast-forward', async () => {
    expect((await previewRebase(ctx, 'stacked', 'topic', true)).relation).toBe('up-to-date');
    expect((await previewRebase(ctx, 'topic', 'stacked', true)).relation).toBe('fast-forward');
  });
});

describe('rebasing', () => {
  test('replays the commits onto the new base, and stacked branches only when asked', async () => {
    const stacked = await out('rev-parse', 'stacked');
    expect((await rebase('main')).kind).toBe('completed');
    expect((await out('log', '--format=%s', 'main..topic')).split('\n')).toEqual(['topic two', 'topic one']);
    expect(await out('rev-parse', 'stacked')).toBe(stacked);

    await git(ctx, ['reset', '-q', '--hard', 'ORIG_HEAD']);
    await rebase('main', { updateRefs: true });
    expect(await out('rev-parse', 'stacked')).toBe(await out('rev-parse', 'topic~1'));
  });

  test('stops on the conflicting step, and abort restores the branch', async () => {
    await commit('f.txt', 'topic\n', 'clash');
    const before = await out('rev-parse', 'HEAD');
    expect(await rebase('main')).toMatchObject({
      kind: 'stopped',
      conflicts: ['f.txt'],
      operation: { kind: 'rebase', branch: 'topic', step: { current: 3, total: 3 } },
    });
    await git(ctx, ['rebase', '--abort']);
    expect(await out('rev-parse', 'topic')).toBe(before);
  });
});
