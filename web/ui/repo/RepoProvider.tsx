import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GitError } from '../../core/errors';
import { native } from '../../core/native';
import { windowTitle } from '../../core/windowTitle';
import type {
  Branch,
  Commit,
  ConflictContext,
  DirtyStrategy,
  Identity,
  OperationOutcome,
  Project,
  RepoIdentity,
  RepoOverview,
  Stash,
  SwitchPreview,
  SwitchTarget,
} from '../../shared/model';
import { describeTarget } from '../../shared/switchTarget';
import { outdated } from '../actions/submodule';
import { useApp } from '../context';

export type View =
  | { kind: 'changes' }
  /** `commit` is one to select and scroll to. */
  | { kind: 'history'; ref?: string; commit?: Commit }
  | { kind: 'reflog'; ref: string }
  | { kind: 'stash'; sha: string }
  | { kind: 'edit-history'; from: string }
  | { kind: 'pull-requests' }
  | { kind: 'merge-file'; path: string }
  | { kind: 'file-history'; path: string; ref?: string }
  | { kind: 'blame'; path: string; rev?: string }
  | { kind: 'compare'; from: string; to: string | null; path?: string }
  | { kind: 'settings' };

export type RepoDialog =
  | { kind: 'switch'; target: SwitchTarget; preview: SwitchPreview; blocked: boolean; then?: RepoDialog }
  | { kind: 'merge'; source: string; into: string }
  | { kind: 'rebase'; onto: string; branch: string }
  | { kind: 'pick'; action: 'cherry-pick' | 'revert'; commits: Commit[]; branch?: string; noCommit?: boolean; conflicts?: string[] }
  | { kind: 'reset'; branch: string; target: string }
  | { kind: 'force-push' }
  | { kind: 'push'; branch: Branch }
  | { kind: 'stash'; paths?: string[] }
  | { kind: 'stash-name'; purpose: 'branch' | 'rename'; stash: Stash }
  | { kind: 'checkout' }
  | { kind: 'create-branch'; checkout: boolean; start?: string; name?: string }
  | { kind: 'worktree'; branch: Branch; name: string }
  | { kind: 'rename-branch'; branch: Branch }
  | { kind: 'upstream'; branch: Branch }
  | { kind: 'delete-branch'; branch: Branch }
  | { kind: 'create-tag'; target: string }
  | { kind: 'edit-commit'; action: 'reword' | 'squash' | 'drop'; commit: Commit }
  | { kind: 'apply-patch'; file: string };

export interface RepoController {
  project: Project;
  overview: RepoOverview | null;
  repoIdentity: RepoIdentity | null;
  identity: Identity | undefined;
  /** Set only while HEAD is detached. */
  detached: SwitchPreview | null;
  /** Set only while files are in conflict. */
  conflict: ConflictContext | null;
  /** The file open in the external merge tool, if any. */
  mergingPath: string | null;
  openMergeTool: (path: string) => Promise<void>;
  error: string | null;
  version: number;
  view: View;
  setView: (view: View) => void;
  /** Selected in History, in the order shown; empty in any other view. */
  selectedCommits: readonly Commit[];
  setSelectedCommits: (commits: readonly Commit[]) => void;
  reload: () => Promise<void>;
  close: () => void;
  /** Opens a folder that belongs to this repository in place of it, such as a worktree. */
  openFolder: (path: string) => Promise<void>;
  /** Runs an action, reloads, and says how it went; the message offers Undo when there is something to undo. */
  act: <T>(action: () => Promise<T>, success?: string | ((result: T) => string | null)) => Promise<T | undefined>;
  undo: () => Promise<void>;
  network: (label: string, action: () => Promise<string>) => Promise<void>;
  /** Like act, for stateful operations: on a stop, switches to the Working copy and explains what to do next. */
  operate: (label: string, action: () => Promise<OperationOutcome>) => Promise<OperationOutcome | undefined>;
  dialog: RepoDialog | null;
  setDialog: (dialog: RepoDialog | null) => void;
  /**
   * The one way to change branch or commit: switches right away, or asks first when work could be
   * left behind. `then` opens once the switch has happened.
   */
  requestSwitch: (target: SwitchTarget, then?: RepoDialog) => Promise<void>;
  runSwitch: (target: SwitchTarget, strategy: DirtyStrategy, then?: RepoDialog) => Promise<void>;
}

const wouldOverwrite = (error: unknown): boolean =>
  error instanceof GitError && (error.code === 'local-changes-overwritten' || error.code === 'untracked-overwritten');

/** Submodules left behind by something that moved this repository to other commits. */
const newlyOutdated = (before: RepoOverview, after: RepoOverview): string[] => {
  const fine = new Set(before.submodules.filter((s) => !outdated([s]).length).map((s) => s.path));
  const known = new Set(before.submodules.map((s) => s.path));
  return outdated(after.submodules)
    .map((s) => s.path)
    .filter((path) => fine.has(path) || !known.has(path));
};

const Ctx = createContext<RepoController | null>(null);

export const RepoProvider = ({
  project,
  onClose,
  onOpen,
  children,
}: {
  project: Project;
  onClose: () => void;
  onOpen: (project: Project) => void;
  children: ReactNode;
}) => {
  const { api, snapshot, attempt, notify } = useApp();
  const [overview, setOverview] = useState<RepoOverview | null>(null);
  const [repoIdentity, setRepoIdentity] = useState<RepoIdentity | null>(null);
  const [detached, setDetached] = useState<SwitchPreview | null>(null);
  const [conflict, setConflict] = useState<ConflictContext | null>(null);
  const [mergingPath, setMergingPath] = useState<string | null>(null);
  const [dialog, setDialog] = useState<RepoDialog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: 'changes' });
  const [version, setVersion] = useState(0);
  const [selectedCommits, setSelectedCommits] = useState<readonly Commit[]>([]);

  const latestUndoable = useRef(0);
  const undoRef = useRef<() => Promise<void>>(async () => {});
  const lastOverview = useRef<RepoOverview | null>(null);
  const updateRef = useRef<(paths: string[]) => Promise<void>>(async () => {});

  const load = useCallback(async (): Promise<RepoOverview | null> => {
    try {
      const [next, resolved] = await Promise.all([api.overview(project.id), api.repoIdentity(project.id)]);
      const [preview, sides] = await Promise.all([
        next.status.detached ? api.previewSwitch(project.id) : null,
        next.status.changes.some((c) => c.conflict) ? api.conflictContext(project.id) : null,
      ]);
      setOverview(next);
      lastOverview.current = next;
      setDetached(preview);
      setConflict(sides);
      setRepoIdentity(resolved);
      setError(null);
      setVersion((v) => v + 1);
      latestUndoable.current = Math.max(latestUndoable.current, next.undoable?.id ?? 0);
      return next;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, [api, project.id]);

  const reload = useCallback(async () => {
    await load();
  }, [load]);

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
    async <T,>(action: () => Promise<T>, success?: string | ((result: T) => string | null)) => {
      const known = latestUndoable.current;
      const before = lastOverview.current;
      const outcome = await attempt(async () => ({ result: await action() }));
      const next = await load();
      const undoable = next?.undoable;
      const isNew = undoable ? undoable.id > known : false;
      if (!outcome) return undefined;
      const text = typeof success === 'function' ? success(outcome.result) : success;
      const behind = before && next && before.status.head !== next.status.head ? newlyOutdated(before, next) : [];
      if (behind.length) {
        notify('info', `${behind.join(', ')}: another commit is recorded now`, {
          label: 'Update submodules',
          run: () => void updateRef.current(behind),
        });
      }
      if (text) notify('success', text, isNew ? { label: 'Undo', run: () => void undoRef.current() } : undefined);
      return outcome.result;
    },
    [attempt, load, notify],
  );

  const undo = useCallback(async () => {
    await act(
      () => api.undo(project.id),
      (label) => `Undone: ${label}`,
    );
  }, [act, api, project.id]);
  undoRef.current = undo;

  const openFolder = useCallback(
    async (path: string) => {
      const linked = await attempt(() => api.linkedProject(project.id, path));
      if (linked) onOpen(linked);
    },
    [api, attempt, onOpen, project.id],
  );

  const network = useCallback(
    async (label: string, action: () => Promise<string>) => {
      const output = await act(action);
      if (output !== undefined) notify('success', output.split('\n').filter(Boolean).slice(-2).join('\n') || `${label} complete`);
    },
    [act, notify],
  );

  updateRef.current = (paths) => network('Update submodules', () => api.updateSubmodules(project.id, paths));

  const operate = useCallback(
    async (label: string, action: () => Promise<OperationOutcome>) => {
      const outcome = await act(action, (result) => (result.kind === 'completed' ? `${label} complete` : null));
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

  // Outside `act`: the tool can stay open for minutes, and the rest of the app must stay usable meanwhile.
  const openMergeTool = useCallback(
    async (path: string) => {
      setMergingPath(path);
      try {
        await api.openMergeTool(project.id, path);
      } catch (e) {
        notify('error', e instanceof Error ? e.message : String(e));
      } finally {
        setMergingPath(null);
        await reload();
      }
    },
    [api, notify, project.id, reload],
  );

  const runSwitch = useCallback(
    async (target: SwitchTarget, strategy: DirtyStrategy, then?: RepoDialog) => {
      const name = describeTarget(target);
      const result = await act(
        async () => {
          try {
            await api.switchTo(project.id, target, strategy);
            return 'switched' as const;
          } catch (e) {
            if (strategy === 'bring' && wouldOverwrite(e)) return api.previewSwitch(project.id);
            throw e;
          }
        },
        (outcome) =>
          outcome === 'switched' ? `Switched to ${name}.${strategy === 'stash' ? ' Your changes are in the latest stash.' : ''}` : null,
      );
      if (!result) return;
      if (result !== 'switched') return setDialog({ kind: 'switch', target, preview: result, blocked: true, then });
      if (then) setDialog(then);
    },
    [act, api, project.id],
  );

  const requestSwitch = useCallback(
    async (target: SwitchTarget, then?: RepoDialog) => {
      const preview = await attempt(() => api.previewSwitch(project.id));
      if (!preview) return;
      if (preview.dirty || preview.orphaned.length > 0) setDialog({ kind: 'switch', target, preview, blocked: false, then });
      else await runSwitch(target, 'bring', then);
    },
    [api, attempt, project.id, runSwitch],
  );

  const identity = snapshot.identities.find((i) => i.id === (project.identityId ?? snapshot.settings.defaultIdentityId));

  const value = useMemo<RepoController>(
    () => ({
      project,
      overview,
      repoIdentity,
      identity,
      detached,
      conflict,
      mergingPath,
      openMergeTool,
      error,
      version,
      view,
      setView,
      selectedCommits,
      setSelectedCommits,
      reload,
      close: onClose,
      openFolder,
      act,
      undo,
      network,
      operate,
      dialog,
      setDialog,
      requestSwitch,
      runSwitch,
    }),
    [
      project,
      overview,
      repoIdentity,
      identity,
      detached,
      conflict,
      mergingPath,
      openMergeTool,
      error,
      version,
      view,
      selectedCommits,
      reload,
      onClose,
      openFolder,
      act,
      undo,
      network,
      operate,
      dialog,
      requestSwitch,
      runSwitch,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export const useRepo = (): RepoController => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useRepo outside RepoProvider');
  return ctx;
};
