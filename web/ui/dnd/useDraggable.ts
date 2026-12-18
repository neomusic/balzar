import { useCallback, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useDrag } from './DragProvider';
import type { DragPayload } from './types';

const THRESHOLD_PX = 4;

/** Starts a drag only once the pointer has moved past the threshold, so click and double-click on the same element are untouched. */
export const useDraggable = (payload: DragPayload): { onPointerDown: (event: ReactPointerEvent) => void } => {
  const { startDrag } = useDrag();
  const pending = useRef<{ pointerId: number; x: number; y: number } | null>(null);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent) => {
      const element = event.currentTarget as HTMLElement;
      const interactive = (event.target as Element).closest('button, input, textarea, select, a');
      if (event.button !== 0 || (interactive && interactive !== element)) return;
      pending.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };

      const onMove = (moveEvent: PointerEvent) => {
        const begin = pending.current;
        if (!begin || moveEvent.pointerId !== begin.pointerId) return;
        if (Math.hypot(moveEvent.clientX - begin.x, moveEvent.clientY - begin.y) < THRESHOLD_PX) return;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        pending.current = null;
        element.setPointerCapture(begin.pointerId);
        startDrag(payload, begin.pointerId, moveEvent.clientX, moveEvent.clientY);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        pending.current = null;
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp, { once: true });
    },
    [payload, startDrag],
  );

  return { onPointerDown };
};
