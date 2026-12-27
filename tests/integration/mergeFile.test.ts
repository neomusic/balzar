import { beforeEach, expect, test } from 'bun:test';
import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { absoluteGitDir, git, gitRaw, type GitContext } from '../../web/core/git';
import { readMergeFile, saveMergeFile } from '../../web/core/mergeFile';
import { editable, mergedText, parseConflicts, type ConflictBlock } from '../../web/ui/repo/conflictBlocks';
import { makeRepo } from './harness';

const NAME = 'src [a] è.txt';
let ctx: GitContext;
let gitDir: string;
const out = async (...args: string[]) => (await git(ctx, args)).trim();
const write = (content: string | Uint8Array, name = NAME) => writeFile(join(ctx.cwd, name), content);
const read = () => readFile(join(ctx.cwd, NAME), 'utf8');
const commit = async (message: string) => {
  await git(ctx, ['add', '-A']);
  await git(ctx, ['commit', '-q', '-m', message]);
};

/** Merges two versions of the file and stops on the conflict between them. */
const conflict = async (base: string, main: string, side: string, prepare = async () => {}) => {
  await prepare();
  await write(base);
  await commit('base');
  await git(ctx, ['checkout', '-q', '-b', 'side']);
  await write(side);
  await commit('side');
  await git(ctx, ['checkout', '-q', 'main']);
  await write(main);
  await commit('main');
  await gitRaw(ctx, ['merge', 'side']);
};

/** Settles every conflict to their side followed by ours. */
const settle = async () => {
  const { text, blob, markerSize } = await readMergeFile(ctx, NAME);
  const blocks = parseConflicts(text, markerSize);
  const results = Object.fromEntries(
    blocks.flatMap((b, i) => (b.kind === 'conflict' ? [[i, editable((b as ConflictBlock).theirs) + editable(b.ours)]] : [])),
  );
  await saveMergeFile(ctx, gitDir, NAME, blob, mergedText(blocks, results));
};

beforeEach(async () => {
  ctx = await makeRepo();
  await git(ctx, ['init', '-q', '-b', 'main']);
  gitDir = await absoluteGitDir(ctx);
});

test('settles a conflict, stages the file and lets the merge conclude', async () => {
  await conflict('1\nx\n3\n', '1\nmain\n3\n', '1\nside\n3\n');
  await settle();
  expect(await read()).toBe('1\nside\nmain\n3\n');
  expect(await out('status', '--porcelain')).toBe(`M  "${NAME}"`);
  await git(ctx, ['commit', '-q', '--no-edit']);
  expect(await out('rev-list', '--count', '--merges', 'HEAD')).toBe('1');
});

test('leaves CRLF line endings as they were, converted by Git or not', async () => {
  await conflict('1\r\nx\r\n', '1\r\nmain\r\n', '1\r\nside\r\n');
  await settle();
  expect(await read()).toBe('1\r\nside\r\nmain\r\n');
});

test('converts line endings the way the repository asks for', async () => {
  await conflict('1\nx\n', '1\nmain\n', '1\nside\n', () => write('*.txt text eol=crlf\n', '.gitattributes'));
  expect((await readMergeFile(ctx, NAME)).text).not.toContain('\r');
  await settle();
  expect(await read()).toBe('1\r\nside\r\nmain\r\n');
  expect(await git(ctx, ['show', `:${NAME}`])).toBe('1\nside\nmain\n');
});

test('honours a marker size of its own', async () => {
  await conflict('x\n', '<<<<<<< not a marker\n', 'side\n', () => write('*.txt conflict-marker-size=12\n', '.gitattributes'));
  expect((await readMergeFile(ctx, NAME)).markerSize).toBe(12);
  await settle();
  expect(await read()).toBe('side\n<<<<<<< not a marker\n');
});

test('keeps a mode that only the other side changed', async () => {
  await write('x\n');
  await commit('base');
  await git(ctx, ['checkout', '-q', '-b', 'side']);
  await write('side\n');
  await chmod(join(ctx.cwd, NAME), 0o755);
  await commit('side');
  await git(ctx, ['checkout', '-q', 'main']);
  await write('main\n');
  await commit('main');
  await gitRaw(ctx, ['merge', 'side']);
  await settle();
  expect((await stat(join(ctx.cwd, NAME))).mode & 0o100).toBe(0o100);
  expect(await out('ls-files', '--stage')).toStartWith('100755');
});

test('refuses a file edited since, one no longer in conflict, and one that is not text', async () => {
  await conflict('x\n', 'main\n', 'side\n');
  const { blob } = await readMergeFile(ctx, NAME);
  await write('edited elsewhere\n');
  await expect(saveMergeFile(ctx, gitDir, NAME, blob, 'mine\n')).rejects.toThrow('has changed on disk');
  expect(await read()).toBe('edited elsewhere\n');
  await write(new Uint8Array([0x61, 0xe8, 0x0a]));
  await expect(readMergeFile(ctx, NAME)).rejects.toThrow('not a UTF-8 text file');
  await git(ctx, ['merge', '--abort']);
  await expect(saveMergeFile(ctx, gitDir, NAME, blob, 'mine\n')).rejects.toThrow('no longer in conflict');
});
