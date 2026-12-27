import { Button } from '../components';
import { useApp } from '../context';
import { useRepo } from './RepoProvider';

export const DetachedBanner = () => {
  const { busy } = useApp();
  const { overview, detached, setDialog, requestSwitch } = useRepo();
  // A rebase detaches HEAD on its own; the operation banner covers that.
  if (!detached || !overview?.status.head || overview.operation) return null;

  const at = [overview.status.head.slice(0, 7), ...detached.tags.map((tag) => `(${tag})`)].join(' ');
  const { previousBranch } = detached;

  return (
    <div className="flex items-center gap-2.5 border-b border-line bg-accent-2/15 px-3.5 py-2 text-[12.5px]">
      <span className="min-w-0 flex-1">
        <span className="font-medium">{`You are not on a branch: HEAD is at ${at}.`}</span>{' '}
        <span className="text-muted">Commits made here will not belong to any branch.</span>
      </span>
      <Button small disabled={busy} onClick={() => setDialog({ kind: 'create-branch', checkout: true })}>
        Create branch here…
      </Button>
      {previousBranch && (
        <Button small disabled={busy} onClick={() => requestSwitch({ kind: 'branch', name: previousBranch })}>
          Back to {previousBranch}
        </Button>
      )}
    </div>
  );
};
