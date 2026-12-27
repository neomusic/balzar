import { beforeEach, expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { absoluteGitDir, git, gitRaw, type GitContext } from '../../web/core/git';
import { native } from '../../web/core/native';
import { continueOperation, runStateful } from '../../web/core/operations';
import { parseOperation } from '../../web/core/repoState';
import { readRewriteRange, rewriteCommand } from '../../web/core/rewrite';
import type { RewriteEntry } from '../../web/shared/model';
import { makeRepo } from './harness';

let ctx: GitContext;
let gitDir: string;
let hashes: Record<string, string>;
const out = async (...args: string[]) => (await git(ctx, args)).trim();
const write = (name: string, content: string) => writeFile(join(ctx.cwd, name), content);
const subjects = async (ref = 'HEAD') => (await out('log', '--reverse', '--format=%s', ref)).split('\n');
const commit = async (name: string) => {
  await write(name, `${name}\n`);
  await git(ctx, ['add', name]);
  await git(ctx, ['commit', '-q', '-m', name]);
  hashes[name] = await out('rev-parse', 'HEAD');
};
const step = (name: string, action: RewriteEntry['action'] = 'pick', message?: string): RewriteEntry => ({
  hash: hashes[name]!,
  action,
  ...(message === undefined ? {} : { message }),
});
const rewrite = async (entries: RewriteEntry[], options = { autostash: false, updateRefs: true }) => {
  const { args, env } = await rewriteCommand(ctx, entries, options, true);
  const run = { ...ctx, env: { ...ctx.env, ...env } };
  return runStateful(run, gitDir, args, () => gitRaw(run, args));
};

beforeEach(async () => {
  ctx = await makeRepo();
  hashes = {};
  await git(ctx, ['init', '-q', '-b', 'main']);
  for (const name of ['one', 'two', 'three', 'four']) await commit(name);
  gitDir = await absoluteGitDir(ctx);
});

test('reorders, renames, squashes and drops in one go', async () => {
  const message = 'three & "two"\n\n# not a comment, $HOME `date`';
  await rewrite([step('three', 'pick', message), step('two', 'fixup'), step('four', 'drop')]);
  expect(await subjects()).toEqual(['one', 'three & "two"']);
  expect(await out('log', '-1', '--format=%B')).toBe(message);
  expect(await out('ls-files')).toBe('one\nthree\ntwo');
});

test('reaches the very first commit', async () => {
  await rewrite([step('one', 'pick', 'first'), step('two'), step('three'), step('four')]);
  expect(await subjects()).toEqual(['first', 'two', 'three', 'four']);
  await expect(rewrite([])).rejects.toThrow();
});

test('dropping the last commit goes back to the one before', async () => {
  await rewrite([step('four', 'drop')]);
  expect(await subjects()).toEqual(['one', 'two', 'three']);
});

test('stops to change a commit, and finishes the rest afterwards', async () => {
  await write('one', 'uncommitted\n');
  const outcome = await rewrite([step('two', 'edit'), step('three', 'pick', 'three, later'), step('four')], {
    autostash: true,
    updateRefs: false,
  });
  expect(outcome).toMatchObject({ kind: 'stopped', operation: { kind: 'rebase', paused: true }, conflicts: [] });
  await write('two', 'changed\n');
  await git(ctx, ['add', 'two']);
  const operation = parseOperation(await native.readGitState(gitDir))!;
  expect((await continueOperation(ctx, gitDir, operation)).kind).toBe('completed');
  expect(await subjects()).toEqual(['one', 'two', 'three, later', 'four']);
  expect(await out('show', 'HEAD~2:two')).toBe('changed');
  expect(await out('status', '--porcelain')).toBe('M one');
});

test('branches on the rewritten commits move along, or stay', async () => {
  await git(ctx, ['branch', 'stacked', hashes.three!]);
  expect((await readRewriteRange(ctx, hashes.two!, true)).stackedBranches).toEqual(['stacked']);
  await rewrite([step('two', 'pick', 'TWO'), step('three'), step('four')]);
  expect(await subjects('stacked')).toEqual(['one', 'TWO', 'three']);
  hashes = Object.fromEntries((await out('log', '--format=%H %s')).split('\n').map((line) => [line.slice(41), line.slice(0, 40)]));
  await rewrite([step('three', 'pick', 'THREE'), step('four')], { autostash: false, updateRefs: false });
  expect(await subjects('stacked')).toEqual(['one', 'TWO', 'three']);
  expect(await subjects()).toEqual(['one', 'TWO', 'THREE', 'four']);
});

test('refuses merges, foreign commits and a list that is out of date', async () => {
  await git(ctx, ['checkout', '-q', '-b', 'side', hashes.two!]);
  await commit('aside');
  await git(ctx, ['checkout', '-q', 'main']);
  await expect(readRewriteRange(ctx, hashes.aside!, true)).rejects.toThrow('not part of');
  await expect(rewrite([step('two'), step('three')])).rejects.toThrow('has changed');
  await expect(rewrite([step('three', 'fixup'), step('four')])).rejects.toThrow('none before');
  await git(ctx, ['merge', '-q', '--no-edit', 'side']);
  await expect(readRewriteRange(ctx, hashes.three!, true)).rejects.toThrow('merge commit');
  expect((await readRewriteRange(ctx, 'HEAD~0', true).catch((e: Error) => e.message)) as string).toContain('merge commit');
});
