import { useMemo, useRef, useState } from 'react';
import type { ConflictSide, MergeFile } from '../../shared/model';
import { Badge, Button, Empty, inputClass } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { editable, mergedText, parseConflicts, type ConflictBlock } from './conflictBlocks';
import { SyntaxLine } from './Diff';
import { langForPath } from './diff/highlight';
import { usePreview } from './dialogs/usePreview';
import { PaneScroll } from './layout';
import { useRepo } from './RepoProvider';

/** Lines shown around a conflict before the rest of the file is asked for. */
const CONTEXT = 4;
const MAX_ROWS = 24;

/** What was settled so far, by file contents, so that looking at something else does not lose it. */
const drafts = new Map<string, Record<number, string>>();

const Code = ({ lines, lang }: { lines: readonly string[]; lang: string | null }) => (
  <div className="overflow-x-auto font-mono text-xs leading-5">
    <div className="w-max min-w-full px-3">
      {lines.map((line, i) => (
        <div key={i} className="min-h-5 whitespace-pre">
          <SyntaxLine text={line.replace(/\r$/, '')} lang={lang} />
        </div>
      ))}
    </div>
  </div>
);

const Context = ({ lines, lang, first, last }: { lines: readonly string[]; lang: string | null; first: boolean; last: boolean }) => {
  const [expanded, setExpanded] = useState(false);
  const above = first ? 0 : CONTEXT;
  const below = last ? 0 : CONTEXT;
  const hidden = lines.length - above - below;
  if (expanded || hidden <= 1) return <Code lines={lines} lang={lang} />;
  return (
    <>
      {above > 0 && <Code lines={lines.slice(0, above)} lang={lang} />}
      <button
        type="button"
        className="block w-full cursor-pointer bg-panel px-3 py-1 text-left text-xs text-muted hover:text-fg"
        onClick={() => setExpanded(true)}
      >
        {`Show ${hidden} unchanged lines`}
      </button>
      {below > 0 && <Code lines={lines.slice(-below)} lang={lang} />}
    </>
  );
};

const Side = ({ name, lines, lang }: { name: string; lines: readonly string[]; lang: string | null }) => (
  <div className="min-w-0 bg-raised pb-2">
    <div className="truncate px-3 py-1.5 text-xs text-muted" title={name}>
      {name}
    </div>
    {lines.length ? <Code lines={lines} lang={lang} /> : <div className="px-3 text-xs text-faint">Nothing here</div>}
  </div>
);

const Conflict = ({
  block,
  position,
  names,
  lang,
  result,
  onResult,
}: {
  block: ConflictBlock;
  position: string;
  names: Record<ConflictSide, string>;
  lang: string | null;
  result: string | undefined;
  onResult: (result: string | undefined) => void;
}) => {
  const ours = editable(block.ours);
  const theirs = editable(block.theirs);
  const choices = [
    { label: `Use ${names.ours}`, text: ours },
    { label: `Use ${names.theirs}`, text: theirs },
    { label: `Both, ${names.ours} first`, text: ours + theirs },
    { label: `Both, ${names.theirs} first`, text: theirs + ours },
  ];
  const settled = result !== undefined;

  return (
    <section
      data-conflict={settled ? 'settled' : 'open'}
      aria-label={position}
      className={cx('my-1.5 border-y', settled ? 'border-success/45' : 'border-danger/55')}
    >
      <div className="flex flex-wrap items-center gap-1.5 bg-panel px-3 py-2">
        <span className={cx('mr-1.5 text-xs', settled ? 'text-success' : 'text-danger')}>{position}</span>
        {choices.map(({ label, text }, i) => (
          <Button key={i} small className="max-w-[260px]" onClick={() => onResult(text)}>
            <span className="truncate">{label}</span>
          </Button>
        ))}
        {!settled && (
          <Button small variant="ghost" title="Starts from both sides" onClick={() => onResult(ours + theirs)}>
            Edit by hand
          </Button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-px bg-line">
        <Side name={names.ours} lines={block.ours} lang={lang} />
        <Side name={names.theirs} lines={block.theirs} lang={lang} />
        {block.base && (
          <div className="col-span-2">
            <Side name="Before either change" lines={block.base} lang={lang} />
          </div>
        )}
      </div>
      {settled && (
        <div className="border-t border-line px-3 py-2">
          <div className="mb-1.5 flex items-center text-xs text-muted">
            <span className="flex-1">Result</span>
            <Button small variant="ghost" onClick={() => onResult(undefined)}>
              Clear
            </Button>
          </div>
          <textarea
            className={cx(inputClass, 'resize-y font-mono text-xs leading-5 whitespace-pre')}
            aria-label={`Result of ${position.toLowerCase()}`}
            placeholder="Nothing is kept here"
            spellCheck={false}
            rows={Math.min(MAX_ROWS, result.split('\n').length)}
            value={result}
            onChange={(e) => onResult(e.target.value)}
          />
        </div>
      )}
    </section>
  );
};

const Editor = ({ path, file }: { path: string; file: MergeFile }) => {
  const { api, busy } = useApp();
  const { project, conflict, act, setView } = useRepo();
  const draft = `${project.id}\n${path}\n${file.blob}`;
  const [results, setResults] = useState(() => drafts.get(draft) ?? {});
  const body = useRef<HTMLDivElement>(null);
  const blocks = useMemo(() => parseConflicts(file.text, file.markerSize), [file]);
  const conflicts = blocks.flatMap((block, i) => (block.kind === 'conflict' ? [i] : []));
  const left = conflicts.filter((i) => results[i] === undefined).length;
  const names = { ours: conflict?.ours ?? 'current', theirs: conflict?.theirs ?? 'incoming' };
  const lang = langForPath(path);

  const settle = (index: number, result: string | undefined) => {
    const { [index]: _previous, ...others } = results;
    const next = result === undefined ? others : { ...others, [index]: result };
    drafts.set(draft, next);
    setResults(next);
  };

  const showNext = () => {
    body.current?.querySelector('[data-conflict="open"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const save = async () => {
    const saved = await act(async () => {
      await api.saveMergeFile(project.id, path, file.blob, mergedText(blocks, results));
      return true;
    }, `Resolved ${path}`);
    if (!saved) return;
    drafts.delete(draft);
    setView({ kind: 'changes' });
  };

  return (
    <>
      <div className="flex items-center gap-3 border-b border-line px-4 py-2.5">
        <span className="min-w-0 truncate font-mono text-xs font-semibold" title={path}>
          {path}
        </span>
        <Badge tone={left ? 'danger' : undefined}>
          {left ? `${left} of ${conflicts.length} left` : conflicts.length ? 'All settled' : 'No conflict markers left'}
        </Badge>
        <span className="flex-1" />
        {left > 0 && (
          <Button small onClick={showNext}>
            Next conflict
          </Button>
        )}
        <Button small onClick={() => setView({ kind: 'changes' })}>
          Back
        </Button>
        <Button small variant="primary" disabled={busy || left > 0} onClick={save}>
          Save and mark resolved
        </Button>
      </div>
      <PaneScroll>
        <div ref={body} className="py-2">
          {blocks.map((block, i) =>
            block.kind === 'text' ? (
              <Context key={i} lines={block.lines} lang={lang} first={i === 0} last={i === blocks.length - 1} />
            ) : (
              <Conflict
                key={i}
                block={block}
                position={`Conflict ${conflicts.indexOf(i) + 1} of ${conflicts.length}`}
                names={names}
                lang={lang}
                result={results[i]}
                onResult={(result) => settle(i, result)}
              />
            ),
          )}
        </div>
      </PaneScroll>
    </>
  );
};

/** Settles the conflicts of one file, one at a time. */
export const MergeEditor = ({ path }: { path: string }) => {
  const { api } = useApp();
  const { project, setView } = useRepo();
  const { preview: file, error } = usePreview(() => api.readMergeFile(project.id, path), path);
  if (error) {
    return (
      <Empty icon="branch" title={error}>
        <Button onClick={() => setView({ kind: 'changes' })}>Back</Button>
      </Empty>
    );
  }
  return file && <Editor path={path} file={file} />;
};
