import type { ReactNode } from 'react';
import { applyStash } from '../actions/stash';
import { useActionContext, useContextMenu } from '../actions/useContextMenu';
import { Badge } from '../components';
import { cx } from '../cx';
import type { DragPayload, DropTargetSpec } from '../dnd/types';
import { useDraggable } from '../dnd/useDraggable';
import { useDropTarget } from '../dnd/useDropTarget';
import { Icon, type IconName } from '../icons';
import { useRepo } from './RepoProvider';

const SidebarGroup = ({ children }: { children: ReactNode }) => (
  <div className="mx-2 mt-3.5 mb-1.5 text-[11px] font-semibold tracking-[0.08em] text-faint uppercase">{children}</div>
);

const INERT_DRAG: DragPayload = { kind: 'files', paths: [], staged: false };
const INERT_DROP: DropTargetSpec = { kind: 'working-copy' };

const SidebarItem = ({
  icon,
  label,
  active,
  trailing,
  onClick,
  onDoubleClick,
  onContextMenu,
  dragPayload,
  dropSpec,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  trailing?: ReactNode;
  onClick?: () => void;
  onDoubleClick?: () => void;
  onContextMenu?: (event: React.MouseEvent | React.KeyboardEvent) => void;
  dragPayload?: DragPayload;
  dropSpec?: DropTargetSpec;
}) => {
  const draggable = useDraggable(dragPayload ?? INERT_DRAG);
  const drop = useDropTarget(dropSpec ?? INERT_DROP);

  return (
    <button
      type="button"
      title={label}
      tabIndex={onContextMenu ? 0 : undefined}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      onKeyDown={onContextMenu}
      onPointerDown={dragPayload ? draggable.onPointerDown : undefined}
      data-drop-id={dropSpec ? drop['data-drop-id'] : undefined}
      className={cx(
        'flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left',
        active ? 'bg-accent-soft text-fg' : 'text-muted hover:bg-panel hover:text-fg',
        dropSpec && drop.active && 'ring-2 ring-accent',
        dropSpec && drop.compatible && 'ring-1 ring-accent/40',
      )}
    >
      <Icon name={icon} size={15} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
    </button>
  );
};

export const Sidebar = () => {
  const { overview, view, setView, requestSwitch } = useRepo();
  const openMenu = useContextMenu();
  const ctx = useActionContext();
  const local = overview?.branches.filter((b) => !b.remote) ?? [];
  const remote = overview?.branches.filter((b) => b.remote) ?? [];
  const isRef = (ref: string) => view.kind === 'history' && view.ref === ref;

  return (
    <nav className="overflow-auto border-r border-line bg-raised px-2 pt-2.5 pb-5" data-autoscroll>
      <SidebarGroup>Workspace</SidebarGroup>
      <SidebarItem
        icon="changes"
        label="Working copy"
        active={view.kind === 'changes'}
        onClick={() => setView({ kind: 'changes' })}
        dropSpec={{ kind: 'working-copy' }}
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
          onDoubleClick={() => requestSwitch({ kind: 'branch', name: b.name })}
          onContextMenu={openMenu({ kind: 'branch', branch: b })}
          dragPayload={{ kind: 'branch', name: b.name, remote: false }}
          dropSpec={{ kind: 'local-branch', name: b.name, current: b.current }}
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
          onDoubleClick={() => requestSwitch({ kind: 'branch', name: b.name })}
          onContextMenu={openMenu({ kind: 'branch', branch: b })}
          dragPayload={{ kind: 'branch', name: b.name, remote: true }}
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
          dragPayload={{ kind: 'tag', name: t }}
        />
      ))}

      {(overview?.stashes.length ?? 0) > 0 && <SidebarGroup>Stashes</SidebarGroup>}
      {overview?.stashes.map((s) => (
        <SidebarItem
          key={s.sha}
          icon="archive"
          label={s.message}
          active={view.kind === 'stash' && view.sha === s.sha}
          onClick={() => setView({ kind: 'stash', sha: s.sha })}
          onDoubleClick={() => ctx && void applyStash(ctx, s)}
          onContextMenu={openMenu({ kind: 'stash', stash: s })}
          dragPayload={{ kind: 'stash', stash: s }}
        />
      ))}
    </nav>
  );
};
