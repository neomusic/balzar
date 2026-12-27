import { useState } from 'react';
import { Button, Checkbox, Field, Modal, inputClass } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';

/** Stashes everything, or only `paths`. */
export const StashDialog = ({ paths, onClose }: { paths?: string[]; onClose: () => void }) => {
  const { api, snapshot, busy } = useApp();
  const { project, overview, act } = useRepo();
  const [message, setMessage] = useState('');
  const [untracked, setUntracked] = useState(snapshot.settings.git.stashIncludeUntracked);
  const [keepIndex, setKeepIndex] = useState(false);

  const changes = overview?.status.changes ?? [];
  const newFiles = changes.filter((c) => c.worktree === 'untracked').length;
  const staged = changes.some((c) => c.index !== 'unmodified' && c.worktree !== 'untracked');
  const includeUntracked = untracked || paths !== undefined;
  const nothing = !includeUntracked && changes.length === newFiles;

  const stash = async () => {
    onClose();
    await act(() => api.stashSave(project.id, { message, includeUntracked, keepIndex, paths }), 'Changes stashed');
  };

  return (
    <Modal
      title={paths ? `Stash ${paths.length === 1 ? paths[0] : `${paths.length} files`}` : 'Stash changes'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || nothing} onClick={stash}>
            Stash
          </Button>
        </>
      }
    >
      <Field label="Message">
        <input
          autoFocus
          className={inputClass}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !nothing && void stash()}
          placeholder="What you were working on"
        />
      </Field>
      <div className="flex flex-col items-start gap-2">
        {!paths && newFiles > 0 && (
          <Checkbox checked={untracked} onChange={setUntracked}>
            {`Include ${newFiles === 1 ? 'the new file' : `the ${newFiles} new files`}`}
          </Checkbox>
        )}
        {!paths && staged && (
          <Checkbox checked={keepIndex} onChange={setKeepIndex}>
            Leave staged changes in the working copy too
          </Checkbox>
        )}
        {nothing && <span className="text-[11.5px] text-muted">There are only new files, so without them there is nothing to stash.</span>}
      </div>
    </Modal>
  );
};
