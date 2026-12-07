import { describe, expect, test } from 'bun:test';
import { authorEntry, describeRepoIdentity, matchesIdentity, signsCommits, sourceOf } from '../../web/shared/identity';
import type { ConfigValue, Identity, RepoIdentity } from '../../web/shared/model';

const value = (value: string | null, scope: ConfigValue['scope'] = 'global', origin = '~/.gitconfig'): ConfigValue => ({
  value,
  scope,
  origin,
});

const empty: RepoIdentity = { userName: null, userEmail: null, sshCommand: null, signingKey: null, gpgFormat: null, commitSign: null };

const inherited: RepoIdentity = {
  ...empty,
  userName: value('Ada Lovelace', 'global', '~/.config/git/ident-personal.gitconfig'),
  userEmail: value('ada@example.com', 'global', '~/.config/git/ident-personal.gitconfig'),
};

describe('describeRepoIdentity', () => {
  test('joins name and email the way Git writes an author', () => {
    expect(describeRepoIdentity(inherited)).toBe('Ada Lovelace <ada@example.com>');
  });

  test('falls back to whichever half is configured', () => {
    expect(describeRepoIdentity({ ...empty, userEmail: value('ada@example.com') })).toBe('ada@example.com');
    expect(describeRepoIdentity({ ...empty, userName: value('Ada Lovelace') })).toBe('Ada Lovelace');
  });

  test('is null when the repository resolves no identity at all', () => {
    expect(describeRepoIdentity(empty)).toBeNull();
    expect(describeRepoIdentity(null)).toBeNull();
  });
});

describe('authorEntry', () => {
  test('prefers the email and keeps the file behind it', () => {
    expect(authorEntry(inherited)).toMatchObject({ value: 'ada@example.com', origin: '~/.config/git/ident-personal.gitconfig' });
  });

  test('falls back to the name, skipping a key written with no value', () => {
    expect(authorEntry({ ...empty, userEmail: value(null), userName: value('Ada Lovelace') })).toMatchObject({ value: 'Ada Lovelace' });
    expect(authorEntry(empty)).toBeNull();
    expect(authorEntry(null)).toBeNull();
  });
});

describe('sourceOf', () => {
  test('names the repository itself for local and worktree scopes', () => {
    expect(sourceOf(value('x', 'local', '.git/config'))).toBe('this repository');
    expect(sourceOf(value('x', 'worktree', '.git/config.worktree'))).toBe('this repository');
  });

  test('reports the inherited file for everything else', () => {
    expect(sourceOf(value('x', 'global', '~/.config/git/ident-personal.gitconfig'))).toBe('~/.config/git/ident-personal.gitconfig');
  });

  test('stays readable when Git reports no origin', () => {
    expect(sourceOf(value('x', 'command', ''))).toBe('command line');
    expect(sourceOf(null)).toBe('not configured');
  });
});

describe('signsCommits', () => {
  test('accepts every spelling Git treats as true, including a key with no value', () => {
    for (const raw of ['true', 'yes', 'on', '1', null]) expect(signsCommits({ ...empty, commitSign: value(raw) })).toBe(true);
  });

  test('rejects the false spellings, an empty value and an unset key', () => {
    for (const raw of ['false', 'no', 'off', '0', '']) expect(signsCommits({ ...empty, commitSign: value(raw) })).toBe(false);
    expect(signsCommits(empty)).toBe(false);
    expect(signsCommits(null)).toBe(false);
  });
});

describe('matchesIdentity', () => {
  const identity: Identity = {
    id: '1',
    title: 'Personal',
    userName: 'Ada Lovelace',
    userEmail: 'ada@example.com',
    ssh: { kind: 'default' },
    signing: 'none',
  };

  test('matches on name and email however they are cased', () => {
    expect(matchesIdentity(inherited, identity)).toBe(true);
    expect(matchesIdentity({ ...inherited, userEmail: value('ADA@EXAMPLE.COM') }, identity)).toBe(true);
  });

  test('does not match a different author or a missing one', () => {
    expect(matchesIdentity({ ...inherited, userEmail: value('grace@example.com') }, identity)).toBe(false);
    expect(matchesIdentity(empty, identity)).toBe(false);
    expect(matchesIdentity(inherited, undefined)).toBe(false);
  });
});
