import { useEffect, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { RewriteRange } from '../../shared/model';
import { Button, Checkbox, Empty, inputClass } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { usePreview } from './dialogs/usePreview';
import { PaneScroll } from './layout';
import { useRepo } from './RepoProvider';
import { entriesOf, groupsOf, isUnchanged, moveStep, problemWith, type Step, type StepAction } from './rewrite';
import { RewriteWarnings, useAutostash } from './RewriteWarnings';

const ACTIONS: readonly { value: StepAction; label: string; key: string }[] = [
  { value: 'pick', label: 'Keep', key: 'p' },
  { value: 'reword', label: 'Change message', key: 'r' },
  { value: 'edit', label: 'Stop to edit', key: 'e' },
  { value: 'squash', label: 'Squash into previous', key: 's' },
  { value: 'fixup', label: 'Squash, drop message', key: 'f' },
  { value: 'drop', label: 'Drop', key: 'd' },
];

const StepList = ({
  steps,
  messages,
  onSteps,
  onMessage,
}: {
  steps: readonly Step[];
  messages: Readonly<Record<string, string>>;
  onSteps: (steps: Step[]) => void;
  onMessage: (hash: string, message: string) => void;
}) => {
  const [dragged, setDragged] = useState<string | null>(null);

  useEffect(() => {
    if (!dragged) return;
    const stop = () => setDragged(null);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [dragged]);

  const groups = groupsOf(steps);
  /** The message box goes below the last commit of its group. */
  const boxAfter = new Map(groups.map((group) => [(group.folded.at(-1) ?? group.head)!.commit.hash, group]));

  const setAction = (index: number, action: StepAction) => onSteps(steps.map((step, i) => (i === index ? { ...step, action } : step)));

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    if (event.target !== event.currentTarget) return;
    const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (by) {
      event.preventDefault();
      if (event.altKey) {
        if (steps[index + by]) onSteps(moveStep(steps, index, index + by));
        return;
      }
      const rows = event.currentTarget.closest('ol')!.querySelectorAll<HTMLElement>('[data-step]');
      rows[index + by]?.focus();
      return;
    }
    const action = event.metaKey || event.ctrlKey || event.altKey ? undefined : ACTIONS.find((a) => a.key === event.key);
    if (action) setAction(index, action.value);
  };

  const onDragOver = (index: number) => {
    const from = steps.findIndex((s) => s.commit.hash === dragged);
    if (from >= 0 && from !== index) onSteps(moveStep(steps, from, index));
  };

  const startDrag = (event: PointerEvent, hash: string) => {
    if (event.button !== 0) return;
    event.preventDefault();
    setDragged(hash);
  };

  return (
    <ol className="m-0 list-none p-0">
      {steps.map(({ commit, action }, i) => {
        const folded = action === 'squash' || action === 'fixup';
        const group = boxAfter.get(commit.hash);
        const head = group?.head?.commit.hash;
        return (
          <li key={commit.hash} className="border-b border-line">
            <div
              data-step
              tabIndex={0}
              className={cx(
                'flex h-10 items-center gap-3 px-4 -outline-offset-2',
                dragged === commit.hash ? 'bg-accent-soft' : 'hover:bg-panel',
              )}
              onKeyDown={(event) => onKeyDown(event, i)}
              onPointerEnter={() => onDragOver(i)}
            >
              <span
                className="cursor-grab px-1 text-faint select-none"
                title="Drag to reorder, or press Alt with an arrow key"
                onPointerDown={(event) => startDrag(event, commit.hash)}
              >
                ⠿
              </span>
              <select
                className="h-7 w-[170px] shrink-0 cursor-pointer rounded-md border border-line bg-panel px-1.5"
                aria-label={`What to do with ${commit.shortHash}`}
                value={action}
                onChange={(e) => setAction(i, e.target.value as StepAction)}
              >
                {ACTIONS.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
              <span className={cx('shrink-0 font-mono text-xs text-faint', folded && 'ml-5')}>{commit.shortHash}</span>
              <span className={cx('min-w-0 flex-1 truncate', action === 'drop' && 'text-faint line-through')}>{commit.subject}</span>
              <span className="shrink-0 text-faint">{commit.authorName}</span>
            </div>
            {group?.suggested != null && head && (
              <div className="px-4 pb-3 pl-[222px]">
                <textarea
                  className={cx(inputClass, 'resize-y font-mono text-xs')}
                  aria-label={`Message of ${group.head!.commit.shortHash}`}
                  rows={Math.min(8, group.suggested.split('\n').length + 1)}
                  value={messages[head] ?? group.suggested}
                  onChange={(e) => onMessage(head, e.target.value)}
                />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
};

const Editor = ({ range }: { range: RewriteRange }) => {
  const { api, busy } = useApp();
  const { project, overview, operate, setView } = useRepo();
  const autostash = useAutostash();
  const [steps, setSteps] = useState<Step[]>(() => range.commits.map((commit) => ({ commit, action: 'pick' })));
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [updateRefs, setUpdateRefs] = useState(true);
  const problem = problemWith(steps, messages);
  const count = steps.length;

  const run = async () => {
    const outcome = await operate('Edit history', () => api.rewrite(project.id, entriesOf(steps, messages), { autostash, updateRefs }));
    if (outcome?.kind === 'completed') setView({ kind: 'history' });
  };

  return (
    <>
      <div className="border-b border-line px-4 py-3">
        <div className="font-semibold">{`Edit the last ${count === 1 ? 'commit' : `${count} commits`} of ${overview?.status.branch}`}</div>
        <div className="text-faint">Oldest first: each commit builds on the one above it.</div>
      </div>
      <PaneScroll>
        <StepList
          steps={steps}
          messages={messages}
          onSteps={setSteps}
          onMessage={(hash, message) => setMessages((all) => ({ ...all, [hash]: message }))}
        />
      </PaneScroll>
      <div className="flex items-end gap-3 border-t border-line bg-raised px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          {problem && <span className="text-danger">{problem}</span>}
          <RewriteWarnings range={range} />
          {range.stackedBranches.length > 0 && (
            <Checkbox checked={updateRefs} onChange={setUpdateRefs}>
              {`Also move ${range.stackedBranches.join(', ')}, stacked on this branch`}
            </Checkbox>
          )}
        </div>
        <Button onClick={() => setView({ kind: 'history' })}>Cancel</Button>
        <Button variant="primary" disabled={busy || problem !== null || isUnchanged(steps, range.commits)} onClick={run}>
          Rewrite commits
        </Button>
      </div>
    </>
  );
};

export const EditHistory = ({ from }: { from: string }) => {
  const { api } = useApp();
  const { project, overview } = useRepo();
  // Whatever moves the branch makes the list out of date.
  const head = overview?.status.head ?? '';
  const { preview, error } = usePreview(() => api.previewRewrite(project.id, from), `${from}\n${head}`);
  if (error) return <Empty icon="history" title={error} />;
  return preview && <Editor range={preview} />;
};
