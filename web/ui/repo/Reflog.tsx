import { useEffect, useState } from 'react';
import type { ReflogEntry } from '../../shared/model';
import { useContextMenu } from '../actions/useContextMenu';
import { Badge, Empty, relativeTime } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { CommitDiff } from './Diff';
import { Pane, PaneHeader, PaneScroll, Split } from './layout';
import { useRepo } from './RepoProvider';

/** Every place a ref has pointed at, which is where lost commits can still be found. */
export const Reflog = ({ refName }: { refName: string }) => {
  const { api, notify } = useApp();
  const { project, version, setSelectedCommits } = useRepo();
  const openMenu = useContextMenu();
  const [entries, setEntries] = useState<ReflogEntry[] | null>(null);
  const [index, setIndex] = useState(0);
  const [diff, setDiff] = useState('');
  const commit = entries?.[index]?.commit;
  const hash = commit?.hash;

  useEffect(() => {
    let live = true;
    setIndex(0);
    api.reflog(project.id, refName).then(
      (list) => live && setEntries(list),
      (e: unknown) => {
        if (!live) return;
        setEntries([]);
        notify('error', e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [api, notify, project.id, refName, version]);

  useEffect(() => {
    setSelectedCommits(commit ? [commit] : []);
    return () => setSelectedCommits([]);
  }, [commit, setSelectedCommits]);

  useEffect(() => {
    if (!hash) return setDiff('');
    let live = true;
    api.commitDiff(project.id, hash).then(
      (text) => live && setDiff(text),
      () => live && setDiff(''),
    );
    return () => {
      live = false;
    };
  }, [api, project.id, hash]);

  if (!entries) return <Empty icon="history" title="Loading reflog…" />;
  if (!entries.length) return <Empty icon="history" title={`Nothing recorded for ${refName}`} />;

  return (
    <Split>
      <Pane>
        <PaneHeader>
          {`Reflog of ${refName}`} <Badge>{entries.length}</Badge>
        </PaneHeader>
        <PaneScroll>
          {entries.map((entry, i) => {
            const menu = openMenu({ kind: 'commits', commits: [entry.commit] });
            return (
              <div
                key={i}
                tabIndex={0}
                className={cx(
                  'cursor-pointer border-b border-line/60 px-3.5 py-2 select-none',
                  i === index ? 'bg-accent-soft' : 'hover:bg-panel',
                )}
                onClick={() => setIndex(i)}
                onContextMenu={(event) => {
                  setIndex(i);
                  menu(event);
                }}
                onKeyDown={menu}
              >
                <div className="truncate">{entry.action}</div>
                <div className="flex gap-2 text-xs text-faint">
                  <span className="shrink-0 font-mono">{entry.commit.shortHash}</span>
                  <span className="min-w-0 flex-1 truncate">{entry.commit.subject}</span>
                  <span className="shrink-0">{relativeTime(entry.at)}</span>
                </div>
              </div>
            );
          })}
        </PaneScroll>
      </Pane>
      <Pane>
        <PaneScroll>
          <CommitDiff text={diff} empty="No changes in this commit" />
        </PaneScroll>
      </Pane>
    </Split>
  );
};
