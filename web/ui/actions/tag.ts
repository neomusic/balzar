import { copyText } from '../components';
import type { Action } from './types';

export const tagActions: readonly Action<'tag'>[] = [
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
