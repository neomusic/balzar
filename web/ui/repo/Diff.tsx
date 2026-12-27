import { useState, type MouseEvent } from 'react';
import { StatusDot } from '../components';
import { cx } from '../cx';
import { Icon } from '../icons';
import { highlightLine, langForPath, type HighlightSpan, type SpanKind } from './diff/highlight';
import { parseDiff, type DiffFile, type DiffHunk, type DiffLine, type DiffStatus } from '../../shared/diff/parseDiff';
import { lfsChange, type LfsChange } from '../../shared/diff/lfsPointer';
import { splitsByLine } from '../../shared/diff/selection';
import { HunkActions, LineSelection, useLineMenu, useLineSelection, type LinePicker } from './diff/LineSelection';
import { isPair, pairLines, wordDiff, type Span } from './diff/wordDiff';

const MAX_LINES = 4000;

const STATUS_BADGE: Record<DiffStatus, { letter: string; className: string }> = {
  modified: { letter: 'M', className: 'bg-warning/15 text-warning' },
  added: { letter: 'A', className: 'bg-success/15 text-success' },
  deleted: { letter: 'D', className: 'bg-danger/15 text-danger' },
  renamed: { letter: 'R', className: 'bg-warning/15 text-warning' },
};

const KIND_CLASS: Record<SpanKind, string> = {
  keyword: 'text-accent-2',
  string: 'text-warning',
  comment: 'text-faint',
  plain: '',
};

const LINE_BG: Record<DiffLine['type'], string> = {
  add: 'bg-success/10',
  del: 'bg-danger/10',
  context: '',
};

const CHANGED_BG: Record<'add' | 'del', string> = {
  add: 'bg-success/25',
  del: 'bg-danger/25',
};

function pluralize(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function fileStats(file: DiffFile): { insertions: number; deletions: number; chunks: number } {
  let insertions = 0;
  let deletions = 0;
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.type === 'add') insertions++;
      else if (line.type === 'del') deletions++;
    }
  }
  return { insertions, deletions, chunks: file.hunks.length };
}

function capText(text: string): { text: string; truncated: number } {
  const lines = text.split('\n');
  if (lines.length <= MAX_LINES) return { text, truncated: 0 };
  return { text: lines.slice(0, MAX_LINES).join('\n'), truncated: lines.length - MAX_LINES };
}

function mergeSegments(syntax: HighlightSpan[], wordSpans: Span[] | null): { text: string; kind: SpanKind; changed: boolean }[] {
  if (!wordSpans) return syntax.map((s) => ({ text: s.text, kind: s.kind, changed: false }));

  const segments: { text: string; kind: SpanKind; changed: boolean }[] = [];
  let si = 0;
  let sOffset = 0;
  let wi = 0;
  let wOffset = 0;

  while (si < syntax.length && wi < wordSpans.length) {
    const syntaxSpan = syntax[si]!;
    const wordSpan = wordSpans[wi]!;
    const sLeft = syntaxSpan.text.length - sOffset;
    const wLeft = wordSpan.text.length - wOffset;
    const take = Math.min(sLeft, wLeft);
    if (take > 0) {
      segments.push({ text: syntaxSpan.text.slice(sOffset, sOffset + take), kind: syntaxSpan.kind, changed: wordSpan.changed });
    }
    sOffset += take;
    wOffset += take;
    if (sOffset >= syntaxSpan.text.length) {
      si++;
      sOffset = 0;
    }
    if (wOffset >= wordSpan.text.length) {
      wi++;
      wOffset = 0;
    }
  }
  return segments;
}

function LineContent({
  text,
  lang,
  wordSpans,
  lineType,
}: {
  text: string;
  lang: string | null;
  wordSpans: Span[] | null;
  lineType: DiffLine['type'];
}) {
  const segments = mergeSegments(highlightLine(text, lang), wordSpans);
  if (segments.length === 0) return <>{' '}</>;
  return (
    <>
      {segments.map((seg, i) => (
        <span key={i} className={cx(KIND_CLASS[seg.kind], seg.changed && lineType !== 'context' && CHANGED_BG[lineType as 'add' | 'del'])}>
          {seg.text}
        </span>
      ))}
    </>
  );
}

/** One line of a file, coloured but with no diff around it. */
export const SyntaxLine = ({ text, lang }: { text: string; lang: string | null }) => (
  <LineContent text={text} lang={lang} wordSpans={null} lineType="context" />
);

const LineRow = ({ line, id, lang, wordSpans }: { line: DiffLine; id: string; lang: string | null; wordSpans?: Span[] }) => {
  const selection = useLineSelection();
  const pickable = selection !== null && line.type !== 'context';
  const picked = pickable && selection.lines.has(id);
  return (
    <div
      data-line={id}
      className={cx('grid grid-cols-[80px_1fr]', LINE_BG[line.type], picked && 'shadow-[inset_3px_0_0_var(--color-accent-2)]')}
      onPointerEnter={() => selection?.extend(id)}
    >
      <span
        className={cx(
          'grid grid-cols-2 text-right font-mono text-xs select-none',
          picked ? 'bg-accent-2/25 text-fg' : 'text-faint',
          pickable && !picked && 'hover:bg-accent-2/15',
          pickable && 'cursor-pointer',
        )}
        onPointerDown={pickable ? (event) => selection.start(event, id) : undefined}
      >
        <span className="pr-2">{line.oldNo ?? ''}</span>
        <span className="pr-2">{line.newNo ?? ''}</span>
      </span>
      <span className="px-2 font-mono text-xs leading-[1.55] whitespace-pre">
        <LineContent text={line.text} lang={lang} wordSpans={wordSpans ?? null} lineType={line.type} />
      </span>
    </div>
  );
};

const HunkView = ({ hunk, index, lang }: { hunk: DiffHunk; index: number; lang: string | null }) => {
  const openMenu = useLineMenu(index);
  const ids = new Map(hunk.lines.map((line, l) => [line, `${index}:${l}`]));
  const row = (line: DiffLine, wordSpans?: Span[]) => {
    const id = ids.get(line)!;
    return <LineRow key={id} line={line} id={id} lang={lang} wordSpans={wordSpans} />;
  };
  return (
    <div
      className="group mt-2.5"
      onContextMenu={openMenu && ((event) => openMenu(event, (event.target as Element).closest<HTMLElement>('[data-line]')?.dataset.line))}
    >
      <div className="flex min-h-[30px] items-center gap-3 border-y border-line bg-accent-2/5 px-3.5 font-mono text-xs text-accent-2">
        <span className="min-w-0 flex-1 truncate">
          @@ -{hunk.oldStart} +{hunk.newStart} @@ {hunk.header}
        </span>
        <HunkActions index={index} />
      </div>
      {pairLines(hunk.lines).map((entry) => {
        if (!isPair(entry)) return row(entry);
        const { oldSpans, newSpans } = wordDiff(entry.del.text, entry.add.text);
        return [row(entry.del, oldSpans), row(entry.add, newSpans)];
      })}
    </div>
  );
};

const UNITS = ['bytes', 'KB', 'MB', 'GB', 'TB'];

const formatSize = (bytes: number): string => {
  const unit = bytes < 1000 ? 0 : Math.min(UNITS.length - 1, Math.floor(Math.log10(bytes) / 3));
  return `${unit ? (bytes / 1000 ** unit).toFixed(1) : bytes} ${UNITS[unit]}`;
};

const describeLfs = ({ before, after }: LfsChange): string => {
  const sizes = [before, after].flatMap((size) => (size === null ? [] : [formatSize(size)]));
  return `File in Git LFS ${before === null ? 'added' : after === null ? 'deleted' : 'changed'} (${sizes.join(' → ')})`;
};

function FileDiffBody({ file }: { file: DiffFile }) {
  const lang = langForPath(file.path);
  if (file.binary) return <div className="p-6 text-center text-faint">Binary file differs</div>;
  const lfs = lfsChange(file);
  if (lfs) return <div className="p-6 text-center text-faint">{describeLfs(lfs)}</div>;
  return (
    <div className="pb-4">
      {file.hunks.map((hunk, i) => (
        <HunkView key={i} hunk={hunk} index={i} lang={lang} />
      ))}
    </div>
  );
}

function StatsLine({ file }: { file: DiffFile }) {
  if (file.hunks.length === 0 || lfsChange(file)) return null;
  const { insertions, deletions, chunks } = fileStats(file);
  return (
    <div className="px-3.5 py-1.5 text-xs text-faint">
      {pluralize(chunks, 'chunk')}, {pluralize(insertions, 'insertion')}, {pluralize(deletions, 'deletion')}
    </div>
  );
}

function Truncated({ count }: { count: number }) {
  if (count === 0) return null;
  return <div className="px-3.5 py-2 text-faint">… {count} more lines not shown</div>;
}

/** With a `picker`, chunks and lines can be acted on, as long as the whole diff is shown. */
export const FileDiff = ({ text, empty, picker }: { text: string; empty: string; picker?: LinePicker }) => {
  const { text: capped, truncated } = capText(text);
  const file = parseDiff(capped)[0];
  if (!file) return <div className="grid h-full place-items-center p-12 text-muted">{empty}</div>;
  const body = <FileDiffBody file={file} />;
  return (
    <div className="pt-1.5">
      <StatsLine file={file} />
      {picker && !truncated && splitsByLine(file) && !lfsChange(file) ? (
        <LineSelection file={file} picker={picker}>
          {body}
        </LineSelection>
      ) : (
        body
      )}
      <Truncated count={truncated} />
    </div>
  );
};

export const CommitDiff = ({
  text,
  empty,
  fileMenu,
}: {
  text: string;
  empty: string;
  /** What right-clicking the name of a file opens. */
  fileMenu?: (file: DiffFile) => (event: MouseEvent) => void;
}) => {
  const { text: capped, truncated } = capText(text);
  const files = parseDiff(capped);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  if (files.length === 0) return <div className="grid h-full place-items-center p-12 text-muted">{empty}</div>;

  const totals = files.reduce(
    (acc, file) => {
      const { insertions, deletions } = fileStats(file);
      return { insertions: acc.insertions + insertions, deletions: acc.deletions + deletions };
    },
    { insertions: 0, deletions: 0 },
  );
  const allCollapsed = files.every((f) => collapsed[f.path]);

  const toggleAll = () => {
    const next = !allCollapsed;
    setCollapsed(Object.fromEntries(files.map((f) => [f.path, next])));
  };

  return (
    <div className="pt-1.5 pb-6">
      <div className="flex items-center justify-between px-3.5 py-2 text-xs text-faint">
        <button type="button" className="cursor-pointer hover:text-fg" onClick={toggleAll}>
          {allCollapsed ? 'Expand All' : 'Collapse All'}
        </button>
        <span>
          Showing {pluralize(files.length, 'changed file')} with {pluralize(totals.insertions, 'addition')} and{' '}
          {pluralize(totals.deletions, 'deletion')}
        </span>
      </div>
      {files.map((file) => {
        const isCollapsed = collapsed[file.path] ?? false;
        return (
          <div key={file.path} className="border-t border-line">
            <div
              className="flex cursor-pointer items-center gap-2 px-3.5 py-2"
              onClick={() => setCollapsed((prev) => ({ ...prev, [file.path]: !isCollapsed }))}
              onContextMenu={fileMenu?.(file)}
            >
              <span className={cx('text-faint transition-transform', !isCollapsed && 'rotate-90')}>
                <Icon name="chevron" size={14} />
              </span>
              <StatusDot letter={STATUS_BADGE[file.status].letter} className={STATUS_BADGE[file.status].className} />
              <span className="truncate font-mono font-semibold text-fg">
                {file.origPath ? `${file.origPath} → ${file.path}` : file.path}
              </span>
            </div>
            {!isCollapsed && (
              <>
                <StatsLine file={file} />
                <FileDiffBody file={file} />
              </>
            )}
          </div>
        );
      })}
      <Truncated count={truncated} />
    </div>
  );
};
