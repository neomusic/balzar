import { Fragment, useState, type ReactNode } from 'react';
import { applyStash } from '../actions/stash';
import { useActionContext, useContextMenu } from '../actions/useContextMenu';
import { requestsSource } from '../actions/web';
import { Badge, inputClass } from '../components';
import { cx } from '../cx';
import type { DragPayload, DropTargetSpec } from '../dnd/types';
import { useDraggable } from '../dnd/useDraggable';
import { useDropTarget } from '../dnd/useDropTarget';
import { Icon, type IconName } from '../icons';
import { refTree, type RefNode } from './refTree';
import { useRepo } from './RepoProvider';

const SidebarGroup = ({ children }: { children: ReactNode }) => (
  <div className="mx-2 mt-3.5 mb-1.5 text-[11px] font-semibold tracking-[0.08em] text-faint uppercase">{children}</div>
);

const INERT_DRAG: DragPayload = { kind: 'files', paths: [], staged: false };
const INERT_DROP: DropTargetSpec = { kind: 'working-copy' };

const SidebarItem = ({
  icon,
  label,
  title = label,
  depth = 0,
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
  title?: string;
  depth?: number;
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
      title={title}
      style={depth ? { paddingLeft: 8 + depth * 14 } : undefined}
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

const TAGS_SHOWN = 40;
const FILTER_FROM = 15;

const RefTree = <T extends { name: string }>({
  nodes,
  depth = 0,
  isOpen,
  onToggle,
  render,
}: {
  nodes: RefNode<T>[];
  depth?: number;
  isOpen: (path: string) => boolean;
  onToggle: (path: string) => void;
  render: (item: T, label: string, depth: number) => ReactNode;
}): ReactNode =>
  nodes.map((node) => {
    if (node.kind === 'ref') return render(node.item, node.label, depth);
    const open = isOpen(node.path);
    return (
      <Fragment key={node.path}>
        <button
          type="button"
          aria-expanded={open}
          style={{ paddingLeft: 8 + depth * 14 }}
          className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-md pr-2 text-left text-muted hover:bg-panel hover:text-fg"
          onClick={() => onToggle(node.path)}
        >
          <span className={cx('grid w-[15px] place-items-center text-faint', open && 'rotate-90')}>
            <Icon name="chevron" size={12} />
          </span>
          <span className="min-w-0 flex-1 truncate">{node.label}</span>
        </button>
        {open && <RefTree nodes={node.children} depth={depth + 1} isOpen={isOpen} onToggle={onToggle} render={render} />}
      </Fragment>
    );
  });

export const Sidebar = () => {
  const { project, overview, view, setView, requestSwitch, openFolder } = useRepo();
  const openMenu = useContextMenu();
  const ctx = useActionContext();
  const requests = ctx && requestsSource(ctx.facts);
  const [typed, setFilter] = useState('');
  const [allTags, setAllTags] = useState(false);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());

  const searchable = overview !== null && overview.branches.length + overview.tags.length > FILTER_FROM;
  const filter = searchable ? typed : '';
  const matches = (name: string) => name.toLowerCase().includes(filter.trim().toLowerCase());
  const branches = overview?.branches.filter((b) => matches(b.name)) ?? [];
  const local = branches.filter((b) => !b.remote);
  const remote = branches.filter((b) => b.remote);
  const tags = overview?.tags.filter(matches) ?? [];
  const isOpen = (path: string) => filter !== '' || !closed.has(path);
  const toggle = (path: string) =>
    setClosed((paths) => (paths.has(path) ? new Set([...paths].filter((p) => p !== path)) : new Set([...paths, path])));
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
      {requests && (
        <SidebarItem
          icon="globe"
          label={requests.request === 'merge request' ? 'Merge requests' : 'Pull requests'}
          active={view.kind === 'pull-requests'}
          onClick={() => setView({ kind: 'pull-requests' })}
        />
      )}
      <SidebarItem
        icon="settings"
        label="Project configuration"
        active={view.kind === 'settings'}
        onClick={() => setView({ kind: 'settings' })}
      />

      {searchable && (
        <input
          className={`${inputClass} mt-3.5`}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setFilter('')}
          placeholder="Filter branches and tags"
          aria-label="Filter branches and tags"
        />
      )}

      {local.length > 0 && <SidebarGroup>Branches</SidebarGroup>}
      <RefTree
        nodes={refTree(local)}
        isOpen={isOpen}
        onToggle={toggle}
        render={(b, label, depth) => (
          <SidebarItem
            key={b.name}
            icon="branch"
            label={label}
            title={b.name}
            depth={depth}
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
        )}
      />

      {remote.length > 0 && <SidebarGroup>Remotes</SidebarGroup>}
      <RefTree
        nodes={refTree(remote)}
        isOpen={isOpen}
        onToggle={toggle}
        render={(b, label, depth) => (
          <SidebarItem
            key={b.name}
            icon="cloud"
            label={label}
            title={b.name}
            depth={depth}
            active={isRef(b.name)}
            onClick={() => setView({ kind: 'history', ref: b.name })}
            onDoubleClick={() => requestSwitch({ kind: 'branch', name: b.name })}
            onContextMenu={openMenu({ kind: 'branch', branch: b })}
            dragPayload={{ kind: 'branch', name: b.name, remote: true }}
          />
        )}
      />

      {tags.length > 0 && <SidebarGroup>Tags</SidebarGroup>}
      {(allTags ? tags : tags.slice(0, TAGS_SHOWN)).map((t) => (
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
      {!allTags && tags.length > TAGS_SHOWN && (
        <button
          type="button"
          className="h-7 w-full cursor-pointer rounded-md px-2 text-left text-faint hover:bg-panel hover:text-fg"
          onClick={() => setAllTags(true)}
        >
          {`Show all ${tags.length} tags`}
        </button>
      )}

      {(overview?.worktrees.length ?? 0) > 1 && <SidebarGroup>Worktrees</SidebarGroup>}
      {(overview?.worktrees.length ?? 0) > 1 &&
        overview?.worktrees.map((w) => (
          <SidebarItem
            key={w.path}
            icon={w.locked ? 'lock' : 'folder'}
            label={w.branch ?? w.head.slice(0, 7)}
            title={w.missing ? `${w.path}\nThis folder is gone` : w.path}
            onDoubleClick={() => !w.missing && w.path !== project.path && void openFolder(w.path)}
            onContextMenu={openMenu({ kind: 'worktree', worktree: w })}
            trailing={
              w.path === project.path ? (
                <span className="size-1.5 rounded-full bg-accent-2" title="The one that is open" />
              ) : (
                <span className="max-w-[90px] truncate text-xs text-faint">{w.missing ? 'missing' : w.path.split(/[\\/]/).at(-1)}</span>
              )
            }
          />
        ))}

      {(overview?.submodules.length ?? 0) > 0 && <SidebarGroup>Submodules</SidebarGroup>}
      {overview?.submodules.map((s) => (
        <SidebarItem
          key={s.path}
          icon="layers"
          label={s.path.split('/').at(-1)!}
          title={`${s.path}\n${s.url}`}
          onDoubleClick={() => s.state !== 'missing' && void openFolder(`${project.path}/${s.path}`)}
          onContextMenu={openMenu({ kind: 'submodule', submodule: s })}
          trailing={
            (s.state !== 'current' || s.dirty) && (
              <span className="text-xs text-faint">
                {{ missing: 'not downloaded', moved: 'moved', conflict: 'conflict', current: 'changed' }[s.state]}
              </span>
            )
          }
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
