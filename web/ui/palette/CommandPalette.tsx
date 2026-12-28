import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Commit } from '../../shared/model';
import { formatAccelerator } from '../actions/accelerator';
import type { CommandContext } from '../actions/appMenu';
import { getLiveActionContext } from '../actions/liveContext';
import { useApp } from '../context';
import { cx } from '../cx';
import { branchItems, commandItems, commitItems, projectItems, rank } from './items';

const MAX_ITEMS = 60;
const MAX_COMMITS = 8;
const MIN_COMMIT_QUERY = 3;
const HASH = /^[0-9a-f]{4,40}$/i;
const NO_COMMITS: readonly Commit[] = [];

const useCommitSearch = (projectId: string | undefined, query: string): readonly Commit[] => {
  const { api } = useApp();
  const [found, setFound] = useState(NO_COMMITS);

  useEffect(() => {
    setFound(NO_COMMITS);
    if (!projectId || query.length < MIN_COMMIT_QUERY) return;
    let live = true;
    const timer = setTimeout(async () => {
      const searches = [{ message: query }, ...(HASH.test(query) ? [{ hash: query }] : [])];
      // Commits are an extra here, so a search that fails only leaves them out.
      const results = await Promise.all(searches.map((c) => api.searchHistory(projectId, c).catch(() => ({ commits: [] }))));
      const byHash = new Map(results.reverse().flatMap((r) => r.commits.map((c) => [c.hash, c] as const)));
      if (live) setFound([...byHash.values()].slice(0, MAX_COMMITS));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, projectId, query]);

  return found;
};

export const CommandPalette = ({ commands, onClose }: { commands: CommandContext; onClose: () => void }) => {
  const { snapshot } = useApp();
  const [ctx] = useState(getLiveActionContext);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const activeRow = useRef<HTMLDivElement>(null);
  const [openedFrom] = useState(() => document.activeElement);
  const project = ctx?.facts.project;
  const commits = useCommitSearch(project?.id, query.trim());

  const all = useMemo(
    () => ({
      commands: commandItems(commands, ctx, snapshot.os, commands.api.updates !== null),
      places: [...(ctx ? branchItems(ctx) : []), ...projectItems(snapshot.projects, project?.id, commands.openProject)],
    }),
    [commands, ctx, project, snapshot],
  );
  const items = useMemo(() => {
    // Hundreds of branches would bury the commands before anything is typed.
    const known = rank(query.trim() ? [...all.commands, ...all.places] : all.commands, query, MAX_ITEMS);
    return ctx ? [...known, ...commitItems(commits, ctx)] : known;
  }, [all, commits, ctx, query]);
  const active = Math.min(index, items.length - 1);

  useEffect(() => {
    activeRow.current?.scrollIntoView({ block: 'nearest' });
  }, [active, items]);

  const cancel = () => {
    onClose();
    if (openedFrom instanceof HTMLElement) openedFrom.focus();
  };

  const choose = (i: number) => {
    const item = items[i];
    if (!item || item.unavailable) return;
    onClose();
    item.run();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step && items.length) setIndex((active + step + items.length) % items.length);
    else if (event.key === 'Enter') choose(active);
    else if (event.key === 'Escape') cancel();
    else if (event.key !== 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#05060a]/60" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div
        role="dialog"
        aria-label="Command palette"
        className="mx-auto mt-[12vh] flex max-h-[64vh] w-[min(620px,calc(100vw-48px))] flex-col overflow-hidden rounded-[14px] border border-line-strong bg-raised shadow-[0_24px_60px_rgba(0,0,0,0.5)]"
      >
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={items.length ? `palette-${active}` : undefined}
          aria-label="Command"
          className="shrink-0 border-b border-line bg-transparent px-4 py-3.5 text-[15px] outline-none placeholder:text-faint"
          placeholder={ctx ? 'Run a command, or go to a branch, commit or repository' : 'Run a command or open a repository'}
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
        <div id="palette-list" role="listbox" aria-label="Results" className="min-h-0 overflow-auto p-1.5">
          {items.map((item, i) => (
            <div
              key={item.id}
              id={`palette-${i}`}
              ref={i === active ? activeRow : undefined}
              role="option"
              aria-selected={i === active}
              aria-disabled={!!item.unavailable}
              className={cx(
                'flex h-9 items-center gap-3 rounded-lg px-2.5',
                item.unavailable ? 'text-faint' : 'cursor-pointer',
                i === active && 'bg-accent-soft',
              )}
              // Not on enter, which also fires when the list scrolls under a pointer that is still.
              onMouseMove={() => i !== active && setIndex(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              <span className="max-w-[55%] shrink-0 truncate text-xs text-faint">{item.unavailable ?? item.detail}</span>
              {item.accelerator && (
                <kbd className="shrink-0 font-mono text-[11.5px] text-muted">{formatAccelerator(item.accelerator, snapshot.os)}</kbd>
              )}
            </div>
          ))}
          {!items.length && <div className="px-2.5 py-6 text-center text-muted">Nothing matches</div>}
        </div>
      </div>
    </div>
  );
};
