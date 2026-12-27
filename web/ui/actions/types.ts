import type { BalzarApi } from '../../shared/api';
import type {
  Account,
  Branch,
  Commit,
  ConflictContext,
  FileChange,
  LineSelection,
  OperationInProgress,
  Project,
  RepoOverview,
  Settings,
  Stash,
  Submodule,
  Worktree,
} from '../../shared/model';
import type { ToastAction } from '../context';
import type { RepoController } from '../repo/RepoProvider';

/** What was right-clicked (or dropped). Discriminated so each action declares exactly what it accepts. */
export type Target =
  | { kind: 'commits'; commits: Commit[] }
  | { kind: 'branch'; branch: Branch }
  | { kind: 'tag'; name: string }
  | { kind: 'wc-file'; change: FileChange; staged: boolean }
  /** Some changes of one file's diff; `hunk` when they are exactly a whole chunk. */
  | { kind: 'lines'; selection: LineSelection; staged: boolean; hunk: boolean }
  /** `currentPath` is there when the file may have been renamed since. */
  | { kind: 'commit-file'; hash: string; path: string; deleted: boolean; currentPath?: string }
  | { kind: 'stash'; stash: Stash }
  | { kind: 'worktree'; worktree: Worktree }
  | { kind: 'submodule'; submodule: Submodule }
  /** One branch dropped onto another. */
  | { kind: 'branch-pair'; source: string; into: string }
  /** Commits dropped onto a branch. */
  | { kind: 'commits-onto'; commits: Commit[]; branch: string }
  | { kind: 'repo' };

export type TargetOf<K extends Target['kind']> = Extract<Target, { kind: K }>;

/** Read-only facts actions decide on; derived once per menu open, never fetched inside an action's guards. */
export interface RepoFacts {
  project: Project;
  overview: RepoOverview;
  currentBranch: string | null;
  operation: OperationInProgress | null;
  /** How the two sides of the open conflicts are called; absent when there are none. */
  conflict?: ConflictContext | null;
  dirty: boolean;
  accounts: readonly Account[];
  /** Commits selected in History. */
  selection: readonly Commit[];
  os: 'windows' | 'macos' | 'linux';
}

export interface ActionContext {
  api: BalzarApi;
  repo: RepoController;
  facts: RepoFacts;
  settings: Settings;
  notify: (kind: 'info' | 'success' | 'error', text: string, action?: ToastAction) => void;
}

/** `true` = enabled; a string = disabled, and why (shown as a tooltip). */
export type Availability = true | string;

export interface Action<K extends Target['kind']> {
  id: string;
  target: K;
  group: string;
  label: (target: TargetOf<K>, facts: RepoFacts) => string;
  /** Hidden entirely when false, e.g. "Delete" on the current branch is hidden, not greyed out. */
  visible?: (target: TargetOf<K>, facts: RepoFacts) => boolean;
  available?: (target: TargetOf<K>, facts: RepoFacts) => Availability;
  accelerator?: string;
  /** merge, rebase, cherry-pick, revert, reset, checkout, stash apply: blocked while an operation is open. */
  startsOperation?: boolean;
  /** Adds "…" to the label — the action asks for more input before it runs. */
  opensDialog?: boolean;
  children?: readonly Action<K>[];
  run?: (target: TargetOf<K>, ctx: ActionContext) => Promise<void> | void;
}

export type MenuSpec =
  | { kind: 'item'; id: string; label: string; enabled: boolean; accelerator?: string; run: () => void }
  | { kind: 'separator' }
  | { kind: 'submenu'; label: string; items: MenuSpec[] };
