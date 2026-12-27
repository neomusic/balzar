import { useState } from 'react';
import { Button, Modal } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';
import { Choice } from './Choice';
import { usePreview } from './usePreview';

const FILES_SHOWN = 12;

export const ApplyPatchDialog = ({ file, onClose }: { file: string; onClose: () => void }) => {
  const { api, busy, notify } = useApp();
  const { project, act, operate, setView } = useRepo();
  const { preview, error } = usePreview(() => api.previewPatch(project.id, file), file);
  const [chosen, setAsCommits] = useState(true);
  const commits = preview?.commits ?? 0;
  const asCommits = commits > 0 && chosen;

  const apply = async () => {
    onClose();
    if (asCommits) {
      await operate('Apply patch', () => api.applyPatchAsCommits(project.id, file));
      return;
    }
    const conflicts = await act(
      () => api.applyPatchAsChanges(project.id, file),
      (files) => (files.length ? null : 'Patch applied'),
    );
    if (!conflicts) return;
    setView({ kind: 'changes' });
    if (conflicts.length) notify('info', 'The patch conflicts with your files. Resolve them here.');
  };

  return (
    <Modal
      title={`Apply ${file.split(/[/\\]/).pop()}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || !preview} onClick={apply}>
            Apply
          </Button>
        </>
      }
    >
      {error && <p className="m-0 text-danger">{error}</p>}
      {!preview && !error && <p className="m-0 text-faint">Reading…</p>}
      {preview && (
        <div className="flex flex-col gap-3">
          {commits > 0 && (
            <div className="flex flex-col gap-2">
              <Choice
                name="mode"
                checked={asCommits}
                onSelect={() => setAsCommits(true)}
                label={commits === 1 ? 'As a commit' : `As ${commits} commits`}
                hint="Keeps the original author and message."
              />
              <Choice
                name="mode"
                checked={!asCommits}
                onSelect={() => setAsCommits(false)}
                label="As uncommitted changes"
                hint="Leaves the changes in the working copy for you to review and commit."
              />
            </div>
          )}
          <div className="flex flex-col gap-1 font-mono text-xs">
            {preview.files.slice(0, FILES_SHOWN).map((f, i) => (
              <div key={i} className="flex gap-3">
                <span className="min-w-0 flex-1 truncate">{f.path}</span>
                <span className="text-success">+{f.added}</span>
                <span className="text-danger">−{f.deleted}</span>
              </div>
            ))}
            {preview.files.length > FILES_SHOWN && <span className="text-faint">{`and ${preview.files.length - FILES_SHOWN} more`}</span>}
          </div>
        </div>
      )}
    </Modal>
  );
};
