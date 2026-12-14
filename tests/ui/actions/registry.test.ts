import { expect, test } from 'bun:test';
import { registry } from '../../../web/ui/actions/index';
import type { Action, Target } from '../../../web/ui/actions/types';

type AnyAction = Action<Target['kind']>;

const walk = <T>(actions: readonly AnyAction[], pick: (action: AnyAction) => T | undefined, out: T[] = []): T[] => {
  for (const action of actions) {
    const value = pick(action);
    if (value !== undefined) out.push(value);
    if (action.children) walk(action.children as readonly AnyAction[], pick, out);
  }
  return out;
};

const allActions = Object.values(registry) as readonly AnyAction[][];

test('every action id in the registry is unique', () => {
  const ids = allActions.flatMap((actions) => walk(actions, (a) => a.id));
  expect(ids.length).toBe(new Set(ids).size);
});

test('every accelerator in the registry is unique', () => {
  const accelerators = allActions.flatMap((actions) => walk(actions, (a) => a.accelerator));
  expect(accelerators.length).toBe(new Set(accelerators).size);
});

const RESERVED_ON_MACOS = new Set(['CmdOrCtrl+H', 'CmdOrCtrl+M', 'CmdOrCtrl+Q']);

test('no accelerator collides with a reserved macOS shortcut', () => {
  const accelerators = allActions.flatMap((actions) => walk(actions, (a) => a.accelerator));
  expect(accelerators.filter((a) => RESERVED_ON_MACOS.has(a))).toEqual([]);
});

test('CmdOrCtrl+W closes the repository rather than the window', () => {
  const ids = allActions.flatMap((actions) => walk(actions, (a) => (a.accelerator === 'CmdOrCtrl+W' ? a.id : undefined)));
  expect(ids).toEqual(['repo.close']);
});
