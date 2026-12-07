import { useState } from 'react';
import { StatusDot } from '../components';
import { cx } from '../cx';
import { Icon } from '../icons';
import { highlightLine, langForPath, type HighlightSpan, type SpanKind } from './diff/highlight';
import { parseDiff, type DiffFile, type DiffHunk, type DiffLine, type DiffStatus } from './diff/parseDiff';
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

function LineRow({ line, lang, wordSpans }: { line: DiffLine; lang: string | null; wordSpans?: Span[] }) {
  return (
    <div className={cx('grid grid-cols-[40px_40px_1fr]', LINE_BG[line.type])}>
      <span className="pr-2 text-right font-mono text-xs text-faint select-none">{line.oldNo ?? ''}</span>
      <span className="pr-2 text-right font-mono text-xs text-faint select-none">{line.newNo ?? ''}</span>
      <span className="px-2 font-mono text-xs leading-[1.55] whitespace-pre">
        <LineContent text={line.text} lang={lang} wordSpans={wordSpans ?? null} lineType={line.type} />
      </span>
    </div>
  );
}

function HunkView({ hunk, lang }: { hunk: DiffHunk; lang: string | null }) {
  const rows = pairLines(hunk.lines);
  return (
    <div className="mt-2.5">
      <div className="border-y border-line bg-accent-2/5 px-3.5 py-1 font-mono text-xs text-accent-2">
        @@ -{hunk.oldStart} +{hunk.newStart} @@ {hunk.header}
      </div>
      {rows.map((row, i) => {
        if (isPair(row)) {
          const { oldSpans, newSpans } = wordDiff(row.del.text, row.add.text);
          return (
            <div key={i}>
              <LineRow line={row.del} lang={lang} wordSpans={oldSpans} />
              <LineRow line={row.add} lang={lang} wordSpans={newSpans} />
            </div>
          );
        }
        return <LineRow key={i} line={row} lang={lang} />;
      })}
    </div>
  );
}

function FileDiffBody({ file }: { file: DiffFile }) {
  const lang = langForPath(file.path);
  if (file.binary) return <div className="p-6 text-center text-faint">Binary file differs</div>;
  return (
    <div className="pb-4">
      {file.hunks.map((hunk, i) => (
        <HunkView key={i} hunk={hunk} lang={lang} />
      ))}
    </div>
  );
}

function StatsLine({ file }: { file: DiffFile }) {
  if (file.hunks.length === 0) return null;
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

export function FileDiff({ text, empty }: { text: string; empty: string }) {
  const { text: capped, truncated } = capText(text);
  const files = parseDiff(capped);
  const file = files[0];
  if (!file) return <div className="grid h-full place-items-center p-12 text-muted">{empty}</div>;
  return (
    <div className="pt-1.5">
      <StatsLine file={file} />
      <FileDiffBody file={file} />
      <Truncated count={truncated} />
    </div>
  );
}

export function CommitDiff({ text, empty }: { text: string; empty: string }) {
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
}
