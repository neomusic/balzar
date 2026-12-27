import { useEffect, useState } from 'react';
import type { FileCommit, FileHistoryPage } from '../../shared/model';
import { useContextMenu } from '../actions/useContextMenu';
import { Badge, Button, Empty, relativeTime } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { CommitDiff } from './Diff';
import { usePreview } from './dialogs/usePreview';
import { Pane, PaneHeader, PaneScroll, Split } from './layout';
import { useRepo } from './RepoProvider';

const PAGE_SIZE = 200;

/** The commits that changed a file, followed back through its renames. `from` is the commit to start at instead of HEAD. */
export const FileHistory = ({ path, from }: { path: string; from?: string }) => {
  const { api, attempt, busy } = useApp();
  const { project, version, setView } = useRepo();
  const openMenu = useContextMenu();
  const { preview: firstPage, error } = usePreview(
    () => api.fileHistory(project.id, path, { ref: from, skip: 0, limit: PAGE_SIZE }),
    `${path}\n${from}\n${version}`,
  );
  const [page, setPage] = useState<FileHistoryPage | null>(null);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);

  // Kept while a new version loads, so that the list does not flash.
  useEffect(() => {
    if (firstPage) setPage(firstPage);
  }, [firstPage]);

  const selected = page?.commits.find((c) => c.hash === selectedHash) ?? page?.commits[0];
  const { preview: diff } = usePreview(
    selected
      ? () => api.commitFileDiff(project.id, selected.hash, [...(selected.previousPath ? [selected.previousPath] : []), selected.path])
      : null,
    `${selected?.hash}`,
  );

  if (error) return <Empty icon="history" title={error} />;
  if (!page) return <Empty icon="history" title="Loading history…" />;
  if (!page.commits.length) return <Empty icon="history" title={`No commit has touched ${path} yet`} />;

  const loadMore = async () => {
    const next = await attempt(() => api.fileHistory(project.id, path, { ref: from, skip: page.commits.length, limit: PAGE_SIZE }));
    if (next) setPage({ commits: [...page.commits, ...next.commits], hasMore: next.hasMore });
  };

  const targetOf = (commit: FileCommit) => ({
    kind: 'commit-file' as const,
    hash: commit.hash,
    path: commit.path,
    deleted: commit.deleted,
    currentPath: path,
  });

  return (
    <Split>
      <Pane>
        <PaneHeader>
          <span className="truncate font-mono" title={path}>
            {path}
          </span>
          <Badge>{`${page.commits.length}${page.hasMore ? '+' : ''}`}</Badge>
          <span className="flex-1" />
          {from && (
            <Button small title="This list starts at an older commit" onClick={() => setView({ kind: 'file-history', path })}>
              Show newer
            </Button>
          )}
        </PaneHeader>
        <PaneScroll>
          {page.commits.map((commit) => {
            const menu = openMenu(targetOf(commit));
            return (
              <div
                key={commit.hash}
                tabIndex={0}
                className={cx(
                  'flex h-14 cursor-pointer items-center gap-2.5 border-b border-line/60 px-3.5 [contain-intrinsic-height:56px] [content-visibility:auto]',
                  commit === selected ? 'bg-accent-soft' : 'hover:bg-panel',
                )}
                onClick={() => setSelectedHash(commit.hash)}
                onContextMenu={menu}
                onKeyDown={(e) => (e.key === 'Enter' ? setSelectedHash(commit.hash) : menu(e))}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate">{commit.subject}</div>
                  <div className="truncate text-faint">
                    {commit.authorName} · {relativeTime(commit.date)}
                    {commit.path !== path && ` · as ${commit.path}`}
                  </div>
                </div>
                <span className="shrink-0 font-mono text-xs text-faint">{commit.shortHash}</span>
              </div>
            );
          })}
          {page.hasMore && (
            <div className="p-3 text-center">
              <Button small disabled={busy} onClick={loadMore}>
                Load more
              </Button>
            </div>
          )}
        </PaneScroll>
      </Pane>
      <Pane>
        <PaneHeader>
          <span className="truncate">{selected!.subject}</span>
        </PaneHeader>
        <PaneScroll>
          {diff !== null && (
            <CommitDiff text={diff} empty="A merge that kept one side as it was" fileMenu={() => openMenu(targetOf(selected!))} />
          )}
        </PaneScroll>
      </Pane>
    </Split>
  );
};
