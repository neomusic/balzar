import type { Action, ActionContext, Availability, MenuSpec, RepoFacts, Target, TargetOf } from './types';

export const availabilityOf = <K extends Target['kind']>(action: Action<K>, target: TargetOf<K>, facts: RepoFacts): Availability => {
  if (action.startsOperation && facts.operation && facts.operation.kind !== 'squash') {
    return `Finish or abort the ${facts.operation.kind} in progress first`;
  }
  return action.available?.(target, facts) ?? true;
};

/** For actions that write to the current branch, which a detached HEAD does not have. */
export const onBranch = (_target: unknown, facts: RepoFacts): Availability => facts.currentBranch !== null || 'Checkout a branch first';

export const buildMenu = <K extends Target['kind']>(actions: readonly Action<K>[], target: TargetOf<K>, ctx: ActionContext): MenuSpec[] => {
  const out: MenuSpec[] = [];
  let lastGroup: string | null = null;
  for (const action of actions) {
    if (action.visible && !action.visible(target, ctx.facts)) continue;
    if (lastGroup !== null && action.group !== lastGroup) out.push({ kind: 'separator' });
    lastGroup = action.group;
    const label = action.label(target, ctx.facts);
    if (action.children) {
      const items = buildMenu(action.children, target, ctx);
      if (items.length) out.push({ kind: 'submenu', label, items });
      continue;
    }
    out.push({
      kind: 'item',
      id: action.id,
      label: action.opensDialog ? `${label}…` : label,
      enabled: availabilityOf(action, target, ctx.facts) === true,
      ...(action.accelerator ? { accelerator: action.accelerator } : {}),
      run: () => void action.run?.(target, ctx),
    });
  }
  return out;
};
