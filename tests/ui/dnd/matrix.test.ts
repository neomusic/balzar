import { expect, test } from 'bun:test';
import type { Branch, Commit, FileChange, Project, RepoOverview, Stash } from '../../../web/shared/model';
import type { RepoFacts } from '../../../web/ui/actions/types';
import { intentsFor } from '../../../web/ui/dnd/matrix';
import type { DragPayload, DropTargetSpec } from '../../../web/ui/dnd/types';

const project: Project = { id: 'p1', name: 'balzar', path: '/repos/balzar', addedAt: '2026-01-01T00:00:00Z' };

const branch = (patch: Partial<Branch> = {}): Branch => ({
  name: 'origin/feature',
  remote: true,
  current: false,
  ahead: 0,
  behind: 0,
  lastCommit: '',
  ...patch,
});

const fileChange = (patch: Partial<FileChange> = {}): FileChange => ({
  path: 'src/app.ts',
  index: 'unmodified',
  worktree: 'modified',
  ...patch,
});

const stash: Stash = { index: 0, sha: 'f'.repeat(40), date: '2026-01-01T00:00:00Z', ref: 'stash@{0}', message: 'WIP on main' };

const facts = (overrides: Partial<RepoOverview> = {}, operation: RepoOverview['operation'] = null): RepoFacts => ({
  project,
  overview: {
    status: { branch: 'main', upstream: null, ahead: 0, behind: 0, detached: false, changes: [], head: 'abc' },
    branches: [branch()],
    remotes: [],
    tags: [],
    stashes: [stash],
    operation,
    undoable: null,
    worktrees: [],
    submodules: [],
    lfs: 'unused',
    ...overrides,
  },
  currentBranch: 'main',
  operation,
  dirty: false,
  selection: [],
  os: 'macos',
});

const commit = (): Commit => ({
  hash: 'a'.repeat(40),
  shortHash: 'aaaaaaa',
  treeHash: 't',
  parents: [],
  authorName: 'Ada',
  authorEmail: 'ada@example.com',
  date: '2026-01-01T00:00:00Z',
  subject: 'Fix bug',
  body: '',
  refs: [],
});

const workingCopy: DropTargetSpec = { kind: 'working-copy' };

test('dropping a remote branch on working copy checks it out as local', () => {
  const payload: DragPayload = { kind: 'branch', name: 'origin/feature', remote: true };
  const intents = intentsFor(payload, workingCopy, facts());
  expect(intents).toEqual([
    { actionId: 'branch.checkout', target: { kind: 'branch', branch: branch() }, label: 'Checkout origin/feature as local branch' },
  ]);
});

test('dropping a tag on working copy checks it out detached', () => {
  const intents = intentsFor({ kind: 'tag', name: 'v1.0' }, workingCopy, facts());
  expect(intents).toEqual([{ actionId: 'tag.checkout', target: { kind: 'tag', name: 'v1.0' }, label: 'Checkout v1.0 (detached)' }]);
});

test('dropping a stash on working copy applies it', () => {
  const intents = intentsFor({ kind: 'stash', stash }, workingCopy, facts());
  expect(intents).toEqual([{ actionId: 'stash.apply', target: { kind: 'stash', stash }, label: 'Apply stash: WIP on main' }]);
});

test('dropping an unstaged file on the staged area stages it', () => {
  const change = fileChange();
  const intents = intentsFor(
    { kind: 'files', paths: [change.path], staged: false },
    { kind: 'staged-area' },
    facts({ status: { ...facts().overview.status, changes: [change] } }),
  );
  expect(intents).toEqual([{ actionId: 'file.stage', target: { kind: 'wc-file', change, staged: false }, label: 'Stage src/app.ts' }]);
});

test('dropping a staged file on the unstaged area unstages it', () => {
  const change = fileChange({ index: 'added', worktree: 'unmodified' });
  const intents = intentsFor(
    { kind: 'files', paths: [change.path], staged: true },
    { kind: 'unstaged-area' },
    facts({ status: { ...facts().overview.status, changes: [change] } }),
  );
  expect(intents).toEqual([{ actionId: 'file.unstage', target: { kind: 'wc-file', change, staged: true }, label: 'Unstage src/app.ts' }]);
});

test('no intent runs while an operation is in progress', () => {
  const duringRebase = facts({}, { kind: 'rebase', step: { current: 1, total: 3 } });
  expect(intentsFor({ kind: 'branch', name: 'origin/feature', remote: true }, workingCopy, duringRebase)).toEqual([]);
  expect(intentsFor({ kind: 'tag', name: 'v1.0' }, workingCopy, duringRebase)).toEqual([]);
  expect(intentsFor({ kind: 'stash', stash }, workingCopy, duringRebase)).toEqual([]);
});

test('commits are cherry-picked onto a branch or HEAD, and applied to the working copy', () => {
  const commits = [commit()];
  const payload: DragPayload = { kind: 'commits', commits };
  const onto = (branch: string) => [
    { actionId: 'commits-onto.cherryPick', target: { kind: 'commits-onto', commits, branch }, label: `Cherry-pick onto ${branch}` },
  ];
  expect(intentsFor(payload, { kind: 'local-branch', name: 'release', current: false }, facts())).toEqual(onto('release') as never);
  expect(intentsFor(payload, { kind: 'head-row' }, facts())).toEqual(onto('main') as never);
  expect(intentsFor(payload, workingCopy, facts())).toMatchObject([{ actionId: 'commit.apply' }]);

  const status = { ...facts().overview.status, head: commits[0]!.hash };
  expect(intentsFor(payload, { kind: 'head-row' }, facts({ status }))).toEqual([]);
});

test('a branch dropped on another local branch can merge into it or be its new base, and does nothing on itself', () => {
  const develop: DropTargetSpec = { kind: 'local-branch', name: 'develop', current: false };
  expect(intentsFor({ kind: 'branch', name: 'main', remote: false }, develop, facts())).toEqual([
    {
      actionId: 'branch-pair.merge',
      target: { kind: 'branch-pair', source: 'main', into: 'develop' },
      label: 'Merge main into develop',
    },
    {
      actionId: 'branch-pair.rebase',
      target: { kind: 'branch-pair', source: 'main', into: 'develop' },
      label: 'Rebase develop onto main',
    },
  ]);
  expect(intentsFor({ kind: 'branch', name: 'develop', remote: false }, develop, facts())).toEqual([]);
});

test('a tag onto a branch and a stash anywhere but working copy have no drop intent yet', () => {
  expect(intentsFor({ kind: 'tag', name: 'v1.0' }, { kind: 'local-branch', name: 'main', current: false }, facts())).toEqual([]);
  expect(intentsFor({ kind: 'stash', stash }, { kind: 'stash-area' }, facts())).toEqual([]);
});

test('files dropped on the stash area have no drop intent yet (doc 15)', () => {
  const change = fileChange();
  const withChange = facts({ status: { ...facts().overview.status, changes: [change] } });
  expect(intentsFor({ kind: 'files', paths: [change.path], staged: false }, { kind: 'stash-area' }, withChange)).toEqual([]);
});
