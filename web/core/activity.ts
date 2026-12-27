import type { Activity, ActivityProgress } from '../shared/model';
import { native } from './native';
import type { ProcessStream, RunResult } from './process';

/** Reads the latest of Git's progress lines, which overwrite each other with `\r`. */
export const parseProgress = (chunk: string): ActivityProgress | null => {
  const line = chunk
    .split(/[\r\n]/)
    .filter(Boolean)
    .at(-1);
  const match = /^(?:remote: )?([A-Za-z ]+): +(\d+)% \(\d+\/\d+\)(?:, ([^|]+\| [^,]+))?/.exec(line ?? '');
  if (!match) return null;
  const [, phase = '', percent, transfer] = match;
  return { phase, percent: Number(percent), transfer: transfer?.trim() ?? null };
};

/** The network commands under way, which are the ones that can take minutes and be called off. */
export const createActivities = () => {
  let running: readonly Activity[] = [];
  let nextId = 1;
  const listeners = new Set<(activities: readonly Activity[]) => void>();

  const publish = (next: readonly Activity[]) => {
    running = next;
    for (const listener of listeners) listener(running);
  };
  const update = (id: string, change: Partial<Activity>) => publish(running.map((a) => (a.id === id ? { ...a, ...change } : a)));

  return {
    subscribe: (listener: (activities: readonly Activity[]) => void): (() => void) => {
      listeners.add(listener);
      listener(running);
      return () => listeners.delete(listener);
    },

    track: async (label: string, run: (stream: ProcessStream) => Promise<RunResult>): Promise<RunResult> => {
      const id = `network-${nextId++}`;
      publish([...running, { id, label, progress: null, cancelling: false }]);
      const onStderr = (chunk: string) => {
        const progress = parseProgress(chunk);
        if (progress) update(id, { progress });
      };
      try {
        const result = await run({ id, onStderr });
        const cancelled = running.find((a) => a.id === id)?.cancelling && result.code !== 0;
        if (cancelled) throw new Error(`${label} was cancelled`);
        return result;
      } finally {
        publish(running.filter((a) => a.id !== id));
      }
    },

    cancel: async (id: string): Promise<void> => {
      update(id, { cancelling: true });
      await native.cancelProcess(id);
    },
  };
};
