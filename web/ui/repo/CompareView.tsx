import { useState } from 'react';
import { Button, Empty, Segmented } from '../components';
import { useApp } from '../context';
import { CommitDiff } from './Diff';
import { CommitList } from './dialogs/CommitList';
import { usePreview } from './dialogs/usePreview';
import { PaneScroll } from './layout';
import { RefInput } from './RefInput';
import { useRepo } from './RepoProvider';

const COMMITS_SHOWN = 500;

type Mode = 'diverged' | 'direct';

const MODES: readonly { value: Mode; label: string }[] = [
  { value: 'diverged', label: 'Since they diverged' },
  { value: 'direct', label: 'Direct difference' },
];

/** `to` is null for the working copy. */
export const CompareView = ({ from: initialFrom, to: initialTo, path }: { from: string; to: string | null; path?: string }) => {
  const { api } = useApp();
  const { project, version } = useRepo();
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [mode, setMode] = useState<Mode>('diverged');
  const [tab, setTab] = useState<'files' | 'commits'>('files');

  const base = from.trim();
  const tip = to?.trim() ?? null;
  const ready = base !== '' && tip !== '';
  const key = [base, tip ?? '\0', version].join('\n');
  const request = { from: base, to: tip, sinceDivergence: tip !== null && mode === 'diverged', path };
  const { preview: diff, error } = usePreview(ready ? () => api.compare(project.id, request) : null, `${key}\n${mode}\n${path ?? ''}`);
  const { preview: commits } = usePreview(ready && tip !== null && !path ? () => api.compareCommits(project.id, base, tip) : null, key);

  const showsCommits = tab === 'commits' && commits !== null;

  return (
    <>
      <div className="flex flex-col gap-3 border-b border-line px-4 py-3">
        {path && <div className="truncate font-mono text-xs">{path}</div>}
        <div className="flex items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <RefInput autoFocus={!initialFrom} value={from} onChange={setFrom} />
          </div>
          <span className="shrink-0 text-muted">compared with</span>
          <div className="min-w-0 flex-1">
            {to === null ? <span className="font-medium">Working copy</span> : <RefInput value={to} onChange={setTo} />}
          </div>
          {to !== null && (
            <Button
              small
              onClick={() => {
                setFrom(to);
                setTo(from);
              }}
            >
              Swap
            </Button>
          )}
        </div>
        {to !== null && (
          <div className="flex flex-wrap items-center gap-3">
            {commits && (
              <Segmented<'files' | 'commits'>
                value={tab}
                options={[
                  { value: 'files', label: 'Files' },
                  { value: 'commits', label: `Commits ${commits.incoming.length + commits.outgoing.length}` },
                ]}
                onChange={setTab}
              />
            )}
            {!showsCommits && <Segmented<Mode> value={mode} options={MODES} onChange={setMode} />}
            {!showsCommits && (
              <span className="text-[11.5px] text-faint">
                {mode === 'diverged'
                  ? `Only what ${tip || 'the second'} changed, as a merge would bring it in.`
                  : 'Everything that differs between the two.'}
              </span>
            )}
          </div>
        )}
      </div>
      {!ready ? (
        <Empty icon="branch" title="Choose what to compare" />
      ) : error ? (
        <Empty icon="branch" title={error} />
      ) : showsCommits ? (
        <PaneScroll className="px-4 py-3">
          {(
            [
              [`Only on ${tip}`, commits.incoming],
              [`Only on ${base}`, commits.outgoing],
            ] as const
          ).map(([title, list]) => (
            <section key={title} className="mb-5">
              <h3 className="mt-0 mb-2 text-[13px] font-semibold">{`${title} (${list.length})`}</h3>
              {list.length ? <CommitList commits={list} max={COMMITS_SHOWN} /> : <span className="text-faint">Nothing</span>}
            </section>
          ))}
        </PaneScroll>
      ) : (
        <PaneScroll>{diff !== null && <CommitDiff text={diff} empty="No differences" />}</PaneScroll>
      )}
    </>
  );
};
