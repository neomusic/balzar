import type { LineAction } from '../../shared/model';
import { confirmAction } from '../confirm';
import type { Action, TargetOf } from './types';

const label =
  (verb: string) =>
  ({ hunk, selection }: TargetOf<'lines'>): string => {
    const count = selection.lines.length;
    return `${verb} ${hunk ? 'chunk' : count === 1 ? 'line' : `${count} lines`}`;
  };

const lineAction = (action: Exclude<LineAction, 'discard'>, verb: string, staged: boolean): Action<'lines'> => ({
  id: `lines.${action}`,
  target: 'lines',
  group: 'lines',
  label: label(verb),
  visible: (target) => target.staged === staged,
  run: async ({ selection }, ctx) => {
    await ctx.repo.act(() => ctx.api.applyLines(ctx.facts.project.id, selection, action));
  },
});

export const linesActions: readonly Action<'lines'>[] = [
  lineAction('stage', 'Stage', false),
  lineAction('unstage', 'Unstage', true),
  {
    id: 'lines.discard',
    target: 'lines',
    group: 'lines',
    opensDialog: true,
    label: label('Discard'),
    visible: (target) => !target.staged,
    run: async (target, ctx) => {
      const { selection } = target;
      const what = `${label('Discard')(target)} in ${selection.path}?`;
      if (
        !ctx.settings.git.discardWithoutAsking &&
        !(await confirmAction(`${what} Undo brings the changes back only until you close Balzar.`, 'Discard changes', 'Discard'))
      ) {
        return;
      }
      await ctx.repo.act(() => ctx.api.applyLines(ctx.facts.project.id, selection, 'discard'), 'Changes discarded');
    },
  },
];
