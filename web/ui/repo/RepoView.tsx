import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { describeRepoIdentity } from '../../shared/identity';
import type { Project, RepoIdentity, RepoOverview } from '../../shared/model';
import { Badge, Button, Checkbox, Empty, Field, Modal, Page, Spinner, inputClass } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { Icon, type IconName } from '../icons';
import { History } from './History';
import { ProjectSettings } from './ProjectSettings';
import { WorkingCopy } from './WorkingCopy';

type View = { kind: 'changes' } | { kind: 'history'; ref?: string } | { kind: 'settings' };

function SidebarGroup({ children }: { children: ReactNode }) {
  return <div className="mx-2 mt-3.5 mb-1.5 text-[11px] font-semibold tracking-[0.08em] text-faint uppercase">{children}</div>;
}

function SidebarItem({
  icon,
  label,
  active,
  trailing,
  onClick,
  onDoubleClick,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  trailing?: ReactNode;
  onClick?(): void;
  onDoubleClick?(): void;
}) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      className={cx(
        'flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left',
        active ? 'bg-accent-soft text-fg' : 'text-muted hover:bg-panel hover:text-fg',
      )}
    >
      <Icon name={icon} size={15} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
    </button>
  );
}

function ToolbarButton({
  icon,
  label,
  onClick,
  disabled,
  count,
}: {
  icon: IconName;
  label: string;
  onClick(): void;
  disabled?: boolean;
  count?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-w-[58px] cursor-pointer flex-col items-center gap-[3px] rounded-lg px-2 py-1.5 text-[11px] text-muted enabled:hover:bg-panel enabled:hover:text-fg disabled:cursor-default disabled:opacity-40"
    >
      <Icon name={icon} size={18} />
      <span>
        {label}
        {count ? ` · ${count}` : ''}
      </span>
    </button>
  );
}

export function RepoView({ project, onBack }: { project: Project; onBack(): void }) {
  const { api, snapshot, attempt, notify, busy } = useApp();
  const [overview, setOverview] = useState<RepoOverview | null>(null);
  const [repoIdentity, setRepoIdentity] = useState<RepoIdentity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: 'changes' });
  const [version, setVersion] = useState(0);
  const [newBranch, setNewBranch] = useState<string | null>(null);
  const [checkoutNew, setCheckoutNew] = useState(snapshot.settings.git.createBranchCheckout);

  const reload = useCallback(async () => {
    try {
      const [next, resolved] = await Promise.all([api.overview(project.id), api.repoIdentity(project.id)]);
      setOverview(next);
      setRepoIdentity(resolved);
      setError(null);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api, project.id]);

  useEffect(() => {
    void reload();
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reload]);

  const act = async (action: () => Promise<unknown>, success?: string) => {
    await attempt(action, success);
    await reload();
  };

  const network = async (label: string, action: () => Promise<string>) => {
    const output = await attempt(action);
    if (output !== undefined) notify('success', output.split('\n').filter(Boolean).slice(-2).join('\n') || `${label} complete`);
    await reload();
  };

  const identity = snapshot.identities.find((i) => i.id === (project.identityId ?? snapshot.settings.defaultIdentityId));
  const inheritedAuthor = describeRepoIdentity(repoIdentity);

  if (error) {
    return (
      <Page>
        <Button icon="back" variant="ghost" onClick={onBack}>
          Repositories
        </Button>
        <Empty icon="repo" title={`Cannot open ${project.name}`}>
          <span className="font-mono">{error}</span>
          <Button onClick={reload} icon="refresh">
            Retry
          </Button>
        </Empty>
      </Page>
    );
  }

  const status = overview?.status;
  const local = overview?.branches.filter((b) => !b.remote) ?? [];
  const remote = overview?.branches.filter((b) => b.remote) ?? [];
  const current = local.find((b) => b.current);
  const isRef = (ref: string) => view.kind === 'history' && view.ref === ref;

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_1fr]">
      <header className="flex items-center gap-1.5 border-b border-line bg-raised px-3.5 py-2">
        <Button icon="back" variant="ghost" onClick={onBack} title="All repositories" />
        <div className="mr-3.5 flex min-w-0 flex-col">
          <strong className="truncate text-sm">{project.name}</strong>
          <span className="flex items-center gap-1 truncate text-muted">
            <Icon name="branch" size={11} />
            {status?.detached ? 'detached HEAD' : (status?.branch ?? '…')}
            {status?.upstream && ` → ${status.upstream}`}
          </span>
        </div>
        <ToolbarButton icon="refresh" label="Fetch" disabled={busy} onClick={() => network('Fetch', () => api.fetch(project.id))} />
        <ToolbarButton
          icon="download"
          label="Pull"
          count={status?.behind}
          disabled={busy || !status?.upstream}
          onClick={() => network('Pull', () => api.pull(project.id))}
        />
        <ToolbarButton
          icon="upload"
          label="Push"
          count={status?.ahead}
          disabled={busy || !status?.branch}
          onClick={() => network('Push', () => api.push(project.id))}
        />
        <ToolbarButton
          icon="branch"
          label="Branch"
          disabled={busy}
          onClick={() => {
            setCheckoutNew(snapshot.settings.git.createBranchCheckout);
            setNewBranch('');
          }}
        />
        <ToolbarButton
          icon="stash"
          label="Stash"
          disabled={busy || !status?.changes.length}
          onClick={() => act(() => api.stashSave(project.id, ''), 'Changes stashed')}
        />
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

      <div className="grid min-h-0 grid-cols-[236px_1fr]">
        <nav className="overflow-auto border-r border-line bg-raised px-2 pt-2.5 pb-5">
          <SidebarGroup>Workspace</SidebarGroup>
          <SidebarItem
            icon="changes"
            label="Working copy"
            active={view.kind === 'changes'}
            onClick={() => setView({ kind: 'changes' })}
            trailing={status?.changes.length ? <Badge>{status.changes.length}</Badge> : undefined}
          />
          <SidebarItem
            icon="history"
            label="History"
            active={view.kind === 'history' && !view.ref}
            onClick={() => setView({ kind: 'history' })}
          />
          <SidebarItem
            icon="settings"
            label="Project configuration"
            active={view.kind === 'settings'}
            onClick={() => setView({ kind: 'settings' })}
          />

          <SidebarGroup>Branches</SidebarGroup>
          {local.map((b) => (
            <SidebarItem
              key={b.name}
              icon="branch"
              label={b.name}
              active={isRef(b.name)}
              onClick={() => setView({ kind: 'history', ref: b.name })}
              onDoubleClick={() => act(() => api.checkout(project.id, b.name), `Switched to ${b.name}`)}
              trailing={
                b.current ? (
                  <span className="size-1.5 rounded-full bg-accent-2" title="Current branch" />
                ) : b.ahead || b.behind ? (
                  <span className="font-mono text-xs text-faint">
                    {b.ahead ? `↑${b.ahead}` : ''}
                    {b.behind ? `↓${b.behind}` : ''}
                  </span>
                ) : undefined
              }
            />
          ))}

          {remote.length > 0 && <SidebarGroup>Remotes</SidebarGroup>}
          {remote.map((b) => (
            <SidebarItem
              key={b.name}
              icon="cloud"
              label={b.name}
              active={isRef(b.name)}
              onClick={() => setView({ kind: 'history', ref: b.name })}
              onDoubleClick={() => act(() => api.checkout(project.id, b.name), `Checked out ${b.name}`)}
            />
          ))}

          {(overview?.tags.length ?? 0) > 0 && <SidebarGroup>Tags</SidebarGroup>}
          {overview?.tags.slice(0, 40).map((t) => (
            <SidebarItem key={t} icon="tag" label={t} active={isRef(t)} onClick={() => setView({ kind: 'history', ref: t })} />
          ))}

          {(overview?.stashes.length ?? 0) > 0 && <SidebarGroup>Stashes</SidebarGroup>}
          {overview?.stashes.map((s) => (
            <SidebarItem
              key={s.ref}
              icon="archive"
              label={s.message}
              onDoubleClick={() => act(() => api.stashApply(project.id, s.index), 'Stash applied')}
            />
          ))}
        </nav>

        <main className="flex min-h-0 min-w-0 flex-col overflow-hidden">
          {!overview ? (
            <Empty icon="repo" title="Reading repository…" />
          ) : view.kind === 'changes' ? (
            <WorkingCopy project={project} status={overview.status} identity={identity} repoIdentity={repoIdentity} onChanged={reload} />
          ) : view.kind === 'history' ? (
            <History project={project} refName={view.ref} version={version} />
          ) : (
            <ProjectSettings project={project} remotes={overview.remotes} onChanged={reload} />
          )}
        </main>
      </div>

      {newBranch !== null && (
        <Modal
          title="Create branch"
          onClose={() => setNewBranch(null)}
          footer={
            <>
              <Button onClick={() => setNewBranch(null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={!newBranch.trim()}
                onClick={async () => {
                  const name = newBranch.trim();
                  setNewBranch(null);
                  await act(() => api.createBranch(project.id, name, checkoutNew), checkoutNew ? `Switched to ${name}` : `Created ${name}`);
                }}
              >
                Create branch
              </Button>
            </>
          }
        >
          <Field label="Branch name" hint={current ? `Starts from ${current.name}` : undefined}>
            <input
              autoFocus
              className={`${inputClass} font-mono`}
              value={newBranch}
              onChange={(e) => setNewBranch(e.target.value.replace(/\s+/g, '-'))}
              placeholder="feature/my-change"
            />
          </Field>
          <Checkbox checked={checkoutNew} onChange={setCheckoutNew}>
            Check out the new branch
          </Checkbox>
        </Modal>
      )}
    </div>
  );
}
