import type { Action } from './types';

export const stashActions: readonly Action<'stash'>[] = [
  {
    id: 'stash.apply',
    target: 'stash',
    group: 'manage',
    startsOperation: true,
    label: () => 'Apply',
    run: (target, ctx) => ctx.repo.act(() => ctx.api.stashApply(ctx.facts.project.id, target.stash.index), 'Stash applied'),
  },
];
