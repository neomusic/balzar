import { beforeEach, expect, test } from 'bun:test';
import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { commitFileDiff, readBlame, readFileHistory, restoreFile } from '../../web/core/fileHistory';
import { absoluteGitDir, git, type GitContext } from '../../web/core/git';
import { createUndoJournal } from '../../web/core/undo';
import { makeRepo } from './harness';

let ctx: GitContext;
const OLD = 'old [name] è.txt';
const LINES = Array.from({ length: 12 }, (_, i) => `line ${i}`);
const out = async (...args: string[]) => (await git(ctx, args)).trim();
const write = (name: string, lines: readonly string[]) => writeFile(join(ctx.cwd, name), `${lines.join('\n')}\n`);
const commit = async (message: string) => {
  await git(ctx, ['add', '--all']);
  await git(ctx, ['commit', '-q', '-m', message]);
};
const all = { skip: 0, limit: 10 };

beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  await write(OLD, LINES);
  await commit('create');
  await write('other', ['x']);
  await commit('unrelated');
  await git(ctx, ['mv', OLD, 'new.txt']);
  await commit('rename');
  await write('new.txt', [...LINES, '\tauthor not a header']);
  await commit('append');
});

test('follows a file through its rename, a page at a time', async () => {
  const { commits, hasMore } = await readFileHistory(ctx, 'new.txt', all);
  expect(commits.map((c) => [c.subject, c.path])).toEqual([
    ['append', 'new.txt'],
    ['rename', 'new.txt'],
    ['create', OLD],
  ]);
  expect(commits[1]!.previousPath).toBe(OLD);
  expect(hasMore).toBe(false);
  const page = await readFileHistory(ctx, 'new.txt', { skip: 0, limit: 2 });
  expect([page.commits.length, page.hasMore]).toEqual([2, true]);
  expect((await readFileHistory(ctx, OLD, { ...all, ref: 'HEAD~2' })).commits).toHaveLength(1);
  expect(await commitFileDiff(ctx, commits[1]!.hash, [OLD, 'new.txt'])).toContain('rename from');
});

test('marks the commit that deleted it', async () => {
  await git(ctx, ['rm', '-q', 'new.txt']);
  await commit('delete');
  expect((await readFileHistory(ctx, 'new.txt', all)).commits[0]).toMatchObject({ subject: 'delete', deleted: true });
});

test('blames committed and uncommitted lines, and knows where they came from', async () => {
  await write('new.txt', ['changed', ...LINES.slice(1), '\tauthor not a header']);
  const { lines, commits } = await readBlame(ctx, 'new.txt', undefined, false);
  expect(lines).toHaveLength(13);
  expect(commits[lines[0]!.hash]).toMatchObject({ uncommitted: true });
  expect(commits[lines[1]!.hash]).toMatchObject({ summary: 'create', author: 'Ada Lovelace', path: OLD, uncommitted: false });
  expect(lines[12]!.text).toBe('\tauthor not a header');
  expect(commits[lines[12]!.hash]!.previous).toEqual({ hash: await out('rev-parse', 'HEAD~1'), path: 'new.txt' });
  expect((await readBlame(ctx, 'new.txt', 'HEAD~1', false)).lines).toHaveLength(12);
});

test('can see past a change of whitespace', async () => {
  await write('new.txt', [...LINES.map((line) => `  ${line}`), '\tauthor not a header']);
  await commit('indent');
  const summary = async (ignore: boolean) => {
    const { lines, commits } = await readBlame(ctx, 'new.txt', 'HEAD', ignore);
    return commits[lines[0]!.hash]!.summary;
  };
  expect([await summary(false), await summary(true)]).toEqual(['indent', 'create']);
});

test('an old version comes back under the current name, mode included, and can be undone', async () => {
  await chmod(join(ctx.cwd, 'new.txt'), 0o755);
  await commit('executable');
  await write('new.txt', ['edited']);
  const gitDir = await absoluteGitDir(ctx);
  const journal = createUndoJournal();
  await journal.recordFiles('p', ctx, 'restore', await restoreFile(ctx, gitDir, await out('rev-parse', 'HEAD~4'), OLD, 'new.txt'));
  expect(await readFile(join(ctx.cwd, 'new.txt'), 'utf8')).toBe(`${LINES.join('\n')}\n`);
  expect((await stat(join(ctx.cwd, 'new.txt'))).mode & 0o100).toBe(0);
  expect(await out('diff', '--cached', '--name-only')).toBe('');
  await journal.undo('p', ctx, gitDir);
  expect(await readFile(join(ctx.cwd, 'new.txt'), 'utf8')).toBe('edited\n');
  await expect(restoreFile(ctx, gitDir, 'HEAD', OLD, 'new.txt')).rejects.toThrow('is not in');
});
