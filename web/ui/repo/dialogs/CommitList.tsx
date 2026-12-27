import type { Commit } from '../../../shared/model';

/** A short read-only list for dialogs; `max` keeps long ranges from taking the dialog over. */
export const CommitList = ({ commits, max = 5 }: { commits: readonly Commit[]; max?: number }) => (
  <ul className="m-0 list-none p-0">
    {commits.slice(0, max).map((c) => (
      <li key={c.hash} className="flex gap-2.5">
        <span className="shrink-0 font-mono text-xs leading-[1.6] text-faint">{c.shortHash}</span>
        <span className="truncate">{c.subject}</span>
      </li>
    ))}
    {commits.length > max && <li className="text-faint">{`and ${commits.length - max} more`}</li>}
  </ul>
);
