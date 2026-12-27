import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { absoluteGitDir, git, gitRaw, type GitContext } from '../../web/core/git';
import {
  applyAsChanges,
  applyAsCommitsArgs,
  commitsAsText,
  fileChangesAsText,
  patchFileName,
  previewPatch,
  saveAllChanges,
  saveCommits,
  saveFileChanges,
} from '../../web/core/patch';
import { makeRepo } from './harness';

let ctx: GitContext;
let gitDir: string;
let outside: string;
let file: string;
const out = async (...args: string[]) => (await git(ctx, args)).trim();
const write = (name: string, content: string | Uint8Array) => writeFile(join(ctx.cwd, name), content);
const read = (name: string) => readFile(join(ctx.cwd, name));
const commit = async (message: string) => {
  await git(ctx, ['add', '--all']);
  await git(ctx, ['commit', '-q', '-m', message]);
  return out('rev-parse', 'HEAD');
};
const LATIN1 = new Uint8Array([0x61, 0x0a, 0xe9, 0x0a]);
const BINARY = new Uint8Array([0, 1, 2, 255, 0, 10]);

beforeEach(async () => {
  ctx = await makeRepo();
  outside = await mkdtemp(join(tmpdir(), 'balzar-patch-'));
  file = join(outside, 'my patch.patch');
  await git(ctx, ['init', '-q', '-b', 'main']);
  await write('a.txt', 'a\n');
  await commit('base');
  gitDir = await absoluteGitDir(ctx);
});

afterEach(() => rm(outside, { recursive: true, force: true }));

test('several commits go into one file, and apply again byte for byte', async () => {
  await git(ctx, ['config', 'format.coverLetter', 'true']);
  await git(ctx, ['config', 'format.noprefix', 'true']);
  const hashes: string[] = [];
  for (const [name, content] of [
    ['latin', LATIN1],
    ['binary', BINARY],
    ['a.txt', 'a\nb\n'],
  ] as const) {
    await write(name, content);
    hashes.push(await commit(`change ${name}`));
  }
  const tree = await out('rev-parse', 'HEAD^{tree}');
  await saveCommits(ctx, [hashes[2]!, hashes[0]!, hashes[1]!], file);
  const preview = await previewPatch(ctx, file);
  expect(preview.commits).toBe(3);
  expect(preview.files.map((f) => f.path).sort()).toEqual(['a.txt', 'binary', 'latin']);

  await git(ctx, ['checkout', '-q', '-b', 'other', 'HEAD~3']);
  await git(ctx, applyAsCommitsArgs(file));
  expect(await out('rev-parse', 'HEAD^{tree}')).toBe(tree);
  expect(await out('log', '--format=%s', '-3')).toBe('change a.txt\nchange binary\nchange latin');

  await saveCommits(ctx, [hashes[1]!], file);
  expect((await previewPatch(ctx, file)).commits).toBe(1);
});

test('all changes include new and staged files, and leave the index alone', async () => {
  await write('a.txt', 'a\nstaged\n');
  await git(ctx, ['add', 'a.txt']);
  await write('a.txt', 'a\nstaged\nmore\n');
  await write('new', BINARY);
  const index = await read('.git/index');
  await saveAllChanges(ctx, gitDir, file);
  expect((await read('.git/index')).equals(index)).toBe(true);
  expect((await previewPatch(ctx, file)).commits).toBe(0);
  await git(ctx, ['reset', '-q', '--hard']);
  await rm(join(ctx.cwd, 'new'));
  expect(await applyAsChanges(ctx, file)).toEqual([]);
  expect((await read('a.txt')).toString()).toBe('a\nstaged\nmore\n');
  expect((await read('new')).equals(BINARY)).toBe(true);
});

test('one file: its staged part, its unstaged part, or all of a new one', async () => {
  await write('a.txt', 'a\nstaged\n');
  await git(ctx, ['add', 'a.txt']);
  await write('a.txt', 'a\nstaged\nmore\n');
  await write('new', 'hello\n');
  expect(await fileChangesAsText(ctx, gitDir, 'a.txt', true)).toContain('+staged');
  expect(await fileChangesAsText(ctx, gitDir, 'a.txt', false)).not.toContain('+staged');
  expect(await fileChangesAsText(ctx, gitDir, 'new', false)).toContain('+hello');
  await saveFileChanges(ctx, gitDir, 'new', false, file);
  expect((await previewPatch(ctx, file)).files).toEqual([{ path: 'new', added: 1, deleted: 0 }]);
});

test('the clipboard takes text only', async () => {
  await write('a.txt', 'a\nb\n');
  const text = await commit('text');
  expect(await commitsAsText(ctx, [text])).toContain('Subject: [PATCH] text');
  for (const content of [LATIN1, BINARY]) {
    await write('x', content);
    await expect(commitsAsText(ctx, [await commit('not text')])).rejects.toThrow('Save it to a file');
  }
});

test('a patch that no longer fits merges with conflicts, or changes nothing', async () => {
  await write('a.txt', 'patched\n');
  await saveAllChanges(ctx, gitDir, file);
  await write('a.txt', 'committed\n');
  await commit('clash');
  expect(await applyAsChanges(ctx, file)).toEqual(['a.txt']);
  await git(ctx, ['reset', '-q', '--hard']);
  await git(ctx, ['rm', '-q', 'a.txt']);
  await commit('gone');
  await writeFile(file, 'diff --git a/z b/z\n--- a/z\n+++ b/z\n@@ -1 +1 @@\n-1\n+2\n');
  await expect(applyAsChanges(ctx, file)).rejects.toThrow('z');
  expect(await out('status', '--porcelain')).toBe('');
  await writeFile(file, 'not a patch\n');
  expect((await gitRaw(ctx, ['apply', '--numstat', file])).code).not.toBe(0);
  await expect(previewPatch(ctx, file)).rejects.toThrow('No valid patches');
});

test('file names come from the subject', () => {
  expect(patchFileName('fix: caffè, again!')).toBe('fix-caffè-again.patch');
  expect(patchFileName('../..')).toBe('changes.patch');
  expect(patchFileName('x'.repeat(80))).toHaveLength(58);
});
