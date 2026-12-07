import { useEffect, useState } from 'react';
import type { Commit, Project } from '../../shared/model';
import { Avatar, Badge, Empty, relativeTime } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { CommitDiff } from './Diff';
import { Pane, PaneHeader, PaneScroll, Split } from './layout';

function RefBadge({ name }: { name: string }) {
  const label = name.replace(/^HEAD -> /, '').replace(/^tag: /, '');
  return <Badge tone={name.startsWith('tag: ') ? 'warning' : name.startsWith('HEAD') ? 'head' : 'accent'}>{label}</Badge>;
}

export function History({ project, refName, version }: { project: Project; refName?: string; version: number }) {
  const { api, notify } = useApp();
  const [commits, setCommits] = useState<Commit[] | null>(null);
  const [selected, setSelected] = useState<Commit | null>(null);
  const [diff, setDiff] = useState('');

  useEffect(() => {
    let live = true;
    setCommits(null);
    api.history(project.id, refName).then(
      (list) => {
        if (!live) return;
        setCommits(list);
        setSelected(list[0] ?? null);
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

  if (commits === null) return <Empty icon="history" title="Loading history…" />;
  if (commits.length === 0) return <Empty icon="history" title="No commits yet" />;

  return (
    <Split>
      <Pane>
        <PaneHeader>
          {refName ?? 'All branches'} <Badge>{commits.length}</Badge>
        </PaneHeader>
        <PaneScroll>
          {commits.map((c) => (
            <div
              key={c.hash}
              onClick={() => setSelected(c)}
              className={cx(
                'grid cursor-pointer grid-cols-[20px_1fr_auto] gap-2.5 border-b border-line/60 px-3.5 py-[9px]',
                selected?.hash === c.hash ? 'bg-accent-soft' : 'hover:bg-panel',
              )}
            >
              <div className="relative flex justify-center before:absolute before:-inset-y-2.5 before:w-0.5 before:bg-[#3f3f3f]">
                <span
                  className={cx(
                    'relative mt-1 size-2.5 rounded-full ring-3 ring-canvas',
                    c.parents.length > 1 ? 'bg-accent-2' : 'bg-accent',
                  )}
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {c.refs.map((r) => (
                    <RefBadge key={r} name={r} />
                  ))}
                  <span className="truncate">{c.subject}</span>
                </div>
                <div className="truncate text-faint">
                  {c.authorName} · {relativeTime(c.date)}
                </div>
              </div>
              <span className="font-mono text-xs text-faint">{c.shortHash}</span>
            </div>
          ))}
        </PaneScroll>
      </Pane>
      <Pane>
        {selected && (
          <div className="border-b border-line px-4 py-3.5 select-text">
            <div className="flex items-start gap-2">
              <Avatar name={selected.authorName} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{selected.subject}</div>
                <div className="text-muted">
                  {selected.authorName} &lt;{selected.authorEmail}&gt; · {new Date(selected.date).toLocaleString()}
                </div>
              </div>
              <span className="font-mono text-xs text-muted">{selected.shortHash}</span>
            </div>
            {selected.body && <pre className="mt-2.5 mb-0 font-mono text-xs whitespace-pre-wrap text-muted">{selected.body}</pre>}
          </div>
        )}
        <PaneScroll>
          <CommitDiff text={diff} empty="No changes in this commit" />
        </PaneScroll>
      </Pane>
    </Split>
  );
}
