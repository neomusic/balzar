import type { FileChange } from '../../shared/model';
import { availabilityOf } from '../actions/build';
import { conflictActions, describeConflict } from '../actions/conflict';
import { useActionContext, useContextMenu } from '../actions/useContextMenu';
import { Badge, Button, Spinner, StatusDot } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { PaneHeader } from './layout';
import { useRepo } from './RepoProvider';

export const ConflictSection = ({
  conflicts,
  selectedPath,
  onSelect,
}: {
  conflicts: readonly FileChange[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
}) => {
  const { busy } = useApp();
  const { conflict, mergingPath } = useRepo();
  const ctx = useActionContext();
  const openMenu = useContextMenu();
  if (conflicts.length === 0) return null;

  return (
    <>
      <PaneHeader>
        Conflicts <Badge tone="danger">{conflicts.length}</Badge>
      </PaneHeader>
      <div className="max-h-[45%] shrink-0 overflow-auto border-b border-line">
        {conflicts.map((change) => {
          const target = { kind: 'wc-file' as const, change, staged: false };
          return (
            <div
              key={change.path}
              tabIndex={0}
              onClick={() => onSelect(change.path)}
              onContextMenu={openMenu(target)}
              onKeyDown={openMenu(target)}
              className={cx(
                'flex cursor-pointer flex-col gap-1.5 px-3 py-2',
                selectedPath === change.path ? 'bg-accent-soft' : 'hover:bg-panel',
              )}
            >
              <div className="flex items-center gap-2">
                <StatusDot letter="!" className="bg-danger/15 text-danger" />
                <span className="min-w-0 flex-1 truncate" title={change.path}>
                  {change.path}
                </span>
              </div>
              {conflict && (
                <span className="text-[11.5px] text-muted">{describeConflict(change.conflict!, conflict.ours, conflict.theirs)}</span>
              )}
              {mergingPath === change.path ? (
                <span className="flex items-center gap-2 text-[11.5px] text-muted">
                  <Spinner /> Waiting for {conflict?.mergeTool ?? 'the merge tool'} to close…
                </span>
              ) : (
                ctx && (
                  <div className="flex flex-wrap gap-1.5">
                    {conflictActions
                      .filter((action) => action.visible?.(target, ctx.facts) ?? true)
                      .map((action) => {
                        const available = availabilityOf(action, target, ctx.facts);
                        return (
                          <Button
                            key={action.id}
                            small
                            className="max-w-full"
                            disabled={busy || mergingPath !== null || available !== true}
                            title={available === true ? undefined : available}
                            onClick={(e) => {
                              e.stopPropagation();
                              void action.run?.(target, ctx);
                            }}
                          >
                            <span className="truncate">{action.label(target, ctx.facts)}</span>
                          </Button>
                        );
                      })}
                  </div>
                )
              )}
            </div>
          );
        })}
      </div>
    </>
  );
};
