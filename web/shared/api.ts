import type {
  Account,
  AccountDraft,
  Activity,
  Blame,
  CherryPickResult,
  Commit,
  CommitSearchCriteria,
  CommitSearchResult,
  CompareRequest,
  ConflictContext,
  ConflictKind,
  ConflictSide,
  DeleteBranchPreview,
  DirtyStrategy,
  FileHistoryPage,
  ForcePushPreview,
  GitVersion,
  HistoryPage,
  HistoryQuery,
  Identity,
  LineAction,
  LineSelection,
  MergeFile,
  MergeOptions,
  MergePreview,
  NewBranch,
  NewTag,
  OnePasswordStatus,
  OperationOutcome,
  PatchPreview,
  PickOptions,
  Project,
  PullRequest,
  PushTo,
  RebaseOptions,
  RebasePreview,
  RefKind,
  ReflogEntry,
  RemoteDraft,
  RemoteRepository,
  RemoveWorktreeResult,
  RepoIdentity,
  RepoOverview,
  ResetMode,
  ResetPreview,
  RewriteEntry,
  RewriteRange,
  Settings,
  Snapshot,
  StashOptions,
  SwitchPreview,
  SwitchTarget,
  UpdateStatus,
} from './model';

export interface UpdatesApi {
  /** Calls back at once and on every change; returns how to stop. */
  subscribe(listener: (status: UpdateStatus) => void): () => void;
  /** Asks for consent, or checks if that is due. Failures stay silent. */
  start(): Promise<void>;
  /** Resolves to the version on offer, or null when this one is the latest. */
  check(): Promise<string | null>;
  setAutoCheck(enabled: boolean): Promise<void>;
  download(): Promise<void>;
  install(): Promise<void>;
  /** Hides what is on offer until the next check. */
  later(): void;
}

/** Everything the UI may ask of the core; the UI never runs git or touches storage directly. */
export interface BalzarApi {
  snapshot(): Snapshot;
  /** Null in a copy that cannot replace itself, such as a development build. */
  readonly updates: UpdatesApi | null;
  appVersion(): Promise<string>;

  addProject(path?: string): Promise<Project | null>;
  removeProject(id: string): Promise<void>;
  updateProject(id: string, patch: Partial<Pick<Project, 'name' | 'identityId' | 'accountId'>>): Promise<Project>;
  initProject(): Promise<Project | null>;
  cloneProject(url: string, accountId?: string, identityId?: string): Promise<Project>;
  chooseDirectory(): Promise<string | null>;
  chooseFile(title: string): Promise<string | null>;

  saveAccount(draft: AccountDraft): Promise<Account>;
  removeAccount(id: string): Promise<void>;
  verifyAccount(id: string): Promise<Account>;
  listRemoteRepositories(accountId: string): Promise<RemoteRepository[]>;

  saveIdentity(identity: Omit<Identity, 'id'> & { id?: string }): Promise<Identity>;
  removeIdentity(id: string): Promise<void>;
  onePasswordStatus(): Promise<OnePasswordStatus>;

  saveSettings(patch: Partial<Settings>): Promise<Settings>;
  /** Null when the configured `gitPath` cannot be run or its version string cannot be parsed. */
  gitVersion(): Promise<GitVersion | null>;

  overview(projectId: string): Promise<RepoOverview>;
  history(projectId: string, query: HistoryQuery): Promise<HistoryPage>;
  searchHistory(projectId: string, criteria: CommitSearchCriteria): Promise<CommitSearchResult>;
  commitDiff(projectId: string, hash: string): Promise<string>;
  /** Every local and remote-tracking branch whose history includes this commit, not just the ones pointing at it exactly. */
  branchesContaining(projectId: string, hash: string): Promise<string[]>;
  fileDiff(projectId: string, path: string, staged: boolean): Promise<string>;
  stage(projectId: string, paths: string[]): Promise<void>;
  unstage(projectId: string, paths: string[]): Promise<void>;
  discard(projectId: string, paths: string[]): Promise<void>;
  /** Acts on single changes of a file: staged ones for `unstage`, unstaged ones otherwise. */
  applyLines(projectId: string, selection: LineSelection, action: LineAction): Promise<void>;
  /** Asks where, and resolves to the file written, or null if the user cancels. */
  saveCommitsPatch(projectId: string, hashes: string[]): Promise<string | null>;
  commitsPatch(projectId: string, hashes: string[]): Promise<string>;
  /** Every uncommitted change, or only the staged or unstaged ones of `change`. */
  saveChangesPatch(projectId: string, change?: { path: string; staged: boolean }): Promise<string | null>;
  changesPatch(projectId: string, path: string, staged: boolean): Promise<string>;
  choosePatch(): Promise<string | null>;
  previewPatch(projectId: string, file: string): Promise<PatchPreview>;
  /** Resolves to the files in conflict. */
  applyPatchAsChanges(projectId: string, file: string): Promise<string[]>;
  applyPatchAsCommits(projectId: string, file: string): Promise<OperationOutcome>;
  commit(projectId: string, message: string, amend: boolean, allowEmpty?: boolean): Promise<void>;
  previewSwitch(projectId: string): Promise<SwitchPreview>;
  /** Rejects with a `GitError` when `bring` would overwrite local changes; nothing has moved by then. */
  switchTo(projectId: string, target: SwitchTarget, strategy: DirtyStrategy): Promise<void>;
  /** Changes nothing: compares `source` with the branch it would be merged into. */
  previewMerge(projectId: string, source: string, into: string): Promise<MergePreview>;
  merge(projectId: string, source: string, options: MergeOptions): Promise<OperationOutcome>;
  fastForwardBranch(projectId: string, branch: string, source: string): Promise<void>;
  previewRebase(projectId: string, onto: string, branch: string): Promise<RebasePreview>;
  /** Rebases the current branch. */
  rebase(projectId: string, onto: string, options: RebaseOptions): Promise<OperationOutcome>;
  /** Onto HEAD, whatever order the hashes come in. */
  cherryPick(projectId: string, hashes: string[], options: PickOptions): Promise<OperationOutcome>;
  /** The commits from this one to HEAD, to be edited. */
  previewRewrite(projectId: string, from: string): Promise<RewriteRange>;
  /** Replaces the last commits of the current branch with these steps, oldest first. */
  rewrite(projectId: string, entries: RewriteEntry[], options: { autostash: boolean; updateRefs: boolean }): Promise<OperationOutcome>;
  /** Onto a branch that is not checked out, without touching the working copy. */
  cherryPickOnto(projectId: string, branch: string, hashes: string[], options: PickOptions): Promise<CherryPickResult>;
  revert(projectId: string, hashes: string[], options: PickOptions): Promise<OperationOutcome>;
  previewReset(projectId: string, branch: string, target: string): Promise<ResetPreview>;
  /** Resets the current branch. */
  reset(projectId: string, target: string, mode: ResetMode): Promise<void>;
  /** Points a branch that is not checked out at another commit. */
  moveBranch(projectId: string, branch: string, target: string): Promise<void>;
  /** What it takes to go from one side to the other, as a diff. */
  compare(projectId: string, request: CompareRequest): Promise<string>;
  compareCommits(projectId: string, from: string, to: string): Promise<{ incoming: Commit[]; outgoing: Commit[] }>;
  fileHistory(projectId: string, path: string, query: HistoryQuery): Promise<FileHistoryPage>;
  /** What a commit did to one file; two paths if it renamed it. */
  commitFileDiff(projectId: string, hash: string, paths: string[]): Promise<string>;
  /** The file on disk when there is no `rev`. */
  blame(projectId: string, path: string, rev: string | undefined, ignoreWhitespace: boolean): Promise<Blame>;
  /** Overwrites `to` with what `from` held in that commit. */
  restoreFile(projectId: string, hash: string, from: string, to: string): Promise<void>;
  reflog(projectId: string, ref: string): Promise<ReflogEntry[]>;
  /** Undoes the latest action made in Balzar and returns what it was. */
  undo(projectId: string): Promise<string>;
  /** Why a new branch or tag cannot have this name; null when it can. */
  refNameProblem(projectId: string, kind: RefKind, name: string): Promise<string | null>;
  createBranch(projectId: string, branch: NewBranch): Promise<void>;
  renameBranch(projectId: string, from: string, to: string): Promise<void>;
  setUpstream(projectId: string, branch: string, upstream: string | null): Promise<void>;
  previewDeleteBranch(projectId: string, name: string, remote: boolean): Promise<DeleteBranchPreview>;
  /** Whether or not it is merged. */
  deleteBranch(projectId: string, name: string): Promise<void>;
  /** `name` includes the remote, as in `origin/feature`. */
  deleteRemoteBranch(projectId: string, name: string): Promise<void>;
  createTag(projectId: string, tag: NewTag): Promise<void>;
  deleteTag(projectId: string, name: string): Promise<void>;
  pushTag(projectId: string, remote: string, name: string): Promise<void>;
  deleteRemoteTag(projectId: string, remote: string, name: string): Promise<void>;
  fetch(projectId: string): Promise<string>;
  /** A pull runs a merge or rebase under the hood, so it can stop on conflicts like any other operation. */
  pull(projectId: string): Promise<OperationOutcome>;
  push(projectId: string): Promise<string>;
  pushTo(projectId: string, target: PushTo): Promise<string>;
  /** Calls back at once and on every change; returns how to stop. */
  onActivity(listener: (activities: readonly Activity[]) => void): () => void;
  cancelActivity(id: string): Promise<void>;
  previewForcePush(projectId: string): Promise<ForcePushPreview>;
  /** Replaces the upstream, provided it is still at `lease`. */
  forcePush(projectId: string, lease: string): Promise<string>;
  stashSave(projectId: string, options: StashOptions): Promise<void>;
  /** Resolves to the files in conflict; the stash is then kept whatever `drop` says. */
  stashApply(projectId: string, sha: string, drop: boolean): Promise<string[]>;
  stashDrop(projectId: string, sha: string): Promise<void>;
  /** The changes a stash holds, as a diff. */
  stashShow(projectId: string, sha: string): Promise<string>;
  stashBranch(projectId: string, sha: string, name: string): Promise<void>;
  stashRename(projectId: string, sha: string, message: string): Promise<void>;
  /** Closes the step in progress; `message` overrides the default for merge, squash, cherry-pick and revert. */
  continueOperation(projectId: string, message?: string): Promise<OperationOutcome>;
  conflictContext(projectId: string): Promise<ConflictContext>;
  resolveConflict(projectId: string, path: string, kind: ConflictKind, side: ConflictSide): Promise<void>;
  readMergeFile(projectId: string, path: string): Promise<MergeFile>;
  /** Writes the merged text and marks the file resolved; fails if `blob` is no longer what is on disk. */
  saveMergeFile(projectId: string, path: string, blob: string, text: string): Promise<void>;
  /** Stages the paths. Without `force`, files that still hold conflict markers are returned and nothing is staged. */
  markResolved(projectId: string, paths: string[], force?: boolean): Promise<string[]>;
  /** Resolves once the external tool is closed, however long that takes. */
  openMergeTool(projectId: string, path: string): Promise<void>;
  abortOperation(projectId: string): Promise<void>;
  /** Rebase, cherry-pick, revert and am only — merge and squash have no step to skip. */
  skipOperationStep(projectId: string): Promise<OperationOutcome>;
  /** What Git resolves for the repository, including anything inherited from the user's own config. */
  repoIdentity(projectId: string): Promise<RepoIdentity>;
  /** The same, for every project at once, keyed by project id. */
  repoIdentities(): Promise<Record<string, RepoIdentity>>;
  applyIdentity(projectId: string): Promise<RepoIdentity>;
  /** Adds the remote, or renames and re-points the one named in `draft.original`. */
  saveRemote(projectId: string, draft: RemoteDraft): Promise<void>;
  removeRemote(projectId: string, name: string): Promise<void>;
  testConnection(projectId: string): Promise<string>;
  pullRequests(projectId: string, remote: string): Promise<PullRequest[]>;
  /** Downloads its commits, and resolves to the branch to check out. */
  fetchPullRequest(projectId: string, remote: string, request: PullRequest): Promise<string>;
  /** Checks out a branch in a new folder, creating it first when there is a `start`. */
  addWorktree(projectId: string, path: string, branch: string, start?: string): Promise<void>;
  /** Unless forced, does nothing if something in there exists nowhere else. */
  removeWorktree(projectId: string, path: string, force: boolean): Promise<RemoveWorktreeResult>;
  lockWorktree(projectId: string, path: string, locked: boolean): Promise<void>;
  /** Configures Git LFS for this repository only, then downloads its files. */
  setUpLfs(projectId: string): Promise<string>;
  pullLfs(projectId: string): Promise<string>;
  /** Brings them to the commits this repository records. */
  updateSubmodules(projectId: string, paths: string[]): Promise<string>;
  /** The project for a folder that belongs to this one, added with the same identity and account if it is new. */
  linkedProject(projectId: string, path: string): Promise<Project>;
  openExternal(url: string): Promise<void>;
  revealInFolder(path: string): Promise<void>;
  /** Opens a tracked or untracked file in the repository with the OS default app. */
  openFile(projectId: string, relativePath: string): Promise<void>;
  /** Appends a line to `.gitignore`, or to the local-only excludes when `localOnly` is set. */
  addIgnoreRule(projectId: string, rule: string, localOnly: boolean): Promise<void>;
}
