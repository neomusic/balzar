import { Button } from '../components';
import { useApp } from '../context';
import { useRepo } from './RepoProvider';

/** Without Git LFS, large files are not what they seem and commits may go wrong. */
export const LfsBanner = () => {
  const { api, busy } = useApp();
  const { project, overview, network } = useRepo();
  if (overview?.lfs !== 'missing' && overview?.lfs !== 'not-set-up') return null;
  const missing = overview.lfs === 'missing';

  return (
    <div className="flex items-center gap-2.5 border-b border-line bg-warning/10 px-3.5 py-2 text-[12.5px]">
      <span className="min-w-0 flex-1">
        <span className="font-medium">
          {missing ? 'This repository uses Git LFS, which Git cannot find.' : 'This repository uses Git LFS, which is not set up here.'}
        </span>{' '}
        <span className="text-muted">
          {missing
            ? 'Its large files are only small text placeholders until you install it.'
            : 'Large files you commit would end up in Git itself.'}
        </span>
      </span>
      {missing ? (
        <Button small onClick={() => api.openExternal('https://git-lfs.com')}>
          Get Git LFS
        </Button>
      ) : (
        <Button small disabled={busy} onClick={() => network('Set up Git LFS', () => api.setUpLfs(project.id))}>
          Set up and download files
        </Button>
      )}
    </div>
  );
};
