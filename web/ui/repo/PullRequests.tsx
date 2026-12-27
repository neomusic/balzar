import { useState } from 'react';
import type { PullRequest } from '../../shared/model';
import { PULL_REQUEST_LIMIT } from '../../shared/providerLinks';
import { requestsSource } from '../actions/web';
import { useActionContext } from '../actions/useContextMenu';
import { Badge, Button, Empty, relativeTime } from '../components';
import { useApp } from '../context';
import { usePreview } from './dialogs/usePreview';
import { PaneScroll } from './layout';
import { useRepo } from './RepoProvider';

const Row = ({ request, noun, onCheckout }: { request: PullRequest; noun: string; onCheckout: () => void }) => {
  const { api, busy } = useApp();
  const { overview } = useRepo();
  const here = overview?.status.branch === (request.fork ? `pr/${request.number}` : request.source);
  return (
    <div className="flex items-center gap-3 border-b border-line/60 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium">{request.title}</span>
          <span className="shrink-0 text-faint">#{request.number}</span>
          {request.draft && <Badge>Draft</Badge>}
          {request.fork && <Badge title="It comes from another repository">Fork</Badge>}
        </div>
        <div className="truncate text-faint">
          {request.author} · {relativeTime(request.updatedAt)} · <span className="font-mono text-xs">{request.source}</span> into{' '}
          <span className="font-mono text-xs">{request.target}</span>
        </div>
      </div>
      <Button small disabled={busy || here} title={here ? 'Already checked out' : undefined} onClick={onCheckout}>
        Checkout
      </Button>
      <Button small title={`Open this ${noun} in the browser`} onClick={() => api.openExternal(request.url)}>
        Open
      </Button>
    </div>
  );
};

/** What is open on the provider. Read when shown and on request, never in the background. */
export const PullRequests = () => {
  const { api } = useApp();
  const { project, act, requestSwitch } = useRepo();
  const ctx = useActionContext();
  const source = ctx && requestsSource(ctx.facts);
  const [refreshed, setRefreshed] = useState(0);
  const { preview: requests, error } = usePreview(
    source ? () => api.pullRequests(project.id, source.remote) : null,
    `${source?.remote}\n${refreshed}`,
  );
  if (!source) return <Empty icon="branch" title="Add an account for this repository's server to see what is open there" />;

  const checkout = async (request: PullRequest) => {
    const branch = await act(() => api.fetchPullRequest(project.id, source.remote, request));
    if (branch) await requestSwitch({ kind: 'branch', name: branch });
  };

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <span className="font-semibold">{`Open ${source.request}s`}</span>
        {requests && <Badge>{requests.length < PULL_REQUEST_LIMIT ? requests.length : `${PULL_REQUEST_LIMIT}+`}</Badge>}
        <span className="flex-1" />
        <Button small icon="refresh" onClick={() => setRefreshed((n) => n + 1)}>
          Refresh
        </Button>
      </div>
      <PaneScroll>
        {error ? (
          <Empty icon="branch" title={error} />
        ) : !requests ? (
          <Empty icon="branch" title="Loading…" />
        ) : !requests.length ? (
          <Empty icon="branch" title={`No open ${source.request}s`} />
        ) : (
          requests.map((r) => <Row key={r.number} request={r} noun={source.request} onCheckout={() => void checkout(r)} />)
        )}
      </PaneScroll>
    </>
  );
};
