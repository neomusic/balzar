import { useState } from 'react';
import type { Branch } from '../../../shared/model';
import { mainRemote } from '../../actions/tag';
import { Button, Checkbox, Field, Modal, inputClass } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';

export const PushDialog = ({ branch, onClose }: { branch: Branch; onClose: () => void }) => {
  const { api, busy } = useApp();
  const { project, overview, network } = useRepo();
  const remotes = overview?.remotes.map((r) => r.name) ?? [];
  const tracked = remotes.find((r) => branch.upstream?.startsWith(`${r}/`));
  const [remote, setRemote] = useState(tracked ?? (overview && mainRemote(overview)) ?? '');
  const [name, setName] = useState(tracked ? branch.upstream!.slice(tracked.length + 1) : branch.name);
  const [setsUpstream, setSetsUpstream] = useState(!branch.upstream);
  const destination = `${remote}/${name.trim()}`;
  const known = overview?.branches.some((b) => b.remote && b.name === destination);
  const valid = !!remote && !!name.trim() && !busy;

  const push = async () => {
    if (!valid) return;
    onClose();
    const setUpstream = setsUpstream && destination !== branch.upstream;
    await network('Push', () => api.pushTo(project.id, { branch: branch.name, remote, remoteBranch: name.trim(), setUpstream }));
  };

  return (
    <Modal
      title={`Push ${branch.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={push}>
            Push
          </Button>
        </>
      }
    >
      <Field label="Remote">
        <select className={inputClass} value={remote} onChange={(e) => setRemote(e.target.value)}>
          {remotes.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </Field>
      <Field label="Branch on the remote" hint={known ? `Updates ${destination}` : `Creates ${destination}`}>
        <input
          autoFocus
          className={`${inputClass} font-mono`}
          value={name}
          onChange={(e) => setName(e.target.value.replace(/\s+/g, '-'))}
          onKeyDown={(e) => e.key === 'Enter' && void push()}
        />
      </Field>
      {destination !== branch.upstream && (
        <Checkbox checked={setsUpstream} onChange={setSetsUpstream}>
          {`Pull from and push to ${destination} from now on`}
        </Checkbox>
      )}
    </Modal>
  );
};
