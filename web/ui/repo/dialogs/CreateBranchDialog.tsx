import { useState } from 'react';
import { Button, Checkbox, Field, Modal } from '../../components';
import { useApp } from '../../context';
import { RefInput } from '../RefInput';
import { useRepo } from '../RepoProvider';
import { RefNameField, useRefName } from './RefNameField';

export const CreateBranchDialog = ({
  checkout,
  start: initialStart,
  name: initialName = '',
  onClose,
}: {
  checkout: boolean;
  start?: string;
  name?: string;
  onClose: () => void;
}) => {
  const { api, busy } = useApp();
  const { project, overview, act, requestSwitch } = useRepo();
  const status = overview?.status;
  const here = status?.branch ?? status?.head?.slice(0, 7) ?? '';
  const [name, setName] = useState(initialName);
  const [start, setStart] = useState(initialStart ?? here);
  const [checkoutNew, setCheckoutNew] = useState(checkout);
  const { problem, ready } = useRefName('branch', name);
  const from = start.trim();
  const fromHere = from === here;
  const valid = ready && (fromHere || !!from) && !busy;

  const create = async () => {
    if (!valid) return;
    onClose();
    // Elsewhere, uncommitted changes may be in the way: only the usual switch knows what to do with them.
    const switchLater = checkoutNew && !fromHere;
    const created = await act(
      async () => {
        await api.createBranch(project.id, { name, start: fromHere ? undefined : from, checkout: checkoutNew && fromHere });
        return true;
      },
      () => (switchLater ? null : checkoutNew ? `Switched to ${name}` : `Created ${name}`),
    );
    if (created && switchLater) await requestSwitch({ kind: 'branch', name });
  };

  return (
    <Modal
      title="Create branch"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={create}>
            Create branch
          </Button>
        </>
      }
    >
      <RefNameField
        label="Branch name"
        name={name}
        onChange={setName}
        onSubmit={() => void create()}
        problem={problem}
        placeholder="feature/my-change"
      />
      {here && (
        <Field label="Start from">
          <RefInput value={start} onChange={setStart} onSubmit={() => void create()} />
        </Field>
      )}
      <Checkbox checked={checkoutNew} onChange={setCheckoutNew}>
        Check out the new branch
      </Checkbox>
    </Modal>
  );
};
