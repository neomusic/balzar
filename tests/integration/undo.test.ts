import { beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { discardChanges } from '../../web/core/discard';
import { absoluteGitDir, git, parseStatus, type GitContext } from '../../web/core/git';
import { switchTo } from '../../web/core/switch';
import { createUndoJournal } from '../../web/core/undo';
import { makeRepo } from './harness';

let ctx: GitContext;
let gitDir: string;
let journal: ReturnType<typeof createUndoJournal>;

const out = async (...args: string[]) => (await git(ctx, args)).trim();
const write = (name: string, content: string) => writeFile(join(ctx.cwd, name), content);
const read = (name: string) => readFile(join(ctx.cwd, name), 'utf8');
const commit = async (name: string, content: string, message: string) => {
  await write(name, content);
  await git(ctx, ['add', name]);
  await git(ctx, ['commit', '-q', '-m', message]);
};
/** Everything undo promises to put back, except file contents. */
const state = async () => ({
  head: await git(ctx, ['symbolic-ref', '-q', 'HEAD'], { allowFailure: true }),
  refs: await out('for-each-ref', '--format=%(refname) %(objectname) %(upstream)', 'refs/heads', 'refs/stash'),
  status: await git(ctx, ['status', '--porcelain', '--untracked-files=all']),
});
const record = (head: Parameters<typeof journal.record>[3], ...args: string[]) =>
  journal.record('p', ctx, args.join(' '), head, () => git(ctx, args));
const undo = () => journal.undo('p', ctx, gitDir);

beforeEach(async () => {
  ctx = await makeRepo();
  journal = createUndoJournal();
  await git(ctx, ['init', '-q', '-b', 'main']);
  gitDir = await absoluteGitDir(ctx);
  await commit('a.txt', 'a1\n', 'one');
  await commit('b.txt', 'b1\n', 'two');
  await git(ctx, ['branch', 'side', 'HEAD~1']);
});

describe('undoing leaves things exactly as they were', () => {
  test('a commit goes back to being staged', async () => {
    await write('a.txt', 'a2\n');
    await git(ctx, ['add', 'a.txt']);
    const before = await state();
    await record('soft', 'commit', '-q', '-m', 'three');
    expect(await undo()).toBe('commit -q -m three');
    expect(await state()).toEqual(before);
  });

  test('the very first commit', async () => {
    await git(ctx, ['checkout', '-q', '--orphan', 'fresh']);
    const before = await state();
    await record('soft', 'commit', '-q', '-m', 'root');
    await undo();
    expect(await state()).toEqual(before);
  });

  test('a merge, keeping uncommitted work made since', async () => {
    await git(ctx, ['checkout', '-q', 'side']);
    await commit('c.txt', 'c1\n', 'side work');
    await git(ctx, ['checkout', '-q', 'main']);
    const head = await out('rev-parse', 'HEAD');
    await record('keep', 'merge', '-q', '--no-edit', 'side');
    await write('a.txt', 'later\n');
    await undo();
    expect(await out('rev-parse', 'HEAD')).toBe(head);
    expect(await read('a.txt')).toBe('later\n');
  });

  test('a hard reset, staged and unstaged changes included', async () => {
    await write('b.txt', 'staged\n');
    await git(ctx, ['add', 'b.txt']);
    await write('b.txt', 'unstaged\n');
    await rm(join(ctx.cwd, 'a.txt'));
    await write('new.txt', 'untracked\n');
    const before = await state();
    await record('hard', 'reset', '-q', '--hard', 'HEAD~1');
    await undo();
    expect(await state()).toEqual(before);
    expect(await read('b.txt')).toBe('unstaged\n');
    expect(await out('show', ':b.txt')).toBe('staged');
  });

  test('a checkout that stashed changes and created a branch', async () => {
    await write('a.txt', 'dirty\n');
    await write('new.txt', 'untracked\n');
    const before = await state();
    await journal.record('p', ctx, 'switch', 'switch', () => switchTo(ctx, gitDir, { kind: 'branch', name: 'side' }, 'stash'));
    expect(await out('stash', 'list')).not.toBe('');
    await undo();
    expect(await state()).toEqual(before);

    await git(ctx, ['stash', 'push', '-q', '-u']);
    await git(ctx, ['stash', 'drop', '-q']);
    const clean = await state();
    await record('switch', 'checkout', '-q', '-b', 'topic');
    await undo();
    expect(await state()).toEqual(clean);
  });

  test('a deleted branch gets its upstream back', async () => {
    await git(ctx, ['branch', '-q', '--set-upstream-to=main', 'side']);
    const before = await state();
    await record('keep', 'branch', '-D', 'side');
    await undo();
    expect(await state()).toEqual(before);
  });

  test('discarded files: modified, deleted, new, and partly staged', async () => {
    await commit('d.txt', 'd1\n', 'three');
    await write('a.txt', 'staged\n');
    await git(ctx, ['add', 'a.txt']);
    await write('a.txt', 'unstaged\n');
    await write('b.txt', 'b2\n');
    await rm(join(ctx.cwd, 'd.txt'));
    await mkdir(join(ctx.cwd, 'dir'));
    await write('dir/new.txt', 'new\n');
    const before = await state();
    const files = await discardChanges(ctx, gitDir, ['a.txt', 'b.txt', 'd.txt', 'dir/new.txt']);
    expect(await out('status', '--porcelain')).toBe('M  a.txt');
    await journal.recordFiles('p', ctx, 'discard', files);
    await undo();
    expect(await state()).toEqual(before);
    expect([await read('a.txt'), await read('b.txt'), await read('dir/new.txt')]).toEqual(['unstaged\n', 'b2\n', 'new\n']);
  });
});

describe('what cannot be undone', () => {
  const status = async () => parseStatus(await git(ctx, ['status', '--porcelain=v2', '--branch', '-z']));

  test('steps back one at a time, and only while nothing else has moved', async () => {
    await record('soft', 'commit', '-q', '--allow-empty', '-m', 'three');
    await record('soft', 'commit', '-q', '--allow-empty', '-m', 'four');
    await undo();
    expect(journal.latest('p', await status())?.label).toContain('three');

    await commit('x.txt', 'x\n', 'from a terminal');
    expect(journal.latest('p', await status())).toBeNull();
    await expect(undo()).rejects.toThrow('has changed since');
    expect(await out('log', '-1', '--format=%s')).toBe('from a terminal');
  });

  test('a branch moved by someone else stays where they put it', async () => {
    await record('keep', 'branch', '-f', 'side', 'main');
    await git(ctx, ['branch', '-f', 'side', 'main~1']);
    await expect(undo()).rejects.toThrow('has changed since');
  });

  test('changes made after a hard reset are not overwritten', async () => {
    await write('a.txt', 'before\n');
    await record('hard', 'reset', '-q', '--hard');
    await write('a.txt', 'after\n');
    await expect(undo()).rejects.toThrow('Commit or stash');
    expect(await read('a.txt')).toBe('after\n');
  });

  test('an action that changed nothing is not remembered', async () => {
    await record('keep', 'reset', '-q', '--keep', 'HEAD');
    expect(journal.latest('p', await status())).toBeNull();
  });
});
