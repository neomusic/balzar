import type { Commit } from '../../shared/model';
import { copyText } from '../components';
import type { Action } from './types';

const copyAction = (id: string, label: string, value: (commit: Commit) => string): Action<'commits'> => ({
  id,
  target: 'commits',
  group: 'copy',
  label: () => label,
  run: async (target, ctx) => {
    await copyText(value(target.commits[0]!));
    ctx.notify('success', `Copied ${label.toLowerCase()}`);
  },
});

export const commitActions: readonly Action<'commits'>[] = [
  {
    id: 'commit.copy',
    target: 'commits',
    group: 'copy',
    label: () => 'Copy',
    visible: (target) => target.commits.length === 1,
    children: [
      copyAction('commit.copy.sha', 'SHA', (c) => c.hash),
      copyAction('commit.copy.shortSha', 'Short SHA', (c) => c.shortHash),
      copyAction('commit.copy.subject', 'Subject', (c) => c.subject),
      copyAction('commit.copy.message', 'Message', (c) => (c.body ? `${c.subject}\n\n${c.body}` : c.subject)),
      copyAction('commit.copy.shaSubject', '"SHA subject"', (c) => `${c.shortHash} ${c.subject}`),
    ],
  },
];
