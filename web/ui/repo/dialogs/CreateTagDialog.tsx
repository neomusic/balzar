import { useState } from 'react';
import { Button, Checkbox, Field, Modal, inputClass } from '../../components';
import { useApp } from '../../context';
import { RefInput } from '../RefInput';
import { useRepo } from '../RepoProvider';
import { mainRemote } from '../../actions/tag';
import { RefNameField, useRefName } from './RefNameField';

export const CreateTagDialog = ({ target: initialTarget, onClose }: { target: string; onClose: () => void }) => {
  const { api, busy } = useApp();
  const { project, overview, act } = useRepo();
  const [name, setName] = useState('');
  const [target, setTarget] = useState(initialTarget);
  const [message, setMessage] = useState('');
  const [push, setPush] = useState(false);
  const { problem, ready } = useRefName('tag', name);
  const remote = overview ? mainRemote(overview) : null;
  const valid = ready && !!target.trim() && !busy;

  const create = async () => {
    if (!valid) return;
    onClose();
    const created = await act(async () => {
      await api.createTag(project.id, { name, target: target.trim(), message });
      return true;
    }, `Created ${name}`);
    if (created && push && remote) await act(() => api.pushTag(project.id, remote, name), `Pushed ${name} to ${remote}`);
  };

  return (
    <Modal
      title="Create tag"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={create}>
            Create tag
          </Button>
        </>
      }
    >
      <RefNameField label="Tag name" name={name} onChange={setName} onSubmit={() => void create()} problem={problem} placeholder="v1.2.0" />
      <Field label="Commit">
        <RefInput value={target} onChange={setTarget} onSubmit={() => void create()} />
      </Field>
      <Field label="Message" hint="With a message, the tag also records who made it and when, and is signed if your identity signs.">
        <textarea
          className={`${inputClass} resize-y`}
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Optional"
        />
      </Field>
      {remote && (
        <Checkbox checked={push} onChange={setPush}>
          {`Push it to ${remote}`}
        </Checkbox>
      )}
    </Modal>
  );
};
