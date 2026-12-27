import type { Commit } from '../../shared/model';
import { relativeTime } from '../components';
import { PaneScroll } from './layout';

/** Takes the inspector's place while several commits are selected. */
export const CommitsSummary = ({ commits, onPick }: { commits: readonly Commit[]; onPick: (commit: Commit) => void }) => {
  const authors = new Set(commits.map((c) => c.authorEmail)).size;
  return (
    <>
      <div className="border-b border-line px-4 py-3">
        <div className="font-semibold">{`${commits.length} commits by ${authors} author${authors === 1 ? '' : 's'}`}</div>
        <div className="text-faint">Right-click the selection, or drag it onto a branch, to act on all of them.</div>
      </div>
      <PaneScroll>
        {commits.map((c) => (
          <button
            key={c.hash}
            type="button"
            className="flex w-full cursor-pointer items-baseline gap-2.5 border-b border-line/60 px-4 py-2 text-left hover:bg-panel"
            onClick={() => onPick(c)}
          >
            <span className="shrink-0 font-mono text-xs text-faint">{c.shortHash}</span>
            <span className="min-w-0 flex-1 truncate">{c.subject}</span>
            <span className="shrink-0 text-xs text-faint">{relativeTime(c.date)}</span>
          </button>
        ))}
      </PaneScroll>
    </>
  );
};
