import { useState } from 'react';
import type { Branch } from '../../../shared/model';
import { Button, Field, Modal, inputClass } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';
import { RefNameField, useRefName } from './RefNameField';

/** Opens a branch in a folder of its own: this one, or a new one that starts from it. */
export const WorktreeDialog = ({ branch, name: initialName, onClose }: { branch: Branch; name: string; onClose: () => void }) => {
  const { api, attempt, busy } = useApp();
  const { project, overview, act, openFolder } = useRepo();
  const openIn = (name: string) => overview?.worktrees.find((w) => w.branch === name)?.path;
  const [name, setName] = useState(openIn(initialName) === undefined ? initialName : '');
  const [typedPath, setPath] = useState<string | null>(null);

  const existing = overview?.branches.some((b) => !b.remote && b.name === name) ?? false;
  const elsewhere = openIn(name);
  // A branch that exists is a fine answer here, so Git only has to look at new names.
  const { problem, ready } = useRefName('branch', existing ? '' : name);
  const nameProblem = elsewhere !== undefined ? `Already open in ${elsewhere}` : existing ? null : problem;

  const [, parent = '', folder = ''] = /^(.*[\\/])([^\\/]+)[\\/]*$/.exec(project.path) ?? [];
  const path = typedPath ?? (name ? `${parent}${folder}-${name.replaceAll('/', '-')}` : '');
  const valid = (existing ? elsewhere === undefined : ready) && !!path.trim() && !busy;

  const choose = async () => {
    const chosen = await attempt(() => api.chooseDirectory());
    if (chosen) setPath(`${chosen.replace(/[\\/]+$/, '')}/${folder}-${name.replaceAll('/', '-')}`);
  };

  const create = async () => {
    if (!valid) return;
    onClose();
    const target = path.trim();
    const created = await act(async () => {
      await api.addWorktree(project.id, target, name, existing ? undefined : branch.name);
      return true;
    }, `${name} is now open in ${target}`);
    if (created) await openFolder(target);
  };

  return (
    <Modal
      title="Open in a new worktree"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={create}>
            Create worktree
          </Button>
        </>
      }
    >
      <p className="mt-0 mb-4 text-muted">
        A worktree is a second folder of this repository with another branch checked out, so you can work on both without stashing.
      </p>
      <RefNameField
        label="Branch"
        name={name}
        onChange={setName}
        onSubmit={() => void create()}
        problem={nameProblem}
        placeholder="hotfix"
      />
      {name && !existing && !nameProblem && <p className="mt-0 mb-3 text-[11.5px] text-muted">{`Creates ${name} from ${branch.name}.`}</p>}
      <Field label="Folder">
        <div className="flex gap-2">
          <input
            className={`${inputClass} font-mono text-xs`}
            value={path}
            onChange={(e) => setPath(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void create()}
          />
          <Button onClick={choose}>Choose…</Button>
        </div>
      </Field>
    </Modal>
  );
};
