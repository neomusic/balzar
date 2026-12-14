import { expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { absoluteGitDir, git, gitRaw, type GitContext } from '../../web/core/git';
import { native } from '../../web/core/native';
import { runStateful } from '../../web/core/operations';
import { parseOperation } from '../../web/core/repoState';
import { makeRepo } from './harness';

const write = (ctx: GitContext, name: string, content: string) => writeFile(join(ctx.cwd, name), content);

const diverge = async (ctx: GitContext) => {
  await git(ctx, ['init', '-q', '-b', 'main']);
  await write(ctx, 'f.txt', 'base\n');
  await git(ctx, ['add', 'f.txt']);
  await git(ctx, ['commit', '-q', '-m', 'base']);
  await git(ctx, ['checkout', '-q', '-b', 'other']);
  await write(ctx, 'f.txt', 'other\n');
  await git(ctx, ['commit', '-q', '-am', 'other change']);
  await git(ctx, ['checkout', '-q', 'main']);
  await write(ctx, 'f.txt', 'main\n');
  await git(ctx, ['commit', '-q', '-am', 'main change']);
};

test('a conflicting merge stops with the conflicted path, abort restores HEAD, and continue commits the given message', async () => {
  const ctx = await makeRepo();
  await diverge(ctx);
  const gitDir = await absoluteGitDir(ctx);
  const headBefore = (await git(ctx, ['rev-parse', 'HEAD'])).trim();

  const stopped = await runStateful(ctx, gitDir, ['merge', 'other'], () => gitRaw(ctx, ['merge', 'other']));
  expect(stopped).toMatchObject({ kind: 'stopped', conflicts: ['f.txt'] });

  await git(ctx, ['merge', '--abort']);
  expect((await git(ctx, ['rev-parse', 'HEAD'])).trim()).toBe(headBefore);
  expect((await git(ctx, ['status', '--porcelain'])).trim()).toBe('');

  expect(await runStateful(ctx, gitDir, ['merge', 'other'], () => gitRaw(ctx, ['merge', 'other']))).toMatchObject({
    kind: 'stopped',
    conflicts: ['f.txt'],
  });
  await write(ctx, 'f.txt', 'resolved\n');
  await git(ctx, ['add', 'f.txt']);

  const commitArgs = ['commit', '--cleanup=strip', '-F', '-'];
  const completed = await runStateful(ctx, gitDir, commitArgs, () => gitRaw(ctx, commitArgs, { input: 'custom merge message' }));
  expect(completed.kind).toBe('completed');
  expect((await git(ctx, ['log', '-1', '--format=%s'])).trim()).toBe('custom merge message');
});

test('continuing with the default message strips the "# Conflicts:" hint instead of committing it verbatim', async () => {
  const ctx = await makeRepo();
  await diverge(ctx);
  const gitDir = await absoluteGitDir(ctx);

  await runStateful(ctx, gitDir, ['merge', 'other'], () => gitRaw(ctx, ['merge', 'other']));
  await write(ctx, 'f.txt', 'resolved\n');
  await git(ctx, ['add', 'f.txt']);

  const operation = parseOperation(await native.readGitState(gitDir));
  const input = operation?.message ?? '';
  expect(input).toContain('# Conflicts:');

  const commitArgs = ['commit', '--cleanup=strip', '-F', '-'];
  await runStateful(ctx, gitDir, commitArgs, () => gitRaw(ctx, commitArgs, { input }));

  const finalMessage = await git(ctx, ['log', '-1', '--format=%B']);
  expect(finalMessage).not.toContain('# Conflicts:');
  expect(finalMessage.trim()).toBe("Merge branch 'other'");
});
