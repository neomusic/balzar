export type ProviderKind =
  | 'github'
  | 'github-enterprise'
  | 'gitlab'
  | 'gitlab-self-managed'
  | 'bitbucket'
  | 'bitbucket-server'
  | 'azure-devops'
  | 'azure-devops-server'
  | 'gitea'
  | 'gitea-self-hosted'
  | 'custom';

export type CloneProtocol = 'https' | 'ssh';

export interface Account {
  id: string;
  provider: ProviderKind;
  label: string;
  /** Web URL of the instance (or organization / collection for Azure). */
  baseUrl: string;
  username: string;
  displayName?: string;
  email?: string;
  avatarUrl?: string;
  cloneProtocol: CloneProtocol;
  /** Accept self-signed or internal CA certificates. */
  trustServer: boolean;
  hasToken: boolean;
  verifiedAt?: string;
}

export interface AccountDraft {
  id?: string;
  provider: ProviderKind;
  label: string;
  baseUrl: string;
  username: string;
  cloneProtocol: CloneProtocol;
  trustServer: boolean;
  /** Undefined keeps the stored token, empty string clears it. */
  token?: string;
}

export type SshKeySource =
  { kind: 'default' } | { kind: 'file'; path: string } | { kind: 'onepassword'; publicKey: string; title?: string };

export type SigningMode = 'none' | 'ssh' | 'openpgp';

export interface Identity {
  id: string;
  title: string;
  userName: string;
  userEmail: string;
  ssh: SshKeySource;
  signing: SigningMode;
  /** GPG key id for openpgp; ignored for ssh (the identity's key is used). */
  gpgKeyId?: string;
}

export interface Project {
  id: string;
  name: string;
  path: string;
  identityId?: string;
  accountId?: string;
  addedAt: string;
  lastOpenedAt?: string;
  /** The project it was opened from, for a worktree or a submodule of its. */
  parentId?: string;
}

export interface GitBehaviour {
  fetchAllRemotes: boolean;
  fetchPrune: boolean;
  fetchAllTags: boolean;
  pullRebase: boolean;
  pushAllTags: boolean;
  stashIncludeUntracked: boolean;
  applyStashDelete: boolean;
  createBranchCheckout: boolean;
  discardWithoutAsking: boolean;
  confirmEmptyCommits: boolean;
}

export interface EditorBehaviour {
  subjectLimit: number;
  bodyLineLimit: number;
  showSubjectCounter: boolean;
  showGuide: boolean;
}

export interface GraphBehaviour {
  maxVisibleLanes: number;
}

export interface Settings {
  gitPath: string;
  onePasswordAgentPath: string;
  defaultIdentityId?: string;
  cloneRoot: string;
  git: GitBehaviour;
  editor: EditorBehaviour;
  graph: GraphBehaviour;
  /** Passed to `git mergetool --tool`; empty means whatever `merge.tool` says. */
  mergeTool: string;
  globalIdentityImported: boolean;
  lastOpenedProjectId?: string;
}

export type ConflictKind =
  'both-modified' | 'both-added' | 'both-deleted' | 'added-by-us' | 'added-by-them' | 'deleted-by-us' | 'deleted-by-them';

export type ConflictSide = 'ours' | 'theirs';

/** A file in conflict, conflict markers and all. */
export interface MergeFile {
  text: string;
  /** Names the contents that were read, to tell on saving whether they are still there. */
  blob: string;
  /** How many characters long a conflict marker is. */
  markerSize: number;
}

/** How the open conflicts read on screen, plus the merge tool that can take them on (null when none can). */
export interface ConflictContext extends Record<ConflictSide, string> {
  mergeTool: string | null;
}

export interface FileChange {
  path: string;
  origPath?: string;
  index: ChangeKind;
  worktree: ChangeKind;
  /** Set only for unmerged entries. */
  conflict?: ConflictKind;
  /** Set for a submodule: at another commit than the one staged, and with changes of its own. */
  submodule?: { moved: boolean; dirty: boolean };
}

export type ChangeKind = 'unmodified' | 'modified' | 'added' | 'deleted' | 'renamed' | 'copied' | 'untracked' | 'conflicted' | 'typechange';

export interface RepoStatus {
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  detached: boolean;
  changes: FileChange[];
  /** `# branch.oid`; null before the first commit. */
  head: string | null;
}

export type OperationKind = 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'am' | 'squash';

export interface OperationInProgress {
  kind: OperationKind;
  /** Rebase / multi-commit cherry-pick: 1-based step and total. */
  step?: { current: number; total: number };
  /** Rebase: the branch being rewritten (short name) and the commit it is replayed onto. */
  branch?: string;
  onto?: string;
  /** The commit being applied: MERGE_HEAD, CHERRY_PICK_HEAD, REVERT_HEAD or REBASE_HEAD. */
  incoming?: string;
  /** MERGE_MSG / SQUASH_MSG, used to prefill the commit message. */
  message?: string;
  /** A rebase that stopped because it was told to, for the commit to be changed. */
  paused?: boolean;
}

/**
 * Result of a command that may stop half-way (merge, cherry-pick, revert, rebase, am). A non-zero
 * exit is not an error when the repository is now in an operation: that is a stop the user resolves
 * through the banner, not a failure.
 */
export type OperationOutcome =
  { kind: 'completed'; output: string } | { kind: 'stopped'; operation: OperationInProgress; conflicts: string[] };

export type SwitchTarget = { kind: 'branch'; name: string } | { kind: 'commit'; rev: string };

/** What happens to uncommitted changes: carried along by a plain checkout, or stashed first. */
export type DirtyStrategy = 'bring' | 'stash';

export interface SwitchPreview {
  dirty: boolean;
  /** Commits only a detached HEAD reaches: leaving it would orphan them. */
  orphaned: Commit[];
  /** Tags pointing at a detached HEAD. */
  tags: string[];
  /** The branch checked out before this one; null when that was itself a detached HEAD. */
  previousBranch: string | null;
}

export type MergeStrategy = 'default' | 'no-ff' | 'ff-only' | 'squash';

export interface MergeOptions {
  strategy: MergeStrategy;
  /** Empty keeps Git's own; ignored when the strategy makes no merge commit. */
  message: string;
  autostash: boolean;
  allowUnrelated: boolean;
}

export interface MergePreview {
  relation: 'up-to-date' | 'fast-forward' | 'diverged' | 'unrelated';
  /** Commits the source brings in. */
  incoming: number;
  /** Files that would conflict; null when Git cannot tell. */
  conflicts: string[] | null;
  defaultMessage: string;
  /** The user's `merge.ff`, when it changes what the default strategy does. */
  configuredFf: 'only' | 'never' | null;
}

export interface RebaseOptions {
  autostash: boolean;
  /** Move the other local branches that point inside the rebased range along with it. */
  updateRefs: boolean;
  /** Recreate merge commits instead of flattening them. */
  rebaseMerges: boolean;
}

export interface RebasePreview {
  relation: 'up-to-date' | 'fast-forward' | 'diverged';
  /** Commits that will be rewritten, newest first; merges are only counted. */
  commits: Commit[];
  merges: number;
  /** How many are already on a remote: rewriting those calls for a force push. */
  published: number;
  /** An estimate, since commits are replayed one by one; null when Git cannot tell. */
  conflicts: string[] | null;
  /** Local branches inside the range; empty when Git is too old to move them. */
  stackedBranches: string[];
}

export interface RewriteRange {
  /** Oldest first, the order Git works in. */
  commits: Commit[];
  /** How many are already on a remote: rewriting those calls for a force push. */
  published: number;
  /** Local branches inside the range; empty when Git is too old to move them. */
  stackedBranches: string[];
}

export interface RewriteEntry {
  hash: string;
  /** `fixup` folds it into the nearest `pick` or `edit` before it. */
  action: 'pick' | 'edit' | 'fixup' | 'drop';
  /** For a `pick`, the message it ends up with once everything is folded into it; its own when missing. */
  message?: string;
}

/** Shared by cherry-pick and revert. */
export interface PickOptions {
  /** Cherry-pick only: append "(cherry picked from commit …)" to the message. */
  recordOrigin: boolean;
  /** Stage the changes and leave committing to the user. */
  noCommit: boolean;
  /** For merge commits: the 1-based parent the changes are taken against. */
  mainline?: number;
}

/** `needs-checkout`: picking onto a branch that is not checked out hit conflicts, and nothing was changed. */
export type CherryPickResult = OperationOutcome | { kind: 'needs-checkout'; conflicts: string[] };

/** `keep` is a hard reset that refuses to overwrite uncommitted changes. */
export type ResetMode = 'soft' | 'mixed' | 'keep' | 'hard';

export interface ResetPreview {
  target: string;
  relation: 'back' | 'forward' | 'same';
  /** Commits that leave the branch, newest first. */
  removed: Commit[];
  /** How many of those no other branch, tag or remote reaches. */
  orphaned: number;
  /** How many of those are already on a remote. */
  published: number;
  /** Commits the branch gains. */
  ahead: number;
}

export interface GitVersion {
  major: number;
  minor: number;
  patch: number;
}

export interface Commit {
  hash: string;
  shortHash: string;
  treeHash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  date: string;
  subject: string;
  body: string;
  refs: string[];
}

export interface HistoryQuery {
  /** Every branch and tag when missing. */
  ref?: string;
  skip: number;
  limit: number;
}

export interface HistoryPage {
  commits: Commit[];
  hasMore: boolean;
}

export interface CommitSearchCriteria {
  message?: string;
  author?: string;
  hash?: string;
  /** Inclusive date, yyyy-mm-dd. */
  dateFrom?: string;
  /** Inclusive date, yyyy-mm-dd. */
  dateTo?: string;
  /** Branch name; absent = all branches. */
  ref?: string;
  /** Any part of a file's path; `*` and `?` are wildcards. */
  path?: string;
  /** Text that a commit adds or removes. */
  content?: string;
  hideMerges?: boolean;
  /** Leaves out what came in through merges. */
  firstParent?: boolean;
}

export interface CommitSearchResult {
  commits: Commit[];
  truncated: boolean;
}

export interface Branch {
  name: string;
  remote: boolean;
  current: boolean;
  upstream?: string;
  ahead: number;
  behind: number;
  lastCommit: string;
}

export interface PushTo {
  branch: string;
  remote: string;
  remoteBranch: string;
  setUpstream: boolean;
}

export interface ActivityProgress {
  phase: string;
  percent: number;
  /** Amount and speed, as Git words them. */
  transfer: string | null;
}

/** A network command under way. */
export interface Activity {
  id: string;
  label: string;
  progress: ActivityProgress | null;
  cancelling: boolean;
}

export interface PatchPreview {
  /** How many commits it holds; none for a plain diff. */
  commits: number;
  files: { path: string; added: number; deleted: number }[];
}

export type RefKind = 'branch' | 'tag';

export interface NewBranch {
  name: string;
  /** HEAD when missing. */
  start?: string;
  checkout: boolean;
}

export interface NewTag {
  name: string;
  target: string;
  /** Empty for a lightweight tag. */
  message: string;
}

export interface DeleteBranchPreview {
  /** The remote branch it tracks, if that still exists. */
  upstream: string | null;
  /** Commits no other branch or tag has. */
  lost: Commit[];
  /** The same, were the upstream deleted too. */
  lostWithUpstream: Commit[];
}

export interface Remote {
  name: string;
  /** URL Git dials, after any `url.<base>.insteadOf` rewriting. */
  fetchUrl: string;
  pushUrl: string;
  /** URL `.git/config` holds, which is the one to edit; the rewritten form must never be saved back. */
  storedUrl: string;
  /** Separate push URL, set only when `remote.<name>.pushurl` exists. */
  storedPushUrl: string | null;
}

export interface RemoteDraft {
  /** Name of the remote being edited; absent when adding one. */
  original?: string;
  name: string;
  url: string;
  /** Separate push URL; an empty string removes it. */
  pushUrl: string;
}

export interface Stash {
  index: number;
  /** What identifies it: the index changes as stashes come and go. */
  sha: string;
  ref: string;
  message: string;
  date: string;
}

export interface StashOptions {
  message: string;
  includeUntracked: boolean;
  /** Leave staged changes in the working copy as well. */
  keepIndex: boolean;
  /** Only these files. */
  paths?: string[];
}

export interface ForcePushPreview {
  branch: string;
  remote: string;
  remoteBranch: string;
  /** Where the remote branch was at the last fetch. */
  lease: string;
  /** Commits only the remote has. */
  overwritten: Commit[];
}

export type LineAction = 'stage' | 'unstage' | 'discard';

export interface LineSelection {
  path: string;
  /** The diff as it was shown; it must still be current when the action runs. */
  diff: string;
  /** `hunk:line` positions of the picked changes. */
  lines: string[];
}

/** A commit in the history of one file. */
export interface FileCommit extends Commit {
  /** What the file is called in this commit. */
  path: string;
  /** Its name before, in the commit that renamed it. */
  previousPath?: string;
  deleted: boolean;
}

export interface FileHistoryPage {
  commits: FileCommit[];
  hasMore: boolean;
}

export interface BlameCommit {
  author: string;
  date: string;
  summary: string;
  /** What the file was called there. */
  path: string;
  /** Where to look for whoever wrote these lines before; missing where the file was created. */
  previous?: { hash: string; path: string };
  uncommitted: boolean;
}

export interface BlameLine {
  hash: string;
  text: string;
}

export interface Blame {
  commits: Record<string, BlameCommit>;
  lines: BlameLine[];
}

export interface CompareRequest {
  from: string;
  /** Null for the working copy. */
  to: string | null;
  /** Ignore what `from` changed after the two parted ways. */
  sinceDivergence: boolean;
  path?: string;
}

export interface ReflogEntry {
  commit: Commit;
  /** Git's own words, such as "reset: moving to HEAD~1". */
  action: string;
  at: string;
}

export interface UndoableAction {
  /** Grows with every action, so a newer one can be told from an older. */
  id: number;
  label: string;
}

/** One that is open; GitLab calls it a merge request. */
export interface PullRequest {
  number: number;
  title: string;
  author: string;
  draft: boolean;
  source: string;
  target: string;
  /** The source branch is in another repository. */
  fork: boolean;
  url: string;
  updatedAt: string;
}

/** A repository inside this one, which records the commit it should be at. */
export interface Submodule {
  path: string;
  /** As written in .gitmodules, so possibly relative to this repository's own. */
  url: string;
  /** `missing` is one that was never downloaded, `moved` one at another commit than recorded. */
  state: 'current' | 'moved' | 'missing' | 'conflict';
  dirty: boolean;
}

/** A folder with a branch of the repository checked out in it. */
export interface Worktree {
  path: string;
  head: string;
  /** Null when HEAD is detached there. */
  branch: string | null;
  /** The repository's own folder, as opposed to one added later. */
  main: boolean;
  locked: boolean;
  /** Its folder is no longer there. */
  missing: boolean;
}

/** Why a worktree was left alone, if it was. */
export type RemoveWorktreeResult = 'removed' | 'has-changes' | 'has-commits';

/** `missing`: Git cannot find the command. `not-set-up`: it can, but the filters that use it are not configured. */
export type LfsState = 'unused' | 'missing' | 'not-set-up' | 'ready';

export interface RepoOverview {
  status: RepoStatus;
  branches: Branch[];
  remotes: Remote[];
  tags: string[];
  stashes: Stash[];
  worktrees: Worktree[];
  submodules: Submodule[];
  lfs: LfsState;
  operation: OperationInProgress | null;
  undoable: UndoableAction | null;
}

export interface RemoteRepository {
  name: string;
  fullName: string;
  description?: string;
  httpsUrl: string;
  sshUrl?: string;
  private: boolean;
  updatedAt?: string;
}

export interface OnePasswordKey {
  title: string;
  publicKey: string;
  fingerprint?: string;
}

export interface OnePasswordStatus {
  agentPath: string;
  agentReachable: boolean;
  cliAvailable: boolean;
  keys: OnePasswordKey[];
  error?: string;
}

export type ConfigScope = 'system' | 'global' | 'local' | 'worktree' | 'command' | 'unknown';

/** A resolved Git config value together with the file that defines it. */
export interface ConfigValue {
  /** Null for a key written with no value at all, which Git reads as a true boolean. */
  value: string | null;
  scope: ConfigScope;
  /** Config file holding the winning definition, e.g. `.git/config` or an includeIf'd file. */
  origin: string;
}

/**
 * The identity a repository really uses: what Balzar wrote into `.git/config` plus everything
 * inherited from the user's own setup (`~/.gitconfig` and the files its includeIf blocks pull in).
 */
export interface RepoIdentity {
  userName: ConfigValue | null;
  userEmail: ConfigValue | null;
  sshCommand: ConfigValue | null;
  signingKey: ConfigValue | null;
  gpgFormat: ConfigValue | null;
  commitSign: ConfigValue | null;
}

export interface UpdatePreferences {
  /** Undefined until the user has answered. */
  autoCheck?: boolean;
  /** When the last successful check ended, in epoch milliseconds. */
  lastCheckedAt?: number;
}

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'consent' }
  | { kind: 'available'; version: string }
  /** `percent` is null while the size is unknown. */
  | { kind: 'downloading'; version: string; percent: number | null }
  /** `problem` says why the last attempt to install did not start. */
  | { kind: 'ready'; version: string; problem?: string }
  | { kind: 'installing'; version: string }
  | { kind: 'failed'; version: string; message: string };

export interface UpdateStatus {
  autoCheck: boolean;
  state: UpdateState;
}

export interface Snapshot {
  projects: Project[];
  accounts: Account[];
  identities: Identity[];
  settings: Settings;
  os: 'windows' | 'macos' | 'linux';
}
