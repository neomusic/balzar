import { beforeEach, expect, test } from 'bun:test';
import { git, readHistory, type GitContext } from '../../web/core/git';
import { makeRepo } from './harness';

let ctx: GitContext;

beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  for (let i = 1; i <= 5; i++) await git(ctx, ['commit', '-q', '--allow-empty', '-m', `commit ${i}`]);
});

test('pages add up to the whole history, and the last one says so', async () => {
  const first = await readHistory(ctx, { skip: 0, limit: 3 });
  const second = await readHistory(ctx, { skip: 3, limit: 3 });
  expect([first.hasMore, second.hasMore]).toEqual([true, false]);
  const all = (await git(ctx, ['log', '--format=%H'])).trim().split('\n');
  expect([...first.commits, ...second.commits].map((c) => c.hash)).toEqual(all);
});

test('a page that ends exactly at the first commit has nothing after it', async () => {
  expect((await readHistory(ctx, { ref: 'main', skip: 0, limit: 5 })).hasMore).toBe(false);
});
