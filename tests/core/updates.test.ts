import { expect, test } from 'bun:test';
import { createUpdates, type UpdateBackend } from '../../web/core/updates';
import type { UpdatePreferences, UpdateState } from '../../web/shared/model';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;

const setup = (updates: UpdatePreferences = {}, overrides: Partial<UpdateBackend> = {}) => {
  let checks = 0;
  const store = {
    updates,
    saveUpdates: async (patch: UpdatePreferences) => {
      store.updates = { ...store.updates, ...patch };
    },
  };
  const backend: UpdateBackend = {
    check: async () => ({ version: '1.1.0', downloaded: false }),
    download: async () => undefined,
    install: async () => undefined,
    ...overrides,
  };
  const { check } = backend;
  backend.check = () => {
    checks += 1;
    return check();
  };
  const api = createUpdates(backend, store, () => NOW);
  const seen: UpdateState[] = [];
  api.subscribe((status) => seen.push(status.state));
  return { api, store, seen, state: () => seen.at(-1), checks: () => checks };
};

test('asks before the first check, and does not go online until answered', async () => {
  const { api, state, checks, store } = setup();
  await api.start();
  expect(state()).toEqual({ kind: 'consent' });
  expect(checks()).toBe(0);
  expect(store.updates).toEqual({});
});

test('a refusal is kept, and nothing is checked', async () => {
  const { api, state, checks, store } = setup();
  await api.start();
  await api.setAutoCheck(false);
  await api.start();
  expect(state()).toEqual({ kind: 'idle' });
  expect(store.updates.autoCheck).toBe(false);
  expect(checks()).toBe(0);
});

test('agreeing checks at once', async () => {
  const { api, state, checks, store } = setup();
  await api.start();
  await api.setAutoCheck(true);
  expect(checks()).toBe(1);
  expect(state()).toEqual({ kind: 'available', version: '1.1.0' });
  expect(store.updates).toEqual({ autoCheck: true, lastCheckedAt: NOW });
});

test('checks at most once a day', async () => {
  const checksAfter = async (lastCheckedAt?: number) => {
    const { api, checks } = setup({ autoCheck: true, lastCheckedAt });
    await api.start();
    return checks();
  };
  expect(await checksAfter(undefined)).toBe(1);
  expect(await checksAfter(NOW - DAY + 1)).toBe(0);
  expect(await checksAfter(NOW - DAY)).toBe(1);
  // A clock that was set back must not silence checks until it catches up.
  expect(await checksAfter(NOW + 1)).toBe(1);
});

test('an automatic check fails silently and is tried again next time', async () => {
  const offline = { check: () => Promise.reject(new Error('offline')) };
  const { api, state, store } = setup({ autoCheck: true }, offline);
  await api.start();
  expect(state()).toEqual({ kind: 'idle' });
  expect(store.updates.lastCheckedAt).toBeUndefined();
  await expect(api.check()).rejects.toThrow('offline');
});

test('a manual check ignores both the refusal and the interval', async () => {
  const { api, state } = setup({ autoCheck: false, lastCheckedAt: NOW });
  expect(await api.check()).toBe('1.1.0');
  expect(state()).toEqual({ kind: 'available', version: '1.1.0' });
});

test('finding nothing leaves an unanswered question open', async () => {
  const { api, state } = setup({}, { check: async () => null });
  await api.start();
  expect(await api.check()).toBeNull();
  expect(state()).toEqual({ kind: 'consent' });
});

test('downloads with progress, then waits for a restart', async () => {
  const { api, seen } = setup(
    {},
    {
      download: async (onProgress) => {
        onProgress(40);
      },
    },
  );
  await api.check();
  await api.download();
  expect(seen.slice(-3)).toEqual([
    { kind: 'downloading', version: '1.1.0', percent: null },
    { kind: 'downloading', version: '1.1.0', percent: 40 },
    { kind: 'ready', version: '1.1.0' },
  ]);
});

test('progress that arrives after the download has ended is ignored', async () => {
  let report: (percent: number) => void = () => {};
  const { api, state } = setup(
    {},
    {
      download: async (onProgress) => {
        report = onProgress;
      },
    },
  );
  await api.check();
  await api.download();
  report(100);
  expect(state()).toEqual({ kind: 'ready', version: '1.1.0' });
});

test('a check during a download leaves the download alone', async () => {
  let finish = () => {};
  const { api, state, checks } = setup({}, { download: () => new Promise<void>((resolve) => (finish = resolve)) });
  await api.check();
  const downloading = api.download();
  expect(await api.check()).toBe('1.1.0');
  expect(checks()).toBe(1);
  expect(state()?.kind).toBe('downloading');
  finish();
  await downloading;
  expect(state()?.kind).toBe('ready');
});

test('put off, a downloaded update comes back ready', async () => {
  const { api, state } = setup({}, { check: async () => ({ version: '1.1.0', downloaded: true }) });
  await api.check();
  api.later();
  expect(state()).toEqual({ kind: 'idle' });
  await api.check();
  expect(state()).toEqual({ kind: 'ready', version: '1.1.0' });
});

test('a failed download says why', async () => {
  const { api, state } = setup({}, { download: () => Promise.reject(new Error('signature mismatch')) });
  await api.check();
  await api.download();
  expect(state()).toEqual({ kind: 'failed', version: '1.1.0', message: 'signature mismatch' });
});

test('an install that is held back can be tried again, one that fails is reported', async () => {
  const downloaded = { check: async () => ({ version: '1.1.0', downloaded: true }) };
  const held = setup({}, downloaded);
  await held.api.check();
  await held.api.install();
  expect(held.state()).toEqual({ kind: 'ready', version: '1.1.0', problem: 'Git is still running' });

  // Tauri rejects with the bare string a command returned.
  const broken = setup({}, { ...downloaded, install: () => Promise.reject('read-only file system') });
  await broken.api.check();
  await broken.api.install();
  expect(broken.state()).toEqual({ kind: 'failed', version: '1.1.0', message: 'read-only file system' });
});
