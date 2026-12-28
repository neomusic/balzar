import type { UpdatesApi } from '../shared/api';
import type { UpdatePreferences, UpdateState, UpdateStatus } from '../shared/model';

const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

interface FoundUpdate {
  version: string;
  downloaded: boolean;
}

export interface UpdateBackend {
  check(): Promise<FoundUpdate | null>;
  download(onProgress: (percent: number) => void): Promise<void>;
  /** Resolves only when a running process held the install back; otherwise the app restarts. */
  install(): Promise<void>;
}

interface PreferenceStore {
  readonly updates: UpdatePreferences;
  saveUpdates(patch: UpdatePreferences): Promise<void>;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const createUpdates = (backend: UpdateBackend, store: PreferenceStore, now: () => number = Date.now): UpdatesApi => {
  let state: UpdateState = { kind: 'idle' };
  const listeners = new Set<(status: UpdateStatus) => void>();

  const status = (): UpdateStatus => ({ autoCheck: store.updates.autoCheck ?? false, state });
  const publish = (next: UpdateState) => {
    state = next;
    for (const listener of listeners) listener(status());
  };

  const isDue = (): boolean => {
    const last = store.updates.lastCheckedAt;
    return last === undefined || last > now() || now() - last >= CHECK_INTERVAL_MS;
  };

  /** The version being downloaded or installed, which no check may replace. */
  const underWay = (): string | null => (state.kind === 'downloading' || state.kind === 'installing' ? state.version : null);

  const check = async (): Promise<string | null> => {
    const before = underWay();
    if (before) return before;
    const found = await backend.check();
    await store.saveUpdates({ lastCheckedAt: now() });
    const meanwhile = underWay();
    if (meanwhile) return meanwhile;
    if (found) publish({ kind: found.downloaded ? 'ready' : 'available', version: found.version });
    else if (state.kind !== 'consent') publish({ kind: 'idle' });
    return found?.version ?? null;
  };

  const checkIfDue = async (): Promise<void> => {
    if (isDue()) await check().catch(() => undefined);
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      listener(status());
      return () => listeners.delete(listener);
    },

    start: async () => {
      const { autoCheck } = store.updates;
      if (autoCheck === undefined) publish({ kind: 'consent' });
      else if (autoCheck) await checkIfDue();
    },

    check,

    setAutoCheck: async (enabled) => {
      await store.saveUpdates({ autoCheck: enabled });
      publish(state.kind === 'consent' ? { kind: 'idle' } : state);
      if (enabled) await checkIfDue();
    },

    download: async () => {
      if (state.kind !== 'available') return;
      const { version } = state;
      publish({ kind: 'downloading', version, percent: null });
      try {
        // Progress travels apart from the result and can arrive after it.
        await backend.download((percent) => {
          if (state.kind === 'downloading') publish({ kind: 'downloading', version, percent });
        });
        publish({ kind: 'ready', version });
      } catch (error) {
        publish({ kind: 'failed', version, message: messageOf(error) });
      }
    },

    install: async () => {
      if (state.kind !== 'ready') return;
      const { version } = state;
      publish({ kind: 'installing', version });
      try {
        await backend.install();
        publish({ kind: 'ready', version, problem: 'Git is still running' });
      } catch (error) {
        publish({ kind: 'failed', version, message: messageOf(error) });
      }
    },

    later: () => {
      if (state.kind === 'available' || state.kind === 'ready' || state.kind === 'failed') publish({ kind: 'idle' });
    },
  };
};
