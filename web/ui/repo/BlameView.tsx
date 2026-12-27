import { useMemo, useState } from 'react';
import type { Blame, BlameCommit } from '../../shared/model';
import { Button, Checkbox, Empty, relativeTime } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { CommitDiff, SyntaxLine } from './Diff';
import { langForPath } from './diff/highlight';
import { usePreview } from './dialogs/usePreview';
import { PaneScroll } from './layout';
import { useRepo } from './RepoProvider';
import { useVisibleRows } from './useVisibleRows';

const ROW_HEIGHT = 20;
const GUTTER = 'w-[300px]';
const DAY_MS = 86_400_000;

/** From 1 for a line written today to about 0 for one from ten years ago. The scale is logarithmic. */
const freshness = (date: string): number => {
  const days = Math.max(0, (Date.now() - new Date(date).getTime()) / DAY_MS);
  return Math.max(0.06, 1 - Math.log10(1 + days) / Math.log10(3650));
};

const Lines = ({
  blame,
  lang,
  selected,
  onSelect,
}: {
  blame: Blame;
  lang: string | null;
  selected: string | null;
  onSelect: (hash: string) => void;
}) => {
  const { listRef, range } = useVisibleRows(ROW_HEIGHT);
  const { lines, commits } = blame;
  const longest = useMemo(() => lines.reduce((max, line) => Math.max(max, line.text.length), 0), [lines]);

  return (
    <div
      ref={listRef}
      className="relative font-mono text-xs"
      style={{ height: lines.length * ROW_HEIGHT, minWidth: `calc(370px + ${longest}ch)` }}
    >
      {lines.slice(range.start, range.end).map(({ hash, text }, offset) => {
        const i = range.start + offset;
        const commit = commits[hash]!;
        // The first row on screen repeats what a block scrolled past the top would have said.
        const opens = offset === 0 || lines[i - 1]?.hash !== hash;
        return (
          <div
            key={i}
            className={cx('absolute flex w-full', selected === hash && 'bg-accent-soft', opens && i > 0 && 'border-t border-line/60')}
            style={{ top: i * ROW_HEIGHT, height: ROW_HEIGHT, lineHeight: `${ROW_HEIGHT}px` }}
          >
            <button
              type="button"
              tabIndex={opens ? 0 : -1}
              title={`${commit.summary}\n${commit.author}, ${new Date(commit.date).toLocaleString()}`}
              className={cx('sticky left-0 flex shrink-0 cursor-pointer gap-2 bg-raised pr-2 text-left hover:bg-panel-hover', GUTTER)}
              onClick={() => onSelect(hash)}
            >
              <span className="w-1 shrink-0 bg-accent-2" style={{ opacity: commit.uncommitted ? 1 : freshness(commit.date) }} />
              {opens && (
                <>
                  <span className="min-w-0 flex-1 truncate font-sans">{commit.uncommitted ? 'Not committed yet' : commit.summary}</span>
                  <span className="shrink-0 font-sans text-faint">{commit.uncommitted ? '' : relativeTime(commit.date)}</span>
                </>
              )}
            </button>
            <span className="w-[52px] shrink-0 pr-3 text-right text-faint select-none">{i + 1}</span>
            <span className="whitespace-pre">
              <SyntaxLine text={text} lang={lang} />
            </span>
          </div>
        );
      })}
    </div>
  );
};

/** The commit behind the clicked lines, and what it did to the file. */
const CommitPanel = ({ hash, commit, onClose }: { hash: string; commit: BlameCommit; onClose: () => void }) => {
  const { api } = useApp();
  const { project, setView } = useRepo();
  const { previous, path } = commit;
  const paths = previous && previous.path !== path ? [previous.path, path] : [path];
  const { preview: diff } = usePreview(() => api.commitFileDiff(project.id, hash, paths), hash);

  return (
    <div className="flex max-h-[45%] shrink-0 flex-col border-t border-line-strong">
      <div className="flex items-center gap-2 border-b border-line bg-raised px-4 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{commit.summary}</div>
          <div className="truncate text-faint">
            <span className="font-mono text-xs">{hash.slice(0, 7)}</span> · {commit.author} · {relativeTime(commit.date)}
          </div>
        </div>
        {previous && (
          <Button
            small
            title="Shows who wrote these lines before this commit changed them"
            onClick={() => setView({ kind: 'blame', path: previous.path, rev: previous.hash })}
          >
            Blame before this
          </Button>
        )}
        <Button small onClick={() => setView({ kind: 'file-history', path, ref: hash })}>
          File history
        </Button>
        <Button small variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      <PaneScroll>{diff !== null && <CommitDiff text={diff} empty="No changes to this file" />}</PaneScroll>
    </div>
  );
};

/** Who last changed each line, on disk or, with `rev`, as of a commit. */
export const BlameView = ({ path, rev }: { path: string; rev?: string }) => {
  const { api } = useApp();
  const { project, version, setView } = useRepo();
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const { preview: blame, error } = usePreview(
    () => api.blame(project.id, path, rev, ignoreWhitespace),
    // A commit never changes, so only the file on disk has to be read again.
    `${path}\n${rev ?? version}\n${ignoreWhitespace}`,
  );
  const commit = selected ? blame?.commits[selected] : undefined;

  return (
    <>
      <div className="flex items-center gap-3 border-b border-line px-4 py-2.5">
        <span className="min-w-0 truncate font-mono text-xs font-semibold">{path}</span>
        <span className="shrink-0 text-faint">{rev ? `at ${rev.slice(0, 7)}` : 'in the working copy'}</span>
        <span className="flex-1" />
        <Checkbox checked={ignoreWhitespace} onChange={setIgnoreWhitespace}>
          Ignore whitespace
        </Checkbox>
        {rev && (
          <Button small onClick={() => setView({ kind: 'blame', path })}>
            Working copy
          </Button>
        )}
      </div>
      {error ? (
        <Empty icon="history" title={error} />
      ) : !blame ? (
        <Empty icon="history" title="Working out who wrote what…" />
      ) : !blame.lines.length ? (
        <Empty icon="history" title="This file is empty" />
      ) : (
        <PaneScroll>
          <Lines blame={blame} lang={langForPath(path)} selected={selected} onSelect={setSelected} />
        </PaneScroll>
      )}
      {selected && commit && !commit.uncommitted && (
        <CommitPanel key={selected} hash={selected} commit={commit} onClose={() => setSelected(null)} />
      )}
    </>
  );
};
