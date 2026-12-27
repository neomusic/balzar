import { useState } from 'react';
import type { Branch } from '../../../shared/model';
import { Button, Checkbox, Modal } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';
import { CommitList } from './CommitList';
import { usePreview } from './usePreview';

export const DeleteBranchDialog = ({ branch, onClose }: { branch: Branch; onClose: () => void }) => {
  const { api, busy } = useApp();
  const { project, act, view, setView } = useRepo();
  const { name, remote } = branch;
  const [withUpstream, setWithUpstream] = useState(false);
  const { preview, error } = usePreview(() => api.previewDeleteBranch(project.id, name, remote), `${name}\n${remote}`);
  const lost = (withUpstream ? preview?.lostWithUpstream : preview?.lost) ?? [];

  const remove = async () => {
    if (!preview) return;
    onClose();
    if (view.kind === 'history' && view.ref === name) setView({ kind: 'history' });
    const { upstream } = preview;
    // The remote one goes first: if the server refuses, nothing has been deleted yet.
    if (remote || (withUpstream && upstream)) {
      const target = remote ? name : upstream!;
      const done = await act(async () => {
        await api.deleteRemoteBranch(project.id, target);
        return true;
      }, `Deleted ${target}`);
      if (!done) return;
    }
    if (!remote) await act(() => api.deleteBranch(project.id, name), `Deleted ${name}`);
  };

  return (
    <Modal
      title={`Delete ${name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={busy || !preview} onClick={remove}>
            Delete
          </Button>
        </>
      }
    >
      {error && <p className="m-0 text-danger">{error}</p>}
      {!preview && !error && <p className="m-0 text-faint">Checking…</p>}
      {remote && <p className="mt-0 mb-3">This deletes the branch on the remote, for everyone.</p>}
      {preview?.upstream && (
        <div className="mb-3">
          <Checkbox checked={withUpstream} onChange={setWithUpstream}>
            {`Also delete ${preview.upstream}, for everyone`}
          </Checkbox>
        </div>
      )}
      {preview && lost.length === 0 && <p className="m-0 text-muted">All its commits are on other branches or tags too.</p>}
      {lost.length > 0 && (
        <>
          <p className="mt-0 mb-2 text-warning">
            {lost.length === 1
              ? 'This commit is on no other branch or tag:'
              : `These ${lost.length} commits are on no other branch or tag:`}
          </p>
          <CommitList commits={lost} />
        </>
      )}
    </Modal>
  );
};
