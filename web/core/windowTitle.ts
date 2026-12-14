import type { OperationKind, RepoOverview } from '../shared/model';

const OPERATION_LABELS: Record<OperationKind, string> = {
  merge: 'Merging',
  rebase: 'Rebasing',
  'cherry-pick': 'Cherry-picking',
  revert: 'Reverting',
  am: 'Applying',
  squash: 'Squashing',
};

export const windowTitle = (projectName: string | null, overview: RepoOverview | null): string => {
  if (!projectName || !overview) return 'Balzar';
  const { status, operation } = overview;
  const ref = status.detached ? `${(status.head ?? '').slice(0, 7)} detached` : (status.branch ?? '…');
  const base = `Balzar — ${projectName} (${ref})`;
  if (!operation) return base;
  const step = operation.step ? ` ${operation.step.current}/${operation.step.total}` : '';
  return `${base} — ${OPERATION_LABELS[operation.kind]}${step}`;
};
