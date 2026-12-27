import { branchActions } from './branch';
import { branchPairActions } from './branchPair';
import { commitActions } from './commit';
import { commitFileActions } from './commitFile';
import { commitsOntoActions } from './commitsOnto';
import { fileActions } from './file';
import { linesActions } from './lines';
import { repoActions } from './repo';
import { stashActions } from './stash';
import { submoduleActions } from './submodule';
import { tagActions } from './tag';
import { worktreeActions } from './worktree';
import type { Action, Target } from './types';

export const registry = {
  commits: commitActions,
  branch: branchActions,
  'branch-pair': branchPairActions,
  'commits-onto': commitsOntoActions,
  tag: tagActions,
  'commit-file': commitFileActions,
  'wc-file': fileActions,
  lines: linesActions,
  repo: repoActions,
  stash: stashActions,
  worktree: worktreeActions,
  submodule: submoduleActions,
};

/** Looks a target kind up in the registry without the caller having to know which array that is. */
export const actionsFor = (kind: Target['kind']): readonly Action<Target['kind']>[] | undefined =>
  registry[kind] as unknown as readonly Action<Target['kind']>[] | undefined;
