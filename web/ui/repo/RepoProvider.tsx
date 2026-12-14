import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { native } from '../../core/native';
import { windowTitle } from '../../core/windowTitle';
import type { Identity, OperationOutcome, Project, RepoIdentity, RepoOverview } from '../../shared/model';
import { useApp } from '../context';

export type View = { kind: 'changes' } | { kind: 'history'; ref?: string } | { kind: 'settings' };

export interface RepoController {
  project: Project;
  overview: RepoOverview | null;
  repoIdentity: RepoIdentity | null;
  identity: Identity | undefined;
  error: string | null;
  version: number;
  view: View;
  setView: (view: View) => void;
  reload: () => Promise<void>;
  close: () => void;
  act: <T>(action: () => Promise<T>, success?: string) => Promise<T | undefined>;
  network: (label: string, action: () => Promise<string>) => Promise<void>;
  /** Like act, for stateful operations: on a stop, switches to the Working copy and explains what to do next. */
  operate: (label: string, action: () => Promise<OperationOutcome>) => Promise<OperationOutcome | undefined>;
}

const Ctx = createContext<RepoController | null>(null);

export const RepoProvider = ({ project, onClose, children }: { project: Project; onClose: () => void; children: ReactNode }) => {
  const { api, snapshot, attempt, notify } = useApp();
  const [overview, setOverview] = useState<RepoOverview | null>(null);
  const [repoIdentity, setRepoIdentity] = useState<RepoIdentity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: 'changes' });
  const [version, setVersion] = useState(0);

  const reload = useCallback(async () => {
    try {
      const [next, resolved] = await Promise.all([api.overview(project.id), api.repoIdentity(project.id)]);
      setOverview(next);
      setRepoIdentity(resolved);
      setError(null);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api, project.id]);

  useEffect(() => {
    void reload();
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reload]);

  useEffect(() => {
    void native.setWindowTitle(windowTitle(project.name, overview));
  }, [project.name, overview]);

  useEffect(() => () => void native.setWindowTitle(windowTitle(null, null)), []);

  const act = useCallback(
    async <T,>(action: () => Promise<T>, success?: string) => {
      const result = await attempt(action, success);
      await reload();
      return result;
    },
    [attempt, reload],
  );

  const network = useCallback(
    async (label: string, action: () => Promise<string>) => {
      const output = await act(action);
      if (output !== undefined) notify('success', output.split('\n').filter(Boolean).slice(-2).join('\n') || `${label} complete`);
    },
    [act, notify],
  );

  const operate = useCallback(
    async (label: string, action: () => Promise<OperationOutcome>) => {
      const outcome = await act(action);
      if (outcome?.kind === 'completed') notify('success', `${label} complete`);
      if (outcome?.kind === 'stopped') {
        setView({ kind: 'changes' });
        notify(
          'info',
          outcome.conflicts.length
            ? `${label} stopped on ${outcome.conflicts.length} conflict${outcome.conflicts.length === 1 ? '' : 's'}. Resolve them, then continue.`
            : `${label} paused. Continue when ready.`,
        );
      }
      return outcome;
    },
    [act, notify],
  );

  const identity = snapshot.identities.find((i) => i.id === (project.identityId ?? snapshot.settings.defaultIdentityId));

  const value = useMemo<RepoController>(
    () => ({ project, overview, repoIdentity, identity, error, version, view, setView, reload, close: onClose, act, network, operate }),
    [project, overview, repoIdentity, identity, error, version, view, reload, onClose, act, network, operate],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export const useRepo = (): RepoController => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useRepo outside RepoProvider');
  return ctx;
};
