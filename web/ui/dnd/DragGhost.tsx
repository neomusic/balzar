import { createPortal } from 'react-dom';
import { Icon, type IconName } from '../icons';
import { useDrag } from './DragProvider';
import type { DragPayload } from './types';

const summaryOf = (payload: DragPayload): { icon: IconName; text: string } => {
  switch (payload.kind) {
    case 'commits':
      return { icon: 'history', text: payload.commits.length === 1 ? payload.commits[0]!.shortHash : `${payload.commits.length} commits` };
    case 'branch':
      return { icon: 'branch', text: payload.name };
    case 'tag':
      return { icon: 'tag', text: payload.name };
    case 'stash':
      return { icon: 'stash', text: payload.stash.message };
    case 'files':
      return { icon: 'changes', text: payload.paths.length === 1 ? payload.paths[0]! : `${payload.paths.length} files` };
  }
};

/** Fixed-position portal, transformed with `translate3d` so following the pointer never triggers layout. */
export const DragGhost = () => {
  const { drag } = useDrag();
  if (!drag) return null;

  const { icon, text } = summaryOf(drag.payload);
  const label = drag.intents.length > 1 ? 'Merge or rebase…' : drag.intents[0]?.label;

  return createPortal(
    <div
      className="pointer-events-none fixed top-0 left-0 z-[90] flex items-center gap-2 rounded-lg border border-line-strong bg-panel px-2.5 py-1.5 text-[12px] shadow-[0_10px_30px_rgba(0,0,0,0.4)]"
      style={{ transform: `translate3d(${drag.x + 12}px, ${drag.y + 12}px, 0)` }}
    >
      <Icon name={icon} size={14} />
      <span className="max-w-[220px] truncate font-medium">{text}</span>
      {label && <span className="max-w-[260px] truncate text-faint">→ {label}</span>}
      {!label && <span className="text-faint">not allowed</span>}
    </div>,
    document.body,
  );
};
