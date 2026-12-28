import { open, save } from '@tauri-apps/plugin-dialog';
import { openPath, openUrl, revealItemInDir } from '@tauri-apps/plugin-opener';
import type { BalzarApi, UpdatesApi } from '../shared/api';
import type { Account, GitVersion, Identity, OperationInProgress, OperationOutcome, Project } from '../shared/model';
import { hostOf, normalizeBaseUrl, providerInfo } from '../shared/providers';
import { describeTarget } from '../shared/switchTarget';
import { createActivities } from './activity';
import { atLeast, parseGitVersion } from './capabilities';
import { classifyGitError, GitError } from './errors';
import { compare, compareCommits } from './compare';
import { markResolved, mergeToolArgs, mergeToolFor, readConflictContext, resolutionArgs, unmergedPaths } from './conflicts';
import { discardChanges } from './discard';
import { discardLines, readFileDiff, stageLines, unstageLines } from './partial';
import { commitFileDiff, readBlame, readFileHistory, restoreFile } from './fileHistory';
import { fetchArgs, pullArgs } from './commands';
import { catchUpBranch, listPullRequests, pullRequestCheckout } from './pullRequests';
import { providerLinks, repositoryName } from '../shared/providerLinks';
import { readLfsState } from './lfs';
import { readSubmodules, updateSubmodulesArgs } from './submodules';
import { addWorktreeArgs, listWorktrees, lockWorktree, removeWorktree } from './worktrees';
import { readMergeFile, saveMergeFile } from './mergeFile';
import {
  applyAsChanges,
  applyAsCommitsArgs,
  commitsAsText,
  fileChangesAsText,
  patchFileName,
  previewPatch,
  saveAllChanges,
  saveCommits,
  saveFileChanges,
} from './patch';
import {
  absoluteGitDir,
  branchesContaining,
  configSet,
  git,
  gitNetworkRaw,
  gitRaw,
  isRepository,
  parseStatus,
  readGitVersion,
  readHistory,
  readOverview,
  searchHistory,
  topLevel,
  type GitContext,
} from './git';
import { applyIdentity, readRepoIdentity, sshEnvFor } from './identity';
import type { Env } from './native';
import { native } from './native';
import { onePasswordStatus } from './onepassword';
import { fastForwardBranch, mergeArgs, previewMerge } from './merge';
import { assertIdle, continueOperation, runStateful } from './operations';
import { applicationOrder, applyWithoutCommitting, cherryPickArgs, cherryPickOnto, missingFrom, revertArgs } from './pick';
import { baseName, joinPath, platform } from './platform';
import { accountForUrl, gitCredentialEnv, listRepositories, verifyAccount } from './providers';
import { previewRebase, rebaseArgs } from './rebase';
import { readReflog } from './reflog';
import {
  createBranch,
  createTag,
  deleteBranch,
  deleteRemoteBranchArgs,
  deleteRemoteTagArgs,
  deleteTag,
  nameProblem,
  previewDeleteBranch,
  pushTagArgs,
  renameBranch,
  setUpstream,
  splitRemoteBranch,
} from './refs';
import { defaultRemote, previewForcePush, pushArgs, pushTarget, pushToArgs } from './remotes';
import { parseOperation } from './repoState';
import { previewReset } from './reset';
import { verifyCommit } from './revisions';
import { readRewriteRange, rewriteCommand } from './rewrite';
import { applyStash, branchFromStash, dropStash, renameStash, showStash, stashSaveArgs } from './stash';
import type { RunResult } from './process';
import { Store } from './store';
import { previewSwitch, switchTo } from './switch';
import { createUndoJournal } from './undo';

const PATCH_FILES = [{ name: 'Patch', extensions: ['patch', 'diff', 'mbox', 'eml'] }];

const countCommits = (hashes: readonly string[]): string => (hashes.length === 1 ? hashes[0]!.slice(0, 7) : `${hashes.length} commits`);

const samePath = (a: string, b: string): boolean => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

/** On first start the global Git user becomes an identity, as the reference client does with its user profiles. */
export const importGlobalIdentity = async (store: Store): Promise<void> => {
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
};

export const createService = (store: Store, updates: UpdatesApi | null): BalzarApi => {
  const identityFor = (project: Project): Identity | undefined =>
    store.identity(project.identityId) ?? store.identity(store.settings.defaultIdentityId);

  const baseCtx = (cwd: string): GitContext => ({ gitPath: store.settings.gitPath, cwd });
  const repoCtx = (projectId: string): GitContext => baseCtx(store.project(projectId).path);

  /** Every command that writes commits (commit, merge, cherry-pick, revert, rebase, am) needs the identity's env for signing. */
  const commitCtx = async (projectId: string): Promise<GitContext> => ({
    ...repoCtx(projectId),
    env: await sshEnvFor(identityFor(store.project(projectId)), store.settings),
  });

  const authEnv = async (identity: Identity | undefined, account: Account | undefined): Promise<Env> => ({
    ...(await sshEnvFor(identity, store.settings)),
    ...(account ? gitCredentialEnv(account, await store.token(account.id)) : {}),
  });

  const networkCtx = async (projectId: string, chosen?: string): Promise<GitContext> => {
    const project = store.project(projectId);
    const ctx = repoCtx(projectId);
    const remote = chosen ?? (await defaultRemote(ctx));
    const remoteUrl = remote ? (await git(ctx, ['remote', 'get-url', remote], { allowFailure: true })).trim() : '';
    const pinned = project.accountId ? store.account(project.accountId) : undefined;
    // The project's account may belong to another host than this remote's.
    const account = (pinned && accountForUrl([pinned], remoteUrl)) ?? accountForUrl(store.accounts, remoteUrl) ?? pinned;
    return { ...ctx, env: await authEnv(identityFor(project), account) };
  };

  const hostedAt = async (projectId: string, remote: string): Promise<{ account: Account; repository: string }> => {
    const url = (await git(repoCtx(projectId), ['remote', 'get-url', remote])).trim();
    const { accountId } = store.project(projectId);
    const pinned = accountId ? store.account(accountId) : undefined;
    // The project's own account first, for those who have two on the same server.
    const links = providerLinks(url, [...(pinned ? [pinned] : []), ...store.accounts]);
    if (!links?.account) throw new Error(`There is no account for the server of ${remote}`);
    return { account: links.account, repository: repositoryName(links) };
  };

  const activities = createActivities();

  const networkRaw = (label: string, ctx: GitContext, args: readonly string[]): Promise<RunResult> =>
    activities.track(label, (stream) => gitNetworkRaw(ctx, args, stream));

  /** Network commands report on stderr; both streams are worth showing. */
  const network = async (label: string, ctx: GitContext, args: readonly string[]): Promise<string> => {
    const result = await networkRaw(label, ctx, args);
    if (result.code !== 0) throw classifyGitError(args, result);
    return `${result.stdout}${result.stderr}`.trim();
  };

  const registerProject = async (path: string, extra: Partial<Project> = {}): Promise<Project> => {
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
  };

  const pickDirectory = async (title: string): Promise<string | null> => {
    const picked = await open({ title, directory: true, multiple: false });
    return typeof picked === 'string' ? picked : null;
  };

  const pickPatchFile = (subject: string): Promise<string | null> =>
    save({ title: 'Save patch', defaultPath: joinPath(platform().home, patchFileName(subject)), filters: PATCH_FILES });

  const gitDirs = new Map<string, string>();
  const gitDirFor = async (projectId: string): Promise<string> => {
    const cached = gitDirs.get(projectId);
    if (cached) return cached;
    const dir = await absoluteGitDir(repoCtx(projectId));
    gitDirs.set(projectId, dir);
    return dir;
  };

  const journal = createUndoJournal();
  const recorded = <T>(projectId: string, label: string, head: Parameters<typeof journal.record>[3], action: () => Promise<T>) =>
    journal.record(projectId, repoCtx(projectId), label, head, action);

  const gitVersions = new Map<string, GitVersion | null>();

  const gitVersion = async (): Promise<GitVersion | null> => {
    const gitPath = store.settings.gitPath;
    if (!gitVersions.has(gitPath)) {
      gitVersions.set(gitPath, parseGitVersion(await readGitVersion(baseCtx(platform().home)).catch(() => '')));
    }
    return gitVersions.get(gitPath) ?? null;
  };

  /** For commands that write commits and may stop half-way: refuses to start on top of another one. */
  const startOperation = async (projectId: string, args: readonly string[], env: Env = {}): Promise<OperationOutcome> => {
    const gitDir = await gitDirFor(projectId);
    await assertIdle(gitDir);
    const base = await commitCtx(projectId);
    const ctx = { ...base, env: { ...base.env, ...env } };
    return runStateful(ctx, gitDir, args, () => gitRaw(ctx, args));
  };

  const applyToWorkingCopy = async (projectId: string, args: readonly string[]): Promise<OperationOutcome> => {
    await assertIdle(await gitDirFor(projectId));
    return applyWithoutCommitting(repoCtx(projectId), args);
  };

  const push = async (projectId: string, lease?: string): Promise<string> => {
    const ctx = await networkCtx(projectId);
    const branch = (await git(ctx, ['symbolic-ref', '--short', 'HEAD'])).trim();
    const output: string[] = [];
    for (const args of pushArgs(store.settings.git, branch, await pushTarget(ctx, branch), lease))
      output.push(await network('Push', ctx, args));
    return output.join('\n');
  };

  const worktreesOf = async (projectId: string) => listWorktrees(repoCtx(projectId), atLeast(await gitVersion(), 2, 36));

  const supportsUpdateRefs = async () => atLeast(await gitVersion(), 2, 38);

  const operationFor = async (projectId: string): Promise<{ gitDir: string; operation: OperationInProgress }> => {
    const gitDir = await gitDirFor(projectId);
    const operation = parseOperation(await native.readGitState(gitDir));
    if (!operation) throw new Error('No operation is in progress');
    return { gitDir, operation };
  };

  return {
    updates,

    appVersion: () => native.appVersion(),

    snapshot: () => ({
      projects: [...store.projects],
      accounts: [...store.accounts],
      identities: [...store.identities],
      settings: store.settings,
      os: platform().os,
    }),

    addProject: async (path) => {
      const folder = path ?? (await pickDirectory('Add an existing repository'));
      if (!folder) return null;
      if (!(await isRepository(baseCtx(folder)))) throw new Error('This folder is not a Git repository');
      return registerProject(folder);
    },

    removeProject: (id) => store.removeProject(id),

    updateProject: (id, patch) => {
      const project = { ...store.project(id), ...patch };
      for (const key of ['identityId', 'accountId'] as const) if (!project[key]) delete project[key];
      return store.upsertProject(project);
    },

    initProject: async () => {
      const folder = await pickDirectory('Create a new repository');
      if (!folder) return null;
      await git(baseCtx(folder), ['init']);
      const project = await registerProject(folder);
      const identity = identityFor(project);
      if (identity) await applyIdentity(baseCtx(project.path), identity, store.settings);
      return project;
    },

    cloneProject: async (url, accountId, identityId) => {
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
      await network(`Clone ${name}`, { ...baseCtx(platform().home), env: await authEnv(identity, account) }, [
        'clone',
        '--progress',
        url,
        target,
      ]);
      const project = await registerProject(target, {
        ...(account ? { accountId: account.id } : {}),
        ...(identity ? { identityId: identity.id } : {}),
      });
      if (identity) await applyIdentity(baseCtx(project.path), identity, store.settings);
      return project;
    },

    chooseDirectory: () => pickDirectory('Choose a folder'),

    chooseFile: async (title) => {
      const picked = await open({ title, defaultPath: joinPath(platform().home, '.ssh'), multiple: false, directory: false });
      return typeof picked === 'string' ? picked : null;
    },

    saveAccount: async (draft) => {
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

    verifyAccount: async (id) => {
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

    listRemoteRepositories: async (accountId) => listRepositories(store.account(accountId), (await store.token(accountId)) ?? ''),

    saveIdentity: async (input) => {
      if (!input.userName.trim() || !input.userEmail.trim()) throw new Error('Name and email are required');
      const identity: Identity = { ...input, id: input.id ?? Store.newId(), title: input.title.trim() || input.userEmail.trim() };
      await store.upsertIdentity(identity);
      if (!store.settings.defaultIdentityId) await store.updateSettings({ defaultIdentityId: identity.id });
      return identity;
    },

    removeIdentity: (id) => store.removeIdentity(id),

    onePasswordStatus: () => onePasswordStatus(store.settings.onePasswordAgentPath),

    saveSettings: async (patch) => {
      if (patch.gitPath !== undefined && patch.gitPath !== store.settings.gitPath) gitVersions.clear();
      return store.updateSettings(patch);
    },

    gitVersion,

    overview: async (projectId) => {
      const project = store.project(projectId);
      if (!(await native.pathExists(project.path))) throw new Error(`Folder not found: ${project.path}`);
      await store.upsertProject({ ...project, lastOpenedAt: new Date().toISOString() });
      if (store.settings.lastOpenedProjectId !== projectId) await store.updateSettings({ lastOpenedProjectId: projectId });
      try {
        const ctx = repoCtx(projectId);
        const [overview, worktrees, lfs] = await Promise.all([
          readOverview(ctx, await gitDirFor(projectId)),
          worktreesOf(projectId),
          readLfsState(ctx),
        ]);
        const submodules = await readSubmodules(ctx, overview.status.changes);
        return {
          ...overview,
          worktrees,
          submodules,
          lfs,
          undoable: overview.operation ? null : journal.latest(projectId, overview.status),
        };
      } catch (e) {
        gitDirs.delete(projectId);
        throw e;
      }
    },

    history: (projectId, query) => readHistory(repoCtx(projectId), query),

    searchHistory: (projectId, criteria) => searchHistory(repoCtx(projectId), criteria),

    commitDiff: (projectId, hash) => git(repoCtx(projectId), ['show', '--no-ext-diff', '--format=', '--patch', '--find-renames', hash]),

    branchesContaining: (projectId, hash) => branchesContaining(repoCtx(projectId), hash),

    fileDiff: async (projectId, path, staged) => {
      const ctx = repoCtx(projectId);
      const diff = await readFileDiff(ctx, path, staged);
      if (diff || staged) return diff;
      const nullDevice = platform().os === 'windows' ? 'NUL' : '/dev/null';
      return git(ctx, ['diff', '--no-index', '--', nullDevice, path], { allowFailure: true });
    },

    stage: async (projectId, paths) => {
      const ctx = repoCtx(projectId);
      const conflicted = await unmergedPaths(ctx, paths);
      const unresolved = conflicted.length ? await markResolved(ctx, conflicted, false) : [];
      if (unresolved.length) throw new Error(`Conflict markers are still in ${unresolved.join(', ')}. Resolve them before staging.`);
      await git(ctx, ['add', '--all', '--', ...paths]);
    },

    unstage: async (projectId, paths) => {
      const ctx = repoCtx(projectId);
      const hasHead = (await git(ctx, ['rev-parse', '--verify', '-q', 'HEAD'], { allowFailure: true })).trim();
      await git(ctx, hasHead ? ['reset', '-q', 'HEAD', '--', ...paths] : ['rm', '--cached', '-q', '--', ...paths]);
    },

    discard: async (projectId, paths) => {
      const ctx = repoCtx(projectId);
      const files = await discardChanges(ctx, await gitDirFor(projectId), paths);
      await journal.recordFiles(projectId, ctx, `Discard ${paths.length === 1 ? paths[0] : `${paths.length} files`}`, files);
    },

    applyLines: async (projectId, selection, action) => {
      const ctx = repoCtx(projectId);
      if (action === 'stage') return stageLines(ctx, selection);
      if (action === 'unstage') return unstageLines(ctx, selection);
      const files = await discardLines(ctx, await gitDirFor(projectId), selection);
      await journal.recordFiles(projectId, ctx, `Discard part of ${selection.path}`, files);
    },

    saveCommitsPatch: async (projectId, hashes) => {
      const ctx = repoCtx(projectId);
      const subject = hashes.length === 1 ? await git(ctx, ['log', '-1', '--format=%s', hashes[0]!]) : `${hashes.length} commits`;
      const file = await pickPatchFile(subject);
      if (file) await saveCommits(ctx, hashes, file);
      return file;
    },

    commitsPatch: (projectId, hashes) => commitsAsText(repoCtx(projectId), hashes),

    saveChangesPatch: async (projectId, change) => {
      const file = await pickPatchFile(change ? baseName(change.path) : `${store.project(projectId).name} changes`);
      if (!file) return null;
      const ctx = repoCtx(projectId);
      const gitDir = await gitDirFor(projectId);
      if (change) await saveFileChanges(ctx, gitDir, change.path, change.staged, file);
      else await saveAllChanges(ctx, gitDir, file);
      return file;
    },

    changesPatch: async (projectId, path, staged) => fileChangesAsText(repoCtx(projectId), await gitDirFor(projectId), path, staged),

    choosePatch: () => open({ title: 'Apply patch', filters: PATCH_FILES, multiple: false, directory: false }),

    previewPatch: (projectId, file) => previewPatch(repoCtx(projectId), file),

    applyPatchAsChanges: async (projectId, file) => {
      await assertIdle(await gitDirFor(projectId));
      return applyAsChanges(repoCtx(projectId), file);
    },

    applyPatchAsCommits: (projectId, file) =>
      recorded(projectId, 'Apply patch', 'keep', () => startOperation(projectId, applyAsCommitsArgs(file))),

    commit: async (projectId, message, amend, allowEmpty = false) => {
      if (!message.trim() && !amend) throw new Error('Write a commit message');
      const ctx = await commitCtx(projectId);
      const args = ['commit', ...(amend ? ['--amend'] : []), ...(allowEmpty ? ['--allow-empty'] : [])];
      await recorded(projectId, amend ? 'Amend commit' : 'Commit', 'soft', () =>
        git(ctx, [...args, ...(message.trim() ? ['-F', '-'] : ['--no-edit'])], { input: message }),
      );
    },

    previewSwitch: (projectId) => previewSwitch(repoCtx(projectId)),

    switchTo: async (projectId, target, strategy) => {
      const gitDir = await gitDirFor(projectId);
      await recorded(projectId, `Checkout ${describeTarget(target)}`, 'switch', () =>
        switchTo(repoCtx(projectId), gitDir, target, strategy),
      );
    },

    previewMerge: (projectId, source, into) => previewMerge(repoCtx(projectId), source, into),

    merge: (projectId, source, options) =>
      recorded(projectId, `Merge ${source}`, 'keep', () => startOperation(projectId, mergeArgs(source, options))),

    fastForwardBranch: (projectId, branch, source) =>
      recorded(projectId, `Fast-forward ${branch}`, 'keep', () => fastForwardBranch(repoCtx(projectId), branch, source)),

    previewRebase: async (projectId, onto, branch) => previewRebase(repoCtx(projectId), onto, branch, await supportsUpdateRefs()),

    previewRewrite: async (projectId, from) => readRewriteRange(repoCtx(projectId), from, await supportsUpdateRefs()),

    rewrite: async (projectId, entries, options) => {
      const { args, env } = await rewriteCommand(repoCtx(projectId), entries, options, await supportsUpdateRefs());
      return recorded(projectId, 'Edit history', 'keep', () => startOperation(projectId, args, env));
    },

    rebase: async (projectId, onto, options) => {
      const args = rebaseArgs(onto, options, await supportsUpdateRefs());
      return recorded(projectId, `Rebase onto ${onto}`, 'keep', () => startOperation(projectId, args));
    },

    cherryPick: async (projectId, hashes, options) => {
      const ctx = repoCtx(projectId);
      if (options.noCommit) return applyToWorkingCopy(projectId, cherryPickArgs(await applicationOrder(ctx, hashes), options));
      const current = (await git(ctx, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFailure: true })).trim();
      const args = cherryPickArgs(await missingFrom(ctx, current || 'HEAD', hashes), options);
      return recorded(projectId, `Cherry-pick ${countCommits(hashes)}`, 'keep', () => startOperation(projectId, args));
    },

    cherryPickOnto: async (projectId, branch, hashes, options) => {
      await assertIdle(await gitDirFor(projectId));
      const ctx = await commitCtx(projectId);
      return recorded(projectId, `Cherry-pick ${countCommits(hashes)} onto ${branch}`, 'keep', () =>
        cherryPickOnto(ctx, branch, hashes, options),
      );
    },

    revert: async (projectId, hashes, options) => {
      const args = revertArgs((await applicationOrder(repoCtx(projectId), hashes)).reverse(), options);
      if (options.noCommit) return applyToWorkingCopy(projectId, args);
      return recorded(projectId, `Revert ${countCommits(hashes)}`, 'keep', () => startOperation(projectId, args));
    },

    compare: (projectId, request) => compare(repoCtx(projectId), request),

    compareCommits: (projectId, from, to) => compareCommits(repoCtx(projectId), from, to),

    fileHistory: (projectId, path, query) => readFileHistory(repoCtx(projectId), path, query),

    commitFileDiff: (projectId, hash, paths) => commitFileDiff(repoCtx(projectId), hash, paths),

    blame: (projectId, path, rev, ignoreWhitespace) => readBlame(repoCtx(projectId), path, rev, ignoreWhitespace),

    restoreFile: async (projectId, hash, from, to) => {
      const ctx = repoCtx(projectId);
      await journal.recordFiles(projectId, ctx, `Restore ${to}`, await restoreFile(ctx, await gitDirFor(projectId), hash, from, to));
    },

    reflog: (projectId, ref) => readReflog(repoCtx(projectId), ref),

    undo: async (projectId) => journal.undo(projectId, repoCtx(projectId), await gitDirFor(projectId)),

    previewReset: (projectId, branch, target) => previewReset(repoCtx(projectId), branch, target),

    reset: async (projectId, target, mode) => {
      const ctx = repoCtx(projectId);
      await assertIdle(await gitDirFor(projectId));
      const sha = await verifyCommit(ctx, target);
      await recorded(projectId, `Reset to ${sha.slice(0, 7)}`, mode, () => git(ctx, ['reset', `--${mode}`, sha]));
    },

    moveBranch: async (projectId, branch, target) => {
      const ctx = repoCtx(projectId);
      const sha = await verifyCommit(ctx, target);
      await recorded(projectId, `Reset ${branch}`, 'keep', () => git(ctx, ['branch', '--force', branch, sha]));
    },

    refNameProblem: (projectId, kind, name) => nameProblem(repoCtx(projectId), kind, name),

    createBranch: (projectId, branch) =>
      recorded(projectId, `Create branch ${branch.name}`, 'switch', () => createBranch(repoCtx(projectId), branch)),

    renameBranch: (projectId, from, to) => renameBranch(repoCtx(projectId), from, to),

    setUpstream: (projectId, branch, upstream) => setUpstream(repoCtx(projectId), branch, upstream),

    previewDeleteBranch: (projectId, name, remote) => previewDeleteBranch(repoCtx(projectId), name, remote),

    deleteBranch: (projectId, name) => recorded(projectId, `Delete branch ${name}`, 'keep', () => deleteBranch(repoCtx(projectId), name)),

    deleteRemoteBranch: async (projectId, name) => {
      const { remote, branch } = await splitRemoteBranch(repoCtx(projectId), name);
      const ctx = await networkCtx(projectId, remote);
      await network(`Delete ${name}`, ctx, await deleteRemoteBranchArgs(ctx, remote, branch));
    },

    createTag: async (projectId, tag) => createTag(await commitCtx(projectId), tag),

    deleteTag: (projectId, name) => deleteTag(repoCtx(projectId), name),

    pushTag: async (projectId, remote, name) => {
      await network(`Push ${name}`, await networkCtx(projectId, remote), pushTagArgs(remote, name));
    },

    deleteRemoteTag: async (projectId, remote, name) => {
      await network(`Delete ${name}`, await networkCtx(projectId, remote), deleteRemoteTagArgs(remote, name));
    },

    fetch: async (projectId) => network('Fetch', await networkCtx(projectId), fetchArgs(store.settings.git)),

    pull: async (projectId) => {
      const ctx = await networkCtx(projectId);
      const args = pullArgs(store.settings.git);
      const gitDir = await gitDirFor(projectId);
      return recorded(projectId, 'Pull', 'keep', () => runStateful(ctx, gitDir, args, () => networkRaw('Pull', ctx, args)));
    },

    push: (projectId) => push(projectId),

    pushTo: async (projectId, target) => network('Push', await networkCtx(projectId, target.remote), pushToArgs(target)),

    onActivity: activities.subscribe,

    cancelActivity: activities.cancel,

    previewForcePush: (projectId) => previewForcePush(repoCtx(projectId)),

    forcePush: (projectId, lease) => push(projectId, lease),

    stashSave: async (projectId, options) => {
      await recorded(projectId, 'Stash changes', 'keep', () => git(repoCtx(projectId), stashSaveArgs(options)));
    },

    stashApply: async (projectId, sha, drop) => {
      await assertIdle(await gitDirFor(projectId));
      return applyStash(repoCtx(projectId), sha, drop);
    },

    stashDrop: (projectId, sha) => recorded(projectId, 'Delete stash', 'keep', () => dropStash(repoCtx(projectId), sha)),

    stashShow: async (projectId, sha) => showStash(repoCtx(projectId), sha, atLeast(await gitVersion(), 2, 32)),

    stashBranch: async (projectId, sha, name) => {
      await assertIdle(await gitDirFor(projectId));
      await branchFromStash(repoCtx(projectId), sha, name);
    },

    stashRename: (projectId, sha, message) => renameStash(repoCtx(projectId), sha, message),

    repoIdentity: (projectId) => readRepoIdentity(repoCtx(projectId)),

    /** One entry per readable project; a folder that moved or was deleted is simply left out. */
    repoIdentities: async () => {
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

    applyIdentity: async (projectId) => {
      const identity = identityFor(store.project(projectId));
      if (!identity) throw new Error('Choose an identity for this project first');
      return applyIdentity(repoCtx(projectId), identity, store.settings);
    },

    /** Uses the porcelain commands so a rename carries the refspecs and tracking branches with it. */
    saveRemote: async (projectId, draft) => {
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

    removeRemote: async (projectId, name) => {
      await git(repoCtx(projectId), ['remote', 'remove', name]);
    },

    testConnection: async (projectId) => {
      const remote = (await defaultRemote(repoCtx(projectId))) ?? 'origin';
      await network('Test connection', await networkCtx(projectId), ['ls-remote', '--heads', remote]);
      return `Connection to ${remote} succeeded`;
    },

    continueOperation: async (projectId, message) => {
      const { gitDir, operation } = await operationFor(projectId);
      return continueOperation(await commitCtx(projectId), gitDir, operation, message);
    },

    conflictContext: async (projectId) => {
      const ctx = repoCtx(projectId);
      const [raw, state] = await Promise.all([
        git(ctx, ['status', '--porcelain=v2', '--branch', '-z']),
        gitDirFor(projectId).then((dir) => native.readGitState(dir)),
      ]);
      return readConflictContext(ctx, parseOperation(state), parseStatus(raw), store.settings.mergeTool);
    },

    resolveConflict: async (projectId, path, kind, side) => {
      const ctx = repoCtx(projectId);
      for (const args of resolutionArgs(kind, side, path)) await git(ctx, args);
    },

    readMergeFile: (projectId, path) => readMergeFile(repoCtx(projectId), path),

    saveMergeFile: async (projectId, path, blob, text) => saveMergeFile(repoCtx(projectId), await gitDirFor(projectId), path, blob, text),

    markResolved: (projectId, paths, force = false) => markResolved(repoCtx(projectId), paths, force),

    openMergeTool: async (projectId, path) => {
      const ctx = repoCtx(projectId);
      const tool = await mergeToolFor(ctx, store.settings.mergeTool);
      if (!tool) throw new Error('Choose a merge tool in Settings first');
      await git(ctx, mergeToolArgs(tool, path));
    },

    abortOperation: async (projectId) => {
      const { operation } = await operationFor(projectId);
      const ctx = repoCtx(projectId);
      if (operation.kind === 'squash') return void (await git(ctx, ['reset', '--merge']));
      await git(ctx, [operation.kind, '--abort']);
    },

    skipOperationStep: async (projectId) => {
      const { gitDir, operation } = await operationFor(projectId);
      if (operation.kind === 'merge' || operation.kind === 'squash') throw new Error(`Cannot skip a ${operation.kind}`);
      const ctx = await commitCtx(projectId);
      const args = [operation.kind, '--skip'];
      return runStateful(ctx, gitDir, args, () => gitRaw(ctx, args));
    },

    pullRequests: async (projectId, remote) => {
      const { account, repository } = await hostedAt(projectId, remote);
      return listPullRequests(account, (await store.token(account.id)) ?? '', repository);
    },

    fetchPullRequest: async (projectId, remote, request) => {
      const { account } = await hostedAt(projectId, remote);
      const ctx = await networkCtx(projectId, remote);
      const { fetch, branch } = await pullRequestCheckout(ctx, remote, providerInfo(account.provider).family, request);
      try {
        await network(`Fetch #${request.number}`, ctx, fetch);
      } catch (error) {
        if (!(error instanceof GitError) || error.code !== 'non-fast-forward') throw error;
        throw new Error(`${branch} no longer matches #${request.number}. Rename or delete that branch to check it out again.`);
      }
      if (!request.fork && branch === request.source) await catchUpBranch(ctx, remote, branch);
      return branch;
    },

    addWorktree: async (projectId, path, branch, start) => {
      // Over the network, because the checkout may have large files to download.
      await network(`Create worktree for ${branch}`, await networkCtx(projectId), addWorktreeArgs(path, branch, start));
    },

    removeWorktree: async (projectId, path, force) => {
      const worktree = (await worktreesOf(projectId)).find((w) => w.path === path);
      if (!worktree || worktree.main) throw new Error(`${path} is not a worktree that can be removed`);
      const result = await removeWorktree(repoCtx(projectId), worktree, force);
      const project = store.projects.find((p) => samePath(p.path, path));
      if (result === 'removed' && project) await store.removeProject(project.id);
      return result;
    },

    lockWorktree: (projectId, path, locked) => lockWorktree(repoCtx(projectId), path, locked),

    setUpLfs: async (projectId) => {
      const ctx = await networkCtx(projectId);
      await git(ctx, ['lfs', 'install', '--local']);
      return network('Download LFS files', ctx, ['lfs', 'pull']);
    },

    pullLfs: async (projectId) => network('Download LFS files', await networkCtx(projectId), ['lfs', 'pull']),

    updateSubmodules: async (projectId, paths) => {
      const ctx = await networkCtx(projectId);
      const { changes } = parseStatus(await git(ctx, ['status', '--porcelain=v2', '-z', '--untracked-files=no']));
      const chosen = (await readSubmodules(ctx, changes)).filter((s) => paths.includes(s.path));
      return network('Update submodules', ctx, await updateSubmodulesArgs(ctx, chosen));
    },

    linkedProject: async (projectId, path) => {
      const { identityId, accountId } = store.project(projectId);
      return registerProject(path, { parentId: projectId, ...(identityId ? { identityId } : {}), ...(accountId ? { accountId } : {}) });
    },

    openExternal: async (url) => {
      if (/^https?:\/\//i.test(url)) await openUrl(url);
    },

    revealInFolder: (path) => revealItemInDir(path),

    openFile: async (projectId, relativePath) => {
      await openPath(joinPath(store.project(projectId).path, relativePath));
    },

    addIgnoreRule: async (projectId, rule, localOnly) => {
      const ctx = repoCtx(projectId);
      const gitPath = localOnly ? (await git(ctx, ['rev-parse', '--git-path', 'info/exclude'])).trim() : '.gitignore';
      await native.appendIgnoreRule(ctx.cwd, gitPath, rule);
    },
  };
};
