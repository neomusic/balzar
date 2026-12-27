import type { ConflictKind, ConflictSide, FileChange } from '../../shared/model';
import { confirmAction } from '../confirm';
import type { Action, ActionContext, RepoFacts, TargetOf } from './types';

const sideName = (facts: RepoFacts, side: ConflictSide): string => facts.conflict?.[side] ?? (side === 'ours' ? 'current' : 'incoming');

/** What happened to the file on each side, in the names the user knows. */
export const describeConflict = (kind: ConflictKind, ours: string, theirs: string): string => {
  switch (kind) {
    case 'both-modified':
      return `Changed in both ${ours} and ${theirs}`;
    case 'both-added':
      return `Added in both ${ours} and ${theirs}`;
    case 'both-deleted':
      return `Deleted or renamed in both ${ours} and ${theirs}`;
    case 'deleted-by-us':
      return `Deleted in ${ours}, changed in ${theirs}`;
    case 'deleted-by-them':
      return `Changed in ${ours}, deleted in ${theirs}`;
    case 'added-by-us':
      return `Added or renamed in ${ours} only`;
    case 'added-by-them':
      return `Added or renamed in ${theirs} only`;
  }
};

const takeSide = (side: ConflictSide): Action<'wc-file'> => ({
  id: `conflict.${side}`,
  target: 'wc-file',
  group: 'conflict',
  label: (_target, facts) => `Use ${sideName(facts, side)}`,
  visible: (target) => target.change.conflict !== undefined,
  run: (target, ctx) =>
    ctx.repo.act(() => ctx.api.resolveConflict(ctx.facts.project.id, target.change.path, target.change.conflict!, side)),
});

const markResolved = async ({ path }: FileChange, ctx: ActionContext) => {
  const { id } = ctx.facts.project;
  const unresolved = await ctx.repo.act(() => ctx.api.markResolved(id, [path]));
  if (!unresolved?.length) return;
  if (await confirmAction(`${path} still contains conflict markers. Mark it as resolved anyway?`, 'Mark as resolved', 'Mark as resolved')) {
    await ctx.repo.act(() => ctx.api.markResolved(id, [path], true));
  }
};

const hasBothSides = ({ change }: TargetOf<'wc-file'>): boolean => change.conflict === 'both-modified' || change.conflict === 'both-added';

export const conflictActions: readonly Action<'wc-file'>[] = [
  takeSide('ours'),
  takeSide('theirs'),
  {
    id: 'conflict.edit',
    target: 'wc-file',
    group: 'conflict',
    label: () => 'Resolve one by one',
    visible: hasBothSides,
    run: (target, ctx) => ctx.repo.setView({ kind: 'merge-file', path: target.change.path }),
  },
  {
    id: 'conflict.mergeTool',
    target: 'wc-file',
    group: 'conflict',
    label: () => 'Open merge tool',
    visible: hasBothSides,
    available: (_target, facts) => Boolean(facts.conflict?.mergeTool) || 'Choose a merge tool in Settings first',
    run: (target, ctx) => ctx.repo.openMergeTool(target.change.path),
  },
  {
    id: 'conflict.markResolved',
    target: 'wc-file',
    group: 'conflict',
    label: () => 'Mark as resolved',
    visible: (target) => target.change.conflict !== undefined,
    run: (target, ctx) => markResolved(target.change, ctx),
  },
];
