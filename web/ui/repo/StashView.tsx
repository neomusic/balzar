import { useEffect, useState } from 'react';
import { stashActions } from '../actions/stash';
import { availabilityOf } from '../actions/build';
import { useActionContext } from '../actions/useContextMenu';
import { Button, Empty, relativeTime } from '../components';
import { useApp } from '../context';
import { CommitDiff } from './Diff';
import { PaneScroll } from './layout';
import { useRepo } from './RepoProvider';

const BUTTONS = ['stash.apply', 'stash.pop', 'stash.drop'];

export const StashView = ({ sha }: { sha: string }) => {
  const { api, busy, notify } = useApp();
  const { project, overview } = useRepo();
  const ctx = useActionContext();
  const [diff, setDiff] = useState<string | null>(null);
  const stash = overview?.stashes.find((s) => s.sha === sha);
  const exists = stash !== undefined;

  useEffect(() => {
    if (!exists) return;
    let live = true;
    setDiff(null);
    api.stashShow(project.id, sha).then(
      (text) => live && setDiff(text),
      (e: unknown) => live && notify('error', e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [api, notify, project.id, sha, exists]);

  if (!stash || !ctx) return <Empty icon="stash" title="This stash no longer exists" />;
  const target = { kind: 'stash' as const, stash };

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{stash.message}</div>
          <div className="text-faint">{relativeTime(stash.date)}</div>
        </div>
        {stashActions
          .filter((action) => BUTTONS.includes(action.id))
          .map((action) => (
            <Button
              key={action.id}
              small
              variant={action.id === 'stash.drop' ? 'danger' : undefined}
              disabled={busy || availabilityOf(action, target, ctx.facts) !== true}
              onClick={() => action.run?.(target, ctx)}
            >
              {action.label(target, ctx.facts)}
            </Button>
          ))}
      </div>
      <PaneScroll>{diff !== null && <CommitDiff text={diff} empty="This stash holds no changes" />}</PaneScroll>
    </>
  );
};
