import { useState } from 'react';
import type { Branch } from '../../../shared/model';
import { Button, Field, Modal, inputClass } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';

export const UpstreamDialog = ({ branch, onClose }: { branch: Branch; onClose: () => void }) => {
  const { api, busy } = useApp();
  const { project, overview, act } = useRepo();
  const [upstream, setUpstream] = useState(branch.upstream ?? '');
  const remote = overview?.branches.filter((b) => b.remote).map((b) => b.name) ?? [];
  // The configured one may no longer exist.
  const options = branch.upstream && !remote.includes(branch.upstream) ? [branch.upstream, ...remote] : remote;

  const save = async () => {
    onClose();
    await act(
      () => api.setUpstream(project.id, branch.name, upstream || null),
      upstream ? `${branch.name} now tracks ${upstream}` : `${branch.name} no longer tracks a remote branch`,
    );
  };

  return (
    <Modal
      title={`Upstream of ${branch.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || upstream === (branch.upstream ?? '')} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <Field label="Remote branch" hint="Pull and push go here, and the ahead and behind counts compare with it.">
        <select autoFocus className={inputClass} value={upstream} onChange={(e) => setUpstream(e.target.value)}>
          <option value="">None</option>
          {options.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </Field>
    </Modal>
  );
};
