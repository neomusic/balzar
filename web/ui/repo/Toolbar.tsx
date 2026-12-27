import { describeRepoIdentity } from '../../shared/identity';
import { Button, Spinner } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { Icon, type IconName } from '../icons';
import { useRepo } from './RepoProvider';

const ToolbarButton = ({
  icon,
  label,
  onClick,
  disabled,
  count,
  title,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  count?: number;
  title?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title}
    className="flex min-w-[58px] cursor-pointer flex-col items-center gap-[3px] rounded-lg px-2 py-1.5 text-[11px] text-muted enabled:hover:bg-panel enabled:hover:text-fg disabled:cursor-default disabled:opacity-40"
  >
    <Icon name={icon} size={18} />
    <span>
      {label}
      {count ? ` · ${count}` : ''}
    </span>
  </button>
);

export const Toolbar = ({ onBack }: { onBack: () => void }) => {
  const { api, snapshot, busy } = useApp();
  const { project, overview, repoIdentity, identity, network, operate, setView, setDialog } = useRepo();

  const status = overview?.status;
  // An ordinary push would only be refused, so the dialog explains the way out instead.
  const diverged = !!status?.ahead && !!status.behind;
  const inheritedAuthor = describeRepoIdentity(repoIdentity);

  return (
    <header className="flex items-center gap-1.5 border-b border-line bg-raised px-3.5 py-2">
      <Button icon="back" variant="ghost" onClick={onBack} title="All repositories" />
      <div className="mr-3.5 flex min-w-0 flex-col">
        <strong className="truncate text-sm">{project.name}</strong>
        <span className="flex items-center gap-1 truncate text-muted">
          <Icon name="branch" size={11} />
          {status?.detached ? `detached at ${status.head?.slice(0, 7)}` : (status?.branch ?? '…')}
          {status?.upstream && ` → ${status.upstream}`}
        </span>
      </div>
      <ToolbarButton icon="refresh" label="Fetch" disabled={busy} onClick={() => network('Fetch', () => api.fetch(project.id))} />
      <ToolbarButton
        icon="download"
        label="Pull"
        count={status?.behind}
        disabled={busy || !status?.upstream || !!overview?.operation}
        title={overview?.operation ? `Finish or abort the ${overview.operation.kind} in progress first` : undefined}
        onClick={() => operate('Pull', () => api.pull(project.id))}
      />
      <ToolbarButton
        icon="upload"
        label="Push"
        count={status?.ahead}
        disabled={busy || !status?.branch}
        title={status && !status.branch ? 'Checkout a branch first' : undefined}
        onClick={() => (diverged ? setDialog({ kind: 'force-push' }) : network('Push', () => api.push(project.id)))}
      />
      <ToolbarButton
        icon="branch"
        label="Branch"
        disabled={busy}
        onClick={() => setDialog({ kind: 'create-branch', checkout: snapshot.settings.git.createBranchCheckout })}
      />
      <ToolbarButton icon="stash" label="Stash" disabled={busy || !status?.changes.length} onClick={() => setDialog({ kind: 'stash' })} />
      <span className="flex-1" />
      {busy && <Spinner />}
      <button
        type="button"
        onClick={() => setView({ kind: 'settings' })}
        title={identity ? 'Project identity' : 'Identity resolved by Git for this folder'}
        className={cx(
          'flex h-[26px] cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium',
          identity ? 'bg-accent-soft text-[#e8b7bd]' : inheritedAuthor ? 'bg-panel-hover text-muted' : 'bg-warning/15 text-warning',
        )}
      >
        <Icon name="user" size={12} />
        {identity ? `${identity.title} · ${identity.userEmail}` : (inheritedAuthor ?? 'No identity')}
      </button>
    </header>
  );
};
