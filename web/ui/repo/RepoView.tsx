import type { Project } from '../../shared/model';
import { Button, Empty, Page } from '../components';
import { History } from './History';
import { OperationBanner } from './OperationBanner';
import { ProjectSettings } from './ProjectSettings';
import { RepoProvider, useRepo } from './RepoProvider';
import { Sidebar } from './Sidebar';
import { Toolbar } from './Toolbar';
import { WorkingCopy } from './WorkingCopy';

const Main = () => {
  const { project, overview, repoIdentity, identity, view, version, reload } = useRepo();
  if (!overview) return <Empty icon="repo" title="Reading repository…" />;
  if (view.kind === 'changes') {
    return <WorkingCopy project={project} status={overview.status} identity={identity} repoIdentity={repoIdentity} onChanged={reload} />;
  }
  if (view.kind === 'history') return <History project={project} refName={view.ref} version={version} />;
  return <ProjectSettings project={project} remotes={overview.remotes} onChanged={reload} />;
};

const RepoShell = ({ onBack }: { onBack: () => void }) => {
  const { project, error, reload } = useRepo();

  if (error) {
    return (
      <Page>
        <Button icon="back" variant="ghost" onClick={onBack}>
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
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar onBack={onBack} />
      <OperationBanner />
      <div className="grid min-h-0 flex-1 grid-cols-[236px_1fr]">
        <Sidebar />
        <main className="flex min-h-0 min-w-0 flex-col overflow-hidden">
          <Main />
        </main>
      </div>
    </div>
  );
};

export const RepoView = ({ project, onBack }: { project: Project; onBack: () => void }) => (
  <RepoProvider project={project}>
    <RepoShell onBack={onBack} />
  </RepoProvider>
);
