import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from '../cx';

export function Split({ children, className, ...rest }: { children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('grid min-h-0 flex-1 grid-cols-[minmax(300px,38%)_1fr]', className)} {...rest}>
      {children}
    </div>
  );
}

export function Pane({ children }: { children: ReactNode }) {
  return <div className="flex min-h-0 min-w-0 flex-col border-r border-line last:border-r-0">{children}</div>;
}

export function PaneHeader({ bordered, children }: { bordered?: boolean; children: ReactNode }) {
  return (
    <div className={cx('flex h-[38px] shrink-0 items-center gap-2 border-b border-line px-3 font-semibold', bordered && 'border-t')}>
      {children}
    </div>
  );
}

export function PaneScroll({ children, className, ...rest }: { children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('min-h-0 flex-1 overflow-auto', className)} data-autoscroll {...rest}>
      {children}
    </div>
  );
}
