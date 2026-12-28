import { beforeEach, expect, test } from 'bun:test';
import { native } from '../../web/core/native';
import { initPlatform } from '../../web/core/platform';
import { Store } from '../../web/core/store';

let saved: string | null = null;

beforeEach(async () => {
  saved = null;
  native.platform = async () => ({ os: 'linux', home: '/home/ada', appData: '/data', localAppData: null });
  native.loadState = async (backup) => (backup ? null : saved);
  native.saveState = async (contents) => {
    saved = contents;
  };
  await initPlatform();
});

test('a document from before updates existed has no answer on them', async () => {
  saved = JSON.stringify({ version: 1, projects: [], settings: { gitPath: '/opt/git' } });
  const store = await Store.open();
  expect(store.updates).toEqual({});
  expect(store.settings.gitPath).toBe('/opt/git');
});

test('saving settings leaves the update preferences alone', async () => {
  const store = await Store.open();
  const draft = { ...store.settings };
  await store.saveUpdates({ autoCheck: true });
  await store.saveUpdates({ lastCheckedAt: 5 });
  await store.updateSettings(draft);
  expect((await Store.open()).updates).toEqual({ autoCheck: true, lastCheckedAt: 5 });
});
