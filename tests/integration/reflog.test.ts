import { expect, test } from 'bun:test';
import { git } from '../../web/core/git';
import { readReflog } from '../../web/core/reflog';
import { makeRepo } from './harness';

test('the reflog lists every move of a ref, lost commits included', async () => {
  const ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  await git(ctx, ['commit', '-q', '--allow-empty', '-m', 'one']);
  await git(ctx, ['commit', '-q', '--allow-empty', '-m', 'two', '-m', 'with a body']);
  const lost = (await git(ctx, ['rev-parse', 'HEAD'])).trim();
  await git(ctx, ['reset', '-q', '--hard', 'HEAD~1']);

  const entries = await readReflog(ctx, 'main');
  expect(entries.map((e) => [e.commit.subject, e.action])).toEqual([
    ['one', 'reset: moving to HEAD~1'],
    ['two', 'commit: two'],
    ['one', 'commit (initial): one'],
  ]);
  expect(entries[1]!.commit).toMatchObject({ hash: lost, body: 'with a body' });
  expect(Number.isNaN(Date.parse(entries[0]!.at))).toBe(false);
});
