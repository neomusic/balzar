import type { Commit } from '../../shared/model';
import { copyText } from '../components';
import { onBranch } from './build';
import { savePatch } from './patch';
import type { Action, Availability, RepoFacts, TargetOf } from './types';
import { openCommit } from './web';

const copyAction = (id: string, label: string, value: (commit: Commit) => string): Action<'commits'> => ({
  id,
  target: 'commits',
  group: 'copy',
  label: () => label,
  run: async (target, ctx) => {
    await copyText(value(target.commits[0]!));
    ctx.notify('success', `Copied ${label.toLowerCase()}`);
  },
});

const editAction = (action: 'reword' | 'squash' | 'drop', label: string): Action<'commits'> => ({
  id: `commit.${action}`,
  target: 'commits',
  group: 'one',
  startsOperation: true,
  opensDialog: true,
  label: () => label,
  available: onBranch,
  run: (target, ctx) => ctx.repo.setDialog({ kind: 'edit-commit', action, commit: target.commits[0]! }),
});

/** A local branch, other than the current one, whose tip is the clicked commit. */
const branchAtTip = (target: TargetOf<'commits'>, facts: RepoFacts): string | undefined => {
  if (target.commits.length !== 1) return undefined;
  const { refs } = target.commits[0]!;
  return facts.overview.branches.find((b) => !b.remote && !b.current && refs.includes(b.name))?.name;
};

const withoutMerges = ({ commits }: TargetOf<'commits'>): Availability =>
  commits.every((c) => c.parents.length < 2) || 'A merge commit cannot be saved as a patch';

export const commitActions: readonly Action<'commits'>[] = [
  {
    id: 'commit.checkoutBranch',
    target: 'commits',
    group: 'checkout',
    startsOperation: true,
    label: (target, facts) => `Checkout ${branchAtTip(target, facts)}`,
    visible: (target, facts) => branchAtTip(target, facts) !== undefined,
    run: (target, ctx) => ctx.repo.requestSwitch({ kind: 'branch', name: branchAtTip(target, ctx.facts)! }),
  },
  {
    id: 'commit.checkout',
    target: 'commits',
    group: 'checkout',
    startsOperation: true,
    label: () => 'Checkout this commit (detached)',
    visible: (target) => target.commits.length === 1,
    available: (target, { overview: { status } }) =>
      !(status.detached && status.head === target.commits[0]!.hash) || 'This commit is already checked out',
    run: (target, ctx) => ctx.repo.requestSwitch({ kind: 'commit', rev: target.commits[0]!.hash }),
  },
  {
    id: 'commit.merge',
    target: 'commits',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    label: (_target, facts) => `Merge into ${facts.currentBranch ?? 'the current branch'}`,
    visible: (target, facts) => target.commits.length === 1 && target.commits[0]!.hash !== facts.overview.status.head,
    available: onBranch,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'merge', source: target.commits[0]!.shortHash, into: ctx.facts.currentBranch! }),
  },
  {
    id: 'commit.rebase',
    target: 'commits',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    label: (_target, facts) => `Rebase ${facts.currentBranch ?? 'the current branch'} onto this`,
    visible: (target, facts) => target.commits.length === 1 && target.commits[0]!.hash !== facts.overview.status.head,
    available: onBranch,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'rebase', onto: target.commits[0]!.shortHash, branch: ctx.facts.currentBranch! }),
  },
  {
    id: 'commit.cherryPick',
    target: 'commits',
    group: 'pick',
    startsOperation: true,
    opensDialog: true,
    label: () => 'Cherry-pick',
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'pick', action: 'cherry-pick', commits: target.commits }),
  },
  {
    id: 'commit.apply',
    target: 'commits',
    group: 'pick',
    startsOperation: true,
    opensDialog: true,
    label: () => 'Apply without committing',
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'pick', action: 'cherry-pick', commits: target.commits, noCommit: true }),
  },
  {
    id: 'commit.revert',
    target: 'commits',
    group: 'pick',
    startsOperation: true,
    opensDialog: true,
    label: () => 'Revert',
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'pick', action: 'revert', commits: target.commits }),
  },
  {
    id: 'commit.editHistory',
    target: 'commits',
    group: 'reset',
    label: () => 'Edit history',
    visible: (target) => target.commits.length === 1,
    children: [
      editAction('reword', 'Change message'),
      editAction('squash', 'Squash into the one before'),
      editAction('drop', 'Drop'),
      {
        id: 'commit.editFrom',
        target: 'commits',
        group: 'several',
        startsOperation: true,
        opensDialog: true,
        label: () => 'Edit from here on',
        available: onBranch,
        run: (target, ctx) => ctx.repo.setView({ kind: 'edit-history', from: target.commits[0]!.hash }),
      },
    ],
  },
  {
    id: 'commit.reset',
    target: 'commits',
    group: 'reset',
    startsOperation: true,
    opensDialog: true,
    label: (_target, facts) => `Reset ${facts.currentBranch ?? 'the current branch'} to here`,
    visible: (target) => target.commits.length === 1,
    available: onBranch,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'reset', branch: ctx.facts.currentBranch!, target: target.commits[0]!.shortHash }),
  },
  {
    id: 'commit.createBranch',
    target: 'commits',
    group: 'create',
    opensDialog: true,
    label: () => 'Create branch here',
    visible: (target) => target.commits.length === 1,
    run: (target, ctx) =>
      ctx.repo.setDialog({
        kind: 'create-branch',
        checkout: ctx.settings.git.createBranchCheckout,
        start: target.commits[0]!.shortHash,
      }),
  },
  {
    id: 'commit.createTag',
    target: 'commits',
    group: 'create',
    opensDialog: true,
    label: () => 'Create tag here',
    visible: (target) => target.commits.length === 1,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'create-tag', target: target.commits[0]!.shortHash }),
  },
  {
    id: 'commit.compareWorkingCopy',
    target: 'commits',
    group: 'compare',
    label: () => 'Compare with working copy',
    visible: (target) => target.commits.length === 1,
    run: (target, ctx) => ctx.repo.setView({ kind: 'compare', from: target.commits[0]!.shortHash, to: null }),
  },
  {
    id: 'commit.comparePair',
    target: 'commits',
    group: 'compare',
    label: () => 'Compare the two commits',
    visible: (target) => target.commits.length === 2,
    // History lists the newer one first.
    run: (target, ctx) => ctx.repo.setView({ kind: 'compare', from: target.commits[1]!.shortHash, to: target.commits[0]!.shortHash }),
  },
  {
    id: 'commit.savePatch',
    target: 'commits',
    group: 'patch',
    opensDialog: true,
    label: () => 'Save as patch',
    available: withoutMerges,
    run: ({ commits }, ctx) =>
      savePatch(ctx, () =>
        ctx.api.saveCommitsPatch(
          ctx.facts.project.id,
          commits.map((c) => c.hash),
        ),
      ),
  },
  {
    id: 'commit.copyPatch',
    target: 'commits',
    group: 'patch',
    label: () => 'Copy as patch',
    available: withoutMerges,
    run: async ({ commits }, ctx) => {
      const copied = await ctx.repo.act(async () => {
        const hashes = commits.map((c) => c.hash);
        await copyText(await ctx.api.commitsPatch(ctx.facts.project.id, hashes));
        return true;
      });
      if (copied) ctx.notify('success', 'Copied patch');
    },
  },
  openCommit,
  {
    id: 'commit.copy',
    target: 'commits',
    group: 'copy',
    label: () => 'Copy',
    visible: (target) => target.commits.length === 1,
    children: [
      copyAction('commit.copy.sha', 'SHA', (c) => c.hash),
      copyAction('commit.copy.shortSha', 'Short SHA', (c) => c.shortHash),
      copyAction('commit.copy.subject', 'Subject', (c) => c.subject),
      copyAction('commit.copy.message', 'Message', (c) => (c.body ? `${c.subject}\n\n${c.body}` : c.subject)),
      copyAction('commit.copy.shaSubject', '"SHA subject"', (c) => `${c.shortHash} ${c.subject}`),
    ],
  },
];
