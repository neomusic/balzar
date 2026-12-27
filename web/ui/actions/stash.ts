import type { Stash } from '../../shared/model';
import { copyText } from '../components';
import { confirmAction } from '../confirm';
import type { Action, ActionContext } from './types';

export const applyStash = async (ctx: ActionContext, stash: Stash, drop = ctx.settings.git.applyStashDelete) => {
  const conflicts = await ctx.repo.act(
    () => ctx.api.stashApply(ctx.facts.project.id, stash.sha, drop),
    (files) => (files.length ? null : drop ? 'Stash applied and deleted' : 'Stash applied'),
  );
  if (!conflicts) return;
  ctx.repo.setView({ kind: 'changes' });
  if (conflicts.length) ctx.notify('info', 'The stash conflicts with your files. Resolve them here; the stash was kept.');
};

export const stashActions: readonly Action<'stash'>[] = [
  {
    id: 'stash.show',
    target: 'stash',
    group: 'show',
    label: () => 'Show changes',
    run: (target, ctx) => ctx.repo.setView({ kind: 'stash', sha: target.stash.sha }),
  },
  {
    id: 'stash.apply',
    target: 'stash',
    group: 'apply',
    startsOperation: true,
    label: () => 'Apply',
    run: (target, ctx) => applyStash(ctx, target.stash),
  },
  {
    id: 'stash.pop',
    target: 'stash',
    group: 'apply',
    startsOperation: true,
    label: () => 'Apply and delete',
    run: (target, ctx) => applyStash(ctx, target.stash, true),
  },
  {
    id: 'stash.branch',
    target: 'stash',
    group: 'manage',
    startsOperation: true,
    opensDialog: true,
    label: () => 'Create branch from stash',
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'stash-name', purpose: 'branch', stash: target.stash }),
  },
  {
    id: 'stash.rename',
    target: 'stash',
    group: 'manage',
    opensDialog: true,
    label: () => 'Rename',
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'stash-name', purpose: 'rename', stash: target.stash }),
  },
  {
    id: 'stash.drop',
    target: 'stash',
    group: 'manage',
    opensDialog: true,
    label: () => 'Delete',
    run: async (target, ctx) => {
      if (!(await confirmAction(`Delete the stash "${target.stash.message}"?`, 'Delete stash', 'Delete'))) return;
      await ctx.repo.act(() => ctx.api.stashDrop(ctx.facts.project.id, target.stash.sha), 'Stash deleted');
    },
  },
  {
    id: 'stash.copyMessage',
    target: 'stash',
    group: 'copy',
    label: () => 'Copy message',
    run: async (target, ctx) => {
      await copyText(target.stash.message);
      ctx.notify('success', 'Copied message');
    },
  },
];
