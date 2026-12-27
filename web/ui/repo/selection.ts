import type { Commit } from '../../shared/model';

/** Holds the commits themselves, because one found by searching may not be in the loaded history. */
export interface Selection {
  commits: ReadonlyMap<string, Commit>;
  /** Where a range starts. */
  anchor: string | null;
  /** Where the keyboard moves from. */
  focus: string | null;
}

export const NO_SELECTION: Selection = { commits: new Map(), anchor: null, focus: null };

const byHash = (commits: readonly Commit[]) => new Map(commits.map((c) => [c.hash, c]));

export const selectOne = (commit: Commit): Selection => ({ commits: byHash([commit]), anchor: commit.hash, focus: commit.hash });

/** Never empties the selection. */
export const toggle = (selection: Selection, commit: Commit): Selection => {
  const commits = new Map(selection.commits);
  if (!commits.delete(commit.hash)) commits.set(commit.hash, commit);
  return commits.size ? { commits, anchor: commit.hash, focus: commit.hash } : selection;
};

/** Selects everything between the anchor and `commit`, in the order shown. */
export const extendTo = (selection: Selection, commit: Commit, list: readonly Commit[]): Selection => {
  const from = list.findIndex((c) => c.hash === selection.anchor);
  const to = list.indexOf(commit);
  if (from < 0 || to < 0) return selectOne(commit);
  return { ...selection, commits: byHash(list.slice(Math.min(from, to), Math.max(from, to) + 1)), focus: commit.hash };
};

export const selectAll = (selection: Selection, list: readonly Commit[]): Selection => ({ ...selection, commits: byHash(list) });

/** After a reload: what is still there stays selected, otherwise the newest commit is. */
export const reconcile = (selection: Selection, list: readonly Commit[]): Selection => {
  const kept = list.filter((c) => selection.commits.has(c.hash));
  if (!kept.length) return list[0] ? selectOne(list[0]) : NO_SELECTION;
  const present = (hash: string | null) => (kept.some((c) => c.hash === hash) ? hash : kept[0]!.hash);
  return { commits: byHash(kept), anchor: present(selection.anchor), focus: present(selection.focus) };
};

/** In the order shown, with anything not in the list last. */
export const selectedIn = (selection: Selection, list: readonly Commit[]): Commit[] => {
  const shown = list.filter((c) => selection.commits.has(c.hash));
  if (shown.length === selection.commits.size) return shown;
  const seen = new Set(shown.map((c) => c.hash));
  return [...shown, ...[...selection.commits.values()].filter((c) => !seen.has(c.hash))];
};
