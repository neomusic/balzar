import { expect, test } from 'bun:test';
import { windowTitle } from '../../web/core/windowTitle';
import type { RepoOverview, RepoStatus } from '../../web/shared/model';

const status = (overrides: Partial<RepoStatus> = {}): RepoStatus => ({
  branch: 'main',
  upstream: null,
  ahead: 0,
  behind: 0,
  detached: false,
  changes: [],
  head: null,
  ...overrides,
});

const overview = (overrides: Partial<RepoOverview> = {}): RepoOverview => ({
  status: status(),
  branches: [],
  remotes: [],
  tags: [],
  stashes: [],
  operation: null,
  ...overrides,
});

test('falls back to the plain app name with no project open', () => {
  expect(windowTitle(null, null)).toBe('Balzar');
});

test('shows the project and branch', () => {
  expect(windowTitle('myproject', overview())).toBe('Balzar — myproject (main)');
});

test('shows a short sha for a detached HEAD', () => {
  const detached = overview({ status: status({ detached: true, branch: null, head: 'a1b2c3d4e5f6789' }) });
  expect(windowTitle('myproject', detached)).toBe('Balzar — myproject (a1b2c3d detached)');
});

test('appends the operation and step while one is in progress', () => {
  const rebasing = overview({ operation: { kind: 'rebase', step: { current: 3, total: 7 } } });
  expect(windowTitle('myproject', rebasing)).toBe('Balzar — myproject (main) — Rebasing 3/7');
});

test('omits the step when the operation has none', () => {
  const merging = overview({ operation: { kind: 'merge' } });
  expect(windowTitle('myproject', merging)).toBe('Balzar — myproject (main) — Merging');
});
