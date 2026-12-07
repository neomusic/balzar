import { open } from '@tauri-apps/plugin-dialog';
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener';
import type { BalzarApi } from '../shared/api';
import type { Account, Identity, Project } from '../shared/model';
import { hostOf, normalizeBaseUrl, providerInfo } from '../shared/providers';
import { fetchArgs, pullArgs, pushArgs, stashApplyArgs, stashSaveArgs } from './commands';
import { branchesContaining, configSet, git, gitNetwork, isRepository, readHistory, readOverview, topLevel, type GitContext } from './git';
import { applyIdentity, readRepoIdentity, sshEnvFor } from './identity';
import type { Env } from './native';
import { native } from './native';
import { onePasswordStatus } from './onepassword';
import { baseName, joinPath, platform } from './platform';
import { accountForUrl, gitCredentialEnv, listRepositories, verifyAccount } from './providers';
import { Store } from './store';

const samePath = (a: string, b: string): boolean => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

/** On first start the global Git user becomes an identity, as the reference client does with its user profiles. */
export async function importGlobalIdentity(store: Store): Promise<void> {
  if (store.settings.globalIdentityImported) return;
  const read = async (key: string) =>
    (
      await git({ gitPath: store.settings.gitPath, cwd: platform().home }, ['config', '--global', '--get', key], { allowFailure: true })
    ).trim();
  const [userName, userEmail] = await Promise.all([read('user.name'), read('user.email')]).catch(() => ['', '']);
  if (userName && userEmail && !store.identities.some((i) => i.userEmail.toLowerCase() === userEmail.toLowerCase())) {
    const identity: Identity = { id: Store.newId(), title: userName, userName, userEmail, ssh: { kind: 'default' }, signing: 'none' };
    await store.upsertIdentity(identity);
    if (!store.settings.defaultIdentityId) await store.updateSettings({ defaultIdentityId: identity.id });
  }
  await store.updateSettings({ globalIdentityImported: true });
}

export function createService(store: Store): BalzarApi {
  const identityFor = (project: Project): Identity | undefined =>
    store.identity(project.identityId) ?? store.identity(store.settings.defaultIdentityId);

  const baseCtx = (cwd: string): GitContext => ({ gitPath: store.settings.gitPath, cwd });
  const repoCtx = (projectId: string): GitContext => baseCtx(store.project(projectId).path);

  async function authEnv(identity: Identity | undefined, account: Account | undefined): Promise<Env> {
    return {
      ...(await sshEnvFor(identity, store.settings)),
      ...(account ? gitCredentialEnv(account, await store.token(account.id)) : {}),
    };
  }

  async function networkCtx(projectId: string): Promise<GitContext> {
    const project = store.project(projectId);
    const ctx = repoCtx(projectId);
    const remoteUrl = (await git(ctx, ['remote', 'get-url', 'origin'], { allowFailure: true })).trim();
    const account = project.accountId ? store.account(project.accountId) : accountForUrl(store.accounts, remoteUrl);
    return { ...ctx, env: await authEnv(identityFor(project), account) };
  }

  async function registerProject(path: string, extra: Partial<Project> = {}): Promise<Project> {
    const root = await topLevel(baseCtx(path));
    const existing = store.projects.find((p) => samePath(p.path, root));
    if (existing) return existing;
    return store.upsertProject({
      id: Store.newId(),
      name: baseName(root),
      path: root,
      addedAt: new Date().toISOString(),
      ...(store.settings.defaultIdentityId ? { identityId: store.settings.defaultIdentityId } : {}),
      ...extra,
    });
  }

  async function pickDirectory(title: string): Promise<string | null> {
    const picked = await open({ title, directory: true, multiple: false });
    return typeof picked === 'string' ? picked : null;
  }

  return {
    snapshot: () => ({
      projects: [...store.projects],
      accounts: [...store.accounts],
      identities: [...store.identities],
      settings: store.settings,
      os: platform().os,
    }),

    async addProject(path) {
      const folder = path ?? (await pickDirectory('Add an existing repository'));
      if (!folder) return null;
      if (!(await isRepository(baseCtx(folder)))) throw new Error('This folder is not a Git repository');
      return registerProject(folder);
    },

    removeProject: (id) => store.removeProject(id),

    updateProject(id, patch) {
      const project = { ...store.project(id), ...patch };
      for (const key of ['identityId', 'accountId'] as const) if (!project[key]) delete project[key];
      return store.upsertProject(project);
    },

    async initProject() {
      const folder = await pickDirectory('Create a new repository');
      if (!folder) return null;
      await git(baseCtx(folder), ['init']);
      const project = await registerProject(folder);
      const identity = identityFor(project);
      if (identity) await applyIdentity(baseCtx(project.path), identity, store.settings);
      return project;
    },

    async cloneProject(url, accountId, identityId) {
      const account = accountId ? store.account(accountId) : accountForUrl(store.accounts, url);
      const identity = store.identity(identityId) ?? store.identity(store.settings.defaultIdentityId);
      const name =
        baseName(
          url
            .replace(/\.git$/, '')
            .replace(/[/:]+$/, '')
            .replace(/:/g, '/'),
        ) || 'repository';
      const target = joinPath(store.settings.cloneRoot, name);
      if (await native.pathExists(target)) throw new Error(`${target} already exists`);
      await gitNetwork({ ...baseCtx(platform().home), env: await authEnv(identity, account) }, ['clone', '--progress', url, target]);
      const project = await registerProject(target, {
        ...(account ? { accountId: account.id } : {}),
        ...(identity ? { identityId: identity.id } : {}),
      });
      if (identity) await applyIdentity(baseCtx(project.path), identity, store.settings);
      return project;
    },

    chooseDirectory: () => pickDirectory('Choose a folder'),

    async chooseFile(title) {
      const picked = await open({ title, defaultPath: joinPath(platform().home, '.ssh'), multiple: false, directory: false });
      return typeof picked === 'string' ? picked : null;
    },

    async saveAccount(draft) {
      const info = providerInfo(draft.provider);
      const baseUrl = normalizeBaseUrl(draft.baseUrl || info.defaultUrl);
      if (!hostOf(baseUrl)) throw new Error('Enter a valid server URL');
      if (info.usernameRequired && !draft.username.trim()) throw new Error(`${info.label} needs a username`);
      const previous = draft.id ? store.accounts.find((a) => a.id === draft.id) : undefined;
      const { hasToken: _unused, ...kept } = previous ?? ({} as Partial<Account>);
      return store.upsertAccount(
        {
          ...kept,
          id: draft.id ?? Store.newId(),
          provider: draft.provider,
          label: draft.label.trim() || `${info.label} · ${hostOf(baseUrl)}`,
          baseUrl,
          username: draft.username.trim(),
          cloneProtocol: draft.cloneProtocol,
          trustServer: draft.trustServer,
        },
        draft.token,
      );
    },

    removeAccount: (id) => store.removeAccount(id),

    async verifyAccount(id) {
      const account = store.account(id);
      const token = await store.token(id);
      if (!token && account.provider !== 'custom') throw new Error('Add a token first');
      const profile = await verifyAccount(account, token ?? '');
      const { hasToken: _unused, ...rest } = account;
      return store.upsertAccount(
        {
          ...rest,
          username: account.username || profile.username,
          displayName: profile.displayName,
          email: profile.email,
          avatarUrl: profile.avatarUrl,
          verifiedAt: new Date().toISOString(),
        },
        undefined,
      );
    },

    async listRemoteRepositories(accountId) {
      return listRepositories(store.account(accountId), (await store.token(accountId)) ?? '');
    },

    async saveIdentity(input) {
      if (!input.userName.trim() || !input.userEmail.trim()) throw new Error('Name and email are required');
      const identity: Identity = { ...input, id: input.id ?? Store.newId(), title: input.title.trim() || input.userEmail.trim() };
      await store.upsertIdentity(identity);
      if (!store.settings.defaultIdentityId) await store.updateSettings({ defaultIdentityId: identity.id });
      return identity;
    },

    removeIdentity: (id) => store.removeIdentity(id),

    onePasswordStatus: () => onePasswordStatus(store.settings.onePasswordAgentPath),

    saveSettings: (patch) => store.updateSettings(patch),

    async overview(projectId) {
      const project = store.project(projectId);
      if (!(await native.pathExists(project.path))) throw new Error(`Folder not found: ${project.path}`);
      await store.upsertProject({ ...project, lastOpenedAt: new Date().toISOString() });
      if (store.settings.lastOpenedProjectId !== projectId) await store.updateSettings({ lastOpenedProjectId: projectId });
      return readOverview(repoCtx(projectId));
    },

    history: (projectId, ref, limit = 300) => readHistory(repoCtx(projectId), ref, limit),

    commitDiff: (projectId, hash) => git(repoCtx(projectId), ['show', '--format=', '--patch', '--find-renames', hash]),

    branchesContaining: (projectId, hash) => branchesContaining(repoCtx(projectId), hash),

    async fileDiff(projectId, path, staged) {
      const ctx = repoCtx(projectId);
      const diff = await git(ctx, ['diff', ...(staged ? ['--cached'] : []), '--find-renames', '--', path]);
      if (diff || staged) return diff;
      // Untracked files have no diff against the index: show them as an addition.
      const nullDevice = platform().os === 'windows' ? 'NUL' : '/dev/null';
      return git(ctx, ['diff', '--no-index', '--', nullDevice, path], { allowFailure: true });
    },

    async stage(projectId, paths) {
      await git(repoCtx(projectId), ['add', '--all', '--', ...paths]);
    },

    async unstage(projectId, paths) {
      const ctx = repoCtx(projectId);
      const hasHead = (await git(ctx, ['rev-parse', '--verify', '-q', 'HEAD'], { allowFailure: true })).trim();
      await git(ctx, hasHead ? ['reset', '-q', 'HEAD', '--', ...paths] : ['rm', '--cached', '-q', '--', ...paths]);
    },

    async discard(projectId, paths) {
      const ctx = repoCtx(projectId);
      await git(ctx, ['checkout', '--', ...paths], { allowFailure: true });
      await git(ctx, ['clean', '-f', '-q', '--', ...paths], { allowFailure: true });
    },

    async commit(projectId, message, amend, allowEmpty = false) {
      if (!message.trim() && !amend) throw new Error('Write a commit message');
      const ctx = { ...repoCtx(projectId), env: await sshEnvFor(identityFor(store.project(projectId)), store.settings) };
      const args = ['commit', ...(amend ? ['--amend'] : []), ...(allowEmpty ? ['--allow-empty'] : [])];
      await git(ctx, [...args, ...(message.trim() ? ['-F', '-'] : ['--no-edit'])], { input: message });
    },

    async checkout(projectId, branch) {
      const ctx = repoCtx(projectId);
      const exists = async (ref: string) => (await git(ctx, ['rev-parse', '--verify', '-q', ref], { allowFailure: true })).trim() !== '';
      if (await exists(`refs/heads/${branch}`)) return void (await git(ctx, ['checkout', branch]));
      const local = branch.slice(branch.indexOf('/') + 1);
      if (await exists(`refs/heads/${local}`)) return void (await git(ctx, ['checkout', local]));
      await git(ctx, ['checkout', '--track', branch]);
    },

    async createBranch(projectId, name, checkout) {
      await git(repoCtx(projectId), checkout ? ['checkout', '-b', name] : ['branch', name]);
    },

    async deleteBranch(projectId, name) {
      await git(repoCtx(projectId), ['branch', '-d', name]);
    },

    fetch: async (projectId) => gitNetwork(await networkCtx(projectId), fetchArgs(store.settings.git)),

    pull: async (projectId) => gitNetwork(await networkCtx(projectId), pullArgs(store.settings.git)),

    async push(projectId) {
      const ctx = await networkCtx(projectId);
      const branch = (await git(ctx, ['symbolic-ref', '--short', 'HEAD'])).trim();
      const upstream = (await git(ctx, ['rev-parse', '--abbrev-ref', '@{upstream}'], { allowFailure: true })).trim();
      const output: string[] = [];
      for (const args of pushArgs(store.settings.git, branch, Boolean(upstream))) output.push(await gitNetwork(ctx, args));
      return output.join('\n');
    },

    async stashSave(projectId, message) {
      await git(repoCtx(projectId), stashSaveArgs(store.settings.git, message));
    },

    async stashApply(projectId, index) {
      await git(repoCtx(projectId), stashApplyArgs(store.settings.git, index));
    },

    repoIdentity: (projectId) => readRepoIdentity(repoCtx(projectId)),

    /** One entry per readable project; a folder that moved or was deleted is simply left out. */
    async repoIdentities() {
      const read = async (project: Project) => {
        try {
          return [project.id, await readRepoIdentity(baseCtx(project.path))] as const;
        } catch {
          return null;
        }
      };
      const entries = await Promise.all(store.projects.map(read));
      return Object.fromEntries(entries.filter((entry) => entry !== null));
    },

    async applyIdentity(projectId) {
      const identity = identityFor(store.project(projectId));
      if (!identity) throw new Error('Choose an identity for this project first');
      return applyIdentity(repoCtx(projectId), identity, store.settings);
    },

    /** Uses the porcelain commands so a rename carries the refspecs and tracking branches with it. */
    async saveRemote(projectId, draft) {
      const ctx = repoCtx(projectId);
      const name = draft.name.trim();
      const url = draft.url.trim();
      if (!name || /\s/.test(name)) throw new Error('A remote name cannot be empty or hold spaces');
      if (!url) throw new Error('The remote needs a URL');
      if (draft.original) {
        if (draft.original !== name) await git(ctx, ['remote', 'rename', draft.original, name]);
        await git(ctx, ['remote', 'set-url', name, url]);
      } else {
        await git(ctx, ['remote', 'add', name, url]);
      }
      const pushUrl = draft.pushUrl.trim();
      if (pushUrl) await git(ctx, ['remote', 'set-url', '--push', name, pushUrl]);
      else await configSet(ctx, `remote.${name}.pushurl`, null);
    },

    async removeRemote(projectId, name) {
      await git(repoCtx(projectId), ['remote', 'remove', name]);
    },

    async testConnection(projectId) {
      await gitNetwork(await networkCtx(projectId), ['ls-remote', '--heads', 'origin']);
      return 'Connection to origin succeeded';
    },

    async openExternal(url) {
      if (/^https?:\/\//i.test(url)) await openUrl(url);
    },

    revealInFolder: (path) => revealItemInDir(path),
  };
}
