import { expect, test } from 'bun:test';
import { appMenuModel, type AppMenuEntry } from '../../../web/ui/actions/appMenu';
import { registry } from '../../../web/ui/actions/index';

const flatten = (entries: readonly AppMenuEntry[], out: AppMenuEntry[] = []): AppMenuEntry[] => {
  for (const entry of entries) {
    out.push(entry);
    if (entry.kind === 'submenu') flatten(entry.entries, out);
  }
  return out;
};

const submenus = (entries: readonly AppMenuEntry[]) =>
  entries.filter((e): e is Extract<AppMenuEntry, { kind: 'submenu' }> => e.kind === 'submenu');

test('every action id in the menu model exists in the repo registry', () => {
  const ids = new Set(registry.repo.map((a) => a.id));
  for (const os of ['macos', 'windows', 'linux'] as const) {
    for (const entry of flatten(appMenuModel(os))) {
      if (entry.kind === 'action') expect(ids.has(entry.id)).toBe(true);
    }
  }
});

test('macOS gets an app menu as the first submenu, with the full predefined Edit set', () => {
  const model = appMenuModel('macos');
  expect(model[0]?.kind).toBe('submenu');

  const edit = submenus(model).find((s) => s.label === 'Edit');
  const predefined = edit?.entries.filter((e) => e.kind === 'predefined').map((e) => (e.kind === 'predefined' ? e.item : null));
  expect(predefined).toEqual(['Undo', 'Redo', 'Cut', 'Copy', 'Paste', 'SelectAll']);
});

test('Windows and Linux open on the File menu, with Settings there instead of an app menu', () => {
  for (const os of ['windows', 'linux'] as const) {
    const model = appMenuModel(os);
    expect(model[0]).toMatchObject({ kind: 'submenu', label: 'File' });
    const file = submenus(model).find((s) => s.label === 'File');
    expect(file?.entries.some((e) => e.kind === 'command' && e.id === 'app.settings')).toBe(true);
  }
});

test('checking for updates is in the app menu on macOS and in Help elsewhere, if the copy can update', () => {
  const menuWithIt = (os: 'windows' | 'macos' | 'linux', canUpdate: boolean) =>
    submenus(appMenuModel(os, canUpdate)).find((s) => s.entries.some((e) => e.kind === 'command' && e.id === 'app.checkForUpdates'))?.label;
  expect(menuWithIt('macos', true)).toBe('Balzar');
  expect(menuWithIt('windows', true)).toBe('Help');
  expect(menuWithIt('linux', true)).toBe('Help');
  expect(menuWithIt('macos', false)).toBeUndefined();
  expect(menuWithIt('linux', false)).toBeUndefined();
});
