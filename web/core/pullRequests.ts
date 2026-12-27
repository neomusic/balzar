import type { Account, PullRequest } from '../shared/model';
import { PULL_REQUEST_LIMIT } from '../shared/providerLinks';
import { providerInfo, type ProviderInfo } from '../shared/providers';
import { gitRaw, type GitContext } from './git';
import { apiBase, authHeaders, getJson } from './providers';
import { resolveRef } from './revisions';

interface GitHubPull {
  number: number;
  title: string;
  draft?: boolean;
  html_url: string;
  updated_at: string;
  user: { login: string } | null;
  head: { ref: string; repo: { full_name: string } | null };
  base: { ref: string; repo: { full_name: string } | null };
}

interface GitLabRequest {
  iid: number;
  title: string;
  draft?: boolean;
  web_url: string;
  updated_at: string;
  author: { username: string } | null;
  source_branch: string;
  target_branch: string;
  source_project_id: number | null;
  target_project_id: number;
}

// Gitea answers with GitHub's shape.
const fromGitHub = (pull: GitHubPull): PullRequest => ({
  number: pull.number,
  title: pull.title,
  author: pull.user?.login ?? 'unknown',
  draft: pull.draft ?? false,
  source: pull.head.ref,
  target: pull.base.ref,
  // The repository is null once a fork has been deleted.
  fork: pull.head.repo === null || pull.head.repo.full_name !== pull.base.repo?.full_name,
  url: pull.html_url,
  updatedAt: pull.updated_at,
});

const fromGitLab = (request: GitLabRequest): PullRequest => ({
  number: request.iid,
  title: request.title,
  author: request.author?.username ?? 'unknown',
  draft: request.draft ?? false,
  source: request.source_branch,
  target: request.target_branch,
  fork: request.source_project_id !== request.target_project_id,
  url: request.web_url,
  updatedAt: request.updated_at,
});

/** The open ones, most recently updated first. `repository` is its full name, such as "group/app". */
export const listPullRequests = async (account: Account, token: string, repository: string): Promise<PullRequest[]> => {
  const { family, label } = providerInfo(account.provider);
  const get = <T>(path: string) => getJson<T[]>(`${apiBase(account)}${path}`, authHeaders(account, token), account.trustServer);
  const name = repository.split('/').map(encodeURIComponent).join('/');
  switch (family) {
    case 'github':
      return (await get<GitHubPull>(`/repos/${name}/pulls?state=open&sort=updated&direction=desc&per_page=${PULL_REQUEST_LIMIT}`)).map(
        fromGitHub,
      );
    case 'gitea':
      return (await get<GitHubPull>(`/repos/${name}/pulls?state=open&sort=recentupdate&limit=${PULL_REQUEST_LIMIT}`)).map(fromGitHub);
    case 'gitlab': {
      const project = encodeURIComponent(repository);
      return (
        await get<GitLabRequest>(`/projects/${project}/merge_requests?state=opened&order_by=updated_at&per_page=${PULL_REQUEST_LIMIT}`)
      ).map(fromGitLab);
    }
    default:
      throw new Error(`Balzar cannot list the pull requests of ${label}`);
  }
};

/**
 * How to get a pull request's commits, and the branch to check out for them. A fork's go to a local
 * `pr/<number>`, which is never forced, so commits added there are not lost.
 */
export const pullRequestCheckout = async (
  ctx: GitContext,
  remote: string,
  family: ProviderInfo['family'],
  { number, source, fork }: Pick<PullRequest, 'number' | 'source' | 'fork'>,
): Promise<{ fetch: string[]; branch: string }> => {
  if (fork) {
    const head = family === 'gitlab' ? `refs/merge-requests/${number}/head` : `refs/pull/${number}/head`;
    return { fetch: ['fetch', '--progress', '--', remote, `${head}:refs/heads/pr/${number}`], branch: `pr/${number}` };
  }
  const local = await resolveRef(ctx, `refs/heads/${source}`);
  return {
    fetch: ['fetch', '--progress', '--', remote, `+refs/heads/${source}:refs/remotes/${remote}/${source}`],
    branch: local ? source : `${remote}/${source}`,
  };
};

/** Brings a local branch up to the remote one, unless it has commits of its own or is checked out somewhere. */
export const catchUpBranch = async (ctx: GitContext, remote: string, branch: string): Promise<void> => {
  await gitRaw(ctx, ['fetch', '--quiet', '.', `refs/remotes/${remote}/${branch}:refs/heads/${branch}`]);
};
