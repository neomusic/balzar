import { Button, Modal } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';
import { CommitList } from './CommitList';
import { usePreview } from './usePreview';

/** For a branch that has parted ways with its upstream, where an ordinary push is always refused. */
export const ForcePushDialog = ({ onClose }: { onClose: () => void }) => {
  const { api, busy } = useApp();
  const { project, network, operate } = useRepo();
  const { preview, error } = usePreview(() => api.previewForcePush(project.id), project.id);

  const pull = () => {
    onClose();
    void operate('Pull', () => api.pull(project.id));
  };

  const push = () => {
    if (!preview) return;
    onClose();
    void network('Push', () => api.forcePush(project.id, preview.lease));
  };

  const there = preview && `${preview.remote}/${preview.remoteBranch}`;
  const count = preview?.overwritten.length ?? 0;

  return (
    <Modal
      title={there ? `Push to ${there}` : 'Push'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {count > 0 && (
            <Button disabled={busy} onClick={pull}>
              Pull first
            </Button>
          )}
          <Button variant="danger" disabled={busy || !preview} onClick={push}>
            Force-push
          </Button>
        </>
      }
    >
      {error && <p className="m-0 text-danger">{error}</p>}
      {!preview && !error && <p className="m-0 text-faint">Checking…</p>}
      {preview && count > 0 && (
        <>
          <p className="mt-0 mb-2">{`${there} has ${count === 1 ? 'a commit' : `${count} commits`} that ${preview.branch} does not:`}</p>
          <div className="mb-3">
            <CommitList commits={preview.overwritten} />
          </div>
          <p className="mt-0 mb-2 text-muted">Pull to keep {count === 1 ? 'it' : 'them'}.</p>
          <p className="m-0 text-warning">
            {`If you rewrote this branch, for example with a rebase, force-push to replace ${count === 1 ? 'it' : 'them'} for everyone. Git refuses if somebody has pushed since your last fetch.`}
          </p>
        </>
      )}
      {preview && count === 0 && (
        <p className="m-0">{`${there} has nothing that ${preview.branch} lacks, so an ordinary push is enough.`}</p>
      )}
    </Modal>
  );
};
