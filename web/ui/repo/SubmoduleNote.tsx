import type { FileChange, Submodule } from '../../shared/model';
import { availabilityOf } from '../actions/build';
import { submoduleActions } from '../actions/submodule';
import { useActionContext } from '../actions/useContextMenu';
import { Button } from '../components';
import { useApp } from '../context';

const explain = ({ submodule }: FileChange, staged: boolean): string => {
  const about = 'This folder is a repository of its own, and this one only records a commit of it.';
  if (staged) return `${about} The commit below will be recorded next.`;
  const dirty = submodule?.dirty ? 'It has uncommitted changes, to be committed from there.' : '';
  const moved = submodule?.moved ? 'It is now at another commit, which staging it will record.' : '';
  return [about, moved, dirty].filter(Boolean).join(' ');
};

/** Goes with the diff of a submodule, which is only a commit's name. */
export const SubmoduleNote = ({ change, submodule, staged }: { change: FileChange; submodule: Submodule; staged: boolean }) => {
  const { busy } = useApp();
  const ctx = useActionContext();
  const target = { kind: 'submodule' as const, submodule };
  return (
    <div className="flex flex-col items-start gap-2 border-b border-line px-3.5 py-3">
      <span className="text-muted">{explain(change, staged)}</span>
      {ctx && (
        <div className="flex gap-1.5">
          {submoduleActions
            .filter((a) => a.group === 'open' && (a.visible?.(target, ctx.facts) ?? true))
            .map((action) => (
              <Button
                key={action.id}
                small
                disabled={busy || availabilityOf(action, target, ctx.facts) !== true}
                onClick={() => void action.run?.(target, ctx)}
              >
                {action.label(target, ctx.facts)}
              </Button>
            ))}
        </div>
      )}
    </div>
  );
};
