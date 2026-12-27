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

export function pushArgs(git: GitBehaviour, branch: string, hasUpstream: boolean): string[][] {
  const push = hasUpstream ? ['push', '--progress'] : ['push', '--progress', '--set-upstream', 'origin', branch];
  return git.pushAllTags ? [push, ['push', '--progress', '--tags']] : [push];
}
