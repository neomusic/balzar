import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { GIT_DEFAULTS } from '../../web/config';
import { git, type GitContext } from '../../web/core/git';
import { defaultRemote, previewForcePush, pushArgs, pushTarget, pushToArgs } from '../../web/core/remotes';
import { makeRepo } from './harness';

let ctx: GitContext;
let server: string;
const out = async (...args: string[]) => (await git(ctx, args)).trim();
const commit = (message: string) => git(ctx, ['commit', '-q', '--allow-empty', '-m', message]);
const push = async (lease?: string) => {
  const branch = await out('branch', '--show-current');
  for (const args of pushArgs(GIT_DEFAULTS, branch, await pushTarget(ctx, branch), lease)) await git(ctx, args);
};
const onServer = async (branch: string) => (await git(ctx, ['--git-dir', server, 'log', '-1', '--format=%s', branch])).trim();

beforeEach(async () => {
  ctx = await makeRepo();
  server = `${ctx.cwd}-server`;
  await git(ctx, ['init', '-q', '--bare', server]);
  await git(ctx, ['init', '-q', '-b', 'main']);
  await commit('one');
});

afterEach(() => rm(server, { recursive: true, force: true }));

describe('choosing the remote', () => {
  test('a first push works with no origin, and sets the upstream', async () => {
    await git(ctx, ['remote', 'add', 'company', server]);
    await push();
    expect(await onServer('main')).toBe('one');
    expect(await out('rev-parse', '--abbrev-ref', '@{upstream}')).toBe('company/main');
  });

  test('pushing somewhere else keeps the upstream unless asked', async () => {
    await git(ctx, ['remote', 'add', 'a', server]);
    await push();
    const target = { branch: 'main', remote: 'a', remoteBranch: 'copy', setUpstream: false };
    await git(ctx, pushToArgs(target));
    expect(await onServer('copy')).toBe('one');
    expect((await pushTarget(ctx, 'main')).remoteBranch).toBe('main');
    await git(ctx, pushToArgs({ ...target, setUpstream: true }));
    expect((await pushTarget(ctx, 'main')).remoteBranch).toBe('copy');
  });

  test('the upstream wins over pushDefault, which wins over origin; otherwise it does not guess', async () => {
    await git(ctx, ['remote', 'add', 'a', server]);
    await git(ctx, ['remote', 'add', 'b', server]);
    expect(await defaultRemote(ctx)).toBeNull();
    await expect(pushTarget(ctx, 'main')).rejects.toThrow('which remote');
    await git(ctx, ['remote', 'add', 'origin', server]);
    expect(await defaultRemote(ctx)).toBe('origin');
    await git(ctx, ['config', 'remote.pushDefault', 'b']);
    expect(await defaultRemote(ctx)).toBe('b');
    await git(ctx, ['push', '-q', '-u', 'a', 'main:trunk']);
    expect(await pushTarget(ctx, 'main')).toEqual({ remote: 'a', remoteBranch: 'trunk', hasUpstream: true });
  });
});

describe('force-pushing', () => {
  beforeEach(async () => {
    await git(ctx, ['remote', 'add', 'origin', server]);
    await commit('two');
    await push();
    await git(ctx, ['commit', '-q', '--amend', '--allow-empty', '-m', 'two, reworded']);
  });

  test('replaces exactly what the preview showed', async () => {
    await expect(push()).rejects.toMatchObject({ code: 'non-fast-forward' });
    const preview = await previewForcePush(ctx);
    expect(preview.overwritten.map((c) => c.subject)).toEqual(['two']);
    await push(preview.lease);
    expect(await onServer('main')).toBe('two, reworded');
  });

  test('is refused when somebody else has pushed in the meantime', async () => {
    const { lease } = await previewForcePush(ctx);
    const theirs = await out('commit-tree', '-p', lease, '-m', 'from a colleague', 'HEAD^{tree}');
    await git(ctx, ['push', '-q', server, `${theirs}:refs/heads/main`]);
    await expect(push(lease)).rejects.toThrow('stale info');
    expect(await onServer('main')).toBe('from a colleague');
  });
});
