import { memo } from 'react';
import { cx } from '../cx';

const MAX_LINES = 4000;

const LINE_STYLES = {
  file: 'mt-2.5 border-y border-line bg-panel py-1 font-bold text-fg',
  hunk: 'mt-1.5 bg-accent-2/5 text-accent-2',
  meta: 'text-faint',
  add: 'bg-success/10 text-[#a6e7c4]',
  del: 'bg-danger/10 text-[#f6b3bb]',
  context: '',
} as const;

function kindOf(line: string): keyof typeof LINE_STYLES {
  if (line.startsWith('diff --git')) return 'file';
  if (line.startsWith('@@')) return 'hunk';
  if (
    line.startsWith('+++') ||
    line.startsWith('---') ||
    /^(index|new file|deleted file|similarity|rename|old mode|new mode|Binary)/.test(line)
  )
    return 'meta';
  if (line.startsWith('+')) return 'add';
  if (line.startsWith('-')) return 'del';
  return 'context';
}

export const Diff = memo(function Diff({ text, empty }: { text: string; empty: string }) {
  if (!text.trim()) return <div className="grid h-full place-items-center p-12 text-muted">{empty}</div>;
  const lines = text.split('\n');
  return (
    <div className="pt-1.5 pb-6 font-mono text-xs leading-[1.55] whitespace-pre select-text">
      {lines.slice(0, MAX_LINES).map((line, i) => {
        const kind = kindOf(line);
        return (
          <div key={i} className={cx('min-h-[18px] px-3.5', LINE_STYLES[kind])}>
            {kind === 'file' ? line.replace(/^diff --git a\/(.+?) b\/.*$/, '$1') : line || ' '}
          </div>
        );
      })}
      {lines.length > MAX_LINES && <div className="px-3.5 text-faint">… {lines.length - MAX_LINES} more lines not shown</div>}
    </div>
  );
});
