import type { OperationKind } from '../../shared/model';
import { Badge, Button, Spinner } from '../components';
import { confirmAction } from '../confirm';
import { useApp } from '../context';
import { useRepo } from './RepoProvider';

const LABELS: Record<OperationKind, string> = {
  merge: 'Merging',
  rebase: 'Rebasing',
  'cherry-pick': 'Cherry-picking',
  revert: 'Reverting',
  am: 'Applying patches',
  squash: 'Squashing',
};

const SKIPPABLE: readonly OperationKind[] = ['rebase', 'cherry-pick', 'revert', 'am'];

export const OperationBanner = () => {
  const { api, busy } = useApp();
  const { project, overview, act, operate } = useRepo();
  const operation = overview?.operation;
  if (!operation) return null;

  const conflicts = overview!.status.changes.filter((c) => c.conflict).length;
  const label = LABELS[operation.kind];
  // Git stops here when the commit's changes are already in place, and `--continue` would only fail.
  const nothingLeft =
    (operation.kind === 'cherry-pick' || operation.kind === 'revert') &&
    conflicts === 0 &&
    !overview!.status.changes.some((c) => c.index !== 'unmodified' && c.worktree !== 'untracked');
  const detail = [
    operation.kind === 'rebase' && operation.branch && operation.onto ? `${operation.branch} onto ${operation.onto.slice(0, 7)}` : null,
    operation.step ? `step ${operation.step.current} of ${operation.step.total}` : null,
    operation.paused && conflicts === 0 ? 'stopped for you to change this commit: stage your changes, then continue' : null,
    nothingLeft ? 'nothing left to commit, so skip this step' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const abort = async () => {
    if (
      !(await confirmAction(
        `This discards the ${operation.kind} and restores things to before it started.`,
        `Abort ${label.toLowerCase()}`,
        'Abort',
      ))
    ) {
      return;
    }
    await act(() => api.abortOperation(project.id), `${label} aborted`);
  };

  const skip = async () => {
    const step = operation.incoming ? `commit ${operation.incoming.slice(0, 7)}` : 'this step';
    if (!(await confirmAction(`Skipping leaves ${step} out of the result.`, 'Skip this step', 'Skip'))) return;
    await operate(label, () => api.skipOperationStep(project.id));
  };

  return (
    <div className="flex items-center gap-2.5 border-b border-line bg-warning/10 px-3.5 py-2 text-[12.5px]">
      <span className="font-medium text-warning">{label}</span>
      {detail && <span className="text-muted">{detail}</span>}
      {conflicts > 0 && <Badge tone="danger">{`${conflicts} conflict${conflicts === 1 ? '' : 's'}`}</Badge>}
      <span className="flex-1" />
      {busy && <Spinner />}
      {SKIPPABLE.includes(operation.kind) && (
        <Button small disabled={busy} onClick={skip}>
          Skip
        </Button>
      )}
      <Button small variant="danger" disabled={busy} onClick={abort}>
        Abort
      </Button>
      <Button
        small
        variant="primary"
        disabled={busy || conflicts > 0 || nothingLeft}
        title={conflicts > 0 ? `Resolve ${conflicts} conflict${conflicts === 1 ? '' : 's'} first` : undefined}
        onClick={() => operate(label, () => api.continueOperation(project.id))}
      >
        Continue
      </Button>
    </div>
  );
};
