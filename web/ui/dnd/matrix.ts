import { actionsFor } from '../actions/index';
import { availabilityOf } from '../actions/build';
import type { RepoFacts } from '../actions/types';
import type { DragPayload, DropIntent, DropTargetSpec } from './types';

const isAvailable = (intent: DropIntent, facts: RepoFacts): boolean => {
  const action = actionsFor(intent.target.kind)?.find((a) => a.id === intent.actionId);
  return action ? availabilityOf(action, intent.target, facts) === true : false;
};

/**
 * What dropping `payload` on `target` would do, right now. Cells with no backing registry action yet
 * (branch/tag onto a remote, stash onto anything but working copy, files onto the
 * stash area) return no intent.
 */
export const intentsFor = (payload: DragPayload, target: DropTargetSpec, facts: RepoFacts): DropIntent[] => {
  const candidates: DropIntent[] = [];

  if (payload.kind === 'branch' && payload.remote && target.kind === 'working-copy') {
    const branch = facts.overview.branches.find((b) => b.name === payload.name && b.remote);
    if (branch)
      candidates.push({
        actionId: 'branch.checkout',
        target: { kind: 'branch', branch },
        label: `Checkout ${branch.name} as local branch`,
      });
  }

  if (payload.kind === 'branch' && target.kind === 'local-branch' && payload.name !== target.name) {
    const pair = { kind: 'branch-pair' as const, source: payload.name, into: target.name };
    candidates.push(
      { actionId: 'branch-pair.merge', target: pair, label: `Merge ${payload.name} into ${target.name}` },
      { actionId: 'branch-pair.rebase', target: pair, label: `Rebase ${target.name} onto ${payload.name}` },
    );
  }

  if (payload.kind === 'commits') {
    const { commits } = payload;
    const branch = target.kind === 'local-branch' ? target.name : target.kind === 'head-row' ? facts.currentBranch : null;
    const alreadyHead = target.kind === 'head-row' && commits.every((c) => c.hash === facts.overview.status.head);
    if (branch && !alreadyHead) {
      candidates.push({
        actionId: 'commits-onto.cherryPick',
        target: { kind: 'commits-onto', commits, branch },
        label: `Cherry-pick onto ${branch}`,
      });
    }
    if (target.kind === 'working-copy') {
      candidates.push({ actionId: 'commit.apply', target: { kind: 'commits', commits }, label: 'Apply without committing' });
    }
  }

  if (payload.kind === 'tag' && target.kind === 'working-copy') {
    candidates.push({
      actionId: 'tag.checkout',
      target: { kind: 'tag', name: payload.name },
      label: `Checkout ${payload.name} (detached)`,
    });
  }

  if (payload.kind === 'stash' && target.kind === 'working-copy') {
    candidates.push({
      actionId: 'stash.apply',
      target: { kind: 'stash', stash: payload.stash },
      label: `Apply stash: ${payload.stash.message}`,
    });
  }

  if (payload.kind === 'files') {
    const change = facts.overview.status.changes.find((c) => c.path === payload.paths[0]);
    if (change?.conflict) return [];
    if (change && payload.staged && target.kind === 'unstaged-area') {
      candidates.push({ actionId: 'file.unstage', target: { kind: 'wc-file', change, staged: true }, label: `Unstage ${change.path}` });
    }
    if (change && !payload.staged && target.kind === 'staged-area') {
      candidates.push({ actionId: 'file.stage', target: { kind: 'wc-file', change, staged: false }, label: `Stage ${change.path}` });
    }
  }

  return candidates.filter((intent) => isAvailable(intent, facts));
};
