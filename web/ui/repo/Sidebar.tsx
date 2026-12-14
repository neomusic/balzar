import type { ReactNode } from 'react';
import { useContextMenu } from '../actions/useContextMenu';
import { Badge } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { Icon, type IconName } from '../icons';
import { useRepo } from './RepoProvider';

const SidebarGroup = ({ children }: { children: ReactNode }) => (
  <div className="mx-2 mt-3.5 mb-1.5 text-[11px] font-semibold tracking-[0.08em] text-faint uppercase">{children}</div>
);

const SidebarItem = ({
  icon,
  label,
  active,
  trailing,
  onClick,
  onDoubleClick,
  onContextMenu,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  trailing?: ReactNode;
  onClick?: () => void;
  onDoubleClick?: () => void;
  onContextMenu?: (event: React.MouseEvent | React.KeyboardEvent) => void;
}) => (
  <button
    type="button"
    title={label}
    tabIndex={onContextMenu ? 0 : undefined}
    onClick={onClick}
    onDoubleClick={onDoubleClick}
    onContextMenu={onContextMenu}
    onKeyDown={onContextMenu}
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

export const Sidebar = () => {
  const { api } = useApp();
  const { project, overview, view, setView, act } = useRepo();
  const openMenu = useContextMenu();
  const local = overview?.branches.filter((b) => !b.remote) ?? [];
  const remote = overview?.branches.filter((b) => b.remote) ?? [];
  const isRef = (ref: string) => view.kind === 'history' && view.ref === ref;

  return (
    <nav className="overflow-auto border-r border-line bg-raised px-2 pt-2.5 pb-5">
      <SidebarGroup>Workspace</SidebarGroup>
      <SidebarItem
        icon="changes"
        label="Working copy"
        active={view.kind === 'changes'}
        onClick={() => setView({ kind: 'changes' })}
        trailing={overview?.status.changes.length ? <Badge>{overview.status.changes.length}</Badge> : undefined}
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
          onContextMenu={openMenu({ kind: 'branch', branch: b })}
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
          onContextMenu={openMenu({ kind: 'branch', branch: b })}
        />
      ))}

      {(overview?.tags.length ?? 0) > 0 && <SidebarGroup>Tags</SidebarGroup>}
      {overview?.tags.slice(0, 40).map((t) => (
        <SidebarItem
          key={t}
          icon="tag"
          label={t}
          active={isRef(t)}
          onClick={() => setView({ kind: 'history', ref: t })}
          onContextMenu={openMenu({ kind: 'tag', name: t })}
        />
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
  );
};
