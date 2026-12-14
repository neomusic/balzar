import { describe, expect, test } from 'bun:test';
import { applyStoredUrls, parseBranches, parseConfigEntries, parseLog, parseRemotes, parseStatus } from '../../web/core/git';

describe('parseStatus', () => {
  test('reads branch headers and every entry kind', () => {
    const raw = [
      '# branch.oid 793cd1c3b1e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8',
      '# branch.head main',
      '# branch.upstream origin/main',
      '# branch.ab +2 -1',
      '1 M. N... 100644 100644 100644 aaa bbb README.md',
      '1 .M N... 100644 100644 100644 aaa bbb src/my file.ts',
      '2 R. N... 100644 100644 100644 aaa bbb R100 src/new.ts',
      'src/old.ts',
      'u UU N... 100644 100644 100644 100644 a b c conflict.txt',
      '? notes.md',
      '',
    ].join('\0');

    const status = parseStatus(raw);

    expect(status).toMatchObject({
      branch: 'main',
      upstream: 'origin/main',
      ahead: 2,
      behind: 1,
      detached: false,
      head: '793cd1c3b1e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8',
    });
    expect(status.changes).toEqual([
      { path: 'README.md', index: 'modified', worktree: 'unmodified' },
      { path: 'src/my file.ts', index: 'unmodified', worktree: 'modified' },
      { path: 'src/new.ts', origPath: 'src/old.ts', index: 'renamed', worktree: 'unmodified' },
      { path: 'conflict.txt', index: 'conflicted', worktree: 'conflicted', conflict: 'both-modified' },
      { path: 'notes.md', index: 'unmodified', worktree: 'untracked' },
    ]);
  });

  test('detects a detached HEAD', () => {
    expect(parseStatus('# branch.head (detached)\0')).toMatchObject({ branch: null, detached: true });
  });

  test('reads no head before the first commit', () => {
    expect(parseStatus('# branch.oid (initial)\0')).toMatchObject({ head: null });
  });

  test('maps every unmerged XY code to its conflict kind', () => {
    const codes = ['UU', 'AA', 'DD', 'AU', 'UA', 'DU', 'UD'] as const;
    const raw = codes.map((xy) => `u ${xy} N... 100644 100644 100644 100644 a b c ${xy}.txt`).join('\0');
    const conflicts = parseStatus(raw).changes.map((c) => c.conflict);
    expect(conflicts).toEqual([
      'both-modified',
      'both-added',
      'both-deleted',
      'added-by-us',
      'added-by-them',
      'deleted-by-us',
      'deleted-by-them',
    ]);
  });
});

test('parseLog splits records and refs', () => {
  const record = [
    'abc123',
    'abc',
    'tree456',
    'p1 p2',
    'Ada',
    'ada@example.com',
    '2026-01-01T10:00:00Z',
    'Merge',
    'Body line',
    'HEAD -> main, tag: v1',
  ].join('\x1f');
  const [commit] = parseLog(`${record}\x1e\n`);
  expect(commit).toMatchObject({
    hash: 'abc123',
    treeHash: 'tree456',
    parents: ['p1', 'p2'],
    body: 'Body line',
    refs: ['HEAD -> main', 'tag: v1'],
  });
});

test('parseBranches reads tracking info and skips remote HEAD', () => {
  const raw = [
    ['refs/heads/main', 'main', '*', 'origin/main', 'ahead 3, behind 2', '2026-01-01'].join('\x1f'),
    ['refs/remotes/origin/HEAD', 'origin/HEAD', '', '', '', ''].join('\x1f'),
    ['refs/remotes/origin/main', 'origin/main', '', '', '', '2026-01-01'].join('\x1f'),
  ].join('\n');
  const branches = parseBranches(raw);
  expect(branches.map((b) => b.name)).toEqual(['main', 'origin/main']);
  expect(branches[0]).toMatchObject({ current: true, ahead: 3, behind: 2, remote: false });
});

test('parseRemotes merges fetch and push urls', () => {
  const raw = 'origin\thttps://a/x.git (fetch)\norigin\tgit@a:x.git (push)\n';
  expect(parseRemotes(raw)).toEqual([{ name: 'origin', fetchUrl: 'https://a/x.git', pushUrl: 'git@a:x.git' }]);
});

describe('applyStoredUrls', () => {
  const entry = (key: string, value: string | null) => ({ key, value, scope: 'local' as const, origin: '.git/config' });
  const remote = { name: 'origin', fetchUrl: 'git@github-personal:ada/x.git', pushUrl: 'git@github-personal:ada/x.git' };

  test('keeps the config URL apart from the one insteadOf rewrites', () => {
    const [merged] = applyStoredUrls([remote], [entry('remote.origin.url', 'git@github.com:ada/x.git')]);
    expect(merged).toEqual({ ...remote, storedUrl: 'git@github.com:ada/x.git', storedPushUrl: null });
  });

  test('reads a separate push URL and handles a remote whose name holds dots', () => {
    const upstream = { name: 'my.fork', fetchUrl: 'https://a/x.git', pushUrl: 'https://b/x.git' };
    const [merged] = applyStoredUrls(
      [upstream],
      [entry('remote.my.fork.url', 'https://a/x.git'), entry('remote.my.fork.pushurl', 'https://b/x.git')],
    );
    expect(merged).toMatchObject({ storedUrl: 'https://a/x.git', storedPushUrl: 'https://b/x.git' });
  });

  test('keeps the first of several fetch URLs and falls back when config says nothing', () => {
    const [first] = applyStoredUrls(
      [remote],
      [entry('remote.origin.url', 'https://a/x.git'), entry('remote.origin.url', 'https://b/x.git')],
    );
    expect(first).toMatchObject({ storedUrl: 'https://a/x.git' });
    expect(applyStoredUrls([remote], [entry('remote.origin.url', null)])[0]).toMatchObject({ storedUrl: remote.fetchUrl });
  });
});

describe('parseConfigEntries', () => {
  const record = (scope: string, origin: string, pair: string) => `${scope}\0${origin}\0${pair}\0`;

  test('keeps scope and origin, and reports an includeIf file as its own origin', () => {
    const raw = [
      record('global', 'file:/home/ada/.gitconfig', 'gpg.format\nssh'),
      record('global', 'file:/home/ada/.config/git/ident-personal.gitconfig', 'user.email\nada@example.com'),
      record('local', 'file:.git/config', 'user.email\nada@work.example'),
    ].join('');

    expect(parseConfigEntries(raw)).toEqual([
      { key: 'gpg.format', value: 'ssh', scope: 'global', origin: '/home/ada/.gitconfig' },
      { key: 'user.email', value: 'ada@example.com', scope: 'global', origin: '/home/ada/.config/git/ident-personal.gitconfig' },
      { key: 'user.email', value: 'ada@work.example', scope: 'local', origin: '.git/config' },
    ]);
  });

  test('reads a key written with no value as null, and keeps values holding newlines', () => {
    const raw = record('local', 'file:.git/config', 'commit.gpgsign') + record('local', 'file:.git/config', 'alias.lg\nlog\n--graph');
    expect(parseConfigEntries(raw)).toEqual([
      { key: 'commit.gpgsign', value: null, scope: 'local', origin: '.git/config' },
      { key: 'alias.lg', value: 'log\n--graph', scope: 'local', origin: '.git/config' },
    ]);
  });

  test('falls back to an unknown scope and tolerates no matches at all', () => {
    expect(parseConfigEntries(record('submodule', 'blob:HEAD:.gitmodules', 'user.name\nAda'))[0]).toMatchObject({
      scope: 'unknown',
      origin: 'blob:HEAD:.gitmodules',
    });
    expect(parseConfigEntries('')).toEqual([]);
  });
});
