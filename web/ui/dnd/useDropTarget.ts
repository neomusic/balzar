import { useId, useLayoutEffect, useRef } from 'react';
import { useDrag } from './DragProvider';
import type { DropTargetSpec } from './types';

export interface DropTargetProps {
  'data-drop-id': string;
  /** Hovered right now, with at least one intent — ring it. */
  active: boolean;
  /** Not hovered, but would accept this drag if it were — a quieter hint of where dropping is possible. */
  compatible: boolean;
}

export const useDropTarget = (spec: DropTargetSpec): DropTargetProps => {
  const { drag, isCompatible, registerTarget, unregisterTarget } = useDrag();
  const id = useId();
  const specRef = useRef(spec);
  specRef.current = spec;

  useLayoutEffect(() => {
    registerTarget(id, specRef);
    return () => unregisterTarget(id);
  }, [id, registerTarget, unregisterTarget]);

  return {
    'data-drop-id': id,
    active: drag?.hoveredId === id && drag.intents.length > 0,
    compatible: drag !== null && drag.hoveredId !== id && isCompatible(id),
  };
};
