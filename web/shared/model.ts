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

export interface Settings {
  gitPath: string;
  onePasswordAgentPath: string;
  defaultIdentityId?: string;
  cloneRoot: string;
  git: GitBehaviour;
  editor: EditorBehaviour;
  globalIdentityImported: boolean;
  lastOpenedProjectId?: string;
}

export interface FileChange {
  path: string;
  origPath?: string;
  index: ChangeKind;
  worktree: ChangeKind;
}

export type ChangeKind = 'unmodified' | 'modified' | 'added' | 'deleted' | 'renamed' | 'copied' | 'untracked' | 'conflicted' | 'typechange';

export interface RepoStatus {
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  detached: boolean;
  changes: FileChange[];
}

export interface Commit {
  hash: string;
  shortHash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  date: string;
  subject: string;
  body: string;
  refs: string[];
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

export interface Remote {
  name: string;
  fetchUrl: string;
  pushUrl: string;
}

export interface Stash {
  index: number;
  ref: string;
  message: string;
}

export interface RepoOverview {
  status: RepoStatus;
  branches: Branch[];
  remotes: Remote[];
  tags: string[];
  stashes: Stash[];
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

export interface AppliedIdentity {
  userName: string | null;
  userEmail: string | null;
  sshCommand: string | null;
  signingKey: string | null;
  gpgFormat: string | null;
}

export interface Snapshot {
  projects: Project[];
  accounts: Account[];
  identities: Identity[];
  settings: Settings;
  os: 'windows' | 'macos' | 'linux';
}
