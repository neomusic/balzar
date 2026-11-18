import type { ProviderKind } from './model';

export interface ProviderInfo {
  kind: ProviderKind;
  family: 'github' | 'gitlab' | 'bitbucket' | 'azure' | 'gitea' | 'custom';
  label: string;
  selfHosted: boolean;
  defaultUrl: string;
  urlHint: string;
  usernameRequired: boolean;
  tokenLabel: string;
  tokenHelp: string;
  accent: string;
}

export const PROVIDERS: readonly ProviderInfo[] = [
  {
    kind: 'github',
    family: 'github',
    label: 'GitHub',
    selfHosted: false,
    defaultUrl: 'https://github.com',
    urlHint: 'https://github.com',
    usernameRequired: false,
    tokenLabel: 'Personal access token',
    tokenHelp: 'Scopes: repo, read:user, user:email',
    accent: '#8b949e',
  },
  {
    kind: 'github-enterprise',
    family: 'github',
    label: 'GitHub Enterprise Server',
    selfHosted: true,
    defaultUrl: '',
    urlHint: 'https://github.example.com',
    usernameRequired: false,
    tokenLabel: 'Personal access token',
    tokenHelp: 'Scopes: repo, read:user, user:email',
    accent: '#8b949e',
  },
  {
    kind: 'gitlab',
    family: 'gitlab',
    label: 'GitLab',
    selfHosted: false,
    defaultUrl: 'https://gitlab.com',
    urlHint: 'https://gitlab.com',
    usernameRequired: false,
    tokenLabel: 'Personal access token',
    tokenHelp: 'Scopes: api (or read_api + read_repository + write_repository)',
    accent: '#fc6d26',
  },
  {
    kind: 'gitlab-self-managed',
    family: 'gitlab',
    label: 'GitLab Self-Managed',
    selfHosted: true,
    defaultUrl: '',
    urlHint: 'https://gitlab.example.com',
    usernameRequired: false,
    tokenLabel: 'Personal access token',
    tokenHelp: 'Scopes: api (or read_api + read_repository + write_repository)',
    accent: '#fc6d26',
  },
  {
    kind: 'bitbucket',
    family: 'bitbucket',
    label: 'Bitbucket Cloud',
    selfHosted: false,
    defaultUrl: 'https://bitbucket.org',
    urlHint: 'https://bitbucket.org',
    usernameRequired: true,
    tokenLabel: 'App password / API token',
    tokenHelp: 'Permissions: account read, repositories read & write',
    accent: '#2684ff',
  },
  {
    kind: 'bitbucket-server',
    family: 'bitbucket',
    label: 'Bitbucket Data Center',
    selfHosted: true,
    defaultUrl: '',
    urlHint: 'https://bitbucket.example.com',
    usernameRequired: true,
    tokenLabel: 'HTTP access token',
    tokenHelp: 'Project / repository read & write',
    accent: '#2684ff',
  },
  {
    kind: 'azure-devops',
    family: 'azure',
    label: 'Azure DevOps Services',
    selfHosted: false,
    defaultUrl: 'https://dev.azure.com/',
    urlHint: 'https://dev.azure.com/your-organization',
    usernameRequired: false,
    tokenLabel: 'Personal access token',
    tokenHelp: 'Scopes: Code (Read & Write), User Profile (Read)',
    accent: '#3b8eea',
  },
  {
    kind: 'azure-devops-server',
    family: 'azure',
    label: 'Azure DevOps Server',
    selfHosted: true,
    defaultUrl: '',
    urlHint: 'https://devops.example.com/tfs/DefaultCollection',
    usernameRequired: false,
    tokenLabel: 'Personal access token',
    tokenHelp: 'Scopes: Code (Read & Write)',
    accent: '#3b8eea',
  },
  {
    kind: 'gitea',
    family: 'gitea',
    label: 'Gitea',
    selfHosted: false,
    defaultUrl: 'https://gitea.com',
    urlHint: 'https://gitea.com',
    usernameRequired: false,
    tokenLabel: 'Access token',
    tokenHelp: 'Scopes: read:user, write:repository',
    accent: '#609926',
  },
  {
    kind: 'gitea-self-hosted',
    family: 'gitea',
    label: 'Gitea / Forgejo Self-Hosted',
    selfHosted: true,
    defaultUrl: '',
    urlHint: 'https://git.example.com',
    usernameRequired: false,
    tokenLabel: 'Access token',
    tokenHelp: 'Scopes: read:user, write:repository',
    accent: '#609926',
  },
  {
    kind: 'custom',
    family: 'custom',
    label: 'Other Git server',
    selfHosted: true,
    defaultUrl: '',
    urlHint: 'https://git.example.com',
    usernameRequired: true,
    tokenLabel: 'Password / token',
    tokenHelp: 'Used only for HTTPS authentication',
    accent: '#a78bfa',
  },
];

export function providerInfo(kind: ProviderKind): ProviderInfo {
  const info = PROVIDERS.find((p) => p.kind === kind);
  if (!info) throw new Error(`Unknown provider: ${kind}`);
  return info;
}

export function normalizeBaseUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (!trimmed) return trimmed;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function hostOf(url: string): string | null {
  const scp = /^[\w.-]+@([\w.-]+):/.exec(url);
  if (scp) return scp[1]!.toLowerCase();
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Azure DevOps and GitHub both serve SSH from a host different from the web UI. */
export function sshHostsFor(kind: ProviderKind, baseUrl: string): string[] {
  const host = hostOf(baseUrl);
  const hosts = host ? [host] : [];
  if (kind === 'azure-devops') hosts.push('ssh.dev.azure.com', 'vs-ssh.visualstudio.com');
  if (kind === 'github') hosts.push('ssh.github.com');
  if (kind === 'bitbucket') hosts.push('altssh.bitbucket.org');
  return hosts;
}
