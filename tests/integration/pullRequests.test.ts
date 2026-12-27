import { beforeEach, expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { absoluteGitDir, git, type GitContext } from '../../web/core/git';
import { native } from '../../web/core/native';
import { catchUpBranch, listPullRequests, pullRequestCheckout } from '../../web/core/pullRequests';
import { switchTo } from '../../web/core/switch';
import type { Account, ProviderKind } from '../../web/shared/model';
import { makeRepo } from './harness';

let here: GitContext;
let server: GitContext;
const out = async (ctx: GitContext, ...args: string[]) => (await git(ctx, args)).trim();
const account = (provider: ProviderKind, baseUrl: string) => ({ provider, baseUrl, trustServer: false, username: 'ada' }) as Account;

/** Answers the next request, and tells which one it was. */
const answer = (status: number, body: unknown) => {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  native.httpGet = async (url, headers) => {
    asked.push({ url, headers });
    return { status, body: JSON.stringify(body) } as Awaited<ReturnType<typeof native.httpGet>>;
  };
  return asked;
};

test('reads GitHub pull requests, forks and deleted forks included', async () => {
  const base = { ref: 'main', repo: { full_name: 'ada/engine' } };
  const pull = { title: 'Add', html_url: 'https://x', updated_at: '2026-01-01T00:00:00Z', user: { login: 'bob' }, base };
  const asked = answer(200, [
    { ...pull, number: 1, draft: true, head: { ref: 'feat/a', repo: { full_name: 'ada/engine' } } },
    { ...pull, number: 2, head: { ref: 'main', repo: { full_name: 'bob/engine' } } },
    { ...pull, number: 3, user: null, head: { ref: 'gone', repo: null } },
  ]);
  const list = await listPullRequests(account('github', 'https://github.com'), 'secret', 'ada/engine');
  expect(list.map((r) => [r.number, r.source, r.fork, r.draft, r.author])).toEqual([
    [1, 'feat/a', false, true, 'bob'],
    [2, 'main', true, false, 'bob'],
    [3, 'gone', true, false, 'unknown'],
  ]);
  expect(asked[0]!.url).toStartWith('https://api.github.com/repos/ada/engine/pulls?');
  expect(asked[0]!.url).not.toContain('secret');
});

test('reads GitLab merge requests from a nested group', async () => {
  const asked = answer(200, [
    {
      iid: 7,
      title: 'Add',
      web_url: 'https://x',
      updated_at: '',
      author: { username: 'bob' },
      source_branch: 'a',
      target_branch: 'main',
      source_project_id: 1,
      target_project_id: 1,
    },
  ]);
  const [request] = await listPullRequests(account('gitlab-self-managed', 'https://lab.example.com/'), 't', 'group/sub/app');
  expect(request).toMatchObject({ number: 7, source: 'a', target: 'main', fork: false, draft: false });
  expect(asked[0]!.url).toStartWith('https://lab.example.com/api/v4/projects/group%2Fsub%2Fapp/merge_requests?');
});

test('says so when access is denied, without the token', async () => {
  answer(403, {});
  const failure = listPullRequests(account('gitea', 'https://gitea.com'), 'secret', 'a/b');
  await expect(failure).rejects.toThrow('Authentication rejected by gitea.com (403)');
});

beforeEach(async () => {
  const root = await makeRepo();
  server = { ...root, cwd: join(root.cwd, 'server') };
  here = { ...root, cwd: join(root.cwd, 'here') };
  await mkdir(server.cwd);
  await git(server, ['init', '-q', '-b', 'main']);
  await git(server, ['commit', '-q', '--allow-empty', '-m', 'one']);
  await git(root, ['clone', '-q', server.cwd, here.cwd]);
  await git(server, ['checkout', '-q', '-b', 'feat/a']);
  await git(server, ['commit', '-q', '--allow-empty', '-m', 'two']);
  await git(server, ['update-ref', 'refs/pull/2/head', 'HEAD']);
  await git(server, ['update-ref', 'refs/merge-requests/2/head', 'HEAD']);
});

test('a branch of the repository is checked out as itself, so that it can be pushed back', async () => {
  const request = { number: 1, source: 'feat/a', fork: false };
  const { fetch, branch } = await pullRequestCheckout(here, 'origin', 'github', request);
  await git(here, fetch);
  expect(branch).toBe('origin/feat/a');
  expect(await out(here, 'rev-parse', branch)).toBe(await out(server, 'rev-parse', 'feat/a'));
  await switchTo(here, await absoluteGitDir(here), { kind: 'branch', name: branch }, 'bring');
  expect(await out(here, 'symbolic-ref', '--short', 'HEAD')).toBe('feat/a');
  expect(await out(here, 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe('origin/feat/a');
});

test('an older local branch catches up, one with commits of its own stays', async () => {
  const request = { number: 1, source: 'feat/a', fork: false };
  await git(here, ['branch', 'feat/a', 'main']);
  const { fetch, branch } = await pullRequestCheckout(here, 'origin', 'github', request);
  expect(branch).toBe('feat/a');
  await git(here, fetch);
  await catchUpBranch(here, 'origin', branch);
  expect(await out(here, 'rev-parse', 'feat/a')).toBe(await out(server, 'rev-parse', 'feat/a'));
  const mine = await out(here, 'commit-tree', '-p', 'main', '-m', 'mine', 'main^{tree}');
  await git(here, ['branch', '-f', 'feat/a', mine]);
  await catchUpBranch(here, 'origin', branch);
  expect(await out(here, 'rev-parse', 'feat/a')).toBe(mine);
});

test('a fork gets a branch of its own, which is not overwritten later', async () => {
  for (const family of ['github', 'gitlab'] as const) {
    const { fetch, branch } = await pullRequestCheckout(here, 'origin', family, { number: 2, source: 'main', fork: true });
    await git(here, fetch);
    expect(await out(here, 'rev-parse', branch)).toBe(await out(server, 'rev-parse', 'feat/a'));
  }
  await git(here, ['checkout', '-q', 'pr/2']);
  await git(here, ['commit', '-q', '--allow-empty', '-m', 'mine']);
  await git(here, ['checkout', '-q', 'main']);
  await git(server, ['commit', '-q', '--allow-empty', '-m', 'three']);
  await git(server, ['update-ref', 'refs/pull/2/head', 'HEAD']);
  const { fetch } = await pullRequestCheckout(here, 'origin', 'github', { number: 2, source: 'main', fork: true });
  await expect(git(here, fetch)).rejects.toThrow('non-fast-forward');
  expect(await out(here, 'log', '-1', '--format=%s', 'pr/2')).toBe('mine');
});
