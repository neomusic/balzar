import { useState } from 'react';
import type { DirtyStrategy, SwitchPreview, SwitchTarget } from '../../../shared/model';
import { describeTarget } from '../../../shared/switchTarget';
import { Button, Field, Modal, inputClass } from '../../components';
import { useApp } from '../../context';
import { useRepo, type RepoDialog } from '../RepoProvider';

const MAX_ORPHANS_SHOWN = 5;

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

const Choice = ({ checked, onSelect, label, hint }: { checked: boolean; onSelect: () => void; label: string; hint: string }) => (
  <label className="flex cursor-pointer items-start gap-2.5">
    <input type="radio" name="dirty-strategy" className="mt-[3px] accent-accent" checked={checked} onChange={onSelect} />
    <span>
      {label}
      <span className="block text-[11.5px] text-faint">{hint}</span>
    </span>
  </label>
);

export const SwitchDialog = ({
  target,
  preview,
  blocked,
  then,
  onClose,
}: {
  target: SwitchTarget;
  preview: SwitchPreview;
  /** Git already refused to carry the changes along. */
  blocked: boolean;
  then?: RepoDialog;
  onClose: () => void;
}) => {
  const { api, busy } = useApp();
  const { project, overview, act, runSwitch } = useRepo();
  const [strategy, setStrategy] = useState<DirtyStrategy>('stash');
  const [rescueBranch, setRescueBranch] = useState('');
  const { orphaned } = preview;
  const asksAboutChanges = preview.dirty || blocked;

  const confirm = async () => {
    const name = rescueBranch.trim();
    if (name) {
      const created = await act(async () => {
        await api.createBranch(project.id, name, false);
        return true;
      }, `Created ${name}`);
      if (!created) return;
    }
    onClose();
    await runSwitch(target, asksAboutChanges ? strategy : 'bring', then);
  };

  return (
    <Modal
      title={`Switch to ${describeTarget(target)}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={confirm}>
            {asksAboutChanges && strategy === 'stash' ? 'Stash and switch' : 'Switch'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {asksAboutChanges && (
          <div className="flex flex-col gap-2.5">
            <p className="m-0">
              {blocked
                ? 'Some of your uncommitted changes would be overwritten, so Git cannot bring them along.'
                : `You have uncommitted changes in ${plural(overview?.status.changes.length ?? 0, 'file')}.`}
            </p>
            <Choice
              checked={strategy === 'stash'}
              onSelect={() => setStrategy('stash')}
              label="Stash them and switch"
              hint="Untracked files included. Apply the stash whenever you want them back."
            />
            {!blocked && (
              <Choice
                checked={strategy === 'bring'}
                onSelect={() => setStrategy('bring')}
                label="Bring them along"
                hint="Only works if none of those files differ between the two commits."
              />
            )}
          </div>
        )}
        {orphaned.length > 0 && (
          <div>
            <p className="mt-0 mb-2 text-warning">
              {`${plural(orphaned.length, 'commit')} made here ${orphaned.length === 1 ? 'is' : 'are'} not on any branch and will be hard to find again.`}
            </p>
            <ul className="m-0 mb-3 list-none p-0">
              {orphaned.slice(0, MAX_ORPHANS_SHOWN).map((c) => (
                <li key={c.hash} className="flex gap-2.5">
                  <span className="font-mono text-xs text-faint">{c.shortHash}</span>
                  <span className="truncate">{c.subject}</span>
                </li>
              ))}
              {orphaned.length > MAX_ORPHANS_SHOWN && <li className="text-faint">{`and ${orphaned.length - MAX_ORPHANS_SHOWN} more`}</li>}
            </ul>
            <Field label="Keep them on a new branch" hint="Leave empty to switch without keeping them.">
              <input
                className={`${inputClass} font-mono`}
                value={rescueBranch}
                onChange={(e) => setRescueBranch(e.target.value.replace(/\s+/g, '-'))}
                placeholder="feature/my-change"
              />
            </Field>
          </div>
        )}
      </div>
    </Modal>
  );
};
