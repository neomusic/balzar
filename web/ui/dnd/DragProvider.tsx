import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { actionsFor } from '../actions/index';
import { showContextMenu } from '../actions/native';
import type { ActionContext } from '../actions/types';
import { intentsFor } from './matrix';
import type { DragPayload, DropIntent, DropTargetSpec } from './types';

const EDGE_PX = 32;
const SCROLL_STEP_PX = 10;

export interface ActiveDrag {
  payload: DragPayload;
  x: number;
  y: number;
  hoveredId: string | null;
  intents: DropIntent[];
}

interface DragContextValue {
  drag: ActiveDrag | null;
  isCompatible: (id: string) => boolean;
  startDrag: (payload: DragPayload, pointerId: number, x: number, y: number) => void;
  /** `specRef` is read fresh on every hit-test, so the caller can update `.current` on every render without re-registering. */
  registerTarget: (id: string, specRef: { current: DropTargetSpec }) => void;
  unregisterTarget: (id: string) => void;
}

const Ctx = createContext<DragContextValue | null>(null);

export const useDrag = (): DragContextValue => {
  const value = useContext(Ctx);
  if (!value) throw new Error('useDrag outside DragProvider');
  return value;
};

/**
 * Pointer-events drag & drop, shared by every draggable source and drop target in the repo view.
 * `ctx` is the same `ActionContext` the context menus run against — dropping with one intent runs
 * exactly the registry action that intent names, so there is no git logic in this file; with several,
 * a menu asks which.
 */
export const DragProvider = ({ ctx, children }: { ctx: ActionContext | null; children: ReactNode }) => {
  const targets = useRef(new Map<string, { current: DropTargetSpec }>());
  const [drag, setDrag] = useState<ActiveDrag | null>(null);
  const dragRef = useRef<ActiveDrag | null>(null);
  const scroll = useRef<{ element: HTMLElement; step: number } | null>(null);
  const scrollFrame = useRef<number | null>(null);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  const registerTarget = useCallback((id: string, specRef: { current: DropTargetSpec }) => {
    targets.current.set(id, specRef);
  }, []);

  const unregisterTarget = useCallback((id: string) => {
    targets.current.delete(id);
  }, []);

  const isCompatible = useCallback((id: string): boolean => {
    const active = dragRef.current;
    const target = targets.current.get(id);
    if (!active || !target || !ctxRef.current) return false;
    return intentsFor(active.payload, target.current, ctxRef.current.facts).length > 0;
  }, []);

  const runScrollLoop = useCallback(() => {
    const current = scroll.current;
    if (!current) {
      scrollFrame.current = null;
      return;
    }
    current.element.scrollTop += current.step;
    scrollFrame.current = requestAnimationFrame(runScrollLoop);
  }, []);

  const updateAutoScroll = useCallback(
    (x: number, y: number) => {
      const container = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-autoscroll]');
      if (!container) {
        scroll.current = null;
        return;
      }
      const rect = container.getBoundingClientRect();
      const fromTop = y - rect.top;
      const fromBottom = rect.bottom - y;
      const step =
        fromTop < EDGE_PX
          ? -SCROLL_STEP_PX * (1 - fromTop / EDGE_PX)
          : fromBottom < EDGE_PX
            ? SCROLL_STEP_PX * (1 - fromBottom / EDGE_PX)
            : 0;
      scroll.current = step !== 0 ? { element: container, step } : null;
      if (scroll.current && scrollFrame.current === null) scrollFrame.current = requestAnimationFrame(runScrollLoop);
    },
    [runScrollLoop],
  );

  const startDrag = useCallback(
    (payload: DragPayload, pointerId: number, x: number, y: number) => {
      const initial: ActiveDrag = { payload, x, y, hoveredId: null, intents: [] };
      dragRef.current = initial;
      setDrag(initial);
      document.documentElement.classList.add('cursor-grabbing');

      let frameQueued = false;
      const latest = { x, y };

      const processFrame = () => {
        frameQueued = false;
        const current = dragRef.current;
        if (!current) return;
        const dropEl = document.elementFromPoint(latest.x, latest.y)?.closest<HTMLElement>('[data-drop-id]');
        const hoveredId = dropEl?.dataset.dropId ?? null;
        const target = hoveredId ? targets.current.get(hoveredId) : undefined;
        const intents = target && ctxRef.current ? intentsFor(current.payload, target.current, ctxRef.current.facts) : [];
        const next: ActiveDrag = { payload: current.payload, x: latest.x, y: latest.y, hoveredId, intents };
        dragRef.current = next;
        setDrag(next);
        updateAutoScroll(latest.x, latest.y);
      };

      const onMove = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        latest.x = event.clientX;
        latest.y = event.clientY;
        if (!frameQueued) {
          frameQueued = true;
          requestAnimationFrame(processFrame);
        }
      };

      const end = (run: boolean) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('blur', onCancel);
        document.documentElement.classList.remove('cursor-grabbing');
        if (scrollFrame.current !== null) {
          cancelAnimationFrame(scrollFrame.current);
          scrollFrame.current = null;
        }
        scroll.current = null;
        const finished = dragRef.current;
        dragRef.current = null;
        setDrag(null);
        if (!run || !finished || !ctxRef.current) return;
        const runIntent = (intent: DropIntent) => {
          const action = actionsFor(intent.target.kind)?.find((a) => a.id === intent.actionId);
          if (ctxRef.current) void action?.run?.(intent.target, ctxRef.current);
        };
        const [only, ...others] = finished.intents;
        if (!only) return;
        if (others.length === 0) return runIntent(only);
        void showContextMenu(
          finished.intents.map((intent) => ({
            kind: 'item',
            id: intent.actionId,
            label: intent.label,
            enabled: true,
            run: () => runIntent(intent),
          })),
          { x: finished.x, y: finished.y },
        );
      };

      const onUp = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        end(true);
      };
      const onCancel = () => end(false);
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') end(false);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('blur', onCancel);
    },
    [updateAutoScroll],
  );

  const value: DragContextValue = { drag, isCompatible, startDrag, registerTarget, unregisterTarget };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};
