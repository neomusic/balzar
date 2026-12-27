import { useState } from 'react';
import type { SwitchTarget } from '../../../shared/model';
import { Button, Field, Modal, inputClass } from '../../components';
import { useRepo } from '../RepoProvider';

export const CheckoutDialog = ({ onClose }: { onClose: () => void }) => {
  const { overview, requestSwitch } = useRepo();
  const [value, setValue] = useState('');
  const branches = overview?.branches ?? [];
  const tags = overview?.tags ?? [];

  const targetOf = (name: string): SwitchTarget => {
    if (branches.some((b) => b.name === name)) return { kind: 'branch', name };
    return { kind: 'commit', rev: tags.includes(name) ? `refs/tags/${name}` : name };
  };

  const submit = () => {
    const name = value.trim();
    if (!name) return;
    onClose();
    void requestSwitch(targetOf(name));
  };

  return (
    <Modal
      title="Checkout"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!value.trim()} onClick={submit}>
            Checkout
          </Button>
        </>
      }
    >
      <Field label="Branch, tag or commit" hint="Tags and commits are checked out detached, without a branch.">
        <input
          autoFocus
          list="checkout-refs"
          className={`${inputClass} font-mono`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          placeholder="main, v1.0 or 3f2a1c9"
        />
        <datalist id="checkout-refs">
          {[...branches.map((b) => b.name), ...tags].map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </Field>
    </Modal>
  );
};
