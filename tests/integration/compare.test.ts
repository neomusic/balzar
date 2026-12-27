import { beforeEach, expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compare, compareCommits } from '../../web/core/compare';
import { git, type GitContext } from '../../web/core/git';
import { makeRepo } from './harness';

let ctx: GitContext;
const LONG = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n') + '\n';
const write = (name: string, content: string) => writeFile(join(ctx.cwd, name), content);
const commit = async (message: string) => {
  await git(ctx, ['add', '--all']);
  await git(ctx, ['commit', '-q', '-m', message]);
};

/** topic renames and edits a file; main has moved on in another one. */
beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  await write('old.txt', LONG);
  await write('other.txt', 'one\n');
  await commit('base');
  await git(ctx, ['checkout', '-q', '-b', 'topic']);
  await git(ctx, ['mv', 'old.txt', 'new.txt']);
  await write('new.txt', `${LONG}added\n`);
  await commit('rename');
  await git(ctx, ['checkout', '-q', 'main']);
  await write('other.txt', 'two\n');
  await commit('main moves');
});

test('since divergence leaves out what only the other side changed', async () => {
  const request = { from: 'main', to: 'topic' };
  expect(await compare(ctx, { ...request, sinceDivergence: true })).not.toContain('other.txt');
  expect(await compare(ctx, { ...request, sinceDivergence: false })).toContain('other.txt');
});

test('a single file is followed through a rename', async () => {
  const diff = await compare(ctx, { from: 'main', to: 'topic', sinceDivergence: true, path: 'new.txt' });
  expect(diff).toContain('rename from old.txt');
  expect(diff).toContain('+added');
  expect(diff).not.toContain('+line 0');
});

test('compares with the working copy, whatever prefixes the user configured', async () => {
  await git(ctx, ['config', 'diff.noprefix', 'true']);
  await write('other.txt', 'three\n');
  const diff = await compare(ctx, { from: 'topic', to: null, sinceDivergence: false, path: 'other.txt' });
  expect(diff).toContain('diff --git a/other.txt b/other.txt');
  expect(diff).toContain('+three');
});

test('lists the commits of each side, and rejects what is not a commit', async () => {
  const { incoming, outgoing } = await compareCommits(ctx, 'main', 'topic');
  expect([incoming.map((c) => c.subject), outgoing.map((c) => c.subject)]).toEqual([['rename'], ['main moves']]);
  await expect(compare(ctx, { from: '--output=x', to: null, sinceDivergence: false })).rejects.toThrow('is not a branch');
});
