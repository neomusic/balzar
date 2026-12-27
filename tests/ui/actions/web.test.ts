import { expect, test } from 'bun:test';
import type { Branch, Remote } from '../../../web/shared/model';
import { availabilityOf } from '../../../web/ui/actions/build';
import { EMPTY_REPO_FACTS } from '../../../web/ui/actions/repo';
import type { ActionContext, RepoFacts } from '../../../web/ui/actions/types';
import { createRequest, openBranch, openCommit, openRepository } from '../../../web/ui/actions/web';

const remote = (name: string, url: string) => ({ name, storedUrl: url, fetchUrl: url, pushUrl: url, storedPushUrl: null }) as Remote;
const facts = (...remotes: Remote[]): RepoFacts => ({ ...EMPTY_REPO_FACTS, overview: { ...EMPTY_REPO_FACTS.overview, remotes } });
const target = (patch: Partial<Branch>) => ({ kind: 'branch' as const, branch: { name: 'dev', ahead: 0, behind: 0, ...patch } as Branch });
const hub = remote('origin', 'git@github.com:ada/engine.git');
const lab = remote('lab', 'git@gitlab.com:ada/engine.git');

const context = (f: RepoFacts, containing: string[] = []) => {
  const done: unknown[] = [];
  const ctx = {
    facts: f,
    notify: (_kind: string, text: string) => done.push(text),
    repo: { act: async (action: () => Promise<unknown>) => action() },
    api: {
      openExternal: async (url: string) => void done.push(url),
      pushTo: async (_id: string, to: unknown) => (done.push(to), ''),
      branchesContaining: async () => containing,
    },
  } as unknown as ActionContext;
  return { ctx, done };
};

test('a branch opens on the remote it tracks, under the name it has there', async () => {
  const { ctx, done } = context(facts(hub, lab));
  const tracked = target({ upstream: 'lab/feature/x' });
  expect(openBranch.label(tracked, ctx.facts)).toBe('Open on GitLab');
  await openBranch.run!(tracked, ctx);
  expect(done).toEqual(['https://gitlab.com/ada/engine/-/tree/feature/x']);
  expect(openBranch.visible!(target({}), ctx.facts)).toBe(false);
});

test('a branch is pushed first when the remote lacks some of it', async () => {
  const { ctx, done } = context(facts(hub));
  expect(createRequest.label(target({}), ctx.facts)).toBe('Push and create pull request');
  await createRequest.run!(target({}), ctx);
  expect(done).toEqual([
    { branch: 'dev', remote: 'origin', remoteBranch: 'dev', setUpstream: true },
    'https://github.com/ada/engine/compare/dev?expand=1',
  ]);
  expect(createRequest.label(target({ upstream: 'origin/dev' }), ctx.facts)).toBe('Create pull request');
  expect(availabilityOf(createRequest, target({ upstream: 'origin/dev', ahead: 1, behind: 1 }), ctx.facts)).toContain('Pull or force-push');
});

test('a commit that was never pushed has no page to open', async () => {
  const commits = { kind: 'commits' as const, commits: [{ hash: 'abc' }] } as Parameters<NonNullable<typeof openCommit.run>>[0];
  const local = context(facts(hub), ['main', 'lab/main']);
  await openCommit.run!(commits, local.ctx);
  expect(local.done).toEqual(['This commit is not on origin yet. Push it first.']);
  const pushed = context(facts(hub), ['main', 'origin/main']);
  await openCommit.run!(commits, pushed.ctx);
  expect(pushed.done).toEqual(['https://github.com/ada/engine/commit/abc']);
});

test('nothing is offered for a server nobody knows', () => {
  const unknown = facts(remote('origin', '/srv/engine.git'));
  expect(createRequest.visible!(target({}), unknown)).toBe(false);
  expect(availabilityOf(openRepository, { kind: 'repo' }, unknown)).toContain('No remote');
});
