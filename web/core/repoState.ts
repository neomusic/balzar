import type { OperationInProgress } from '../shared/model';

const shortRef = (ref?: string): string | undefined => ref?.replace(/^refs\/heads\//, '');

/**
 * `sequencer/todo` holds the remaining `pick`/`revert` lines, current one included — unlike
 * rebase-merge there is no stored original total, so `current` resets to 1 at every stop and
 * `total` is just how many are still queued (including the one in progress).
 */
const sequencerStep = (files: Record<string, string>): { current: number; total: number } | undefined => {
  const todo = files['sequencer/todo'];
  if (!todo) return undefined;
  const total = todo
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#')).length;
  return total ? { current: 1, total } : undefined;
};

export const parseOperation = (files: Record<string, string>): OperationInProgress | null => {
  const read = (name: string): string | undefined => files[name]?.trim() || undefined;
  const message = read('MERGE_MSG');

  if ('rebase-merge/head-name' in files || 'rebase-apply/rebasing' in files) {
    const dir = 'rebase-merge/head-name' in files ? 'rebase-merge' : 'rebase-apply';
    const current = Number(read(`${dir}/${dir === 'rebase-merge' ? 'msgnum' : 'next'}`) ?? 0);
    const total = Number(read(`${dir}/${dir === 'rebase-merge' ? 'end' : 'last'}`) ?? 0);
    return {
      kind: 'rebase',
      branch: shortRef(read(`${dir}/head-name`)),
      onto: read(`${dir}/onto`),
      incoming: read('REBASE_HEAD') ?? read('rebase-merge/stopped-sha'),
      ...('rebase-merge/amend' in files ? { paused: true } : {}),
      ...(total ? { step: { current, total } } : {}),
      ...(message ? { message } : {}),
    };
  }
  if ('rebase-apply/applying' in files) return { kind: 'am' };
  if (read('MERGE_HEAD')) return { kind: 'merge', incoming: read('MERGE_HEAD')!.split('\n')[0], message };
  if (read('CHERRY_PICK_HEAD')) return { kind: 'cherry-pick', incoming: read('CHERRY_PICK_HEAD'), message, step: sequencerStep(files) };
  if (read('REVERT_HEAD')) return { kind: 'revert', incoming: read('REVERT_HEAD'), message, step: sequencerStep(files) };
  if (read('SQUASH_MSG')) return { kind: 'squash', message: read('SQUASH_MSG') };
  return null;
};
