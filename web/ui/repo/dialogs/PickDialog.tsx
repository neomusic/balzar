import { useState } from 'react';
import type { Commit } from '../../../shared/model';
import { Button, Checkbox, Field, Modal, Select } from '../../components';
import { useApp } from '../../context';
import { useRepo } from '../RepoProvider';
import { CommitList } from './CommitList';
import { usePreview } from './usePreview';

const LABELS = { 'cherry-pick': 'Cherry-pick', revert: 'Revert' } as const;

const parentLabel = (parent: number) =>
  parent === 1 ? 'Parent 1, the branch it was merged into' : `Parent ${parent}, a branch that was merged`;

export const PickDialog = ({
  action,
  commits,
  branch,
  noCommit: startsWithoutCommit = false,
  conflicts,
  onClose,
}: {
  action: 'cherry-pick' | 'revert';
  commits: Commit[];
  /** Where a cherry-pick goes; the current branch when missing. */
  branch?: string;
  noCommit?: boolean;
  /** Files that stopped a first attempt on a branch that is not checked out. */
  conflicts?: string[];
  onClose: () => void;
}) => {
  const { api, busy } = useApp();
  const { project, overview, act, operate, requestSwitch, setDialog, setView } = useRepo();
  const current = overview?.status.branch ?? '';
  const [target, setTarget] = useState(branch ?? current);
  const [noCommit, setNoCommit] = useState(startsWithoutCommit);
  const [recordOrigin, setRecordOrigin] = useState(false);
  const [mainline, setMainline] = useState(1);

  const picking = action === 'cherry-pick';
  const elsewhere = picking && target !== current;
  const single = commits.length === 1;
  const merges = commits.filter((c) => c.parents.length > 1);
  const mixed = merges.length > 0 && merges.length < commits.length;
  const parents = Math.min(...merges.map((c) => c.parents.length));

  const { preview: containing } = usePreview(
    picking ? () => Promise.all(commits.map((c) => api.branchesContaining(project.id, c.hash))) : null,
    commits.map((c) => c.hash).join(),
  );
  const alreadyThere = !noCommit && target !== '' && containing !== null && containing.every((names) => names.includes(target));

  const run = async () => {
    onClose();
    const hashes = commits.map((c) => c.hash);
    const options = { recordOrigin, noCommit: noCommit && !elsewhere, ...(merges.length ? { mainline } : {}) };
    if (elsewhere) {
      const outcome = await act(
        () => api.cherryPickOnto(project.id, target, hashes, options),
        (result) => (result.kind === 'completed' ? `Cherry-picked onto ${target}` : null),
      );
      if (outcome?.kind === 'needs-checkout') setDialog({ kind: 'pick', action, commits, branch: target, conflicts: outcome.conflicts });
      return;
    }
    await operate(LABELS[action], () => (picking ? api.cherryPick(project.id, hashes, options) : api.revert(project.id, hashes, options)));
    if (options.noCommit) setView({ kind: 'changes' });
  };

  const checkoutFirst = () => {
    onClose();
    void requestSwitch({ kind: 'branch', name: target }, { kind: 'pick', action, commits, branch: target });
  };

  const title = `${LABELS[action]} ${single ? commits[0]!.shortHash : `${commits.length} commits`}`;

  if (conflicts) {
    return (
      <Modal
        title={title}
        onClose={onClose}
        footer={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={checkoutFirst}>
              Check out {target}
            </Button>
          </>
        }
      >
        <p className="mt-0 mb-2 text-warning">{`This conflicts with ${target} in:`}</p>
        <ul className="mt-0 mb-3 list-none p-0 font-mono text-xs">
          {conflicts.map((path) => (
            <li key={path} className="truncate">
              {path}
            </li>
          ))}
        </ul>
        <p className="m-0 text-muted">{`${target} was left as it was. Check it out to cherry-pick there and resolve the conflicts.`}</p>
      </Modal>
    );
  }

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || mixed || alreadyThere} onClick={run}>
            {noCommit && !elsewhere ? 'Apply changes' : LABELS[action]}
          </Button>
        </>
      }
    >
      <div className="mb-4">
        <CommitList commits={commits} />
      </div>
      {picking && (
        <Field
          label="Onto"
          hint={
            alreadyThere
              ? `${target} already has ${single ? 'this commit' : 'these commits'}.`
              : elsewhere
                ? 'Your working copy stays as it is.'
                : undefined
          }
        >
          <Select value={target} onChange={(e) => setTarget(e.target.value)}>
            {!current && <option value="">HEAD (detached)</option>}
            {overview?.branches
              .filter((b) => !b.remote)
              .map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name}
                </option>
              ))}
          </Select>
        </Field>
      )}
      {mixed && <p className="m-0 text-warning">Merge commits and ordinary commits need different options. Select only one kind.</p>}
      {merges.length > 0 && !mixed && (
        <Field
          label={picking ? 'Take the changes made since' : 'Go back to'}
          hint="A merge commit has several parents, so Git needs to know which one to compare it with."
        >
          <Select value={mainline} onChange={(e) => setMainline(Number(e.target.value))}>
            {Array.from({ length: parents }, (_, i) => i + 1).map((parent) => (
              <option key={parent} value={parent}>
                {parentLabel(parent)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <div className="flex flex-col items-start gap-2">
        {!elsewhere && (
          <Checkbox checked={noCommit} onChange={setNoCommit}>
            Stage the changes without committing
          </Checkbox>
        )}
        {picking && (elsewhere || !noCommit) && (
          <Checkbox checked={recordOrigin} onChange={setRecordOrigin}>
            Mention the original commit in the message
          </Checkbox>
        )}
      </div>
    </Modal>
  );
};
