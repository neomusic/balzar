import { useState } from 'react';
import type { Branch } from '../../../shared/model';
import { Button, Modal } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';
import { RefNameField, useRefName } from './RefNameField';

export const RenameBranchDialog = ({ branch, onClose }: { branch: Branch; onClose: () => void }) => {
  const { api, busy } = useApp();
  const { project, act, view, setView } = useRepo();
  const [name, setName] = useState(branch.name);
  const { problem, ready } = useRefName('branch', name, branch.name);

  const rename = async () => {
    if (!ready || busy) return;
    onClose();
    if (view.kind === 'history' && view.ref === branch.name) setView({ kind: 'history' });
    await act(() => api.renameBranch(project.id, branch.name, name), `Renamed to ${name}`);
  };

  return (
    <Modal
      title={`Rename ${branch.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready || busy} onClick={rename}>
            Rename
          </Button>
        </>
      }
    >
      <RefNameField label="Branch name" name={name} onChange={setName} onSubmit={() => void rename()} problem={problem} />
      {branch.upstream && <p className="m-0 text-muted">{`${branch.upstream} keeps its name, and this branch goes on tracking it.`}</p>}
    </Modal>
  );
};
