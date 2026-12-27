import { createContext, useContext, useEffect, useRef, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import type { DiffFile } from '../../../shared/diff/parseDiff';
import { changedLines, changesBetween } from '../../../shared/diff/selection';
import { availabilityOf } from '../../actions/build';
import { linesActions } from '../../actions/lines';
import type { TargetOf } from '../../actions/types';
import { useActionContext, useContextMenu } from '../../actions/useContextMenu';
import { Button } from '../../components';
import { useApp } from '../../context';

const NOTHING: ReadonlySet<string> = new Set();

/** A diff whose changes can be picked: `lines` are the picked ones, and `target` is what an action on some of them acts on. */
export interface LinePicker {
  lines: ReadonlySet<string>;
  onChange: (lines: ReadonlySet<string>) => void;
  target: (lines: string[], hunk?: boolean) => TargetOf<'lines'>;
}

interface LineSelectionValue extends LinePicker {
  file: DiffFile;
  start: (event: PointerEvent, key: string) => void;
  extend: (key: string) => void;
}

const LineSelectionContext = createContext<LineSelectionValue | null>(null);

export const useLineSelection = () => useContext(LineSelectionContext);

const LineActions = ({ target }: { target: TargetOf<'lines'> }) => {
  const { busy } = useApp();
  const ctx = useActionContext();
  if (!ctx) return null;
  return linesActions
    .filter((action) => action.visible?.(target, ctx.facts))
    .map((action) => (
      <Button
        key={action.id}
        small
        variant={action.id === 'lines.discard' ? 'danger' : undefined}
        disabled={busy || availabilityOf(action, target, ctx.facts) !== true}
        onClick={() => action.run?.(target, ctx)}
      >
        {action.label(target, ctx.facts)}
      </Button>
    ));
};

export const HunkActions = ({ index }: { index: number }) => {
  const selection = useLineSelection();
  if (!selection) return null;
  return (
    <span className="flex gap-1.5 font-sans opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
      <LineActions target={selection.target(changedLines(selection.file, index), true)} />
    </span>
  );
};

/** Right-clicking a picked line acts on every picked one, and anywhere else on the chunk. */
export const useLineMenu = (hunk: number) => {
  const selection = useLineSelection();
  const openMenu = useContextMenu();
  if (!selection) return undefined;
  return (event: MouseEvent, key?: string) => {
    // Leaves the system menu alone when there is text to copy.
    if (!window.getSelection()?.isCollapsed) return;
    const picked = key !== undefined && selection.lines.has(key);
    openMenu(picked ? selection.target([...selection.lines]) : selection.target(changedLines(selection.file, hunk), true))(event);
  };
};

export const LineSelection = ({ file, picker, children }: { file: DiffFile; picker: LinePicker; children: ReactNode }) => {
  const { lines, onChange } = picker;
  const anchor = useRef<string | null>(null);
  const kept = useRef(NOTHING);
  const dragging = useRef(false);

  useEffect(() => {
    const stop = () => {
      dragging.current = false;
    };
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, []);

  const reach = (key: string) => onChange(new Set([...kept.current, ...changesBetween(file, anchor.current ?? key, key)]));

  const start = (event: PointerEvent, key: string) => {
    if (event.button !== 0) return;
    const adding = event.metaKey || event.ctrlKey;
    if (lines.has(key) && (adding || lines.size === 1)) {
      onChange(new Set([...lines].filter((line) => line !== key)));
      return;
    }
    kept.current = adding ? lines : NOTHING;
    if (!event.shiftKey || !lines.size) anchor.current = key;
    dragging.current = true;
    reach(key);
  };

  return (
    <LineSelectionContext.Provider value={{ ...picker, file, start, extend: (key) => dragging.current && reach(key) }}>
      {children}
      {lines.size > 0 && (
        <div className="sticky bottom-3 mx-auto flex w-fit items-center gap-2 rounded-lg border border-line bg-raised p-2 shadow-lg">
          <LineActions target={picker.target([...lines])} />
          <Button small variant="ghost" onClick={() => onChange(NOTHING)}>
            Clear
          </Button>
        </div>
      )}
    </LineSelectionContext.Provider>
  );
};
