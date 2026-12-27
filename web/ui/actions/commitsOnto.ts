import type { Action } from './types';

export const commitsOntoActions: readonly Action<'commits-onto'>[] = [
  {
    id: 'commits-onto.cherryPick',
    target: 'commits-onto',
    group: 'pick',
    startsOperation: true,
    opensDialog: true,
    label: (target) => `Cherry-pick onto ${target.branch}`,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'pick', action: 'cherry-pick', commits: target.commits, branch: target.branch }),
  },
];
