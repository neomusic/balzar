import { useEffect, useMemo, useRef, useState } from 'react';
import type { Commit, CommitSearchCriteria, CommitSearchResult, Project } from '../../shared/model';
import { useHotkeys } from '../actions/hotkeys';
import { useContextMenu } from '../actions/useContextMenu';
import { Avatar, Badge, Button, Empty, Select, inputClass, relativeTime } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { useDraggable } from '../dnd/useDraggable';
import { useDropTarget } from '../dnd/useDropTarget';
import { CommitDiff } from './Diff';
import { CommitInspector } from './CommitInspector';
import { CommitGraph, hiddenLaneCount } from './graph/CommitGraph';
import { layoutGraph } from './graph/layout';
import { Pane, PaneHeader, PaneScroll, Split } from './layout';
import { useRepo } from './RepoProvider';

function RefBadge({ name }: { name: string }) {
  const label = name.replace(/^HEAD -> /, '').replace(/^tag: /, '');
  return <Badge tone={name.startsWith('tag: ') ? 'warning' : name.startsWith('HEAD') ? 'head' : 'accent'}>{label}</Badge>;
}

const isHead = (commit: Commit) => commit.refs.some((r) => r.startsWith('HEAD'));

const CommitRow = ({
  commit,
  selected,
  height,
  onSelect,
  onContextMenu,
}: {
  commit: Commit;
  selected: boolean;
  height: number;
  onSelect: () => void;
  onContextMenu: (event: React.MouseEvent | React.KeyboardEvent) => void;
}) => {
  const draggable = useDraggable({ kind: 'commits', commits: [commit] });
  const drop = useDropTarget({ kind: 'head-row' });
  const isHeadRow = isHead(commit);

  return (
    <div
      tabIndex={0}
      onClick={onSelect}
      onContextMenu={onContextMenu}
      onKeyDown={onContextMenu}
      onPointerDown={draggable.onPointerDown}
      data-drop-id={isHeadRow ? drop['data-drop-id'] : undefined}
      style={{ height }}
      className={cx(
        'flex cursor-pointer items-center gap-2.5 border-b border-line/60 px-3.5',
        !selected && 'hover:bg-panel',
        isHeadRow && drop.active && 'ring-2 ring-accent',
        isHeadRow && drop.compatible && 'ring-1 ring-accent/40',
      )}
    >
      <Avatar name={commit.authorName} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {commit.refs.map((r) => (
            <RefBadge key={r} name={r} />
          ))}
          <span className="truncate">{commit.subject}</span>
        </div>
        <div className="truncate text-faint">
          {commit.authorName} · {relativeTime(commit.date)}
        </div>
      </div>
      <span className="shrink-0 font-mono text-xs text-faint">{commit.shortHash}</span>
    </div>
  );
};

// Colors assigned to graph lanes in discovery order, not tied to any particular
// branch name — a lane can outlive the branch ref that created it (rebases,
// deletions), so the graph stays an honest "separate line of history" device
// rather than a label it can't always back up.
const GRAPH_PALETTE = [
  'var(--color-accent-2)',
  'var(--color-warning)',
  'var(--color-success)',
  'var(--color-accent)',
  '#a78bfa',
  '#14b8a6',
];
const ROW_H = 56;

export function History({ project, refName, version }: { project: Project; refName?: string; version: number }) {
  const { api, notify, snapshot } = useApp();
  const { overview } = useRepo();
  const openMenu = useContextMenu();
  const [commits, setCommits] = useState<Commit[] | null>(null);
  const [selected, setSelected] = useState<Commit | null>(null);
  const [diff, setDiff] = useState('');
  const [criteria, setCriteria] = useState<CommitSearchCriteria>({});
  const [search, setSearch] = useState<CommitSearchResult | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const setCriterion = <K extends keyof CommitSearchCriteria>(key: K, value: CommitSearchCriteria[K]) =>
    setCriteria((c) => ({ ...c, [key]: value || undefined }));
  const isSearching = Object.values(criteria).some(Boolean);
  const dateRangeInvalid = Boolean(criteria.dateFrom && criteria.dateTo && criteria.dateFrom > criteria.dateTo);
  const isSearchingRef = useRef(isSearching);
  useEffect(() => {
    isSearchingRef.current = isSearching;
  }, [isSearching]);

  useEffect(() => {
    let live = true;
    setCommits(null);
    api.history(project.id, refName).then(
      (list) => {
        if (!live) return;
        setCommits(list);
        if (!isSearchingRef.current) setSelected(list[0] ?? null);
      },
      (e: unknown) => notify('error', String(e)),
    );
    return () => {
      live = false;
    };
  }, [api, notify, project.id, refName, version]);

  useEffect(() => {
    if (!selected) return setDiff('');
    let live = true;
    api.commitDiff(project.id, selected.hash).then(
      (text) => live && setDiff(text),
      () => live && setDiff(''),
    );
    return () => {
      live = false;
    };
  }, [api, project.id, selected]);

  useEffect(() => {
    if (!isSearching || dateRangeInvalid) {
      setSearch(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      api.searchHistory(project.id, criteria).then(
        (result) => live && setSearch(result),
        (e: unknown) => live && notify('error', String(e)),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, notify, project.id, criteria, isSearching, dateRangeInvalid]);

  const list = isSearching ? (search?.commits ?? []) : (commits ?? []);
  const layout = useMemo(
    () => layoutGraph(isSearching ? [] : list.map((c) => ({ id: c.hash, parentIds: c.parents })), GRAPH_PALETTE),
    [list, isSearching],
  );
  const maxVisibleLanes = snapshot.settings.graph.maxVisibleLanes;
  const hiddenLanes = isSearching ? 0 : hiddenLaneCount(layout.laneCount, maxVisibleLanes);
  const commitsByHash = useMemo(() => new Map(list.map((c) => [c.hash, c] as const)), [list]);
  const selectedIndex = selected ? list.findIndex((c) => c.hash === selected.hash) : -1;
  const selectedRow = !isSearching && selectedIndex >= 0 ? layout.rows[selectedIndex] : undefined;

  useHotkeys(
    {
      ArrowUp: () => setSelected(list[Math.max(selectedIndex - 1, 0)] ?? null),
      ArrowDown: () => setSelected(list[Math.min(selectedIndex + 1, list.length - 1)] ?? null),
    },
    list.length > 0,
  );

  if (commits === null && !isSearching) return <Empty icon="history" title="Loading history…" />;
  if (!isSearching && commits !== null && commits.length === 0) return <Empty icon="history" title="No commits yet" />;

  return (
    <Split>
      <Pane>
        <PaneHeader>
          <span className="shrink-0">{refName ?? 'All branches'}</span>
          <Badge>{commits?.length ?? 0}</Badge>
          {!isSearching && hiddenLanes > 0 && (
            <Badge
              tone="neutral"
              title={`${hiddenLanes} branch lines beyond the configured limit share one line in the graph. Adjust it in Settings.`}
            >
              +{hiddenLanes} more lines
            </Badge>
          )}
          <input
            className={`${inputClass} ml-auto max-w-[200px]`}
            placeholder="Search commit messages…"
            value={criteria.message ?? ''}
            onChange={(e) => setCriterion('message', e.target.value || undefined)}
          />
          <Button small variant={showAdvanced ? 'primary' : 'default'} onClick={() => setShowAdvanced((v) => !v)}>
            Filters
          </Button>
        </PaneHeader>
        {showAdvanced && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
            <input
              className={`${inputClass} max-w-[160px]`}
              placeholder="Author"
              value={criteria.author ?? ''}
              onChange={(e) => setCriterion('author', e.target.value || undefined)}
            />
            <input
              className={`${inputClass} max-w-[120px] font-mono`}
              placeholder="Hash"
              value={criteria.hash ?? ''}
              onChange={(e) => setCriterion('hash', e.target.value || undefined)}
            />
            <input
              type="date"
              className={`${inputClass} max-w-[150px]`}
              value={criteria.dateFrom ?? ''}
              onChange={(e) => setCriterion('dateFrom', e.target.value || undefined)}
            />
            <input
              type="date"
              className={`${inputClass} max-w-[150px]`}
              value={criteria.dateTo ?? ''}
              onChange={(e) => setCriterion('dateTo', e.target.value || undefined)}
            />
            <Select className="max-w-[180px]" value={criteria.ref ?? ''} onChange={(e) => setCriterion('ref', e.target.value || undefined)}>
              <option value="">All branches</option>
              {(overview?.branches ?? []).map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name}
                </option>
              ))}
            </Select>
            {dateRangeInvalid && <span className="text-xs text-danger">From date must be before the to date.</span>}
          </div>
        )}
        {isSearching ? (
          <PaneScroll>
            <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-2 text-xs text-muted">
              <span>
                {dateRangeInvalid
                  ? 'From date must be before the to date.'
                  : search === null
                    ? 'Searching…'
                    : search.truncated
                      ? `Showing the first ${search.commits.length} matches — narrow your search to see the rest.`
                      : `Search results — ${search.commits.length} commit${search.commits.length === 1 ? '' : 's'}`}
              </span>
              <Button small variant="ghost" onClick={() => setCriteria({})}>
                Clear search
              </Button>
            </div>
            {(search?.commits ?? []).map((c) => (
              <CommitRow
                key={c.hash}
                commit={c}
                selected={selected?.hash === c.hash}
                height={ROW_H}
                onSelect={() => setSelected(c)}
                onContextMenu={openMenu({ kind: 'commits', commits: [c] })}
              />
            ))}
          </PaneScroll>
        ) : (
          <PaneScroll>
            <div className="relative">
              {selectedIndex >= 0 && (
                <div
                  className="pointer-events-none absolute inset-x-0 bg-accent-soft"
                  style={{ top: selectedIndex * ROW_H, height: ROW_H }}
                />
              )}
              <div className="flex">
                <CommitGraph rows={layout.rows} rowHeight={ROW_H} laneCount={layout.laneCount} maxVisibleLanes={maxVisibleLanes} />
                <div className="min-w-0 flex-1">
                  {list.map((c) => (
                    <CommitRow
                      key={c.hash}
                      commit={c}
                      selected={selected?.hash === c.hash}
                      height={ROW_H}
                      onSelect={() => setSelected(c)}
                      onContextMenu={openMenu({ kind: 'commits', commits: [c] })}
                    />
                  ))}
                </div>
              </div>
            </div>
          </PaneScroll>
        )}
      </Pane>
      <Pane>
        {selected && (
          <CommitInspector
            projectId={project.id}
            commit={selected}
            graphRow={selectedRow}
            commitsByHash={commitsByHash}
            onJump={(hash) => {
              const target = commitsByHash.get(hash);
              if (target) setSelected(target);
            }}
          />
        )}
        <PaneScroll>
          <CommitDiff text={diff} empty="No changes in this commit" />
        </PaneScroll>
      </Pane>
    </Split>
  );
}
