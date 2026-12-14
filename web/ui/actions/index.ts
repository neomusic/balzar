import { branchActions } from './branch';
import { commitActions } from './commit';
import { fileActions } from './file';
import { tagActions } from './tag';

export const registry = {
  commits: commitActions,
  branch: branchActions,
  tag: tagActions,
  'wc-file': fileActions,
};
