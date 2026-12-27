import type { RepoOverview } from '../../shared/model';
import { copyText } from '../components';
import { confirmAction } from '../confirm';
import { onBranch } from './build';
import type { Action } from './types';

/** The remote tags go to: the current branch's, or origin, or the first one. */
export const mainRemote = ({ status, remotes }: RepoOverview): string | null =>
  (remotes.find((r) => status.upstream?.startsWith(`${r.name}/`)) ?? remotes.find((r) => r.name === 'origin') ?? remotes[0])?.name ?? null;

export const tagActions: readonly Action<'tag'>[] = [
  {
    id: 'tag.checkout',
    target: 'tag',
    group: 'checkout',
    startsOperation: true,
    label: () => 'Checkout (detached)',
    run: (target, ctx) => ctx.repo.requestSwitch({ kind: 'commit', rev: `refs/tags/${target.name}` }),
  },
  {
    id: 'tag.merge',
    target: 'tag',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    label: (_target, facts) => `Merge into ${facts.currentBranch ?? 'the current branch'}`,
    available: onBranch,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'merge', source: target.name, into: ctx.facts.currentBranch! }),
  },
  {
    id: 'tag.rebase',
    target: 'tag',
    group: 'integrate',
    startsOperation: true,
    opensDialog: true,
    label: (_target, facts) => `Rebase ${facts.currentBranch ?? 'the current branch'} onto this`,
    available: onBranch,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'rebase', onto: target.name, branch: ctx.facts.currentBranch! }),
  },
  {
    id: 'tag.createBranch',
    target: 'tag',
    group: 'create',
    opensDialog: true,
    label: () => 'Create branch here',
    run: (target, ctx) =>
      ctx.repo.setDialog({ kind: 'create-branch', checkout: ctx.settings.git.createBranchCheckout, start: `refs/tags/${target.name}` }),
  },
  {
    id: 'tag.push',
    target: 'tag',
    group: 'manage',
    label: (_target, facts) => `Push to ${mainRemote(facts.overview)}`,
    visible: (_target, facts) => mainRemote(facts.overview) !== null,
    run: async ({ name }, ctx) => {
      const remote = mainRemote(ctx.facts.overview)!;
      await ctx.repo.act(() => ctx.api.pushTag(ctx.facts.project.id, remote, name), `Pushed ${name} to ${remote}`);
    },
  },
  {
    id: 'tag.delete',
    target: 'tag',
    group: 'manage',
    opensDialog: true,
    label: () => 'Delete',
    run: async ({ name }, ctx) => {
      if (!(await confirmAction(`Delete the tag ${name} from this repository?`, 'Delete tag', 'Delete'))) return;
      await ctx.repo.act(() => ctx.api.deleteTag(ctx.facts.project.id, name), `Deleted ${name}`);
      const { view } = ctx.repo;
      if (view.kind === 'history' && view.ref === name) ctx.repo.setView({ kind: 'history' });
    },
  },
  {
    id: 'tag.deleteRemote',
    target: 'tag',
    group: 'manage',
    opensDialog: true,
    label: (_target, facts) => `Delete on ${mainRemote(facts.overview)}`,
    visible: (_target, facts) => mainRemote(facts.overview) !== null,
    run: async ({ name }, ctx) => {
      const remote = mainRemote(ctx.facts.overview)!;
      if (!(await confirmAction(`Delete the tag ${name} on ${remote}, for everyone?`, 'Delete tag', 'Delete'))) return;
      await ctx.repo.act(() => ctx.api.deleteRemoteTag(ctx.facts.project.id, remote, name), `Deleted ${name} on ${remote}`);
    },
  },
  {
    id: 'tag.copyName',
    target: 'tag',
    group: 'copy',
    label: () => 'Copy tag name',
    run: async (target, ctx) => {
      await copyText(target.name);
      ctx.notify('success', 'Copied tag name');
    },
  },
];
