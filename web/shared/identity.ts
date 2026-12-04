import type { ConfigValue, Identity, RepoIdentity } from './model';

/** Spellings Git reads as a false boolean; a key with no value at all is true. */
const FALSE_VALUES = ['false', 'no', 'off', '0', ''];

/** True when the value lives in the repository's own config instead of being inherited. */
export function pinnedLocally(value: ConfigValue | null): boolean {
  return value?.scope === 'local' || value?.scope === 'worktree';
}

/** Where a value comes from, phrased for a tooltip or a hint line. */
export function sourceOf(value: ConfigValue | null): string {
  if (!value) return 'not configured';
  if (pinnedLocally(value)) return 'this repository';
  return value.origin || (value.scope === 'command' ? 'command line' : 'unknown source');
}

/** The setting that identifies the author, email first; null when Git resolves neither half. */
export function authorEntry(repo: RepoIdentity | null): ConfigValue | null {
  return [repo?.userEmail, repo?.userName].find((entry) => entry?.value) ?? null;
}

/** How the repository signs its commits, as `Name <email>`, or null when Git resolves neither half. */
export function describeRepoIdentity(repo: RepoIdentity | null): string | null {
  const name = repo?.userName?.value;
  const email = repo?.userEmail?.value;
  if (name && email) return `${name} <${email}>`;
  return name || email || null;
}

/** Whether commits made in this repository are signed, following Git's own boolean rules. */
export function signsCommits(repo: RepoIdentity | null): boolean {
  const sign = repo?.commitSign;
  if (!sign) return false;
  return sign.value === null || !FALSE_VALUES.includes(sign.value.trim().toLowerCase());
}

/** True when the repository already commits as this identity, so writing it again would change nothing. */
export function matchesIdentity(repo: RepoIdentity | null, identity: Identity | undefined): boolean {
  if (!repo || !identity) return false;
  const same = (value: ConfigValue | null, expected: string) => value?.value?.toLowerCase() === expected.toLowerCase();
  return same(repo.userName, identity.userName) && same(repo.userEmail, identity.userEmail);
}
