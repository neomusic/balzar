import type { Remote } from '../../shared/model';
import { copyText } from '../components';
import { onBranch } from './build';
import type { Action } from './types';
import { createRequest, openBranch } from './web';

/** `feature/x` for `origin/feature/x`. */
const localNameOf = (name: string, remotes: readonly Remote[]): string => {
  const remote = remotes.find((r) => name.startsWith(`${r.name}/`));
  return remote ? name.slice(remote.name.length + 1) : name;
};

export const branchActions: readonly Action<'branch'>[] = [
  {
    id: 'branch.checkout',
    target: 'branch',
    group: 'checkout',
    startsOperation: true,
    label: (target) => (target.branch.remote ? 'Checkout as local branch' : 'Checkout'),
    visible: (target) => !target.branch.current,
    available: ({ branch }, facts) => {
      const elsewhere = branch.remote ? undefined : facts.overview.worktrees.find((w) => w.branch === branch.name);
      return !elsewhere || `Already open in ${elsewhere.path}`;
    },
    run: (target, ctx) => ctx.repo.requestSwitch({ kind: 'branch', name: target.branch.name }),
  },
  {
    id: 'branch.checkoutDetached',
    target: 'branch',
    group: 'checkout',
    startsOperation: true,
    label: () => 'Checkout detached',
    visible: (target) => target.branch.remote,
    run: (target, ctx) => ctx.repo.requestSwitch({ kind: 'commit', rev: `refs/remotes/${target.branch.name}` }),
  },
  {
    id: 'branch.merge',
    target: 'branch',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    label: (_target, facts) => `Merge into ${facts.currentBranch ?? 'the current branch'}`,
    visible: (target) => !target.branch.current,
    available: onBranch,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'merge', source: target.branch.name, into: ctx.facts.currentBranch! }),
  },
  {
    id: 'branch.rebase',
    target: 'branch',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    label: (_target, facts) => `Rebase ${facts.currentBranch ?? 'the current branch'} onto this`,
    visible: (target) => !target.branch.current,
    available: onBranch,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'rebase', onto: target.branch.name, branch: ctx.facts.currentBranch! }),
  },
  {
    id: 'branch.fastForward',
    target: 'branch',
    group: 'sync',
    label: ({ branch }) => `Fast-forward to ${branch.upstream}`,
    // The current branch is what Pull is for.
    visible: ({ branch }) => !branch.remote && !branch.current && !!branch.upstream && branch.behind > 0,
    available: ({ branch }) => branch.ahead === 0 || 'It has commits of its own, so check it out and pull',
    run: async ({ branch }, ctx) => {
      await ctx.repo.act(
        () => ctx.api.fastForwardBranch(ctx.facts.project.id, branch.name, branch.upstream!),
        `Moved ${branch.name} forward to ${branch.upstream}`,
      );
    },
  },
  {
    id: 'branch.push',
    target: 'branch',
    group: 'sync',
    opensDialog: true,
    label: () => 'Push to',
    visible: (target, facts) => !target.branch.remote && facts.overview.remotes.length > 0,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'push', branch: target.branch }),
  },
  createRequest,
  openBranch,
  {
    id: 'branch.compare',
    target: 'branch',
    group: 'inspect',
    label: (_target, facts) => `Compare with ${facts.currentBranch ?? 'HEAD'}`,
    visible: (target) => !target.branch.current,
    run: (target, ctx) => ctx.repo.setView({ kind: 'compare', from: ctx.facts.currentBranch ?? 'HEAD', to: target.branch.name }),
  },
  {
    id: 'branch.reflog',
    target: 'branch',
    group: 'inspect',
    label: () => 'Show reflog',
    visible: (target) => !target.branch.remote,
    run: (target, ctx) => ctx.repo.setView({ kind: 'reflog', ref: target.branch.name }),
  },
  {
    id: 'branch.createBranch',
    target: 'branch',
    group: 'create',
    opensDialog: true,
    label: () => 'Create branch from this',
    run: ({ branch }, ctx) =>
      ctx.repo.setDialog({
        kind: 'create-branch',
        checkout: ctx.settings.git.createBranchCheckout,
        start: branch.name,
        name: branch.remote ? localNameOf(branch.name, ctx.facts.overview.remotes) : undefined,
      }),
  },
  {
    id: 'branch.worktree',
    target: 'branch',
    group: 'create',
    opensDialog: true,
    label: () => 'Open in a new worktree',
    run: ({ branch }, ctx) =>
      ctx.repo.setDialog({
        kind: 'worktree',
        branch,
        name: branch.remote ? localNameOf(branch.name, ctx.facts.overview.remotes) : branch.name,
      }),
  },
  {
    id: 'branch.createTag',
    target: 'branch',
    group: 'create',
    opensDialog: true,
    label: () => 'Create tag here',
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'create-tag', target: target.branch.name }),
  },
  {
    id: 'branch.rename',
    target: 'branch',
    group: 'manage',
    opensDialog: true,
    label: () => 'Rename',
    visible: (target) => !target.branch.remote,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'rename-branch', branch: target.branch }),
  },
  {
    id: 'branch.upstream',
    target: 'branch',
    group: 'manage',
    opensDialog: true,
    label: () => 'Set upstream',
    visible: (target) => !target.branch.remote,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'upstream', branch: target.branch }),
  },
  {
    id: 'branch.reset',
    target: 'branch',
    group: 'manage',
    startsOperation: true,
    opensDialog: true,
    label: () => 'Reset',
    visible: (target) => !target.branch.remote,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'reset', branch: target.branch.name, target: '' }),
  },
  {
    id: 'branch.delete',
    target: 'branch',
    group: 'manage',
    opensDialog: true,
    label: () => 'Delete',
    visible: (target) => !target.branch.current,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'delete-branch', branch: target.branch }),
  },
  {
    id: 'branch.copyName',
    target: 'branch',
    group: 'copy',
    label: () => 'Copy branch name',
    run: async (target, ctx) => {
      await copyText(target.branch.name);
      ctx.notify('success', 'Copied branch name');
    },
  },
];
