import type { Project } from '../../shared/model';
import { usePublishLiveActionContext } from '../actions/liveContext';
import { useActionContext } from '../actions/useContextMenu';
import { getAppMenu } from '../actions/useAppMenu';
import { Button, Empty, Page } from '../components';
import { DragGhost } from '../dnd/DragGhost';
import { DragProvider } from '../dnd/DragProvider';
import { BlameView } from './BlameView';
import { CompareView } from './CompareView';
import { DetachedBanner } from './DetachedBanner';
import { RepoDialogs } from './dialogs/RepoDialogs';
import { History } from './History';
import { FileHistory } from './FileHistory';
import { EditHistory } from './EditHistory';
import { LfsBanner } from './LfsBanner';
import { MergeEditor } from './MergeEditor';
import { OperationBanner } from './OperationBanner';
import { PullRequests } from './PullRequests';
import { ProjectSettings } from './ProjectSettings';
import { Reflog } from './Reflog';
import { RepoProvider, useRepo } from './RepoProvider';
import { Sidebar } from './Sidebar';
import { StashView } from './StashView';
import { Toolbar } from './Toolbar';
import { WorkingCopy } from './WorkingCopy';

const syncAppMenu = () => void getAppMenu()?.then((menu) => menu.syncActions());

const Main = () => {
  const { project, overview, repoIdentity, identity, view, version, reload } = useRepo();
  if (!overview) return <Empty icon="repo" title="Reading repository…" />;
  if (view.kind === 'changes') {
    return <WorkingCopy project={project} status={overview.status} identity={identity} repoIdentity={repoIdentity} />;
  }
  if (view.kind === 'history') return <History project={project} refName={view.ref} goTo={view.commit} version={version} />;
  if (view.kind === 'reflog') return <Reflog refName={view.ref} />;
  if (view.kind === 'edit-history') return <EditHistory key={view.from} from={view.from} />;
  if (view.kind === 'file-history') return <FileHistory key={JSON.stringify(view)} path={view.path} from={view.ref} />;
  if (view.kind === 'blame') return <BlameView key={JSON.stringify(view)} path={view.path} rev={view.rev} />;
  if (view.kind === 'merge-file') return <MergeEditor key={view.path} path={view.path} />;
  if (view.kind === 'pull-requests') return <PullRequests />;
  if (view.kind === 'stash') return <StashView sha={view.sha} />;
  if (view.kind === 'compare') return <CompareView key={JSON.stringify(view)} from={view.from} to={view.to} path={view.path} />;
  return <ProjectSettings project={project} remotes={overview.remotes} onChanged={reload} />;
};

const RepoShell = () => {
  const { project, error, reload, close } = useRepo();
  const actionContext = useActionContext();
  usePublishLiveActionContext(syncAppMenu);

  if (error) {
    return (
      <Page>
        <Button icon="back" variant="ghost" onClick={close}>
          Repositories
        </Button>
        <Empty icon="repo" title={`Cannot open ${project.name}`}>
          <span className="font-mono">{error}</span>
          <Button onClick={reload} icon="refresh">
            Retry
          </Button>
        </Empty>
      </Page>
    );
  }

  return (
    <DragProvider ctx={actionContext}>
      <div className="flex h-full min-h-0 flex-col">
        <Toolbar onBack={close} />
        <OperationBanner />
        <DetachedBanner />
        <LfsBanner />
        <div className="grid min-h-0 flex-1 grid-cols-[236px_1fr]">
          <Sidebar />
          <main className="flex min-h-0 min-w-0 flex-col overflow-hidden">
            <Main />
          </main>
        </div>
      </div>
      <RepoDialogs />
      <DragGhost />
    </DragProvider>
  );
};

export const RepoView = ({ project, onBack, onOpen }: { project: Project; onBack: () => void; onOpen: (project: Project) => void }) => (
  <RepoProvider project={project} onClose={onBack} onOpen={onOpen}>
    <RepoShell />
  </RepoProvider>
);
