import { useEffect, useState, type ReactNode } from 'react';
import type { UpdatesApi } from '../shared/api';
import type { UpdateState } from '../shared/model';
import { Button } from './components';
import { useApp } from './context';
import { useUpdateStatus } from './useUpdateStatus';

const releasePage = (version: string): string => `https://github.com/neomusic/balzar/releases/tag/v${version}`;

const Panel = ({ title, detail, children }: { title: string; detail?: ReactNode; children?: ReactNode }) => (
  <section
    aria-label="Updates"
    className="w-[340px] rounded-[9px] border border-line-strong bg-panel-hover px-3.5 py-2.5 shadow-[0_10px_30px_rgba(0,0,0,0.35)]"
  >
    <div className="font-medium">{title}</div>
    {detail && <div className="mt-0.5 text-[11.5px] break-words text-muted">{detail}</div>}
    {children}
  </section>
);

const Buttons = ({ children }: { children: ReactNode }) => <div className="mt-2.5 flex items-center justify-end gap-2">{children}</div>;

const Progress = ({ percent }: { percent: number | null }) => (
  <div
    role="progressbar"
    aria-label="Downloading the update"
    aria-valuenow={percent ?? undefined}
    className="mt-2 h-1 overflow-hidden rounded-full bg-line"
  >
    <div
      className={percent === null ? 'h-full w-full animate-pulse rounded-full bg-accent-2' : 'h-full rounded-full bg-accent-2'}
      style={percent === null ? undefined : { width: `${percent}%` }}
    />
  </div>
);

const Ready = ({ updates, version, problem }: { updates: UpdatesApi; version: string; problem?: string }) => {
  const { api, busy, notify } = useApp();
  const [networkBusy, setNetworkBusy] = useState(false);
  useEffect(() => api.onActivity((activities) => setNetworkBusy(activities.length > 0)), [api]);

  const working = busy || networkBusy;
  const restart = () => {
    if (document.querySelector('[role="dialog"]')) notify('info', 'Close the open dialog before restarting');
    else void updates.install();
  };

  return (
    <Panel
      title={`Balzar ${version} is ready`}
      detail={working ? 'Waiting for the current operation to finish' : (problem ?? 'Restart to finish updating.')}
    >
      <Buttons>
        <Button small onClick={updates.later}>
          Later
        </Button>
        <Button small variant="primary" disabled={working} onClick={restart}>
          Restart to update
        </Button>
      </Buttons>
    </Panel>
  );
};

const Content = ({ updates, state }: { updates: UpdatesApi; state: UpdateState }) => {
  const { api, attempt } = useApp();
  switch (state.kind) {
    case 'idle':
      return null;
    case 'consent':
      return (
        <Panel
          title="Enable automatic updates?"
          detail="Balzar will check GitHub for a new version when it starts, at most once a day. You choose when to download and install."
        >
          <Buttons>
            <Button small onClick={() => attempt(() => updates.setAutoCheck(false))}>
              Not now
            </Button>
            <Button small variant="primary" onClick={() => attempt(() => updates.setAutoCheck(true))}>
              Enable
            </Button>
          </Buttons>
        </Panel>
      );
    case 'available':
      return (
        <Panel
          title={`Balzar ${state.version} is available`}
          detail={
            <button
              type="button"
              className="cursor-pointer text-accent hover:underline"
              onClick={() => attempt(() => api.openExternal(releasePage(state.version)))}
            >
              Release notes
            </button>
          }
        >
          <Buttons>
            <Button small onClick={updates.later}>
              Later
            </Button>
            <Button small variant="primary" onClick={() => updates.download()}>
              Download
            </Button>
          </Buttons>
        </Panel>
      );
    case 'downloading':
      return (
        <Panel title={`Downloading Balzar ${state.version}`}>
          <Progress percent={state.percent} />
        </Panel>
      );
    case 'ready':
      return <Ready updates={updates} version={state.version} problem={state.problem} />;
    case 'installing':
      return <Panel title={`Installing Balzar ${state.version}…`} />;
    case 'failed':
      return (
        <Panel title={`Balzar ${state.version} could not be installed`} detail={state.message}>
          <Buttons>
            <Button small onClick={updates.later}>
              Dismiss
            </Button>
            <Button small variant="primary" onClick={() => attempt(() => api.openExternal(releasePage(state.version)))}>
              Open release page
            </Button>
          </Buttons>
        </Panel>
      );
  }
};

export const UpdatePanel = () => {
  const { api } = useApp();
  const status = useUpdateStatus();
  return api.updates && status ? <Content updates={api.updates} state={status.state} /> : null;
};
