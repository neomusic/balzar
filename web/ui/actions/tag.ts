import { copyText } from '../components';
import type { Action } from './types';

export const tagActions: readonly Action<'tag'>[] = [
  {
    id: 'tag.checkout',
    target: 'tag',
    group: 'checkout',
    startsOperation: true,
    label: () => 'Checkout (detached)',
    run: (target, ctx) => ctx.repo.act(() => ctx.api.checkout(ctx.facts.project.id, target.name), `Checked out ${target.name}`),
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
