import { useState } from 'react';
import { Button, Checkbox, Field, Modal, inputClass } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';

export const CreateBranchDialog = ({ checkout, onClose }: { checkout: boolean; onClose: () => void }) => {
  const { api } = useApp();
  const { project, overview, act } = useRepo();
  const [name, setName] = useState('');
  const [checkoutNew, setCheckoutNew] = useState(checkout);
  const status = overview?.status;
  const start = status?.branch ?? status?.head?.slice(0, 7);

  return (
    <Modal
      title="Create branch"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!name.trim()}
            onClick={async () => {
              onClose();
              await act(
                () => api.createBranch(project.id, name.trim(), checkoutNew),
                checkoutNew ? `Switched to ${name.trim()}` : `Created ${name.trim()}`,
              );
            }}
          >
            Create branch
          </Button>
        </>
      }
    >
      <Field label="Branch name" hint={start ? `Starts from ${start}` : undefined}>
        <input
          autoFocus
          className={`${inputClass} font-mono`}
          value={name}
          onChange={(e) => setName(e.target.value.replace(/\s+/g, '-'))}
          placeholder="feature/my-change"
        />
      </Field>
      <Checkbox checked={checkoutNew} onChange={setCheckoutNew}>
        Check out the new branch
      </Checkbox>
    </Modal>
  );
};
