import type { Account, ProviderKind } from './model';
import { hostOf, providerInfo, PROVIDERS, sshHostsFor, type ProviderInfo } from './providers';

export interface ProviderLinks {
  /** Such as "GitHub". */
  provider: string;
  /** What the provider calls a pull request. */
  request: string;
  repository: string;
  /** The account its server was recognised by, if any. */
  account?: Account;
  commit: (sha: string) => string;
  branch: (name: string) => string;
  file: (sha: string, path: string) => string;
  /** The page that opens a pull request, towards the default branch unless the user picks another there. */
  newRequest: (branch: string) => string;
}

const NAMES: Record<ProviderInfo['family'], string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  azure: 'Azure DevOps',
  gitea: 'Gitea',
  custom: '',
};

/** Slashes stay readable, and what the remote had already encoded is not encoded twice. */
const encodePath = (path: string): string =>
  path
    .split('/')
    .map((segment) => {
      try {
        return encodeURIComponent(decodeURIComponent(segment));
      } catch {
        return encodeURIComponent(segment);
      }
    })
    .join('/');

/** For names typed by people, where a percent sign is only that. */
const encodeName = (name: string): string => name.split('/').map(encodeURIComponent).join('/');

interface RemoteAddress {
  web: boolean;
  /** With no slashes around it, and no ".git". */
  path: string;
}

const parseRemote = (url: string): RemoteAddress | null => {
  const clean = (path: string) => path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '');
  const scp = /^(?:[^@/\s]+@)?[\w.-]{2,}:(?!\/\/)(.+)$/.exec(url);
  if (scp) return { web: false, path: clean(scp[1]!) };
  try {
    const { protocol, pathname } = new URL(url);
    if (!['http:', 'https:', 'ssh:', 'git+ssh:'].includes(protocol)) return null;
    return { web: protocol.startsWith('http'), path: clean(pathname) };
  } catch {
    return null;
  }
};

/** Whoever serves `host`: one of the user's accounts, or a public service that needs none. */
const serverFor = (host: string, accounts: readonly Account[]): { kind: ProviderKind; baseUrl: string; account?: Account } | null => {
  const account = accounts.find((a) => providerInfo(a.provider).family !== 'custom' && sshHostsFor(a.provider, a.baseUrl).includes(host));
  if (account) return { kind: account.provider, baseUrl: account.baseUrl, account };
  if (host.endsWith('.visualstudio.com') && !host.startsWith('vs-ssh.')) return { kind: 'azure-devops', baseUrl: `https://${host}` };
  const known = PROVIDERS.find((p) => p.defaultUrl && sshHostsFor(p.kind, p.defaultUrl).includes(host));
  return known ? { kind: known.kind, baseUrl: known.defaultUrl } : null;
};

const repositoryUrl = (kind: ProviderKind, baseUrl: string, { web, path }: RemoteAddress): string | null => {
  const base = new URL(baseUrl);
  const root = base.pathname.replace(/^\/+|\/+$/g, '');
  if (kind === 'azure-devops' || kind === 'azure-devops-server') {
    // The account's address goes down to the organization, which the path of the remote also has.
    const [version, organization, project, repo] = path.split('/');
    if (!web && version === 'v3') {
      return organization && project && repo ? `https://dev.azure.com/${encodePath(`${organization}/${project}/_git/${repo}`)}` : null;
    }
    return path.includes('_git/') ? `${base.origin}/${encodePath(path)}` : null;
  }
  // A server may live in a folder of its host, which only its web addresses mention.
  const own = web && root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
  const home = root ? `${base.origin}/${root}` : base.origin;
  if (kind === 'bitbucket-server') {
    const [, project, repo] = /^(?:scm\/)?([^/]+)\/([^/]+)$/.exec(own) ?? [];
    if (!project || !repo) return null;
    const owner = project.startsWith('~') ? `users/${encodePath(project.slice(1))}` : `projects/${encodePath(project)}`;
    return `${home}/${owner}/repos/${encodePath(repo)}`;
  }
  return own.includes('/') ? `${home}/${encodePath(own)}` : null;
};

/** Web pages for a remote, whatever the protocol it is reached by; null when its server is not a known one. */
export const providerLinks = (remoteUrl: string, accounts: readonly Account[]): ProviderLinks | null => {
  const address = parseRemote(remoteUrl);
  const host = hostOf(remoteUrl) || /^([\w.-]{2,}):/.exec(remoteUrl)?.[1]?.toLowerCase();
  const server = address && host ? serverFor(host, accounts) : null;
  const repository = server && address ? repositoryUrl(server.kind, server.baseUrl, address) : null;
  if (!server || !repository) return null;

  const { family } = providerInfo(server.kind);
  const names = {
    provider: NAMES[family],
    request: family === 'gitlab' ? 'merge request' : 'pull request',
    repository,
    account: server.account,
  };
  const query = encodeURIComponent;
  switch (family) {
    case 'github':
      return {
        ...names,
        commit: (sha) => `${repository}/commit/${sha}`,
        branch: (name) => `${repository}/tree/${encodeName(name)}`,
        file: (sha, path) => `${repository}/blob/${sha}/${encodeName(path)}`,
        newRequest: (branch) => `${repository}/compare/${encodeName(branch)}?expand=1`,
      };
    case 'gitlab':
      return {
        ...names,
        commit: (sha) => `${repository}/-/commit/${sha}`,
        branch: (name) => `${repository}/-/tree/${encodeName(name)}`,
        file: (sha, path) => `${repository}/-/blob/${sha}/${encodeName(path)}`,
        newRequest: (branch) => `${repository}/-/merge_requests/new?${query('merge_request[source_branch]')}=${query(branch)}`,
      };
    case 'bitbucket':
      return server.kind === 'bitbucket'
        ? {
            ...names,
            commit: (sha) => `${repository}/commits/${sha}`,
            branch: (name) => `${repository}/branch/${encodeName(name)}`,
            file: (sha, path) => `${repository}/src/${sha}/${encodeName(path)}`,
            newRequest: (branch) => `${repository}/pull-requests/new?source=${query(branch)}`,
          }
        : {
            ...names,
            commit: (sha) => `${repository}/commits/${sha}`,
            branch: (name) => `${repository}/browse?at=${query(`refs/heads/${name}`)}`,
            file: (sha, path) => `${repository}/browse/${encodeName(path)}?at=${sha}`,
            newRequest: (branch) => `${repository}/pull-requests?create&sourceBranch=${query(`refs/heads/${branch}`)}`,
          };
    case 'azure':
      return {
        ...names,
        commit: (sha) => `${repository}/commit/${sha}`,
        branch: (name) => `${repository}?version=GB${query(name)}`,
        file: (sha, path) => `${repository}?path=${query(`/${path}`)}&version=GC${sha}`,
        newRequest: (branch) => `${repository}/pullrequestcreate?sourceRef=${query(branch)}`,
      };
    case 'gitea':
      return {
        ...names,
        commit: (sha) => `${repository}/commit/${sha}`,
        branch: (name) => `${repository}/src/branch/${encodeName(name)}`,
        file: (sha, path) => `${repository}/src/commit/${sha}/${encodeName(path)}`,
        newRequest: (branch) => `${repository}/compare/${encodeName(branch)}`,
      };
    case 'custom':
      return null;
  }
};

/** Whether Balzar can list the open pull requests of a provider. */
export const canList = (kind: ProviderKind): boolean => ['github', 'gitlab', 'gitea'].includes(providerInfo(kind).family);

/** "group/app", as the APIs of the listed families want it. */
export const repositoryName = ({ repository, account }: ProviderLinks): string =>
  decodeURIComponent(repository.slice((account?.baseUrl.replace(/\/+$/, '') ?? new URL(repository).origin).length + 1));

/** How many open pull requests are listed at most. */
export const PULL_REQUEST_LIMIT = 50;
