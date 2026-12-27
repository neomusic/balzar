import { useEffect, useMemo, useRef, useState } from 'react';
import type { Commit, CommitSearchCriteria, CommitSearchResult, Project } from '../../shared/model';
import { useHotkeys } from '../actions/hotkeys';
import { useContextMenu } from '../actions/useContextMenu';
import { Avatar, Badge, Button, Empty, relativeTime } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { useDraggable } from '../dnd/useDraggable';
import { useDropTarget } from '../dnd/useDropTarget';
import { CommitDiff } from './Diff';
import { CommitInspector } from './CommitInspector';
import { CommitsSummary } from './CommitsSummary';
import { CommitSearchPanel } from './CommitSearchPanel';
import { CommitGraph, graphGutterWidth, hiddenLaneCount, lanesThatFit, rowLaneCount } from './graph/CommitGraph';
import { layoutGraph } from './graph/layout';
import { Pane, PaneHeader, PaneScroll, Split } from './layout';
import { useRepo } from './RepoProvider';
import { NO_SELECTION, extendTo, reconcile, selectAll, selectedIn, selectOne, toggle } from './selection';
import { useHistory } from './useHistory';
import { useVisibleRows } from './useVisibleRows';

const refLabel = (name: string) => name.replace(/^HEAD -> /, '').replace(/^tag: /, '');

const RefBadge = ({ name }: { name: string }) => (
  <Badge tone={name.startsWith('tag: ') ? 'warning' : name.startsWith('HEAD') ? 'head' : 'accent'} title={refLabel(name)}>
    <span className="max-w-[min(220px,22cqw)] truncate">{refLabel(name)}</span>
  </Badge>
);

const isHead = (commit: Commit) => commit.refs.some((r) => r.startsWith('HEAD'));

const CommitRow = ({
  commit,
  dragged,
  selected,
  height,
  indent = 0,
  onSelect,
  onContextMenu,
}: {
  commit: Commit;
  /** What dragging this row carries along: the whole selection when the row is part of it. */
  dragged: Commit[];
  selected: boolean;
  height: number;
  indent?: number;
  onSelect: (event: React.MouseEvent) => void;
  onContextMenu: (event: React.MouseEvent | React.KeyboardEvent) => void;
}) => {
  const draggable = useDraggable({ kind: 'commits', commits: dragged });
  const drop = useDropTarget({ kind: 'head-row' });
  const isHeadRow = isHead(commit);
  const [firstRef, ...otherRefs] = commit.refs;

  return (
    <div
      tabIndex={0}
      onClick={onSelect}
      onContextMenu={onContextMenu}
      onKeyDown={onContextMenu}
      onPointerDown={draggable.onPointerDown}
      data-drop-id={isHeadRow ? drop['data-drop-id'] : undefined}
      style={{ height, marginLeft: indent }}
      className={cx(
        '@container flex cursor-pointer items-center gap-2.5 border-b border-line/60 px-3.5 select-none',
        !selected && 'hover:bg-panel',
        isHeadRow && drop.active && 'ring-2 ring-accent',
        isHeadRow && drop.compatible && 'ring-1 ring-accent/40',
      )}
    >
      <div className="@max-[200px]:hidden">
        <Avatar name={commit.authorName} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 overflow-hidden">
          {firstRef && <RefBadge name={firstRef} />}
          {otherRefs.length > 0 && <Badge title={otherRefs.map(refLabel).join('\n')}>+{otherRefs.length}</Badge>}
          <span className="truncate">{commit.subject}</span>
        </div>
        <div className="truncate text-faint">
          {commit.authorName} · {relativeTime(commit.date)}
        </div>
      </div>
      <span className="shrink-0 font-mono text-xs text-faint @max-[280px]:hidden">{commit.shortHash}</span>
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
const PREFETCH_ROWS = 50;
const NO_COMMITS: Commit[] = [];

export const History = ({
  project,
  refName,
  goTo,
  version,
}: {
  project: Project;
  refName?: string;
  /** A commit to select, which may be too far back to be loaded. */
  goTo?: Commit;
  version: number;
}) => {
  const { api, notify, snapshot } = useApp();
  const { overview, setSelectedCommits } = useRepo();
  const openMenu = useContextMenu();
  const { page, loadMore } = useHistory(project.id, refName, version);
  const [selection, setSelection] = useState(NO_SELECTION);
  const [diff, setDiff] = useState('');
  const [criteria, setCriteria] = useState<CommitSearchCriteria>({});
  const { listRef, range, width: listWidth, revealRow } = useVisibleRows(ROW_H);
  const [search, setSearch] = useState<CommitSearchResult | null>(null);

  const setCriterion = <K extends keyof CommitSearchCriteria>(key: K, value: CommitSearchCriteria[K]) =>
    setCriteria((c) => ({ ...c, [key]: value || undefined }));
  const isSearching = Object.values(criteria).some(Boolean);
  const dateRangeInvalid = Boolean(criteria.dateFrom && criteria.dateTo && criteria.dateFrom > criteria.dateTo);
  const isSearchingRef = useRef(isSearching);
  isSearchingRef.current = isSearching;

  useEffect(() => {
    if (page && !isSearchingRef.current) setSelection((current) => reconcile(current, page.commits));
  }, [page]);

  const wentTo = useRef<Commit | undefined>(undefined);
  useEffect(() => {
    if (!page || !goTo || wentTo.current === goTo) return;
    // The commit is looked for in the whole list, so an earlier search goes first.
    if (isSearching) return setCriteria({});
    wentTo.current = goTo;
    const index = page.commits.findIndex((c) => c.hash === goTo.hash);
    if (index >= 0) revealRow(index);
    else setCriteria({ hash: goTo.hash });
    setSelection(selectOne(goTo));
  }, [page, goTo, isSearching, revealRow]);

  const list = isSearching ? (search?.commits ?? NO_COMMITS) : (page?.commits ?? NO_COMMITS);
  const selectedCommits = useMemo(() => selectedIn(selection, list), [selection, list]);
  const selected = selectedCommits.length === 1 ? selectedCommits[0]! : null;
  const selectedHash = selected?.hash;

  useEffect(() => setSelectedCommits(selectedCommits), [setSelectedCommits, selectedCommits]);
  useEffect(() => () => setSelectedCommits(NO_COMMITS), [setSelectedCommits]);

  useEffect(() => {
    if (!selectedHash) return setDiff('');
    let live = true;
    api.commitDiff(project.id, selectedHash).then(
      (text) => live && setDiff(text),
      () => live && setDiff(''),
    );
    return () => {
      live = false;
    };
  }, [api, project.id, selectedHash]);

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

  const nearEnd = !isSearching && range.end >= list.length - PREFETCH_ROWS;
  useEffect(() => {
    if (nearEnd) loadMore();
  }, [nearEnd, loadMore]);

  const layout = useMemo(
    () => layoutGraph(isSearching ? [] : list.map((c) => ({ id: c.hash, parentIds: c.parents })), GRAPH_PALETTE),
    [list, isSearching],
  );
  const configuredLanes = snapshot.settings.graph.maxVisibleLanes;
  const maxVisibleLanes = listWidth === null ? configuredLanes : lanesThatFit(listWidth, configuredLanes);
  const hiddenLanes = isSearching ? 0 : hiddenLaneCount(layout.laneCount, maxVisibleLanes);
  const commitsByHash = useMemo(() => new Map(list.map((c) => [c.hash, c] as const)), [list]);
  const selectedRow = selected && !isSearching ? layout.rows[list.indexOf(selected)] : undefined;

  const select = (commit: Commit, event: React.MouseEvent) => {
    if (event.shiftKey) setSelection(extendTo(selection, commit, list));
    else if (event.metaKey || event.ctrlKey) setSelection(toggle(selection, commit));
    else setSelection(selectOne(commit));
  };

  const move = (step: 1 | -1, extend: boolean) => {
    const from = list.findIndex((c) => c.hash === selection.focus);
    const index = from < 0 ? 0 : Math.min(Math.max(from + step, 0), list.length - 1);
    const commit = list[index]!;
    setSelection(extend ? extendTo(selection, commit, list) : selectOne(commit));
    revealRow(index);
  };

  useHotkeys(
    {
      ArrowUp: () => move(-1, false),
      ArrowDown: () => move(1, false),
      'Shift+ArrowUp': () => move(-1, true),
      'Shift+ArrowDown': () => move(1, true),
      'Mod+a': () => setSelection(selectAll(selection, list)),
    },
    list.length > 0,
  );

  if (page === null && !isSearching) return <Empty icon="history" title="Loading history…" />;
  if (!isSearching && list.length === 0) return <Empty icon="history" title="No commits yet" />;

  const firstRow = Math.min(range.start, list.length);
  const rows = list.slice(firstRow, range.end);

  return (
    <Split className="relative overflow-hidden">
      <Pane>
        <PaneHeader>
          <span className="shrink-0">{refName ?? 'All branches'}</span>
          <Badge
            title={page?.hasMore ? 'More load as you scroll' : undefined}
          >{`${page?.commits.length ?? 0}${page?.hasMore ? '+' : ''}`}</Badge>
          {selectedCommits.length > 1 && <Badge tone="accent">{`${selectedCommits.length} selected`}</Badge>}
          {!isSearching && hiddenLanes > 0 && (
            <Badge
              tone="neutral"
              title={`${hiddenLanes} branch lines share one line in the graph. Widen the window or raise the limit in Settings to separate them.`}
            >
              +{hiddenLanes} more lines
            </Badge>
          )}
          <div className="ml-auto">
            <CommitSearchPanel
              criteria={criteria}
              onCriterionChange={setCriterion}
              onClear={() => setCriteria({})}
              branches={overview?.branches ?? []}
              dateRangeInvalid={dateRangeInvalid}
              isSearching={isSearching}
            />
          </div>
        </PaneHeader>
        <PaneScroll key={isSearching ? 'search' : 'history'}>
          {isSearching && (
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
          )}
          <div ref={listRef} className="relative" style={{ height: list.length * ROW_H }}>
            {rows.map((c, i) =>
              selection.commits.has(c.hash) ? (
                <div
                  key={c.hash}
                  className="pointer-events-none absolute inset-x-0 bg-accent-soft"
                  style={{ top: (firstRow + i) * ROW_H, height: ROW_H }}
                />
              ) : null,
            )}
            {!isSearching && (
              <CommitGraph
                rows={layout.rows.slice(firstRow, firstRow + rows.length)}
                firstRow={firstRow}
                rowHeight={ROW_H}
                laneCount={layout.laneCount}
                maxVisibleLanes={maxVisibleLanes}
              />
            )}
            <div className="absolute inset-x-0" style={{ top: firstRow * ROW_H }}>
              {rows.map((c, i) => {
                const isSelected = selection.commits.has(c.hash);
                const acted = isSelected ? selectedCommits : [c];
                const graphRow = isSearching ? undefined : layout.rows[firstRow + i];
                return (
                  <CommitRow
                    key={c.hash}
                    commit={c}
                    dragged={acted}
                    selected={isSelected}
                    height={ROW_H}
                    indent={graphRow && graphGutterWidth(rowLaneCount(graphRow, layout.laneCount, maxVisibleLanes))}
                    onSelect={(event) => select(c, event)}
                    onContextMenu={(event) => {
                      if (!isSelected && event.type === 'contextmenu') setSelection(selectOne(c));
                      openMenu({ kind: 'commits', commits: acted })(event);
                    }}
                  />
                );
              })}
            </div>
          </div>
        </PaneScroll>
      </Pane>
      <Pane>
        {selectedCommits.length > 1 ? (
          <CommitsSummary commits={selectedCommits} onPick={(c) => setSelection(selectOne(c))} />
        ) : (
          <>
            {selected && (
              <CommitInspector
                projectId={project.id}
                commit={selected}
                graphRow={selectedRow}
                commitsByHash={commitsByHash}
                onJump={(hash) => {
                  const index = list.findIndex((c) => c.hash === hash);
                  if (index < 0) return;
                  setSelection(selectOne(list[index]!));
                  revealRow(index);
                }}
              />
            )}
            <PaneScroll>
              <CommitDiff
                text={diff}
                empty="No changes in this commit"
                fileMenu={
                  selected
                    ? (file) => openMenu({ kind: 'commit-file', hash: selected.hash, path: file.path, deleted: file.status === 'deleted' })
                    : undefined
                }
              />
            </PaneScroll>
          </>
        )}
      </Pane>
    </Split>
  );
};
