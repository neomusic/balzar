import type { Account, RemoteRepository } from '../shared/model';
import { hostOf, providerInfo, sshHostsFor } from '../shared/providers';
import { native, type Env, type HttpResult } from './native';
import { base64 } from './platform';

/** Requests go through Rust: enterprise servers often need a per-account certificate policy the webview can't apply. */
function request(url: string, headers: Record<string, string>, trustServer: boolean): Promise<HttpResult> {
  return native.httpGet(url, { Accept: 'application/json', 'User-Agent': 'Balzar', ...headers }, trustServer);
}

export async function getJson<T>(url: string, headers: Record<string, string>, trustServer: boolean): Promise<T> {
  const res = await request(url, headers, trustServer);
  if (res.status === 401 || res.status === 403) throw new Error(`Authentication rejected by ${new URL(url).host} (${res.status})`);
  if (res.status >= 300 && res.status < 400) throw new Error(`Unexpected redirect from ${new URL(url).host}: check the server URL`);
  if (res.status >= 400) throw new Error(`${new URL(url).host} answered ${res.status}`);
  try {
    return JSON.parse(res.body) as T;
  } catch {
    throw new Error(`${new URL(url).host} did not return JSON: check the server URL`);
  }
}

const basic = (user: string, secret: string): string => `Basic ${base64(`${user}:${secret}`)}`;

export function apiBase(account: Pick<Account, 'provider' | 'baseUrl'>): string {
  const base = account.baseUrl.replace(/\/+$/, '');
  switch (account.provider) {
    case 'github':
      return 'https://api.github.com';
    case 'github-enterprise':
      return `${base}/api/v3`;
    case 'gitlab':
    case 'gitlab-self-managed':
      return `${base}/api/v4`;
    case 'bitbucket':
      return 'https://api.bitbucket.org/2.0';
    case 'bitbucket-server':
      return `${base}/rest/api/1.0`;
    case 'azure-devops':
    case 'azure-devops-server':
      return base;
    case 'gitea':
    case 'gitea-self-hosted':
      return `${base}/api/v1`;
    case 'custom':
      return base;
  }
}

export function authHeaders(account: Account, token: string): Record<string, string> {
  switch (providerInfo(account.provider).family) {
    case 'github':
      return { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' };
    case 'gitlab':
      return { 'PRIVATE-TOKEN': token };
    case 'bitbucket':
      return account.provider === 'bitbucket' ? { Authorization: basic(account.username, token) } : { Authorization: `Bearer ${token}` };
    case 'azure':
      return { Authorization: basic('', token) };
    case 'gitea':
      return { Authorization: `token ${token}` };
    case 'custom':
      return { Authorization: basic(account.username, token) };
  }
}

export interface VerifiedProfile {
  username: string;
  displayName?: string;
  email?: string;
  avatarUrl?: string;
}

export async function verifyAccount(account: Account, token: string): Promise<VerifiedProfile> {
  const api = apiBase(account);
  const headers = authHeaders(account, token);
  const trust = account.trustServer;
  switch (account.provider) {
    case 'github':
    case 'github-enterprise': {
      const u = await getJson<{ login: string; name?: string; email?: string; avatar_url?: string }>(`${api}/user`, headers, trust);
      return { username: u.login, displayName: u.name, email: u.email ?? undefined, avatarUrl: u.avatar_url };
    }
    case 'gitlab':
    case 'gitlab-self-managed': {
      const u = await getJson<{ username: string; name?: string; email?: string; public_email?: string; avatar_url?: string }>(
        `${api}/user`,
        headers,
        trust,
      );
      return { username: u.username, displayName: u.name, email: u.email ?? u.public_email, avatarUrl: u.avatar_url };
    }
    case 'bitbucket': {
      const u = await getJson<{ username?: string; nickname?: string; display_name?: string }>(`${api}/user`, headers, trust);
      return { username: u.username ?? u.nickname ?? account.username, displayName: u.display_name };
    }
    case 'bitbucket-server': {
      const u = await getJson<{ name: string; displayName?: string; emailAddress?: string }>(
        `${api}/users/${encodeURIComponent(account.username)}`,
        headers,
        trust,
      );
      return { username: u.name, displayName: u.displayName, email: u.emailAddress };
    }
    case 'azure-devops':
    case 'azure-devops-server': {
      const data = await getJson<{ authenticatedUser?: { providerDisplayName?: string; properties?: { Account?: { $value?: string } } } }>(
        `${api}/_apis/connectionData`,
        headers,
        trust,
      );
      const user = data.authenticatedUser;
      return {
        username: user?.properties?.Account?.$value ?? account.username,
        displayName: user?.providerDisplayName,
        email: user?.properties?.Account?.$value?.includes('@') ? user.properties.Account.$value : undefined,
      };
    }
    case 'gitea':
    case 'gitea-self-hosted': {
      const u = await getJson<{ login: string; full_name?: string; email?: string; avatar_url?: string }>(`${api}/user`, headers, trust);
      return { username: u.login, displayName: u.full_name, email: u.email, avatarUrl: u.avatar_url };
    }
    case 'custom': {
      const res = await request(account.baseUrl, headers, trust);
      if (res.status === 401 || res.status === 403) throw new Error(`Authentication rejected (${res.status})`);
      return { username: account.username };
    }
  }
}

export async function listRepositories(account: Account, token: string): Promise<RemoteRepository[]> {
  const api = apiBase(account);
  const headers = authHeaders(account, token);
  const trust = account.trustServer;
  switch (account.provider) {
    case 'github':
    case 'github-enterprise': {
      type R = {
        name: string;
        full_name: string;
        description?: string;
        clone_url: string;
        ssh_url: string;
        private: boolean;
        updated_at: string;
      };
      const rows = await getJson<R[]>(`${api}/user/repos?per_page=100&sort=updated`, headers, trust);
      return rows.map((r) => ({
        name: r.name,
        fullName: r.full_name,
        description: r.description,
        httpsUrl: r.clone_url,
        sshUrl: r.ssh_url,
        private: r.private,
        updatedAt: r.updated_at,
      }));
    }
    case 'gitlab':
    case 'gitlab-self-managed': {
      type R = {
        name: string;
        path_with_namespace: string;
        description?: string;
        http_url_to_repo: string;
        ssh_url_to_repo: string;
        visibility: string;
        last_activity_at: string;
      };
      const rows = await getJson<R[]>(`${api}/projects?membership=true&per_page=100&order_by=last_activity_at&simple=true`, headers, trust);
      return rows.map((r) => ({
        name: r.name,
        fullName: r.path_with_namespace,
        description: r.description,
        httpsUrl: r.http_url_to_repo,
        sshUrl: r.ssh_url_to_repo,
        private: r.visibility !== 'public',
        updatedAt: r.last_activity_at,
      }));
    }
    case 'bitbucket': {
      type L = { name: string; href: string };
      type R = { name: string; full_name: string; description?: string; is_private: boolean; updated_on: string; links: { clone: L[] } };
      const page = await getJson<{ values: R[] }>(`${api}/repositories?role=member&pagelen=100&sort=-updated_on`, headers, trust);
      return page.values.map((r) => ({
        name: r.name,
        fullName: r.full_name,
        description: r.description,
        httpsUrl: r.links.clone.find((l) => l.name === 'https')?.href ?? '',
        sshUrl: r.links.clone.find((l) => l.name === 'ssh')?.href,
        private: r.is_private,
        updatedAt: r.updated_on,
      }));
    }
    case 'bitbucket-server': {
      type L = { name: string; href: string };
      type R = { slug: string; name: string; description?: string; public?: boolean; project: { key: string }; links: { clone?: L[] } };
      const page = await getJson<{ values: R[] }>(`${api}/repos?limit=100`, headers, trust);
      return page.values.map((r) => ({
        name: r.name,
        fullName: `${r.project.key}/${r.slug}`,
        description: r.description,
        httpsUrl: r.links.clone?.find((l) => l.name === 'http')?.href ?? '',
        sshUrl: r.links.clone?.find((l) => l.name === 'ssh')?.href,
        private: !r.public,
      }));
    }
    case 'azure-devops':
    case 'azure-devops-server': {
      type R = {
        name: string;
        remoteUrl: string;
        sshUrl?: string;
        project: { name: string; visibility?: string; lastUpdateTime?: string };
      };
      const page = await getJson<{ value: R[] }>(`${api}/_apis/git/repositories?api-version=6.0`, headers, trust);
      return page.value.map((r) => ({
        name: r.name,
        fullName: `${r.project.name}/${r.name}`,
        httpsUrl: r.remoteUrl.replace(/^https:\/\/[^@/]+@/, 'https://'),
        sshUrl: r.sshUrl,
        private: r.project.visibility !== 'public',
        updatedAt: r.project.lastUpdateTime,
      }));
    }
    case 'gitea':
    case 'gitea-self-hosted': {
      type R = {
        name: string;
        full_name: string;
        description?: string;
        clone_url: string;
        ssh_url: string;
        private: boolean;
        updated_at: string;
      };
      const rows = await getJson<R[]>(`${api}/user/repos?limit=50`, headers, trust);
      return rows.map((r) => ({
        name: r.name,
        fullName: r.full_name,
        description: r.description,
        httpsUrl: r.clone_url,
        sshUrl: r.ssh_url,
        private: r.private,
        updatedAt: r.updated_at,
      }));
    }
    case 'custom':
      return [];
  }
}

function gitUsername(account: Account): string {
  switch (providerInfo(account.provider).family) {
    case 'github':
      return 'x-access-token';
    case 'gitlab':
      return 'oauth2';
    case 'azure':
      return '';
    default:
      return account.username || 'git';
  }
}

/**
 * Credentials for git over HTTPS, scoped to the account's host through GIT_CONFIG_* so they
 * never reach the command line, the repo config or another server.
 */
export function gitCredentialEnv(account: Account, token: string | undefined): Env {
  const origin = new URL(account.provider === 'github' ? 'https://github.com' : account.baseUrl).origin;
  const entries: [string, string][] = [];
  if (token) entries.push([`http.${origin}/.extraHeader`, `Authorization: ${basic(gitUsername(account), token)}`]);
  if (account.trustServer) entries.push([`http.${origin}/.sslVerify`, 'false']);
  const env: Env = { GIT_CONFIG_COUNT: String(entries.length) };
  entries.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = key;
    env[`GIT_CONFIG_VALUE_${i}`] = value;
  });
  return env;
}

export function accountForUrl(accounts: readonly Account[], url: string): Account | undefined {
  const host = hostOf(url);
  if (!host) return undefined;
  return accounts.find((a) => sshHostsFor(a.provider, a.baseUrl).includes(host));
}
