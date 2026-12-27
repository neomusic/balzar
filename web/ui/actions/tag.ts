import { copyText } from '../components';
import { onBranch } from './build';
import type { Action } from './types';

export const tagActions: readonly Action<'tag'>[] = [
  {
    id: 'tag.checkout',
    target: 'tag',
    group: 'checkout',
    startsOperation: true,
    label: () => 'Checkout (detached)',
    run: (target, ctx) => ctx.repo.requestSwitch({ kind: 'commit', rev: `refs/tags/${target.name}` }),
  },
  {
    id: 'tag.merge',
    target: 'tag',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    label: (_target, facts) => `Merge into ${facts.currentBranch ?? 'the current branch'}`,
    available: onBranch,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'merge', source: target.name, into: ctx.facts.currentBranch! }),
  },
  {
    id: 'tag.rebase',
    target: 'tag',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    label: (_target, facts) => `Rebase ${facts.currentBranch ?? 'the current branch'} onto this`,
    available: onBranch,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'rebase', onto: target.name, branch: ctx.facts.currentBranch! }),
  },
  {
    id: 'tag.copyName',
    target: 'tag',
    group: 'copy',
    label: () => 'Copy tag name',
    run: async (target, ctx) => {
      await copyText(target.name);
      ctx.notify('success', 'Copied tag name');
    },
  },
];
