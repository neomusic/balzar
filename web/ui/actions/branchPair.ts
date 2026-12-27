import type { Action } from './types';

export const branchPairActions: readonly Action<'branch-pair'>[] = [
  {
    id: 'branch-pair.merge',
    target: 'branch-pair',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    label: (target) => `Merge ${target.source} into ${target.into}`,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'merge', source: target.source, into: target.into }),
  },
  {
    id: 'branch-pair.rebase',
    target: 'branch-pair',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    label: (target) => `Rebase ${target.into} onto ${target.source}`,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'rebase', onto: target.source, branch: target.into }),
  },
];
