import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { git, type GitContext } from '../../web/core/git';
import {
  createBranch,
  createTag,
  deleteBranch,
  deleteRemoteBranchArgs,
  deleteRemoteTagArgs,
  nameProblem,
  previewDeleteBranch,
  pushTagArgs,
  renameBranch,
  setUpstream,
  splitRemoteBranch,
} from '../../web/core/refs';
import { makeRepo } from './harness';

let ctx: GitContext;
let server: string;
const out = async (...args: string[]) => (await git(ctx, args)).trim();
const commit = (message: string) => git(ctx, ['commit', '-q', '--allow-empty', '-m', message]);
const upstream = (branch: string) => out('for-each-ref', '--format=%(upstream:short)', `refs/heads/${branch}`);
const onServer = async () => (await out('ls-remote', 'origin')).split('\n').map((line) => line.split('\t')[1]);

beforeEach(async () => {
  ctx = await makeRepo();
  server = `${ctx.cwd}-server`;
  await git(ctx, ['init', '-q', '--bare', server]);
  await git(ctx, ['init', '-q', '-b', 'main']);
  await commit('one');
  await git(ctx, ['remote', 'add', 'origin', server]);
  await git(ctx, ['push', '-q', 'origin', 'main:feature/x']);
  await git(ctx, ['push', '-q', '-u', 'origin', 'main']);
  await git(ctx, ['fetch', '-q', 'origin']);
});

afterEach(() => rm(server, { recursive: true, force: true }));

test("names follow Git's own rules", async () => {
  expect(await nameProblem(ctx, 'branch', 'feature/ok')).toBeNull();
  for (const bad of ['a..b', '-x', 'HEAD', 'a.lock', 'a~1', '']) expect(await nameProblem(ctx, 'branch', bad)).toContain('does not allow');
  expect(await nameProblem(ctx, 'branch', 'main')).toContain('already');
  expect(await nameProblem(ctx, 'tag', 'main')).toBeNull();
});

describe('branches', () => {
  test('one that starts from a remote branch tracks it, and from anything else does not', async () => {
    await git(ctx, ['config', 'branch.autoSetupMerge', 'always']);
    await createBranch(ctx, { name: 'x', start: 'origin/feature/x', checkout: false });
    await createBranch(ctx, { name: 'y', start: 'main', checkout: true });
    expect([await upstream('x'), await upstream('y')]).toEqual(['origin/feature/x', '']);
    expect(await out('branch', '--show-current')).toBe('y');
    await expect(createBranch(ctx, { name: 'z', start: 'nope', checkout: false })).rejects.toThrow('is not a branch');
  });

  test('renaming keeps the upstream, and can change case alone', async () => {
    await renameBranch(ctx, 'main', 'trunk');
    expect(await upstream('trunk')).toBe('origin/main');
    await renameBranch(ctx, 'trunk', 'Trunk');
    expect(await out('branch', '--show-current')).toBe('Trunk');
  });

  test('the upstream can be set and removed', async () => {
    await setUpstream(ctx, 'main', 'origin/feature/x');
    expect(await upstream('main')).toBe('origin/feature/x');
    await setUpstream(ctx, 'main', null);
    expect(await upstream('main')).toBe('');
  });

  test('deleting tells apart what is lost with and without the upstream', async () => {
    await createBranch(ctx, { name: 'topic', checkout: true });
    await commit('pushed');
    await git(ctx, ['push', '-q', '-u', 'origin', 'topic']);
    await commit('local only');
    await git(ctx, ['checkout', '-q', 'main']);
    const preview = await previewDeleteBranch(ctx, 'topic', false);
    expect(preview.upstream).toBe('origin/topic');
    expect(preview.lost.map((c) => c.subject)).toEqual(['local only']);
    expect(preview.lostWithUpstream.map((c) => c.subject)).toEqual(['local only', 'pushed']);
    await deleteBranch(ctx, 'topic');
    expect((await previewDeleteBranch(ctx, 'origin/topic', true)).lost.map((c) => c.subject)).toEqual(['pushed']);
  });

  test('a remote branch is deleted only if it is where it was last seen', async () => {
    const { remote, branch } = await splitRemoteBranch(ctx, 'origin/feature/x');
    expect([remote, branch]).toEqual(['origin', 'feature/x']);
    const theirs = await out('commit-tree', '-p', 'HEAD', '-m', 'from a colleague', 'HEAD^{tree}');
    await git(ctx, ['push', '-q', server, `${theirs}:refs/heads/feature/x`]);
    // Git recognises the remote by its URL and moves this along.
    await git(ctx, ['update-ref', 'refs/remotes/origin/feature/x', 'HEAD']);
    await expect(git(ctx, await deleteRemoteBranchArgs(ctx, remote, branch))).rejects.toThrow('stale info');
    await git(ctx, ['fetch', '-q', 'origin']);
    await git(ctx, await deleteRemoteBranchArgs(ctx, remote, branch));
    expect(await onServer()).not.toContain('refs/heads/feature/x');
  });
});

describe('tags', () => {
  test('a plain one works even when tags are set to be signed', async () => {
    await git(ctx, ['config', 'tag.gpgSign', 'true']);
    await createTag(ctx, { name: 'v1', target: 'main', message: '' });
    expect(await out('cat-file', '-t', 'v1')).toBe('commit');
  });

  test('an annotated one keeps its whole message', async () => {
    await createTag(ctx, { name: 'v2', target: 'main', message: 'Second\n\n# not a comment\n' });
    expect(await out('cat-file', '-t', 'v2')).toBe('tag');
    expect(await out('for-each-ref', '--format=%(contents)', 'refs/tags/v2')).toBe('Second\n\n# not a comment');
  });

  test('can be pushed and deleted on the remote, without touching a branch of the same name', async () => {
    await createTag(ctx, { name: 'main', target: 'main', message: '' });
    await git(ctx, pushTagArgs('origin', 'main'));
    expect(await onServer()).toContain('refs/tags/main');
    await git(ctx, deleteRemoteTagArgs('origin', 'main'));
    expect(await onServer()).toContain('refs/heads/main');
    expect(await onServer()).not.toContain('refs/tags/main');
  });
});
