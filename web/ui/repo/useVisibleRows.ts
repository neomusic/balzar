import { useCallback, useRef, useState } from 'react';

const OVERSCAN = 10;

export interface RowRange {
  start: number;
  /** Exclusive, and not clamped to the number of rows. */
  end: number;
}

/** Rows to render when the list has scrolled `offset` px past the top of a viewport this tall. */
export const visibleRows = (offset: number, viewport: number, rowHeight: number): RowRange => ({
  start: Math.max(0, Math.floor(offset / rowHeight) - OVERSCAN),
  end: Math.max(0, Math.ceil((offset + viewport) / rowHeight)) + OVERSCAN,
});

/** Windowing for a list of fixed-height rows inside a `PaneScroll`. */
export const useVisibleRows = (rowHeight: number) => {
  const [range, setRange] = useState<RowRange>({ start: 0, end: 2 * OVERSCAN });
  const [width, setWidth] = useState<number | null>(null);
  const elements = useRef<{ list: HTMLElement; scroller: HTMLElement } | null>(null);

  const listRef = useCallback(
    (list: HTMLDivElement) => {
      const scroller = list.closest<HTMLElement>('[data-autoscroll]')!;
      elements.current = { list, scroller };
      const update = () => {
        const offset = scroller.getBoundingClientRect().top - list.getBoundingClientRect().top;
        const next = visibleRows(offset, scroller.clientHeight, rowHeight);
        setRange((r) => (r.start === next.start && r.end === next.end ? r : next));
        setWidth(list.clientWidth);
      };
      update();
      scroller.addEventListener('scroll', update, { passive: true });
      const observer = new ResizeObserver(update);
      observer.observe(scroller);
      return () => {
        elements.current = null;
        scroller.removeEventListener('scroll', update);
        observer.disconnect();
      };
    },
    [rowHeight],
  );

  const revealRow = useCallback(
    (index: number) => {
      if (!elements.current) return;
      const { list, scroller } = elements.current;
      const top = list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + index * rowHeight;
      const overflow = top + rowHeight - scroller.clientHeight;
      if (top < 0) scroller.scrollTop += top;
      else if (overflow > 0) scroller.scrollTop += overflow;
    },
    [rowHeight],
  );

  return { listRef, range, width, revealRow };
};
