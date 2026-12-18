import type { Commit, Stash } from '../../shared/model';
import type { Target } from '../actions/types';

export type DragPayload =
  | { kind: 'commits'; commits: Commit[] }
  | { kind: 'branch'; name: string; remote: boolean }
  | { kind: 'tag'; name: string }
  | { kind: 'stash'; stash: Stash }
  | { kind: 'files'; paths: string[]; staged: boolean };

export type DropTargetSpec =
  | { kind: 'local-branch'; name: string; current: boolean }
  | { kind: 'remote'; name: string }
  | { kind: 'remote-branch'; name: string }
  | { kind: 'head-row' }
  | { kind: 'working-copy' }
  | { kind: 'stash-area' }
  | { kind: 'staged-area' }
  | { kind: 'unstaged-area' };

/** What dropping here would run — `target` is the registry target `actionId`'s `run` expects. */
export interface DropIntent {
  actionId: string;
  target: Target;
  label: string;
}
