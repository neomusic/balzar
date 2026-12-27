import { beforeEach, expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { git, readHistory, searchHistory, type GitContext } from '../../web/core/git';
import type { CommitSearchCriteria } from '../../web/shared/model';
import { makeRepo } from './harness';

let ctx: GitContext;
const commit = async (subject: string, file: string, text: string) => {
  await mkdir(dirname(join(ctx.cwd, file)), { recursive: true });
  await writeFile(join(ctx.cwd, file), text);
  await git(ctx, ['add', '.']);
  await git(ctx, ['commit', '-q', '-m', subject]);
};
const find = async (criteria: CommitSearchCriteria) => (await searchHistory(ctx, criteria)).commits.map((c) => c.subject).sort();

beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  await commit('page', 'app/users/[id].tsx', 'const parseToken = 1;\n');
  await git(ctx, ['checkout', '-q', '-b', 'docs']);
  await commit('guide', 'docs/Guide.md', 'Hello\n');
  await git(ctx, ['checkout', '-q', 'main']);
  await commit('drop', 'app/users/[id].tsx', 'const other = 1;\n');
  await git(ctx, ['merge', '-q', '--no-edit', 'docs']);
});

test('finds commits by any part of a path, brackets included', async () => {
  expect(await find({ path: 'users/[ID]' })).toEqual(['drop', 'page']);
  expect(await find({ path: 'guide' })).toEqual(['guide']);
  expect(await find({ path: '*.md' })).toEqual(['guide']);
  expect(await find({ path: 'i.tsx' })).toEqual([]);
});

test('finds where a text came and went', async () => {
  expect(await find({ content: 'parsetoken' })).toEqual(['drop', 'page']);
  expect(await find({ content: '-1 (' })).toEqual([]);
  expect(await find({ content: 'parseToken', message: 'dro' })).toEqual(['drop']);
});

test('leaves out merges, or what they brought in', async () => {
  expect(await find({ hideMerges: true })).toEqual(['drop', 'guide', 'page']);
  expect(await find({ firstParent: true, ref: 'main' })).toEqual(["Merge branch 'docs'", 'drop', 'page']);
});

test('a branch named like a folder is still a branch', async () => {
  expect(await find({ ref: 'docs' })).toEqual(['guide', 'page']);
  expect((await readHistory(ctx, { ref: 'docs', skip: 0, limit: 10 })).commits).toHaveLength(2);
});
