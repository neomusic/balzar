import { useEffect, useState } from 'react';
import type { Activity } from '../shared/model';
import { Button } from './components';
import { useApp } from './context';

/** Most commands are over before this; showing them would only flicker. */
const SHOW_AFTER_MS = 500;

const ActivityRow = ({ activity }: { activity: Activity }) => {
  const { api } = useApp();
  const [shown, setShown] = useState(false);
  const { id, label, progress, cancelling } = activity;

  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!shown) return null;
  const detail = cancelling ? 'Cancelling…' : progress ? [progress.phase, progress.transfer].filter(Boolean).join(' · ') : 'Connecting…';
  return (
    <div className="w-[340px] rounded-[9px] border border-line-strong bg-panel-hover px-3.5 py-2.5 shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{label}</div>
          <div className="truncate text-[11.5px] text-muted">{detail}</div>
        </div>
        <Button small disabled={cancelling} onClick={() => api.cancelActivity(id)}>
          Cancel
        </Button>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={progress?.percent}
        className="mt-2 h-1 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full rounded-full bg-accent-2" style={{ width: `${progress?.percent ?? 0}%` }} />
      </div>
    </div>
  );
};

export const ActivityPanel = () => {
  const { api } = useApp();
  const [activities, setActivities] = useState<readonly Activity[]>([]);
  useEffect(() => api.onActivity(setActivities), [api]);
  return activities.map((activity) => <ActivityRow key={activity.id} activity={activity} />);
};
