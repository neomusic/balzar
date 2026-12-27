import { beforeEach, expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { git, type GitContext } from '../../web/core/git';
import { readLfsState } from '../../web/core/lfs';
import { makeRepo } from './harness';

let ctx: GitContext;

/** The computer running the tests may or may not have Git LFS, so `git lfs` is answered by a script. */
const withLfs = async (exitCode: number): Promise<GitContext> => {
  const gitPath = join(ctx.cwd, `git-${exitCode}`);
  await writeFile(gitPath, `#!/bin/sh\ncase " $* " in *" lfs "*) exit ${exitCode};; esac\nexec git "$@"\n`, { mode: 0o755 });
  return { ...ctx, gitPath };
};

beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q']);
});

test('is not in use without the filter, even if the word comes up elsewhere', async () => {
  await writeFile(join(ctx.cwd, 'README'), '*.png filter=lfs\n');
  await writeFile(join(ctx.cwd, '.gitattributes'), '*.txt text\n');
  await git(ctx, ['add', '.']);
  expect(await readLfsState(await withLfs(0))).toBe('unused');
});

test('tells a missing command from one that is not set up', async () => {
  await mkdir(join(ctx.cwd, 'assets'));
  await writeFile(join(ctx.cwd, 'assets/.gitattributes'), '*.png filter=lfs diff=lfs merge=lfs -text\n');
  await git(ctx, ['add', '.']);
  expect(await readLfsState(await withLfs(1))).toBe('missing');
  expect(await readLfsState(await withLfs(0))).toBe('not-set-up');
  await git(ctx, ['config', 'filter.lfs.clean', 'git-lfs clean -- %f']);
  expect(await readLfsState(await withLfs(0))).toBe('ready');
});
