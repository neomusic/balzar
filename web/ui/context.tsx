import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { BalzarApi } from '../shared/api';
import type { Snapshot } from '../shared/model';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  text: string;
  action?: ToastAction;
}

interface AppState {
  api: BalzarApi;
  snapshot: Snapshot;
  refresh(): void;
  notify(kind: Toast['kind'], text: string, action?: ToastAction): void;
  dismiss(id: number): void;
  /** Runs an action, reporting failures as toasts; resolves to undefined on error. */
  attempt<T>(action: () => Promise<T>, success?: string): Promise<T | undefined>;
  busy: boolean;
  toasts: Toast[];
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ api, children }: { api: BalzarApi; children: ReactNode }) {
  const [snapshot, setSnapshot] = useState(() => api.snapshot());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState(0);
  const nextId = useRef(1);

  const refresh = useCallback(() => setSnapshot(api.snapshot()), [api]);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const notify = useCallback(
    (kind: Toast['kind'], text: string, action?: ToastAction) => {
      const id = nextId.current++;
      setToasts((list) => [...list.slice(-3), { id, kind, text, action }]);
      setTimeout(() => dismiss(id), kind === 'error' ? 9000 : action ? 8000 : 4000);
    },
    [dismiss],
  );

  const attempt = useCallback(
    async <T,>(action: () => Promise<T>, success?: string): Promise<T | undefined> => {
      setPending((n) => n + 1);
      try {
        const result = await action();
        if (success) notify('success', success);
        return result;
      } catch (error) {
        notify('error', error instanceof Error ? error.message : String(error));
        return undefined;
      } finally {
        setPending((n) => n - 1);
        refresh();
      }
    },
    [notify, refresh],
  );

  const value = useMemo(
    () => ({ api, snapshot, refresh, notify, dismiss, attempt, busy: pending > 0, toasts }),
    [api, snapshot, refresh, notify, dismiss, attempt, pending, toasts],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp outside AppProvider');
  return ctx;
}
