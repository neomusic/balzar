import { branchActions } from './branch';
import { commitActions } from './commit';
import { fileActions } from './file';
import { repoActions } from './repo';
import { tagActions } from './tag';

export const registry = {
  commits: commitActions,
  branch: branchActions,
  tag: tagActions,
  'wc-file': fileActions,
  repo: repoActions,
};
