import { useState } from 'react';
import { Button, Checkbox, Field, Modal } from '../../components';
import { useApp } from '../../context';
import { RefInput } from '../RefInput';
import { useRepo } from '../RepoProvider';
import { CommitList } from './CommitList';
import { usePreview } from './usePreview';

const SIGNING_PROMPTS_WORTH_A_WARNING = 3;

const commits = (count: number) => `${count} commit${count === 1 ? '' : 's'}`;

export const RebaseDialog = ({ onto: initial, branch, onClose }: { onto: string; branch: string; onClose: () => void }) => {
  const { api, busy } = useApp();
  const { project, overview, identity, operate, requestSwitch } = useRepo();
  const dirty = overview?.status.changes.some((c) => c.worktree !== 'untracked') ?? false;
  const [onto, setOnto] = useState(initial);
  const [autostash, setAutostash] = useState(dirty);
  const [updateRefs, setUpdateRefs] = useState(false);
  const [rebaseMerges, setRebaseMerges] = useState(true);

  const name = onto.trim();
  const { preview, error } = usePreview(name ? () => api.previewRebase(project.id, name, branch) : null, `${name}\n${branch}`);
  const elsewhere = branch !== overview?.status.branch;
  const count = preview?.commits.length ?? 0;
  const relation = preview?.relation;

  const rebase = async () => {
    onClose();
    await operate('Rebase', () =>
      api.rebase(project.id, name, { autostash, updateRefs, rebaseMerges: rebaseMerges && (preview?.merges ?? 0) > 0 }),
    );
  };

  const checkoutFirst = () => {
    onClose();
    void requestSwitch({ kind: 'branch', name: branch }, { kind: 'rebase', onto: name, branch });
  };

  return (
    <Modal
      title={`Rebase ${branch}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {elsewhere && relation !== 'up-to-date' ? (
            <Button variant="primary" disabled={busy || !preview} onClick={checkoutFirst}>
              Check out {branch} to rebase
            </Button>
          ) : (
            <Button variant="primary" disabled={busy || !preview || relation === 'up-to-date'} onClick={rebase}>
              {relation === 'up-to-date' ? 'Already up to date' : relation === 'fast-forward' ? 'Fast-forward' : 'Rebase'}
            </Button>
          )}
        </>
      }
    >
      <Field label="Onto this branch, tag or commit">
        <RefInput autoFocus={!initial} value={onto} onChange={setOnto} />
      </Field>
      {error && <p className="m-0 text-danger">{error}</p>}
      {!preview && !error && name && <p className="m-0 text-faint">Checking…</p>}
      {relation === 'up-to-date' && <p className="m-0 text-muted">{`${branch} is already based on it.`}</p>}
      {relation === 'fast-forward' && <p className="m-0">{`${branch} has no commits of its own, so it just moves forward.`}</p>}
      {preview && relation === 'diverged' && (
        <div className="flex flex-col gap-4">
          <div>
            <p className="mt-0 mb-1.5">{`${commits(count)} will be rewritten:`}</p>
            <CommitList commits={preview.commits} />
          </div>
          {(preview.published > 0 || (preview.conflicts?.length ?? 0) > 0) && (
            <div className="flex flex-col gap-1.5 text-warning">
              {preview.published > 0 && (
                <span>{`${preview.published} of these commits ${preview.published === 1 ? 'is' : 'are'} already on a remote. You will need to force-push afterwards.`}</span>
              )}
              {(preview.conflicts?.length ?? 0) > 0 && (
                <span className="break-words">{`May conflict in ${preview.conflicts!.join(', ')}`}</span>
              )}
            </div>
          )}
          {!elsewhere && (
            <div className="flex flex-col items-start gap-2">
              {dirty && (
                <Checkbox checked={autostash} onChange={setAutostash}>
                  Stash my uncommitted changes during the rebase
                </Checkbox>
              )}
              {preview.merges > 0 && (
                <Checkbox checked={rebaseMerges} onChange={setRebaseMerges}>
                  {`Keep the ${preview.merges === 1 ? 'merge commit' : `${preview.merges} merge commits`} instead of flattening`}
                </Checkbox>
              )}
              {preview.stackedBranches.length > 0 && (
                <Checkbox checked={updateRefs} onChange={setUpdateRefs}>
                  {`Also move ${preview.stackedBranches.join(', ')}, stacked on this branch`}
                </Checkbox>
              )}
              {identity && identity.signing !== 'none' && count > SIGNING_PROMPTS_WORTH_A_WARNING && (
                <span className="text-[11.5px] text-muted">{`Every rewritten commit is signed again, so you may be asked to approve ${count} signatures.`}</span>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};
