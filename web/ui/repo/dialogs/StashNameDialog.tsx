import { useState } from 'react';
import type { Stash } from '../../../shared/model';
import { Button, Field, Modal, inputClass } from '../../components';
import { useApp } from '../../context';
import { cx } from '../../cx';
import { useRepo } from '../RepoProvider';

export const StashNameDialog = ({ stash, purpose, onClose }: { stash: Stash; purpose: 'branch' | 'rename'; onClose: () => void }) => {
  const { api, busy } = useApp();
  const { project, act, setView } = useRepo();
  const branching = purpose === 'branch';
  // Git puts "On main: " or "WIP on main: " in front.
  const [name, setName] = useState(branching ? '' : stash.message.replace(/^(WIP on|On) [^:]+: /, ''));
  const value = name.trim();

  const confirm = async () => {
    onClose();
    if (!branching) {
      await act(() => api.stashRename(project.id, stash.sha, value), 'Stash renamed');
      return;
    }
    const created = await act(async () => {
      await api.stashBranch(project.id, stash.sha, value);
      return true;
    }, `Switched to ${value}`);
    if (created) setView({ kind: 'changes' });
  };

  return (
    <Modal
      title={branching ? 'Create branch from stash' : 'Rename stash'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || !value} onClick={confirm}>
            {branching ? 'Create branch' : 'Rename'}
          </Button>
        </>
      }
    >
      <Field
        label={branching ? 'Branch name' : 'Message'}
        hint={
          branching ? 'It starts at the commit the stash was made on, so the stash always applies. The stash is then deleted.' : undefined
        }
      >
        <input
          autoFocus
          className={cx(inputClass, branching && 'font-mono')}
          value={name}
          onChange={(e) => setName(branching ? e.target.value.replace(/\s+/g, '-') : e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && value && void confirm()}
        />
      </Field>
    </Modal>
  );
};
