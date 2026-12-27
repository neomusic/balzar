import type { SwitchTarget } from './model';

/** How a target reads in the UI and in stash messages: a branch or tag by name, a commit by its short SHA. */
export const describeTarget = (target: SwitchTarget): string => {
  if (target.kind === 'branch') return target.name;
  if (/^[0-9a-f]{40,64}$/.test(target.rev)) return target.rev.slice(0, 7);
  return target.rev.replace(/^refs\/(tags|remotes)\//, '');
};
