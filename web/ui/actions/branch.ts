import { copyText } from '../components';
import { confirmAction } from '../confirm';
import { onBranch } from './build';
import type { Action } from './types';

export const branchActions: readonly Action<'branch'>[] = [
  {
    id: 'branch.checkout',
    target: 'branch',
    group: 'checkout',
    startsOperation: true,
    label: (target) => (target.branch.remote ? 'Checkout as local branch' : 'Checkout'),
    visible: (target) => !target.branch.current,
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
    id: 'branch.compare',
    target: 'branch',
    group: 'manage',
    label: (_target, facts) => `Compare with ${facts.currentBranch ?? 'HEAD'}`,
    visible: (target) => !target.branch.current,
    run: (target, ctx) => ctx.repo.setView({ kind: 'compare', from: ctx.facts.currentBranch ?? 'HEAD', to: target.branch.name }),
  },
  {
    id: 'branch.reflog',
    target: 'branch',
    group: 'manage',
    label: () => 'Show reflog',
    visible: (target) => !target.branch.remote,
    run: (target, ctx) => ctx.repo.setView({ kind: 'reflog', ref: target.branch.name }),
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
    visible: (target) => !target.branch.remote && !target.branch.current,
    run: async (target, ctx) => {
      if (!(await confirmAction(`Delete branch "${target.branch.name}"?`, 'Delete branch', 'Delete'))) return;
      await ctx.repo.act(() => ctx.api.deleteBranch(ctx.facts.project.id, target.branch.name), `Deleted ${target.branch.name}`);
    },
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
