import { useState } from 'react';
import type { Commit } from '../../../shared/model';
import { Button, Field, Modal, inputClass } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';
import { entriesOf, messageOf, type Step } from '../rewrite';
import { RewriteWarnings, useAutostash } from '../RewriteWarnings';
import { usePreview } from './usePreview';

const TEXT = {
  reword: { title: 'Change message of', button: 'Change message', label: 'Change message' },
  squash: { title: 'Squash', button: 'Squash', label: 'Squash' },
  drop: { title: 'Drop', button: 'Drop commit', label: 'Drop commit' },
} as const;

export const EditCommitDialog = ({
  action,
  commit,
  onClose,
}: {
  action: 'reword' | 'squash' | 'drop';
  commit: Commit;
  onClose: () => void;
}) => {
  const { api, busy } = useApp();
  const { project, operate } = useRepo();
  const autostash = useAutostash();
  // Squashing also rewrites the one before, which has to exist and not be a merge.
  const from = action === 'squash' ? commit.parents[0] : commit.hash;
  const { preview, error } = usePreview(from ? () => api.previewRewrite(project.id, from) : null, `${from}`);
  const [typed, setTyped] = useState<string | null>(null);
  const text = TEXT[action];

  const parent = action === 'squash' ? preview?.commits[0] : undefined;
  const suggested = parent ? `${messageOf(parent)}\n\n${messageOf(commit)}` : messageOf(commit);
  const message = typed ?? suggested;
  const only = action === 'drop' && preview?.commits.length === 1;
  const unchanged = action === 'reword' && message.trim() === suggested.trim();
  const ready = preview !== null && (action === 'drop' || !!message.trim()) && !unchanged && !busy;

  const run = async () => {
    if (!ready) return;
    onClose();
    const steps = preview.commits.map((c): Step => ({ commit: c, action: c.hash === commit.hash ? action : 'pick' }));
    const head = parent?.hash ?? commit.hash;
    await operate(text.label, () => api.rewrite(project.id, entriesOf(steps, { [head]: message }), { autostash, updateRefs: true }));
  };

  return (
    <Modal
      title={`${text.title} ${commit.shortHash}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant={action === 'drop' ? 'danger' : 'primary'} disabled={!ready} onClick={run}>
            {text.button}
          </Button>
        </>
      }
    >
      {!from && <p className="m-0 text-danger">This is the first commit, so there is none before it.</p>}
      {error && <p className="m-0 text-danger">{error}</p>}
      {from && !error && (
        <div className="flex flex-col gap-3">
          {action === 'drop' ? (
            <p className="m-0">{`"${commit.subject}" and its changes will be gone from this branch.`}</p>
          ) : (
            <Field label={parent ? `Message of ${parent.shortHash} and ${commit.shortHash} together` : 'Message'}>
              <textarea
                autoFocus
                className={`${inputClass} resize-y font-mono text-xs`}
                rows={7}
                disabled={action === 'squash' && !preview}
                value={message}
                onChange={(e) => setTyped(e.target.value)}
              />
            </Field>
          )}
          {only && <p className="m-0 text-muted">The branch goes back to the commit before it.</p>}
          {preview && <RewriteWarnings range={preview} movesStacked />}
        </div>
      )}
    </Modal>
  );
};
