import { describe, expect, test } from 'bun:test';
import type { BalzarApi } from '../../../web/shared/api';
import { EDITOR_DEFAULTS, GIT_DEFAULTS, GRAPH_DEFAULTS } from '../../../web/config';
import type { Branch, Commit, FileChange, Project, RepoOverview, Settings } from '../../../web/shared/model';
import { buildMenu } from '../../../web/ui/actions/build';
import { branchActions } from '../../../web/ui/actions/branch';
import { commitActions } from '../../../web/ui/actions/commit';
import { fileActions } from '../../../web/ui/actions/file';
import { repoActions } from '../../../web/ui/actions/repo';
import type { Action, ActionContext, MenuSpec, Target, TargetOf } from '../../../web/ui/actions/types';
import type { RepoController } from '../../../web/ui/repo/RepoProvider';

const project: Project = { id: 'p1', name: 'balzar', path: '/repos/balzar', addedAt: '2026-01-01T00:00:00Z' };

const overview = (operation: RepoOverview['operation'] = null): RepoOverview => ({
  status: { branch: 'main', upstream: null, ahead: 0, behind: 0, detached: false, changes: [], head: 'abc' },
  branches: [],
  remotes: [],
  tags: [],
  stashes: [],
  operation,
  undoable: null,
  worktrees: [],
  submodules: [],
  lfs: 'unused',
});

const settings: Settings = {
  gitPath: 'git',
  onePasswordAgentPath: '',
  cloneRoot: '/repos',
  git: GIT_DEFAULTS,
  editor: EDITOR_DEFAULTS,
  graph: GRAPH_DEFAULTS,
  mergeTool: '',
  globalIdentityImported: true,
};

const makeContext = (operation: RepoOverview['operation'] = null): ActionContext => ({
  api: {} as BalzarApi,
  repo: {} as RepoController,
  settings,
  notify: () => {},
  facts: {
    project,
    overview: overview(operation),
    currentBranch: 'main',
    operation,
    dirty: false,
    accounts: [],
    selection: [],
    os: 'macos',
  },
});

const branchTarget = (patch: Partial<Branch>): TargetOf<'branch'> => ({
  kind: 'branch',
  branch: { name: 'main', remote: false, current: false, ahead: 0, behind: 0, lastCommit: '', ...patch },
});

const commit = (patch: Partial<Commit> = {}): Commit => ({
  hash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  shortHash: 'aaaaaaa',
  treeHash: 't',
  parents: [],
  authorName: 'Ada',
  authorEmail: 'ada@example.com',
  date: '2026-01-01T00:00:00Z',
  subject: 'Fix bug',
  body: '',
  refs: [],
  ...patch,
});

const fileChange = (patch: Partial<FileChange>): FileChange => ({
  path: 'src/app.ts',
  index: 'unmodified',
  worktree: 'modified',
  ...patch,
});

const idsOf = (spec: readonly MenuSpec[]): string[] =>
  spec.flatMap((item) => (item.kind === 'item' ? [item.id] : item.kind === 'submenu' ? idsOf(item.items) : []));

const run = <K extends Target['kind']>(actions: readonly Action<K>[], target: TargetOf<K>, ctx: ActionContext) =>
  buildMenu(actions, target, ctx);

describe('branch menu', () => {
  test('hides Checkout and Delete on the current local branch', () => {
    const spec = run(branchActions, branchTarget({ current: true }), makeContext());
    expect(idsOf(spec)).toEqual([
      'branch.reflog',
      'branch.createBranch',
      'branch.worktree',
      'branch.createTag',
      'branch.rename',
      'branch.upstream',
      'branch.reset',
      'branch.copyName',
    ]);
  });

  test('offers Checkout and Delete on another local branch', () => {
    const spec = run(branchActions, branchTarget({ name: 'feature' }), makeContext());
    expect(idsOf(spec)).toEqual([
      'branch.checkout',
      'branch.merge',
      'branch.rebase',
      'branch.compare',
      'branch.reflog',
      'branch.createBranch',
      'branch.worktree',
      'branch.createTag',
      'branch.rename',
      'branch.upstream',
      'branch.reset',
      'branch.delete',
      'branch.copyName',
    ]);
  });

  test('hides Delete and relabels Checkout for a remote branch', () => {
    const spec = run(branchActions, branchTarget({ name: 'origin/feature', remote: true }), makeContext());
    expect(idsOf(spec)).toEqual([
      'branch.checkout',
      'branch.checkoutDetached',
      'branch.merge',
      'branch.rebase',
      'branch.compare',
      'branch.createBranch',
      'branch.worktree',
      'branch.createTag',
      'branch.delete',
      'branch.copyName',
    ]);
    const checkout = spec.find((item) => item.kind === 'item' && item.id === 'branch.checkout');
    expect(checkout).toMatchObject({ label: 'Checkout as local branch' });
  });

  test('disables Checkout while an operation is in progress, with a reason', () => {
    const spec = run(branchActions, branchTarget({ name: 'feature' }), makeContext({ kind: 'merge', incoming: 'abc' }));
    const checkout = spec.find((item) => item.kind === 'item' && item.id === 'branch.checkout');
    expect(checkout).toMatchObject({ enabled: false });
  });

  test('never produces two separators in a row, nor a leading or trailing one', () => {
    const spec = run(branchActions, branchTarget({ name: 'feature' }), makeContext());
    expect(spec[0]?.kind).not.toBe('separator');
    expect(spec[spec.length - 1]?.kind).not.toBe('separator');
    expect(spec.some((item, i) => item.kind === 'separator' && spec[i + 1]?.kind === 'separator')).toBe(false);
  });
});

describe('commits menu', () => {
  test('offers a detached checkout and the Copy submenu for a single commit', () => {
    const spec = run(commitActions, { kind: 'commits', commits: [commit()] }, makeContext());
    expect(spec).toMatchObject([
      { id: 'commit.checkout' },
      { kind: 'separator' },
      { id: 'commit.merge', label: 'Merge into main…' },
      { id: 'commit.rebase', label: 'Rebase main onto this…' },
      { kind: 'separator' },
      { id: 'commit.cherryPick' },
      { id: 'commit.apply' },
      { id: 'commit.revert' },
      { kind: 'separator' },
      { kind: 'submenu', label: 'Edit history' },
      { id: 'commit.reset', label: 'Reset main to here…' },
      { kind: 'separator' },
      { id: 'commit.createBranch' },
      { id: 'commit.createTag' },
      { kind: 'separator' },
      { id: 'commit.compareWorkingCopy' },
      { kind: 'separator' },
      { id: 'commit.savePatch' },
      { id: 'commit.copyPatch' },
      { kind: 'separator' },
      { kind: 'submenu', label: 'Copy' },
    ]);
  });

  test('puts the local branch first when the commit is its tip', () => {
    const ctx = makeContext();
    ctx.facts.overview.branches = [branchTarget({ name: 'main', current: true }).branch, branchTarget({ name: 'feature' }).branch];
    const spec = run(commitActions, { kind: 'commits', commits: [commit({ refs: ['HEAD -> main', 'feature'] })] }, ctx);
    expect(spec[0]).toMatchObject({ id: 'commit.checkoutBranch', label: 'Checkout feature' });
    expect(spec[1]).toMatchObject({ id: 'commit.checkout' });
  });

  test('disables checkout of the commit HEAD is already detached at', () => {
    const ctx = makeContext();
    const at = commit();
    ctx.facts.overview.status = { ...ctx.facts.overview.status, branch: null, detached: true, head: at.hash };
    expect(run(commitActions, { kind: 'commits', commits: [at] }, ctx)[0]).toMatchObject({ id: 'commit.checkout', enabled: false });
  });

  test('offers only what works on several commits once more than one is selected', () => {
    const spec = run(commitActions, { kind: 'commits', commits: [commit(), commit({ hash: 'b' })] }, makeContext());
    expect(idsOf(spec)).toEqual([
      'commit.cherryPick',
      'commit.apply',
      'commit.revert',
      'commit.comparePair',
      'commit.savePatch',
      'commit.copyPatch',
    ]);
  });
});

describe('repo menu', () => {
  const repoTarget: TargetOf<'repo'> = { kind: 'repo' };

  const ctxWith = (status: Partial<RepoOverview['status']>, operation: RepoOverview['operation'] = null): ActionContext => {
    const ov = overview(operation);
    return {
      api: {} as BalzarApi,
      repo: {} as RepoController,
      settings,
      notify: () => {},
      facts: {
        project,
        overview: { ...ov, status: { ...ov.status, ...status } },
        currentBranch: 'main',
        operation,
        dirty: false,
        accounts: [],
        selection: [],
        os: 'macos',
      },
    };
  };

  const byId = (spec: readonly MenuSpec[], id: string) => spec.find((item) => item.kind === 'item' && item.id === id);

  test('disables Pull while an operation is in progress', () => {
    const spec = run(repoActions, repoTarget, ctxWith({}, { kind: 'rebase', step: { current: 1, total: 3 } }));
    expect(byId(spec, 'repo.pull')).toMatchObject({ enabled: false });
  });

  test('disables Pull with no upstream, enables it once one is set', () => {
    expect(byId(run(repoActions, repoTarget, ctxWith({ upstream: null })), 'repo.pull')).toMatchObject({ enabled: false });
    expect(byId(run(repoActions, repoTarget, ctxWith({ upstream: 'origin/main' })), 'repo.pull')).toMatchObject({ enabled: true });
  });

  test('disables Stage All, Unstage All and Discard All with a clean working copy', () => {
    const spec = run(repoActions, repoTarget, ctxWith({ changes: [] }));
    expect(byId(spec, 'repo.stageAll')).toMatchObject({ enabled: false });
    expect(byId(spec, 'repo.unstageAll')).toMatchObject({ enabled: false });
    expect(byId(spec, 'repo.discardAll')).toMatchObject({ enabled: false });
  });

  test('enables Stage All and Discard All with an unstaged file, Unstage All with a staged one', () => {
    const spec = run(
      repoActions,
      repoTarget,
      ctxWith({
        changes: [
          fileChange({ path: 'staged.txt', index: 'added', worktree: 'unmodified' }),
          fileChange({ path: 'unstaged.txt', worktree: 'modified' }),
        ],
      }),
    );
    expect(byId(spec, 'repo.stageAll')).toMatchObject({ enabled: true });
    expect(byId(spec, 'repo.unstageAll')).toMatchObject({ enabled: true });
    expect(byId(spec, 'repo.discardAll')).toMatchObject({ enabled: true });
  });
});

describe('working copy file menu', () => {
  test('shows Stage, Discard and no Ignore for an unstaged tracked file', () => {
    const spec = run(fileActions, { kind: 'wc-file', change: fileChange({}), staged: false }, makeContext());
    expect(idsOf(spec)).toEqual([
      'file.stage',
      'file.discard',
      'file.stash',
      'file.history',
      'file.blame',
      'file.compare',
      'file.savePatch',
      'file.copyPatch',
      'file.open',
      'file.reveal',
      'file.copyPath',
      'file.copyRelativePath',
    ]);
  });

  test('shows only Unstage for a staged file', () => {
    const spec = run(
      fileActions,
      { kind: 'wc-file', change: fileChange({ worktree: 'unmodified', index: 'added' }), staged: true },
      makeContext(),
    );
    expect(idsOf(spec)).toEqual([
      'file.unstage',
      'file.stash',
      'file.compare',
      'file.savePatch',
      'file.copyPatch',
      'file.open',
      'file.reveal',
      'file.copyPath',
      'file.copyRelativePath',
    ]);
  });

  test('offers Ignore with extension and folder entries for an untracked file', () => {
    const spec = run(
      fileActions,
      { kind: 'wc-file', change: fileChange({ path: 'logs/debug.log', worktree: 'untracked' }), staged: false },
      makeContext(),
    );
    const ignoreMenu = spec.find((item) => item.kind === 'submenu' && item.label === 'Ignore');
    expect(ignoreMenu?.kind).toBe('submenu');
    expect(idsOf(ignoreMenu && ignoreMenu.kind === 'submenu' ? ignoreMenu.items : [])).toEqual([
      'file.ignore.file',
      'file.ignore.extension',
      'file.ignore.folder',
      'file.ignore.local',
    ]);
  });

  test('drops the extension entry for a file with no extension', () => {
    const spec = run(
      fileActions,
      { kind: 'wc-file', change: fileChange({ path: 'Makefile', worktree: 'untracked' }), staged: false },
      makeContext(),
    );
    const ignoreMenu = spec.find((item) => item.kind === 'submenu' && item.label === 'Ignore');
    const ids = idsOf(ignoreMenu && ignoreMenu.kind === 'submenu' ? ignoreMenu.items : []);
    expect(ids).not.toContain('file.ignore.extension');
  });

  test('a conflicted file offers its sides by name instead of Stage and Discard', () => {
    const ctx = makeContext({ kind: 'merge' });
    ctx.facts.conflict = { ours: 'main', theirs: 'feature', mergeTool: null };
    const change = fileChange({ index: 'conflicted', worktree: 'conflicted', conflict: 'both-modified' });
    const spec = run(fileActions, { kind: 'wc-file', change, staged: false }, ctx);
    expect(spec.slice(0, 5)).toMatchObject([
      { id: 'conflict.ours', label: 'Use main' },
      { id: 'conflict.theirs', label: 'Use feature' },
      { id: 'conflict.edit' },
      { id: 'conflict.mergeTool', enabled: false },
      { id: 'conflict.markResolved' },
    ]);
    expect(idsOf(spec)).not.toContain('file.stage');
    expect(idsOf(spec)).not.toContain('file.discard');
  });

  test('hides Open and Reveal for a deleted file', () => {
    const spec = run(fileActions, { kind: 'wc-file', change: fileChange({ worktree: 'deleted' }), staged: false }, makeContext());
    expect(idsOf(spec)).not.toContain('file.open');
    expect(idsOf(spec)).not.toContain('file.reveal');
  });
});

describe('commit actions in the menu bar', () => {
  const enabled = (selection: Commit[]) => {
    const ctx = makeContext();
    ctx.facts.selection = selection;
    return idsOf(
      run(repoActions, { kind: 'repo' }, ctx).filter((item) => item.kind === 'item' && item.enabled && item.id.startsWith('repo.commit.')),
    );
  };

  test('follow the History selection', () => {
    expect(enabled([])).toEqual([]);
    expect(enabled([commit()])).toEqual(['repo.commit.checkout', 'repo.commit.cherryPick', 'repo.commit.revert', 'repo.commit.reset']);
    expect(enabled([commit(), commit({ hash: 'b' })])).toEqual(['repo.commit.cherryPick', 'repo.commit.revert']);
  });
});
