import type { Submodule } from '../../shared/model';
import { copyText } from '../components';
import type { Action, ActionContext } from './types';

/** Ones that are not at the commit the repository records, and can be brought there. */
export const outdated = (submodules: readonly Submodule[]): Submodule[] =>
  submodules.filter((s) => s.state === 'missing' || s.state === 'moved');

const update = (submodules: readonly Submodule[], ctx: ActionContext): Promise<void> =>
  ctx.repo.network('Update submodules', () =>
    ctx.api.updateSubmodules(
      ctx.facts.project.id,
      submodules.map((s) => s.path),
    ),
  );

export const submoduleActions: readonly Action<'submodule'>[] = [
  {
    id: 'submodule.open',
    target: 'submodule',
    group: 'open',
    label: () => 'Open submodule',
    available: ({ submodule }) => submodule.state !== 'missing' || 'Download it first',
    run: ({ submodule }, ctx) => ctx.repo.openFolder(`${ctx.facts.project.path}/${submodule.path}`),
  },
  {
    id: 'submodule.update',
    target: 'submodule',
    group: 'open',
    label: ({ submodule }) => (submodule.state === 'missing' ? 'Download' : 'Update to the recorded commit'),
    visible: ({ submodule }) => outdated([submodule]).length > 0,
    run: ({ submodule }, ctx) => update([submodule], ctx),
  },
  {
    id: 'submodule.copyPath',
    target: 'submodule',
    group: 'copy',
    label: () => 'Copy relative path',
    run: async ({ submodule }, ctx) => {
      await copyText(submodule.path);
      ctx.notify('success', 'Copied relative path');
    },
  },
  {
    id: 'submodule.copyUrl',
    target: 'submodule',
    group: 'copy',
    label: () => 'Copy URL',
    visible: ({ submodule }) => submodule.url !== '',
    run: async ({ submodule }, ctx) => {
      await copyText(submodule.url);
      ctx.notify('success', 'Copied URL');
    },
  },
];

export const updateAllSubmodules: Action<'repo'> = {
  id: 'repo.updateSubmodules',
  target: 'repo',
  group: 'network',
  label: () => 'Update Submodules',
  available: (_target, { overview: { submodules } }) =>
    outdated(submodules).length > 0 || (submodules.length ? 'They are all at the recorded commit' : 'There are no submodules'),
  run: (_target, ctx) => update(outdated(ctx.facts.overview.submodules), ctx),
};
