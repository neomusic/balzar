import type { GitBehaviour } from '../shared/model';

export function fetchArgs(git: GitBehaviour): string[] {
  return [
    'fetch',
    '--progress',
    ...(git.fetchAllRemotes ? ['--all'] : []),
    ...(git.fetchPrune ? ['--prune'] : []),
    ...(git.fetchAllTags ? ['--tags'] : []),
  ];
}

export function pullArgs(git: GitBehaviour): string[] {
  return ['pull', '--progress', git.pullRebase ? '--rebase' : '--no-rebase'];
}
