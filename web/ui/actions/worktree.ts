import type { Worktree } from '../../shared/model';
import { copyText } from '../components';
import { confirmAction } from '../confirm';
import type { Action, ActionContext, RepoFacts } from './types';

export const isOpen = ({ path }: Worktree, facts: RepoFacts): boolean => path === facts.project.path;

const remove = async (worktree: Worktree, ctx: ActionContext) => {
  const { path, missing } = worktree;
  const question = missing
    ? `The folder ${path} is gone. Remove it from the list of worktrees?`
    : `Delete the folder ${path}? Its branch stays in the repository.`;
  if (!(await confirmAction(question, 'Remove worktree', 'Remove'))) return;
  const { id } = ctx.facts.project;
  const text = (result: string) => (result === 'removed' ? 'Worktree removed' : null);
  const result = await ctx.repo.act(() => ctx.api.removeWorktree(id, path, false), text);
  if (!result || result === 'removed') return;
  const found = result === 'has-changes' ? 'uncommitted changes' : 'commits that are on no branch';
  if (await confirmAction(`${path} has ${found}, which will be lost. Undo cannot bring them back.`, 'Remove worktree', 'Remove anyway')) {
    await ctx.repo.act(() => ctx.api.removeWorktree(id, path, true), text);
  }
};

export const worktreeActions: readonly Action<'worktree'>[] = [
  {
    id: 'worktree.open',
    target: 'worktree',
    group: 'open',
    label: () => 'Open',
    visible: ({ worktree }, facts) => !isOpen(worktree, facts),
    available: ({ worktree }) => !worktree.missing || 'Its folder is gone',
    run: ({ worktree }, ctx) => ctx.repo.openFolder(worktree.path),
  },
  {
    id: 'worktree.reveal',
    target: 'worktree',
    group: 'open',
    label: () => 'Reveal folder',
    available: ({ worktree }) => !worktree.missing || 'Its folder is gone',
    run: ({ worktree }, ctx) => ctx.repo.act(() => ctx.api.revealInFolder(worktree.path)),
  },
  {
    id: 'worktree.copyPath',
    target: 'worktree',
    group: 'open',
    label: () => 'Copy path',
    run: async ({ worktree }, ctx) => {
      await copyText(worktree.path);
      ctx.notify('success', 'Copied path');
    },
  },
  {
    id: 'worktree.lock',
    target: 'worktree',
    group: 'manage',
    label: ({ worktree }) => (worktree.locked ? 'Unlock' : 'Lock'),
    visible: ({ worktree }) => !worktree.main,
    run: async ({ worktree }, ctx) => {
      await ctx.repo.act(() => ctx.api.lockWorktree(ctx.facts.project.id, worktree.path, !worktree.locked));
    },
  },
  {
    id: 'worktree.remove',
    target: 'worktree',
    group: 'manage',
    opensDialog: true,
    label: () => 'Remove',
    visible: ({ worktree }, facts) => !worktree.main && !isOpen(worktree, facts),
    available: ({ worktree }) => !worktree.locked || 'Unlock it first',
    run: ({ worktree }, ctx) => remove(worktree, ctx),
  },
];
