import type { Branch, Remote } from '../../shared/model';
import { canList, providerLinks, type ProviderLinks } from '../../shared/providerLinks';
import { mainRemote } from './tag';
import type { Action, ActionContext, RepoFacts, TargetOf } from './types';

const linksOf = (remote: Remote | undefined, facts: RepoFacts): ProviderLinks | null =>
  // The stored URL may be a shorthand of the user's own, which only Git can expand.
  remote ? (providerLinks(remote.storedUrl, facts.accounts) ?? providerLinks(remote.fetchUrl, facts.accounts)) : null;

const mainLinks = (facts: RepoFacts): ProviderLinks | null => {
  const name = mainRemote(facts.overview);
  return linksOf(
    facts.overview.remotes.find((r) => r.name === name),
    facts,
  );
};

/** Where a branch is, or would be, on a remote. */
const placeOf = (branch: Branch, facts: RepoFacts): { remote: string; name: string; links: ProviderLinks; pushed: boolean } | null => {
  const { remotes } = facts.overview;
  const ref = branch.remote ? branch.name : branch.upstream;
  const tracked = ref === undefined ? undefined : remotes.find((r) => ref.startsWith(`${r.name}/`));
  const remote = tracked ?? remotes.find((r) => r.name === mainRemote(facts.overview));
  const links = linksOf(remote, facts);
  if (!remote || !links) return null;
  return { remote: remote.name, name: tracked ? ref!.slice(tracked.name.length + 1) : branch.name, links, pushed: tracked !== undefined };
};

/** Opens a page about a commit, unless no remote is known to have it. */
const openForCommit = async (hash: string, page: string, ctx: ActionContext): Promise<void> => {
  const { project, overview } = ctx.facts;
  const branches = await ctx.api.branchesContaining(project.id, hash);
  const remote = mainRemote(overview);
  if (!branches.some((name) => name.replace(/^remotes\//, '').startsWith(`${remote}/`))) {
    ctx.notify('info', `This commit is not on ${remote} yet. Push it first.`);
    return;
  }
  await ctx.api.openExternal(page);
};

export const openCommit: Action<'commits'> = {
  id: 'commit.openWeb',
  target: 'commits',
  group: 'copy',
  label: (_target, facts) => `Open on ${mainLinks(facts)!.provider}`,
  visible: ({ commits }, facts) => commits.length === 1 && mainLinks(facts) !== null,
  run: ({ commits }, ctx) => openForCommit(commits[0]!.hash, mainLinks(ctx.facts)!.commit(commits[0]!.hash), ctx),
};

export const openCommitFile: Action<'commit-file'> = {
  id: 'commitFile.openWeb',
  target: 'commit-file',
  group: 'copy',
  label: (_target, facts) => `Open on ${mainLinks(facts)!.provider}`,
  visible: ({ deleted }, facts) => !deleted && mainLinks(facts) !== null,
  run: ({ hash, path }, ctx) => openForCommit(hash, mainLinks(ctx.facts)!.file(hash, path), ctx),
};

export const openBranch: Action<'branch'> = {
  id: 'branch.openWeb',
  target: 'branch',
  group: 'web',
  label: ({ branch }, facts) => `Open on ${placeOf(branch, facts)!.links.provider}`,
  visible: ({ branch }, facts) => placeOf(branch, facts)?.pushed === true,
  run: ({ branch }, ctx) => {
    const { links, name } = placeOf(branch, ctx.facts)!;
    return ctx.api.openExternal(links.branch(name));
  },
};

const needsPush = (branch: Branch, facts: RepoFacts): boolean => !branch.remote && (!placeOf(branch, facts)!.pushed || branch.ahead > 0);

export const createRequest: Action<'branch'> = {
  id: 'branch.createRequest',
  target: 'branch',
  group: 'web',
  label: ({ branch }, facts) => {
    const { request } = placeOf(branch, facts)!.links;
    return needsPush(branch, facts) ? `Push and create ${request}` : `Create ${request}`;
  },
  visible: ({ branch }, facts) => placeOf(branch, facts) !== null,
  available: ({ branch }, facts) =>
    !needsPush(branch, facts) || branch.behind === 0 || 'Its remote branch has other commits. Pull or force-push first',
  run: async ({ branch }, ctx) => {
    const { links, name, remote, pushed: tracked } = placeOf(branch, ctx.facts)!;
    if (needsPush(branch, ctx.facts)) {
      const target = { branch: branch.name, remote, remoteBranch: name, setUpstream: !tracked };
      const pushed = await ctx.repo.act(async () => {
        await ctx.api.pushTo(ctx.facts.project.id, target);
        return true;
      }, `Pushed ${branch.name} to ${remote}`);
      if (!pushed) return;
    }
    await ctx.api.openExternal(links.newRequest(name));
  },
};

export const openRepository: Action<'repo'> = {
  id: 'repo.openWeb',
  target: 'repo',
  group: 'manage',
  label: (_target: TargetOf<'repo'>, facts) => `Open on ${mainLinks(facts)?.provider ?? 'the Web'}`,
  available: (_target, facts) => mainLinks(facts) !== null || 'No remote on a provider Balzar knows. Add an account for its server',
  run: (_target, ctx) => ctx.api.openExternal(mainLinks(ctx.facts)!.repository),
};

/** The remote whose pull requests can be listed: that takes an account with a token on a provider that supports it. */
export const requestsSource = (facts: RepoFacts): { remote: string; request: string } | null => {
  const remote = mainRemote(facts.overview);
  const links = mainLinks(facts);
  const { account } = links ?? {};
  if (!remote || !links || !account?.hasToken || !canList(account.provider)) return null;
  return { remote, request: links.request };
};

export const viewRequests: Action<'repo'> = {
  id: 'repo.viewRequests',
  target: 'repo',
  group: 'view',
  label: (_target, facts) => (requestsSource(facts)?.request === 'merge request' ? 'Merge Requests' : 'Pull Requests'),
  available: (_target, facts) => requestsSource(facts) !== null || 'Add a GitHub, GitLab or Gitea account for this remote first',
  run: (_target, ctx) => ctx.repo.setView({ kind: 'pull-requests' }),
};
