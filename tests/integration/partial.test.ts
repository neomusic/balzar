import { beforeEach, describe, expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { absoluteGitDir, git, type GitContext } from '../../web/core/git';
import { discardLines, readFileDiff, stageLines, unstageLines } from '../../web/core/partial';
import { createUndoJournal } from '../../web/core/undo';
import { parseDiff } from '../../web/shared/diff/parseDiff';
import { makeRepo } from './harness';

let ctx: GitContext;
const write = (content: string | Uint8Array) => writeFile(join(ctx.cwd, 'f'), content);
const read = () => readFile(join(ctx.cwd, 'f'), 'utf8');
const staged = () => git(ctx, ['show', ':f']);

/** Picks changes the way they read in the diff, e.g. `+two`. */
const pick = async (cached: boolean, wanted: readonly string[]) => {
  const diff = await readFileDiff(ctx, 'f', cached);
  const lines = parseDiff(diff)[0]!.hunks.flatMap((hunk, h) =>
    hunk.lines.flatMap((line, l) =>
      line.type !== 'context' && wanted.includes(`${line.type === 'add' ? '+' : '-'}${line.text.replace('\r', '')}`) ? [`${h}:${l}`] : [],
    ),
  );
  expect(lines).toHaveLength(wanted.length);
  return { path: 'f', diff, lines };
};

beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  await git(ctx, ['config', 'core.autocrlf', 'false']);
});

const LONG = Array.from({ length: 30 }, (_, i) => `${i}\n`).join('');

/** `applied` is the old file plus the picked changes; `left` is the new one without them. */
const CASES: [name: string, before: string, after: string, picked: string[], applied: string, left: string][] = [
  ['one of two additions', 'a\n', 'a\nb\nc\n', ['+c'], 'a\nc\n', 'a\nb\n'],
  ['an addition next to a removal left alone', 'a\nb\n', 'a\nB\n', ['+B'], 'a\nb\nB\n', 'a\n'],
  ['only a removal', 'a\nb\n', 'a\nB\n', ['-b'], 'a\n', 'a\nb\nB\n'],
  ['both sides of a last line with no newline', 'a\nb', 'a\nB', ['-b', '+B'], 'a\nB', 'a\nb'],
  ['the new last line, neither having a newline', 'a\nb', 'a\nB', ['+B'], 'a\nb\nB', 'a\n'],
  ['the old last line, neither having a newline', 'a\nb', 'a\nB', ['-b'], 'a\n', 'a\nb\nB'],
  ['an addition after a last line with no newline', 'a', 'a\nb\nc\n', ['+b'], 'a\nb\n', 'a\nc\n'],
  ['a newline lost at the end', 'a\nb\n', 'a\nb', ['-b', '+b'], 'a\nb', 'a\nb\n'],
  ['CRLF', 'a\r\nb\r\n', 'a\r\nB\r\nc\r\n', ['+c'], 'a\r\nb\r\nc\r\n', 'a\r\nB\r\n'],
  ['the second of two chunks', LONG, `x\n${LONG}y\n`, ['+y'], `${LONG}y\n`, `x\n${LONG}`],
  ['lines that look like headers', '-- a\nb\n', '++ c\nb\n', ['+++ c'], '-- a\n++ c\nb\n', 'b\n'],
  ['every line of a file', 'a\nb\n', '', ['-a'], 'b\n', 'a\n'],
];

describe.each(CASES)('%s', (_name, before, after, picked, applied, left) => {
  beforeEach(async () => {
    await write(before);
    await git(ctx, ['add', 'f']);
    await git(ctx, ['commit', '-q', '-m', 'base']);
    await write(after);
  });

  test('stage', async () => {
    await stageLines(ctx, await pick(false, picked));
    expect(await staged()).toBe(applied);
    expect(await read()).toBe(after);
  });

  test('unstage', async () => {
    await git(ctx, ['add', 'f']);
    await unstageLines(ctx, await pick(true, picked));
    expect(await staged()).toBe(left);
    expect(await read()).toBe(after);
  });

  test('discard, and undo', async () => {
    const gitDir = await absoluteGitDir(ctx);
    const journal = createUndoJournal();
    await journal.recordFiles('p', ctx, 'discard', await discardLines(ctx, gitDir, await pick(false, picked)));
    expect(await read()).toBe(left);
    expect(await staged()).toBe(before);
    await journal.undo('p', ctx, gitDir);
    expect(await read()).toBe(after);
  });
});

describe('files that appear or disappear', () => {
  beforeEach(async () => {
    await git(ctx, ['commit', '-q', '--allow-empty', '-m', 'root']);
    await write('a\nb\n');
    await git(ctx, ['add', 'f']);
  });

  test('unstaging part of a new file keeps the rest staged, and all of it leaves the file untracked', async () => {
    await unstageLines(ctx, await pick(true, ['+b']));
    expect(await staged()).toBe('a\n');
    await unstageLines(ctx, await pick(true, ['+a']));
    expect(await git(ctx, ['status', '--porcelain'])).toBe('?? f\n');
  });

  test('part of a deletion can be staged, or discarded', async () => {
    await git(ctx, ['commit', '-q', '-m', 'file']);
    await git(ctx, ['rm', '-q', '--cached', 'f']);
    await unstageLines(ctx, await pick(true, ['-a']));
    expect(await staged()).toBe('a\n');
    await git(ctx, ['reset', '-q', '--hard']);
    await git(ctx, ['rm', '-q', 'f']);
    await git(ctx, ['reset', '-q']);
    await stageLines(ctx, await pick(false, ['-a']));
    expect(await staged()).toBe('b\n');
  });
});

test('refuses when the file changed after its diff was shown, and when it is not UTF-8', async () => {
  await write('a\n');
  await git(ctx, ['add', 'f']);
  await write('a\nb\n');
  const selection = await pick(false, ['+b']);
  await write('a\nc\nb\n');
  await expect(stageLines(ctx, selection)).rejects.toThrow('has changed in the meantime');
  expect(await staged()).toBe('a\n');
  await write(new Uint8Array([0x61, 0x0a, 0xe9, 0x0a]));
  const diff = await readFileDiff(ctx, 'f', false);
  await expect(stageLines(ctx, { path: 'f', diff, lines: ['0:1'] })).rejects.toThrow('Only text files');
});

test('undoing a discard refuses to write over later edits', async () => {
  await write('a\n');
  await git(ctx, ['add', 'f']);
  await git(ctx, ['commit', '-q', '-m', 'base']);
  await write('a\nb\n');
  const gitDir = await absoluteGitDir(ctx);
  const journal = createUndoJournal();
  await journal.recordFiles('p', ctx, 'discard', await discardLines(ctx, gitDir, await pick(false, ['+b'])));
  await write('a\nlater\n');
  await expect(journal.undo('p', ctx, gitDir)).rejects.toThrow('can no longer be undone');
  expect(await read()).toBe('a\nlater\n');
});
