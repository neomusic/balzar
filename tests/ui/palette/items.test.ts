import { expect, test } from 'bun:test';
import type { Commit } from '../../../web/shared/model';
import { appMenuModel, type AppMenuEntry, type CommandContext } from '../../../web/ui/actions/appMenu';
import { registry } from '../../../web/ui/actions/index';
import { EMPTY_REPO_FACTS } from '../../../web/ui/actions/repo';
import type { ActionContext, RepoFacts } from '../../../web/ui/actions/types';
import { branchItems, commandItems, rank } from '../../../web/ui/palette/items';

const commands = {} as CommandContext;
const context = (facts: Partial<RepoFacts> = {}) => ({ facts: { ...EMPTY_REPO_FACTS, ...facts } }) as ActionContext;
const commit = { hash: 'a'.repeat(40), shortHash: 'aaaaaaa', subject: 'one', parents: ['b'] } as Commit;

test('every repository action is in the menu bar, and so in the palette', () => {
  const inMenu = (entries: readonly AppMenuEntry[]): string[] =>
    entries.flatMap((e) => (e.kind === 'submenu' ? inMenu(e.entries) : e.kind === 'action' ? [e.id] : []));
  expect(registry.repo.map((a) => a.id).filter((id) => !inMenu(appMenuModel('macos')).includes(id))).toEqual([]);
  const ids = commandItems(commands, context(), 'macos').map((i) => i.id);
  expect(registry.repo.map((a) => a.id).filter((id) => !ids.includes(id))).toEqual([]);
});

test('without a repository there are only the commands of the app, each once', () => {
  const items = commandItems(commands, null, 'linux');
  expect(items.every((i) => i.id.startsWith('app.'))).toBe(true);
  expect(items.filter((i) => i.label === 'Keyboard Shortcuts')).toHaveLength(1);
});

test('says why an action is unavailable, and lists it last', () => {
  const items = commandItems(commands, context(), 'macos');
  expect(items.find((i) => i.id === 'repo.stash')!.unavailable).toBe('Nothing to stash');
  const firstUnavailable = rank(items, '', 100).findIndex((i) => i.unavailable);
  expect(
    rank(items, '', 100)
      .slice(firstUnavailable)
      .every((i) => i.unavailable),
  ).toBe(true);
});

test('selected commits bring their own actions, submenus included', () => {
  const items = commandItems(commands, context({ selection: [commit], currentBranch: 'main' }), 'macos');
  expect(items.some((i) => i.id.startsWith('repo.commit.'))).toBe(false);
  expect(items.find((i) => i.id === 'commit.drop')).toMatchObject({ label: 'Edit history: Drop…', detail: 'aaaaaaa' });
});

test('branches cannot be switched to in the middle of an operation', () => {
  const branches = [{ name: 'main', current: true }, { name: 'dev' }] as RepoFacts['overview']['branches'];
  const items = branchItems(
    context({ overview: { ...EMPTY_REPO_FACTS.overview, branches }, operation: { kind: 'merge' } as RepoFacts['operation'] }),
  );
  expect(items.map((i) => [i.label, i.unavailable])).toEqual([['dev', 'Finish or abort the merge in progress first']]);
});

test('offers to check for updates only in a copy that can update', () => {
  const find = (canUpdate: boolean) => commandItems(commands, null, 'linux', canUpdate).find((i) => i.id === 'app.checkForUpdates');
  expect(find(true)).toMatchObject({ label: 'Check for Updates…', detail: 'Help' });
  expect(find(false)).toBeUndefined();
});
