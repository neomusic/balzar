import { useEffect, useMemo, useRef, useState } from 'react';
import { checkMessage } from '../../shared/defaults';
import { describeRepoIdentity, signsCommits } from '../../shared/identity';
import type {
  ChangeKind,
  EditorBehaviour,
  FileChange,
  Identity,
  OperationKind,
  Project,
  RepoIdentity,
  RepoStatus,
} from '../../shared/model';
import { useHotkeys } from '../actions/hotkeys';
import { linesActions } from '../actions/lines';
import { useActionContext, useContextMenu } from '../actions/useContextMenu';
import { Badge, Button, Checkbox, Empty, StatusDot, inputClass } from '../components';
import { confirmAction } from '../confirm';
import { useApp } from '../context';
import { cx } from '../cx';
import { useDraggable } from '../dnd/useDraggable';
import { useDropTarget } from '../dnd/useDropTarget';
import { Icon } from '../icons';
import { ConflictSection } from './ConflictSection';
import { FileDiff } from './Diff';
import type { LinePicker } from './diff/LineSelection';
import { Pane, PaneHeader, PaneScroll, Split } from './layout';
import { useRepo } from './RepoProvider';
import { SubmoduleNote } from './SubmoduleNote';

const STATUS: Record<ChangeKind, { letter: string; className: string }> = {
  unmodified: { letter: '', className: '' },
  added: { letter: 'A', className: 'bg-success/15 text-success' },
  untracked: { letter: 'U', className: 'bg-success/15 text-success' },
  modified: { letter: 'M', className: 'bg-warning/15 text-warning' },
  renamed: { letter: 'R', className: 'bg-warning/15 text-warning' },
  copied: { letter: 'C', className: 'bg-warning/15 text-warning' },
  typechange: { letter: 'T', className: 'bg-warning/15 text-warning' },
  deleted: { letter: 'D', className: 'bg-danger/15 text-danger' },
  conflicted: { letter: '!', className: 'bg-danger/15 text-danger' },
};

/** Operations whose current step is closed from the commit area, and what the button says then. */
const CONCLUDE: Partial<Record<OperationKind, string>> = {
  merge: 'Conclude merge',
  squash: 'Commit squash',
  'cherry-pick': 'Commit cherry-pick',
  revert: 'Commit revert',
  rebase: 'Continue rebase',
};

/** The message Git prepared, without the "# Conflicts:" hints it would strip itself. */
const preparedMessage = (message?: string): string =>
  (message ?? '')
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n')
    .trim();

interface Selection {
  path: string;
  staged: boolean;
}

const NO_LINES: ReadonlySet<string> = new Set();
const NOTHING_SHOWN = { diff: '', lines: NO_LINES };

function MessageHints({ message, editor }: { message: string; editor: EditorBehaviour }) {
  const check = checkMessage(message, editor);
  const showCounter = editor.showSubjectCounter || check.subjectTooLong;
  const showGuide = editor.showGuide && check.longBodyLines.length > 0;
  if (!showCounter && !showGuide) return null;
  return (
    <div className="mt-1 flex items-center gap-3 text-[11.5px]">
      {showCounter && (
        <span className={check.subjectTooLong ? 'text-warning' : 'text-faint'}>
          Subject {check.subjectLength}/{editor.subjectLimit}
        </span>
      )}
      {showGuide && (
        <span className="text-warning">
          Line{check.longBodyLines.length > 1 ? 's' : ''} {check.longBodyLines.join(', ')} longer than {editor.bodyLineLimit} characters
        </span>
      )}
    </div>
  );
}

function FileRow({
  change,
  kind,
  staged,
  selected,
  action,
  onSelect,
  onContextMenu,
}: {
  change: FileChange;
  kind: ChangeKind;
  staged: boolean;
  selected: boolean;
  action: { icon: 'plus' | 'back'; title: string; run(): void };
  onSelect(): void;
  onContextMenu: (event: React.MouseEvent | React.KeyboardEvent) => void;
}) {
  const draggable = useDraggable({ kind: 'files', paths: [change.path], staged });
  const slash = change.path.lastIndexOf('/');
  return (
    <div
      tabIndex={0}
      className={cx('group flex h-7 cursor-pointer items-center gap-2 px-3', selected ? 'bg-accent-soft' : 'hover:bg-panel')}
      onClick={onSelect}
      onContextMenu={onContextMenu}
      onKeyDown={onContextMenu}
      onPointerDown={draggable.onPointerDown}
    >
      <StatusDot letter={STATUS[kind].letter} className={STATUS[kind].className} />
      <span className="min-w-0 flex-1 truncate" title={change.origPath ? `${change.origPath} → ${change.path}` : change.path}>
        {slash >= 0 && <span className="text-faint">{change.path.slice(0, slash + 1)}</span>}
        {change.path.slice(slash + 1)}
      </span>
      <Button
        small
        variant="ghost"
        icon={action.icon}
        title={action.title}
        className="opacity-0 group-hover:opacity-100"
        onClick={(e) => {
          e.stopPropagation();
          action.run();
        }}
      />
    </div>
  );
}

export function WorkingCopy({
  project,
  status,
  identity,
  repoIdentity,
}: {
  project: Project;
  status: RepoStatus;
  identity?: Identity;
  repoIdentity?: RepoIdentity | null;
}) {
  const { api, snapshot, busy } = useApp();
  const openMenu = useContextMenu();
  const { overview, act, operate } = useRepo();
  const operation = overview?.operation;
  const conclude = operation ? CONCLUDE[operation.kind] : undefined;
  const keepsMessage = operation?.kind === 'rebase';
  const { git, editor } = snapshot.settings;
  const [selection, setSelection] = useState<Selection | null>(null);
  const [{ diff, lines }, setShown] = useState(NOTHING_SHOWN);
  const ctx = useActionContext();
  const [message, setMessage] = useState('');
  const [amend, setAmend] = useState(false);

  const staged = useMemo(
    () => status.changes.filter((c) => c.index !== 'unmodified' && c.worktree !== 'untracked' && !c.conflict),
    [status],
  );
  const unstaged = useMemo(() => status.changes.filter((c) => c.worktree !== 'unmodified' && !c.conflict), [status]);
  const conflicts = useMemo(() => status.changes.filter((c) => c.conflict), [status]);
  const selectedConflict = conflicts.some((c) => c.path === selection?.path);
  const selectedChange = status.changes.find((c) => c.path === selection?.path);
  const submodule = selectedChange?.submodule && overview?.submodules.find((s) => s.path === selectedChange.path);

  // Offers Git's own message for the step, and takes it back when the step is over, unless the user has written something.
  const prepared = conclude ? preparedMessage(operation?.message) : '';
  const lastPrepared = useRef('');
  useEffect(() => {
    const previous = lastPrepared.current;
    lastPrepared.current = prepared;
    setMessage((current) => (current === previous ? prepared : current));
  }, [prepared]);

  // Without a Balzar identity the commit is still authored by whatever Git resolves for this folder.
  const resolved = describeRepoIdentity(repoIdentity ?? null);
  const author = identity
    ? `${identity.userName} <${identity.userEmail}>${identity.signing !== 'none' ? ' · signed' : ''}`
    : resolved
      ? `${resolved}${signsCommits(repoIdentity ?? null) ? ' · signed' : ''}`
      : 'No Git identity for this folder';

  useEffect(() => {
    // Lines are picked by position, so a different diff drops them.
    const setDiff = (text: string) => setShown((shown) => (shown.diff === text ? shown : { diff: text, lines: NO_LINES }));
    if (!selection) return setDiff('');
    let live = true;
    api.fileDiff(project.id, selection.path, selection.staged).then(
      (text) => live && setDiff(text),
      () => live && setDiff(''),
    );
    return () => {
      live = false;
    };
  }, [api, project.id, selection, status]);

  const discard = async (path: string) => {
    if (
      !git.discardWithoutAsking &&
      !(await confirmAction(
        `Discard all local changes to ${path}? Undo brings them back only until you close Balzar.`,
        'Discard changes',
        'Discard',
      ))
    ) {
      return;
    }
    await act(() => api.discard(project.id, [path]), 'Changes discarded');
  };

  const untracked = selection !== null && unstaged.some((c) => c.path === selection.path && c.worktree === 'untracked');
  const picker: LinePicker | undefined =
    selection && !selectedConflict && !untracked
      ? {
          lines,
          onChange: (next) => setShown({ diff, lines: next }),
          target: (picked, hunk = false) => ({
            kind: 'lines',
            selection: { path: selection.path, diff, lines: picked },
            staged: selection.staged,
            hunk,
          }),
        }
      : undefined;

  /** Runs an action on the picked lines; false when there are none, and the key is for the file. */
  const onPickedLines = (id: 'lines.stage' | 'lines.unstage' | 'lines.discard'): boolean => {
    if (!picker || !ctx || lines.size === 0) return false;
    const target = picker.target([...lines]);
    const action = linesActions.find((a) => a.id === id && a.visible?.(target, ctx.facts));
    if (!busy) void action?.run?.(target, ctx);
    return true;
  };

  const discardSelection = () => {
    if (onPickedLines('lines.discard')) return;
    if (selection && !selection.staged && !selectedConflict && !submodule) void discard(selection.path);
  };

  useHotkeys(
    {
      ' ': () => {
        if (!selection || selectedConflict || onPickedLines(selection.staged ? 'lines.unstage' : 'lines.stage')) return;
        void act(() => (selection.staged ? api.unstage(project.id, [selection.path]) : api.stage(project.id, [selection.path])));
      },
      Backspace: discardSelection,
      Delete: discardSelection,
      Escape: () => setShown({ diff, lines: NO_LINES }),
    },
    status.changes.length > 0,
  );

  const workingCopyDrop = useDropTarget({ kind: 'working-copy' });
  const unstagedDrop = useDropTarget({ kind: 'unstaged-area' });
  const stagedDrop = useDropTarget({ kind: 'staged-area' });

  const commit = async () => {
    if (conclude) {
      const outcome = await operate(conclude, () => api.continueOperation(project.id, message));
      if (outcome) setSelection(null);
      return;
    }
    const empty = staged.length === 0 && !amend;
    if (
      empty &&
      git.confirmEmptyCommits &&
      !(await confirmAction('Nothing is staged. Create an empty commit?', 'Empty commit', 'Commit'))
    ) {
      return;
    }
    const done = await act(
      async () => {
        await api.commit(project.id, message, amend, empty);
        return true;
      },
      amend ? 'Commit amended' : 'Committed',
    );
    if (done) {
      setMessage('');
      setAmend(false);
      setSelection(null);
    }
  };

  if (status.changes.length === 0) {
    return (
      <Empty icon="check" title="Working copy is clean">
        <span>Nothing to commit. Changes you make in {project.name} will show up here.</span>
      </Empty>
    );
  }

  const stagedCount = staged.length;

  return (
    <Split data-drop-id={workingCopyDrop['data-drop-id']} className={cx(workingCopyDrop.active && 'ring-2 ring-accent ring-inset')}>
      <Pane>
        <ConflictSection
          conflicts={conflicts}
          selectedPath={selection?.path ?? null}
          onSelect={(path) => setSelection({ path, staged: false })}
        />
        <PaneHeader>
          Unstaged <Badge>{unstaged.length}</Badge>
          <span className="flex-1" />
          <Button
            small
            disabled={!unstaged.length}
            onClick={() =>
              act(() =>
                api.stage(
                  project.id,
                  unstaged.map((c) => c.path),
                ),
              )
            }
          >
            Stage all
          </Button>
          <Button
            small
            variant="danger"
            disabled={!selection || selection.staged || selectedConflict || submodule !== undefined}
            title="Discard changes of the selected file"
            onClick={() => selection && discard(selection.path)}
          >
            Discard
          </Button>
        </PaneHeader>
        <PaneScroll
          data-drop-id={unstagedDrop['data-drop-id']}
          className={cx(
            unstagedDrop.active && 'ring-2 ring-accent ring-inset',
            unstagedDrop.compatible && 'ring-1 ring-accent/40 ring-inset',
          )}
        >
          {unstaged.map((c) => (
            <FileRow
              key={`u:${c.path}`}
              change={c}
              kind={c.worktree}
              staged={false}
              selected={selection?.path === c.path && !selection.staged}
              action={{ icon: 'plus', title: 'Stage', run: () => act(() => api.stage(project.id, [c.path])) }}
              onSelect={() => setSelection({ path: c.path, staged: false })}
              onContextMenu={openMenu({ kind: 'wc-file', change: c, staged: false })}
            />
          ))}
        </PaneScroll>
        <PaneHeader bordered>
          Staged <Badge tone="accent">{stagedCount}</Badge>
          <span className="flex-1" />
          <Button
            small
            disabled={!stagedCount}
            onClick={() =>
              act(() =>
                api.unstage(
                  project.id,
                  staged.map((c) => c.path),
                ),
              )
            }
          >
            Unstage all
          </Button>
        </PaneHeader>
        <PaneScroll
          data-drop-id={stagedDrop['data-drop-id']}
          className={cx(stagedDrop.active && 'ring-2 ring-accent ring-inset', stagedDrop.compatible && 'ring-1 ring-accent/40 ring-inset')}
        >
          {staged.map((c) => (
            <FileRow
              key={`s:${c.path}`}
              change={c}
              kind={c.index}
              staged={true}
              selected={selection?.path === c.path && selection.staged}
              action={{ icon: 'back', title: 'Unstage', run: () => act(() => api.unstage(project.id, [c.path])) }}
              onSelect={() => setSelection({ path: c.path, staged: true })}
              onContextMenu={openMenu({ kind: 'wc-file', change: c, staged: true })}
            />
          ))}
        </PaneScroll>
        <div className="shrink-0 border-t border-line bg-raised p-3">
          <div className="mb-2 flex items-center gap-2 text-xs text-muted">
            <Icon name="user" size={14} />
            <span className="truncate">{author}</span>
          </div>
          <textarea
            className={cx(inputClass, 'min-h-[70px] resize-y read-only:text-muted')}
            readOnly={keepsMessage}
            title={keepsMessage ? 'A rebased commit keeps its message' : undefined}
            placeholder="Commit message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={3}
          />
          <MessageHints message={message} editor={editor} />
          <div className="mt-2 flex items-center gap-2">
            {!operation && (
              <Checkbox checked={amend} onChange={setAmend}>
                Amend last commit
              </Checkbox>
            )}
            <span className="flex-1" />
            <Button
              variant="primary"
              icon="check"
              disabled={busy || conflicts.length > 0 || (!message.trim() && !amend && !keepsMessage)}
              title={conflicts.length > 0 ? 'Resolve every conflict first' : undefined}
              onClick={commit}
            >
              {conclude ?? `Commit${stagedCount > 0 ? ` ${stagedCount} file${stagedCount === 1 ? '' : 's'}` : ''}`}
            </Button>
          </div>
        </div>
      </Pane>
      <Pane>
        <PaneHeader>
          <span className="truncate font-mono">{selection?.path ?? 'Diff'}</span>
          {selection && (
            <Badge tone={selectedConflict ? 'danger' : undefined}>
              {selectedConflict ? 'conflict' : selection.staged ? 'staged' : 'unstaged'}
            </Badge>
          )}
        </PaneHeader>
        <PaneScroll>
          {submodule && selection && <SubmoduleNote change={selectedChange!} submodule={submodule} staged={selection.staged} />}
          <FileDiff text={diff} picker={picker} empty={selection ? 'No textual changes' : 'Select a file to see its changes'} />
        </PaneScroll>
      </Pane>
    </Split>
  );
}
