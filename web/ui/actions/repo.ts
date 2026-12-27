import type { FileChange } from '../../shared/model';
import { confirmAction } from '../confirm';
import { branchActions } from './branch';
import { onBranch } from './build';
import { commitActions } from './commit';
import { savePatch } from './patch';
import { updateAllSubmodules } from './submodule';
import { openRepository, viewRequests } from './web';
import type { Action, RepoFacts, TargetOf } from './types';

const unstagedOf = (changes: readonly FileChange[]) => changes.filter((c) => c.worktree !== 'unmodified' && !c.conflict);
const stagedOf = (changes: readonly FileChange[]) =>
  changes.filter((c) => c.index !== 'unmodified' && c.worktree !== 'untracked' && !c.conflict);

/** None of this file's labels depend on facts; stands in for one wherever a label is needed with no repository open. */
export const EMPTY_REPO_FACTS: RepoFacts = {
  project: { id: '', name: '', path: '', addedAt: '' },
  overview: {
    status: { branch: null, upstream: null, ahead: 0, behind: 0, detached: false, changes: [], head: null },
    branches: [],
    remotes: [],
    tags: [],
    stashes: [],
    worktrees: [],
    submodules: [],
    lfs: 'unused',
    operation: null,
    undoable: null,
  },
  currentBranch: null,
  operation: null,
  dirty: false,
  accounts: [],
  selection: [],
  os: 'macos',
};

/** A commit action for the menu bar, run on whatever is selected in History. */
const onSelection = (id: string, label: string): Action<'repo'> => {
  const action = commitActions.find((a) => a.id === id)!;
  const targetOf = (facts: RepoFacts): TargetOf<'commits'> => ({ kind: 'commits', commits: [...facts.selection] });
  return {
    id: `repo.${id}`,
    target: 'repo',
    group: 'commit',
    startsOperation: action.startsOperation,
    opensDialog: action.opensDialog,
    label: () => label,
    available: (_target, facts) => {
      if (!facts.selection.length) return 'Select a commit in History first';
      if (action.visible?.(targetOf(facts), facts) === false) return 'Select a single commit';
      return action.available?.(targetOf(facts), facts) ?? true;
    },
    run: (_target, ctx) => action.run?.(targetOf(ctx.facts), ctx),
  };
};

/** A branch action for the menu bar, run on the current branch. */
const onCurrentBranch = (id: string, label: string): Action<'repo'> => {
  const action = branchActions.find((a) => a.id === id)!;
  return {
    id: `repo.${id}`,
    target: 'repo',
    group: 'branch',
    opensDialog: action.opensDialog,
    label: () => label,
    available: (_target, facts) => {
      const branch = facts.overview.branches.find((b) => b.current);
      if (!facts.currentBranch || !branch) return 'Checkout a branch first';
      if (action.visible?.({ kind: 'branch', branch }, facts) === false) return 'No remote this can be done on';
      return action.available?.({ kind: 'branch', branch }, facts) ?? true;
    },
    run: (_target, ctx) => {
      const branch = ctx.facts.overview.branches.find((b) => b.current);
      if (branch) void action.run?.({ kind: 'branch', branch }, ctx);
    },
  };
};

export const repoActions: readonly Action<'repo'>[] = [
  {
    id: 'repo.viewChanges',
    target: 'repo',
    group: 'view',
    accelerator: 'CmdOrCtrl+1',
    label: () => 'Working Copy',
    run: (_target, ctx) => ctx.repo.setView({ kind: 'changes' }),
  },
  {
    id: 'repo.viewHistory',
    target: 'repo',
    group: 'view',
    accelerator: 'CmdOrCtrl+2',
    label: () => 'History',
    run: (_target, ctx) => ctx.repo.setView({ kind: 'history' }),
  },
  {
    id: 'repo.viewSettings',
    target: 'repo',
    group: 'view',
    accelerator: 'CmdOrCtrl+3',
    label: () => 'Project Configuration',
    run: (_target, ctx) => ctx.repo.setView({ kind: 'settings' }),
  },
  {
    id: 'repo.stash',
    target: 'repo',
    group: 'stash',
    accelerator: 'CmdOrCtrl+Shift+S',
    startsOperation: true,
    opensDialog: true,
    label: () => 'Stash Changes',
    available: (_target, facts) => facts.dirty || 'Nothing to stash',
    run: (_target, ctx) => ctx.repo.setDialog({ kind: 'stash' }),
  },
  {
    id: 'repo.compare',
    target: 'repo',
    group: 'view',
    opensDialog: true,
    label: () => 'Compare',
    run: (_target, ctx) => ctx.repo.setView({ kind: 'compare', from: ctx.facts.currentBranch ?? 'HEAD', to: '' }),
  },
  {
    id: 'repo.savePatch',
    target: 'repo',
    group: 'patch',
    opensDialog: true,
    label: () => 'Save Changes as Patch',
    available: (_target, facts) => facts.dirty || 'There are no changes to save',
    run: (_target, ctx) => savePatch(ctx, () => ctx.api.saveChangesPatch(ctx.facts.project.id)),
  },
  {
    id: 'repo.applyPatch',
    target: 'repo',
    group: 'patch',
    startsOperation: true,
    opensDialog: true,
    label: () => 'Apply Patch',
    run: async (_target, ctx) => {
      const file = await ctx.api.choosePatch();
      if (file) ctx.repo.setDialog({ kind: 'apply-patch', file });
    },
  },
  {
    id: 'repo.viewReflog',
    target: 'repo',
    group: 'view',
    label: () => 'Reflog',
    run: (_target, ctx) => ctx.repo.setView({ kind: 'reflog', ref: 'HEAD' }),
  },
  {
    id: 'repo.undo',
    target: 'repo',
    group: 'undo',
    accelerator: 'CmdOrCtrl+Alt+Z',
    label: (_target, facts) => (facts.overview.undoable ? `Undo “${facts.overview.undoable.label}”` : 'Undo Git Action'),
    available: (_target, facts) => facts.overview.undoable !== null || 'Nothing to undo',
    run: (_target, ctx) => ctx.repo.undo(),
  },
  {
    id: 'repo.refresh',
    target: 'repo',
    group: 'refresh',
    accelerator: 'CmdOrCtrl+R',
    label: () => 'Refresh',
    run: (_target, ctx) => ctx.repo.reload(),
  },
  {
    id: 'repo.fetch',
    target: 'repo',
    group: 'network',
    accelerator: 'CmdOrCtrl+Shift+F',
    label: () => 'Fetch',
    run: (_target, ctx) => ctx.repo.network('Fetch', () => ctx.api.fetch(ctx.facts.project.id)),
  },
  {
    id: 'repo.pull',
    target: 'repo',
    group: 'network',
    accelerator: 'CmdOrCtrl+Shift+L',
    startsOperation: true,
    label: () => 'Pull',
    available: (_target, facts) => !!facts.overview.status.upstream || 'No upstream to pull from',
    run: async (_target, ctx) => {
      await ctx.repo.operate('Pull', () => ctx.api.pull(ctx.facts.project.id));
    },
  },
  {
    id: 'repo.push',
    target: 'repo',
    group: 'network',
    accelerator: 'CmdOrCtrl+Shift+P',
    label: () => 'Push',
    available: (_target, facts) => !!facts.overview.status.branch || 'Checkout a branch first',
    run: (_target, ctx) => {
      const { ahead, behind } = ctx.facts.overview.status;
      if (ahead && behind) ctx.repo.setDialog({ kind: 'force-push' });
      else void ctx.repo.network('Push', () => ctx.api.push(ctx.facts.project.id));
    },
  },
  {
    id: 'repo.checkout',
    target: 'repo',
    group: 'branch',
    startsOperation: true,
    opensDialog: true,
    label: () => 'Checkout',
    available: (_target, facts) => facts.overview.status.head !== null || 'There are no commits yet',
    run: (_target, ctx) => ctx.repo.setDialog({ kind: 'checkout' }),
  },
  {
    id: 'repo.merge',
    target: 'repo',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    accelerator: 'CmdOrCtrl+Shift+M',
    label: () => 'Merge',
    available: onBranch,
    run: (_target, ctx) => ctx.repo.setDialog({ kind: 'merge', source: '', into: ctx.facts.currentBranch! }),
  },
  {
    id: 'repo.rebase',
    target: 'repo',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    accelerator: 'CmdOrCtrl+Shift+R',
    label: () => 'Rebase',
    available: onBranch,
    run: (_target, ctx) => ctx.repo.setDialog({ kind: 'rebase', onto: '', branch: ctx.facts.currentBranch! }),
  },
  {
    id: 'repo.reset',
    target: 'repo',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    label: () => 'Reset',
    available: onBranch,
    run: (_target, ctx) => ctx.repo.setDialog({ kind: 'reset', branch: ctx.facts.currentBranch!, target: '' }),
  },
  onCurrentBranch('branch.push', 'Push To'),
  onCurrentBranch('branch.rename', 'Rename Current Branch'),
  onCurrentBranch('branch.upstream', 'Set Upstream'),
  onCurrentBranch('branch.worktree', 'New Worktree'),
  onCurrentBranch('branch.createRequest', 'Create Pull Request'),
  {
    id: 'repo.createBranch',
    target: 'repo',
    group: 'branch',
    opensDialog: true,
    label: () => 'Create Branch',
    run: (_target, ctx) => ctx.repo.setDialog({ kind: 'create-branch', checkout: ctx.settings.git.createBranchCheckout }),
  },
  onSelection('commit.checkout', 'Checkout Commit'),
  onSelection('commit.cherryPick', 'Cherry-Pick'),
  onSelection('commit.revert', 'Revert'),
  onSelection('commit.reset', 'Reset to Commit'),
  {
    id: 'repo.stageAll',
    target: 'repo',
    group: 'stage',
    accelerator: 'CmdOrCtrl+Shift+A',
    label: () => 'Stage All',
    available: (_target, facts) => unstagedOf(facts.overview.status.changes).length > 0 || 'Nothing to stage',
    run: (_target, ctx) =>
      ctx.repo.act(() =>
        ctx.api.stage(
          ctx.facts.project.id,
          unstagedOf(ctx.facts.overview.status.changes).map((c) => c.path),
        ),
      ),
  },
  {
    id: 'repo.unstageAll',
    target: 'repo',
    group: 'stage',
    accelerator: 'CmdOrCtrl+Shift+U',
    label: () => 'Unstage All',
    available: (_target, facts) => stagedOf(facts.overview.status.changes).length > 0 || 'Nothing staged',
    run: (_target, ctx) =>
      ctx.repo.act(() =>
        ctx.api.unstage(
          ctx.facts.project.id,
          stagedOf(ctx.facts.overview.status.changes).map((c) => c.path),
        ),
      ),
  },
  {
    id: 'repo.discardAll',
    target: 'repo',
    group: 'stage',
    opensDialog: true,
    label: () => 'Discard All Changes',
    available: (_target, facts) => unstagedOf(facts.overview.status.changes).length > 0 || 'Nothing to discard',
    run: async (_target, ctx) => {
      const paths = unstagedOf(ctx.facts.overview.status.changes).map((c) => c.path);
      if (
        !ctx.settings.git.discardWithoutAsking &&
        !(await confirmAction(
          'Discard all local changes? Undo brings them back only until you close Balzar.',
          'Discard all changes',
          'Discard',
        ))
      ) {
        return;
      }
      await ctx.repo.act(() => ctx.api.discard(ctx.facts.project.id, paths), 'Changes discarded');
    },
  },
  viewRequests,
  updateAllSubmodules,
  {
    id: 'repo.pullLfs',
    target: 'repo',
    group: 'network',
    label: () => 'Download LFS Files',
    available: (_target, { overview: { lfs } }) =>
      lfs === 'ready' || (lfs === 'unused' ? 'This repository does not use Git LFS' : 'Git LFS is not set up'),
    run: (_target, ctx) => ctx.repo.network('Download LFS files', () => ctx.api.pullLfs(ctx.facts.project.id)),
  },
  openRepository,
  {
    id: 'repo.reveal',
    target: 'repo',
    group: 'manage',
    label: () => 'Reveal Repository',
    run: (_target, ctx) => ctx.repo.act(() => ctx.api.revealInFolder(ctx.facts.project.path)),
  },
  {
    id: 'repo.close',
    target: 'repo',
    group: 'manage',
    accelerator: 'CmdOrCtrl+W',
    label: () => 'Close Repository',
    run: (_target, ctx) => ctx.repo.close(),
  },
];
