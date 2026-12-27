import { useEffect, useState } from 'react';
import type { MergePreview, MergeStrategy } from '../../../shared/model';
import { Button, Checkbox, Field, Modal, Segmented, inputClass } from '../../components';
import { useApp } from '../../context';
import { cx } from '../../cx';
import { RefInput } from '../RefInput';
import { useRepo } from '../RepoProvider';

const PREVIEW_DELAY_MS = 150;
const MAX_PATHS_SHOWN = 6;

const STRATEGIES: readonly { value: MergeStrategy; label: string }[] = [
  { value: 'default', label: 'Default' },
  { value: 'no-ff', label: 'Merge commit' },
  { value: 'ff-only', label: 'Fast-forward only' },
  { value: 'squash', label: 'Squash' },
];

const commits = (count: number) => `${count} commit${count === 1 ? '' : 's'}`;

const PreviewText = ({ preview, into, strategy }: { preview: MergePreview; into: string; strategy: MergeStrategy }) => {
  const { relation, incoming, conflicts } = preview;
  if (relation === 'up-to-date') return <p className="m-0 text-muted">{into} already contains everything in it.</p>;
  if (relation === 'unrelated') return <p className="m-0 text-warning">The two histories have no commit in common.</p>;
  if (relation === 'fast-forward') {
    const moves = strategy === 'ff-only' || (strategy === 'default' && preview.configuredFf !== 'never');
    return (
      <p className="m-0">{`${commits(incoming)} to merge${moves ? `: ${into} just moves forward, with no merge commit` : ', no conflicts'}.`}</p>
    );
  }
  if (conflicts === null) {
    return <p className="m-0">{`${commits(incoming)} to merge. Git 2.38 or later is needed to predict conflicts.`}</p>;
  }
  if (conflicts.length === 0) return <p className="m-0">{`${commits(incoming)} to merge, no conflicts.`}</p>;
  return (
    <div>
      <p className="mt-0 mb-1.5 text-warning">
        {`${commits(incoming)} to merge. ${conflicts.length === 1 ? 'This file' : `These ${conflicts.length} files`} will conflict:`}
      </p>
      <ul className="m-0 list-none p-0 font-mono text-xs">
        {conflicts.slice(0, MAX_PATHS_SHOWN).map((path) => (
          <li key={path} className="truncate">
            {path}
          </li>
        ))}
        {conflicts.length > MAX_PATHS_SHOWN && <li className="text-faint">{`and ${conflicts.length - MAX_PATHS_SHOWN} more`}</li>}
      </ul>
    </div>
  );
};

export const MergeDialog = ({ source: initial, into, onClose }: { source: string; into: string; onClose: () => void }) => {
  const { api, busy, notify } = useApp();
  const { project, overview, act, operate, requestSwitch, setView } = useRepo();
  const [source, setSource] = useState(initial);
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<MergeStrategy>('default');
  const [message, setMessage] = useState('');
  const [allowUnrelated, setAllowUnrelated] = useState(false);
  const dirty = overview?.status.changes.some((c) => c.worktree !== 'untracked') ?? false;
  const [autostash, setAutostash] = useState(dirty);

  const current = overview?.status.branch ?? 'HEAD';
  const elsewhere = into !== current;
  const name = source.trim();

  useEffect(() => {
    setPreview(null);
    setError(null);
    if (!name) return;
    let live = true;
    const timer = setTimeout(() => {
      api.previewMerge(project.id, name, into).then(
        (result) => live && setPreview(result),
        (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
      );
    }, PREVIEW_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, project.id, name, into]);

  const relation = preview?.relation;
  const needsCheckout = elsewhere && relation !== undefined && relation !== 'fast-forward' && relation !== 'up-to-date';
  const cannotFastForward = strategy === 'ff-only' && relation !== undefined && relation !== 'fast-forward';
  const canMerge =
    relation !== undefined && relation !== 'up-to-date' && !(relation === 'unrelated' && !allowUnrelated) && !cannotFastForward;

  const merge = async () => {
    onClose();
    if (elsewhere) {
      await act(() => api.fastForwardBranch(project.id, into, name), `Moved ${into} forward to ${name}`);
      return;
    }
    const options = { strategy, message, autostash, allowUnrelated };
    const outcome = await operate(strategy === 'squash' ? 'Squash' : 'Merge', () => api.merge(project.id, name, options));
    if (outcome?.kind !== 'completed') return;
    if (strategy === 'squash') setView({ kind: 'changes' });
    if (/autostash resulted in conflicts/i.test(outcome.output)) {
      notify('info', 'Your uncommitted changes conflict with the merge. They are still in the latest stash.');
    }
  };

  const checkoutFirst = () => {
    onClose();
    void requestSwitch({ kind: 'branch', name: into }, { kind: 'merge', source: name, into });
  };

  return (
    <Modal
      title={`Merge into ${into}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {needsCheckout ? (
            <Button variant="primary" disabled={busy} onClick={checkoutFirst}>
              Check out {into} to merge
            </Button>
          ) : (
            <Button variant="primary" disabled={busy || !canMerge} onClick={merge}>
              {relation === 'up-to-date' ? 'Already up to date' : elsewhere ? `Fast-forward ${into}` : 'Merge'}
            </Button>
          )}
        </>
      }
    >
      <Field label="Merge this branch, tag or commit">
        <RefInput autoFocus={!initial} value={source} onChange={setSource} />
      </Field>
      <div className={cx('mb-4 min-h-[20px]', !preview && !error && 'text-faint')}>
        {error ? (
          <span className="text-danger">{error}</span>
        ) : preview ? (
          <PreviewText preview={preview} into={into} strategy={strategy} />
        ) : (
          name && 'Checking…'
        )}
      </div>
      {needsCheckout && <p className="m-0 text-muted">{`${into} is not checked out, and only a fast-forward can happen without it.`}</p>}
      {!elsewhere && (
        <>
          <Field
            label="Strategy"
            hint={
              cannotFastForward
                ? `${into} has commits of its own, so it cannot fast-forward.`
                : strategy === 'squash'
                  ? 'Stages everything as one change for you to commit.'
                  : strategy === 'default' && preview?.configuredFf === 'only'
                    ? 'Your Git configuration only allows fast-forwards by default.'
                    : undefined
            }
          >
            <Segmented<MergeStrategy> value={strategy} options={STRATEGIES} onChange={setStrategy} />
          </Field>
          {(strategy === 'default' || strategy === 'no-ff') && (
            <Field label="Message">
              <input
                className={inputClass}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={preview?.defaultMessage ?? 'Written by Git'}
              />
            </Field>
          )}
          <div className="flex flex-col items-start gap-2">
            {relation === 'unrelated' && (
              <Checkbox checked={allowUnrelated} onChange={setAllowUnrelated}>
                Merge the unrelated histories anyway
              </Checkbox>
            )}
            {dirty && (
              <Checkbox checked={autostash} onChange={setAutostash}>
                Stash my uncommitted changes during the merge
              </Checkbox>
            )}
            {dirty && !autostash && (
              <span className="text-[11.5px] text-warning">Aborting the merge may not bring back uncommitted changes.</span>
            )}
          </div>
        </>
      )}
    </Modal>
  );
};
