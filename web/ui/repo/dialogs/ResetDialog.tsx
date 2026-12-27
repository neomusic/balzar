import { useState } from 'react';
import type { ResetMode } from '../../../shared/model';
import { Button, Field, Modal } from '../../components';
import { confirmAction } from '../../confirm';
import { useApp } from '../../context';
import { RefInput } from '../RefInput';
import { useRepo } from '../RepoProvider';
import { Choice } from './Choice';
import { CommitList } from './CommitList';
import { usePreview } from './usePreview';

const MAX_FILES_NAMED = 10;

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

const MODES: readonly { mode: ResetMode; label: string; hint: string }[] = [
  { mode: 'soft', label: 'Soft', hint: 'Leaves every file as it is, with the difference staged.' },
  { mode: 'mixed', label: 'Mixed', hint: 'Leaves every file as it is, with the difference unstaged.' },
  { mode: 'keep', label: 'Keep', hint: 'Files go back to that commit, but uncommitted changes stay. Refuses if the two collide.' },
  { mode: 'hard', label: 'Hard', hint: 'Files go back to that commit, and uncommitted changes are lost.' },
];

export const ResetDialog = ({ branch, target: initial, onClose }: { branch: string; target: string; onClose: () => void }) => {
  const { api, busy } = useApp();
  const { project, overview, act } = useRepo();
  const changed = overview?.status.changes.filter((c) => c.worktree !== 'untracked') ?? [];
  const [target, setTarget] = useState(initial);
  const [mode, setMode] = useState<ResetMode>(changed.length > 0 ? 'keep' : 'mixed');

  const name = target.trim();
  const { preview, error } = usePreview(name ? () => api.previewReset(project.id, branch, name) : null, `${name}\n${branch}`);
  const elsewhere = branch !== overview?.status.branch;
  // Resetting to where the branch already is still unstages or discards, but moving another branch there does nothing.
  const pointless = preview?.relation === 'same' && (elsewhere || changed.length === 0);

  const reset = async () => {
    if (!preview) return;
    if (!elsewhere && mode === 'hard' && changed.length > 0) {
      const named = changed.slice(0, MAX_FILES_NAMED).map((c) => c.path);
      const rest = changed.length > named.length ? [`and ${changed.length - named.length} more`] : [];
      const message = `Uncommitted changes in these files will be thrown away. Undo brings them back only until you close Balzar.\n\n${[...named, ...rest].join('\n')}`;
      if (!(await confirmAction(message, 'Discard uncommitted changes', 'Discard and reset'))) return;
    }
    onClose();
    await act(
      () => (elsewhere ? api.moveBranch(project.id, branch, preview.target) : api.reset(project.id, preview.target, mode)),
      `${branch} is now at ${preview.target.slice(0, 7)}`,
    );
  };

  return (
    <Modal
      title={`Reset ${branch}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant={!elsewhere && mode === 'hard' ? 'danger' : 'primary'} disabled={busy || !preview || pointless} onClick={reset}>
            Reset {branch}
          </Button>
        </>
      }
    >
      <Field label="To this branch, tag or commit">
        <RefInput autoFocus={!initial} value={target} onChange={setTarget} />
      </Field>
      {error && <p className="m-0 text-danger">{error}</p>}
      {!preview && !error && name && <p className="m-0 text-faint">Checking…</p>}
      {preview && (
        <div className="flex flex-col gap-4">
          {preview.relation === 'same' && <p className="m-0 text-muted">{`${branch} is already there.`}</p>}
          {preview.relation === 'forward' && <p className="m-0">{`${branch} moves forward by ${plural(preview.ahead, 'commit')}.`}</p>}
          {preview.relation === 'back' && (
            <div>
              <p className="mt-0 mb-1.5">
                {`${plural(preview.removed.length, 'commit')} will leave ${branch}${preview.ahead > 0 ? `, and ${plural(preview.ahead, 'other')} will join it` : ''}:`}
              </p>
              <CommitList commits={preview.removed} />
            </div>
          )}
          {(preview.orphaned > 0 || preview.published > 0) && (
            <div className="flex flex-col gap-1.5 text-warning">
              {preview.orphaned > 0 && (
                <span>
                  {`${preview.orphaned} of them ${preview.orphaned === 1 ? 'is' : 'are'} not on any other branch or tag, and only the reflog will still have ${preview.orphaned === 1 ? 'it' : 'them'}.`}
                </span>
              )}
              {preview.published > 0 && (
                <span>{`${preview.published} of them ${preview.published === 1 ? 'is' : 'are'} already on a remote. Pushing ${branch} there will need a force-push.`}</span>
              )}
            </div>
          )}
          {!elsewhere && !pointless && (
            <div className="flex flex-col gap-2.5">
              {MODES.map((m) => (
                <Choice
                  key={m.mode}
                  name="reset-mode"
                  checked={mode === m.mode}
                  onSelect={() => setMode(m.mode)}
                  label={m.label}
                  hint={m.hint}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};
