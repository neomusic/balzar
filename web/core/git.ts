import type {
  Branch,
  ChangeKind,
  Commit,
  CommitSearchCriteria,
  CommitSearchResult,
  ConfigScope,
  ConflictKind,
  FileChange,
  Remote,
  RepoOverview,
  RepoStatus,
  Stash,
  HistoryPage,
  HistoryQuery,
} from '../shared/model';
import { classifyGitError } from './errors';
import { native, type Env } from './native';
import { run, type RunResult, type ProcessStream } from './process';
import { parseOperation } from './repoState';

const FIELD = '\x1f';
const RECORD = '\x1e';

/** In the order `parseLog` reads them; anything after these is ignored there. */
export const LOG_FIELDS = ['%H', '%h', '%T', '%P', '%an', '%ae', '%aI', '%s', '%b', '%D'];
export const LOG_FORMAT = LOG_FIELDS.join('%x1f') + '%x1e';

export interface GitContext {
  gitPath: string;
  cwd: string;
  env?: Env;
}

export interface GitOptions {
  input?: string;
  allowFailure?: boolean;
  timeoutMs?: number;
}

/**
 * No git process Balzar spawns may wait on a terminal. Without GIT_EDITOR, `git revert` or
 * `git rebase --continue` would start `vi` with no TTY and hang forever (local commands have no timeout).
 * `true` runs through Git's own sh on every platform, Git for Windows included.
 */
const NON_INTERACTIVE: Env = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_EDITOR: 'true',
  GIT_SEQUENCE_EDITOR: 'true',
  GIT_MERGE_AUTOEDIT: 'no',
  LC_ALL: 'C',
};

export const git = async (ctx: GitContext, args: readonly string[], options: GitOptions = {}): Promise<string> => {
  const result = await gitRaw(ctx, args, options);
  if (result.code !== 0 && !options.allowFailure) throw classifyGitError(args, result);
  return result.stdout;
};

/** Never throws on a non-zero exit: stateful operations (merge, rebase, cherry-pick) inspect the repo instead. */
export const gitRaw = (ctx: GitContext, args: readonly string[], options: GitOptions = {}): Promise<RunResult> =>
  run(
    ctx.gitPath,
    [
      '-c',
      'core.quotepath=off',
      '-c',
      'color.ui=never',
      '-c',
      'log.showSignature=false',
      '-c',
      'diff.noprefix=false',
      '-c',
      'diff.mnemonicPrefix=false',
      ...args,
    ],
    {
      cwd: ctx.cwd,
      env: { ...NON_INTERACTIVE, ...ctx.env },
      input: options.input,
      timeoutMs: options.timeoutMs,
    },
  );

/**
 * `gitRaw`'s network counterpart, with no `-c` flags. It never throws either, so `pull` can stop on
 * a conflict. Without a `stream` there is nobody to cancel it, so it gets a time limit.
 */
export const gitNetworkRaw = (ctx: GitContext, args: readonly string[], stream?: ProcessStream): Promise<RunResult> =>
  run(ctx.gitPath, args, { cwd: ctx.cwd, env: { ...NON_INTERACTIVE, ...ctx.env }, ...(stream ? { stream } : { timeoutMs: 10 * 60_000 }) });

const CHANGE_CODES: Record<string, ChangeKind> = {
  '.': 'unmodified',
  M: 'modified',
  A: 'added',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'typechange',
  U: 'conflicted',
};

const CONFLICT_CODES: Record<string, ConflictKind> = {
  UU: 'both-modified',
  AA: 'both-added',
  DD: 'both-deleted',
  AU: 'added-by-us',
  UA: 'added-by-them',
  DU: 'deleted-by-us',
  UD: 'deleted-by-them',
};

export const parseStatus = (raw: string): RepoStatus => {
  const status: RepoStatus = { branch: null, upstream: null, ahead: 0, behind: 0, detached: false, changes: [], head: null };
  const entries = raw.split('\0');
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    if (!entry) continue;
    if (entry.startsWith('# ')) {
      const [, key, ...rest] = entry.split(' ');
      const value = rest.join(' ');
      if (key === 'branch.head') {
        status.detached = value === '(detached)';
        status.branch = status.detached ? null : value;
      } else if (key === 'branch.upstream') status.upstream = value;
      else if (key === 'branch.ab') {
        const match = /\+(\d+) -(\d+)/.exec(value);
        if (match) [status.ahead, status.behind] = [Number(match[1]), Number(match[2])];
      } else if (key === 'branch.oid') status.head = value === '(initial)' ? null : value;
      continue;
    }
    const kind = entry[0];
    if (kind === '?') {
      status.changes.push({ path: entry.slice(2), index: 'unmodified', worktree: 'untracked' });
    } else if (kind === '1' || kind === '2' || kind === 'u') {
      const fieldCount = kind === '1' ? 8 : kind === '2' ? 9 : 10;
      const parts = entry.split(' ');
      const xy = parts[1]!;
      const path = parts.slice(fieldCount).join(' ');
      const change: FileChange = {
        path,
        index: kind === 'u' ? 'conflicted' : (CHANGE_CODES[xy[0]!] ?? 'modified'),
        worktree: kind === 'u' ? 'conflicted' : (CHANGE_CODES[xy[1]!] ?? 'modified'),
      };
      const [isSubmodule, moved, ...edits] = parts[2]!;
      if (isSubmodule === 'S') change.submodule = { moved: moved === 'C', dirty: edits.some((flag) => flag !== '.') };
      if (kind === 'u') change.conflict = CONFLICT_CODES[xy] ?? 'both-modified';
      if (kind === '2') change.origPath = entries[++i];
      status.changes.push(change);
    }
  }
  return status;
};

export const parseLog = (raw: string): Commit[] =>
  raw
    .split(RECORD)
    .map((r) => r.replace(/^\n/, ''))
    .filter(Boolean)
    .map((record) => {
      const [
        hash = '',
        shortHash = '',
        treeHash = '',
        parents = '',
        authorName = '',
        authorEmail = '',
        date = '',
        subject = '',
        body = '',
        refs = '',
      ] = record.split(FIELD);
      return {
        hash,
        shortHash,
        treeHash,
        parents: parents.split(' ').filter(Boolean),
        authorName,
        authorEmail,
        date,
        subject,
        body: body.trim(),
        refs: refs
          .split(',')
          .map((r) => r.trim())
          .filter(Boolean),
      };
    });

const parseTrack = (track: string): { ahead: number; behind: number } => ({
  ahead: Number(/ahead (\d+)/.exec(track)?.[1] ?? 0),
  behind: Number(/behind (\d+)/.exec(track)?.[1] ?? 0),
});

export const parseBranches = (raw: string): Branch[] =>
  raw
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [ref = '', name = '', head = '', upstream = '', track = '', lastCommit = ''] = line.split(FIELD);
      return {
        name,
        remote: ref.startsWith('refs/remotes/'),
        current: head === '*',
        ...(upstream ? { upstream } : {}),
        ...parseTrack(track),
        lastCommit,
      };
    })
    .filter((b) => !(b.remote && b.name.endsWith('/HEAD')));

/** URLs as `git remote -v` prints them, which is after `insteadOf` rewriting. */
export interface RemoteUrls {
  name: string;
  fetchUrl: string;
  pushUrl: string;
}

export const parseRemotes = (raw: string): RemoteUrls[] => {
  const remotes = new Map<string, RemoteUrls>();
  for (const line of raw.split('\n')) {
    const match = /^(\S+)\s+(\S+)\s+\((fetch|push)\)$/.exec(line.trim());
    if (!match) continue;
    const [, name, url, kind] = match as unknown as [string, string, string, 'fetch' | 'push'];
    const remote = remotes.get(name) ?? { name, fetchUrl: url, pushUrl: url };
    if (kind === 'fetch') remote.fetchUrl = url;
    else remote.pushUrl = url;
    remotes.set(name, remote);
  }
  return [...remotes.values()];
};

export const REMOTE_URL_PATTERN = '^remote\\..+\\.(url|pushurl)$';

/**
 * Pairs each remote with the URL config actually holds. `git remote -v` hides it whenever a
 * `url.<base>.insteadOf` rule rewrites the address, and editing the rewritten form would bake the
 * alias into `.git/config`.
 */
export const applyStoredUrls = (remotes: RemoteUrls[], entries: ConfigEntry[]): Remote[] => {
  const stored = new Map<string, { url?: string; pushUrl?: string }>();
  for (const entry of entries) {
    const match = /^remote\.(.+)\.(url|pushurl)$/.exec(entry.key);
    if (!match || entry.value === null) continue;
    const name = match[1]!;
    const field = match[2] === 'url' ? 'url' : 'pushUrl';
    const current = stored.get(name) ?? {};
    // A remote may list several URLs; Git fetches from the first, so that is the one shown.
    if (current[field] === undefined) stored.set(name, { ...current, [field]: entry.value });
  }
  return remotes.map((remote) => ({
    ...remote,
    storedUrl: stored.get(remote.name)?.url ?? remote.fetchUrl,
    storedPushUrl: stored.get(remote.name)?.pushUrl ?? null,
  }));
};

export const parseStashes = (raw: string): Stash[] =>
  raw
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [ref = '', sha = '', date = '', message = ''] = line.split(FIELD);
      return { ref, sha, date, message, index: Number(/\{(\d+)\}/.exec(ref)?.[1] ?? 0) };
    });

export const readOverview = async (
  ctx: GitContext,
  gitDir: string,
): Promise<Omit<RepoOverview, 'undoable' | 'worktrees' | 'submodules' | 'lfs'>> => {
  const [status, branches, remotes, tags, stashes, remoteConfig, operation] = await Promise.all([
    git(ctx, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']),
    git(ctx, [
      'for-each-ref',
      `--format=%(refname)${FIELD}%(refname:short)${FIELD}%(HEAD)${FIELD}%(upstream:short)${FIELD}%(upstream:track,nobracket)${FIELD}%(committerdate:iso-strict)`,
      'refs/heads',
      'refs/remotes',
    ]),
    git(ctx, ['remote', '-v']),
    git(ctx, ['tag', '--sort=-creatordate']),
    git(ctx, ['stash', 'list', `--format=%gd${FIELD}%H${FIELD}%cI${FIELD}%gs`], { allowFailure: true }),
    readConfigEntries(ctx, REMOTE_URL_PATTERN),
    native.readGitState(gitDir).then(parseOperation),
  ]);
  return {
    status: parseStatus(status),
    branches: parseBranches(branches),
    remotes: applyStoredUrls(parseRemotes(remotes), remoteConfig),
    tags: tags.split('\n').filter(Boolean),
    stashes: parseStashes(stashes),
    operation,
  };
};

export const readHistory = async (ctx: GitContext, { ref, skip, limit }: HistoryQuery): Promise<HistoryPage> => {
  // One more than asked for tells whether another page follows.
  const args = ['log', `--format=${LOG_FORMAT}`, `-n${limit + 1}`, `--skip=${skip}`, '--date-order', ref ?? '--all', '--'];
  const commits = parseLog(await git(ctx, args, { allowFailure: true }));
  return { commits: commits.slice(0, limit), hasMore: commits.length > limit };
};

export const SEARCH_LIMIT = 500;

/**
 * How deep the native git log call reaches before any hash/date post-filter
 * runs. Must be well above SEARCH_LIMIT: when neither --author nor --grep
 * narrows the query (a hash-only or date-only search), this is the only
 * thing standing between "search the whole history" and "search the most
 * recent 500 commits" — 500 was silently wrong for that case. 5000 isn't
 * literally unbounded (a pathological multi-million-commit repo could still
 * exceed it), but it comfortably covers the feature's own stated goal of
 * finding a match 2,000 commits back, while still keeping worst-case git
 * output bounded to a fixed row count rather than truly unlimited.
 */
export const NATIVE_FETCH_CAP = 5000;

/**
 * `--fixed-strings`/`--regexp-ignore-case` are always passed, inert when
 * neither `--author` nor `--grep` ends up present — simpler than
 * conditionally adding them per-flag.
 */
export const searchHistoryArgs = (criteria: CommitSearchCriteria): string[] => {
  const args = ['log', `--format=${LOG_FORMAT}`, `-n${NATIVE_FETCH_CAP}`, '--date-order', '--fixed-strings', '--regexp-ignore-case'];
  if (criteria.author) args.push(`--author=${criteria.author}`);
  if (criteria.message) args.push(`--grep=${criteria.message}`);
  if (criteria.content) args.push(`-S${criteria.content}`);
  if (criteria.hideMerges) args.push('--no-merges');
  if (criteria.firstParent) args.push('--first-parent');
  // The dashes also keep a branch from being taken for a folder of the same name.
  args.push(criteria.ref ?? '--all', '--');
  // Brackets are common in file names, such as [id].tsx, and rarely meant as a pattern.
  if (criteria.path) args.push(`:(top,icase)*${criteria.path.replace(/[[\\]/g, '\\$&')}*`);
  return args;
};

/**
 * True if either side of the pipeline may be hiding a match: the native git
 * log call itself hit NATIVE_FETCH_CAP (git may have had more we never even
 * fetched), or the post-filter result exceeds how many rows we display.
 * Checking only the post-filter count would under-report truncation whenever
 * a broad native fetch gets whittled down by a hash/date filter afterward.
 */
export const isTruncatedResult = (rawCommits: readonly Commit[], filteredCommits: readonly Commit[]): boolean =>
  rawCommits.length >= NATIVE_FETCH_CAP || filteredCommits.length > SEARCH_LIMIT;

/**
 * Hash and date can't be pushed into git log flags: git has no "hash starts
 * with" filter, and --since/--until filter by commit date while the date
 * shown in the UI (and typed here) is author date (%aI) — the two can differ
 * by months after a rebase or cherry-pick. Dates are compared as parsed
 * instants, not raw ISO strings: each commit's %aI carries its own UTC
 * offset, and two differently-offset ISO strings don't always sort the same
 * way their underlying instants do.
 */
export const applySearchFilters = (commits: readonly Commit[], criteria: CommitSearchCriteria): Commit[] => {
  let result = commits.slice();
  if (criteria.hash) {
    const needle = criteria.hash.toLowerCase();
    result = result.filter((c) => c.hash.startsWith(needle));
  }
  const fromMs = criteria.dateFrom ? new Date(`${criteria.dateFrom}T00:00:00`).getTime() : undefined;
  const toMs = criteria.dateTo ? new Date(`${criteria.dateTo}T23:59:59.999`).getTime() : undefined;
  if (fromMs !== undefined) result = result.filter((c) => new Date(c.date).getTime() >= fromMs);
  if (toMs !== undefined) result = result.filter((c) => new Date(c.date).getTime() <= toMs);
  return result;
};

export const searchHistory = async (ctx: GitContext, criteria: CommitSearchCriteria): Promise<CommitSearchResult> => {
  const raw = await git(ctx, searchHistoryArgs(criteria), { allowFailure: true });
  const commits = parseLog(raw);
  const filtered = applySearchFilters(commits, criteria);
  return { commits: filtered.slice(0, SEARCH_LIMIT), truncated: isTruncatedResult(commits, filtered) };
};

/** Every local and remote-tracking branch whose history reaches this commit, not just the ones pointing at it exactly. */
export const branchesContaining = async (ctx: GitContext, hash: string): Promise<string[]> => {
  const raw = await git(ctx, ['branch', '--all', '--contains', hash, '--format=%(refname:short)'], { allowFailure: true });
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && line !== 'origin/HEAD');
};

export const isRepository = async (ctx: GitContext): Promise<boolean> => {
  const out = await git(ctx, ['rev-parse', '--is-inside-work-tree'], { allowFailure: true });
  return out.trim() === 'true';
};

export const topLevel = async (ctx: GitContext): Promise<string> => (await git(ctx, ['rev-parse', '--show-toplevel'])).trim();

/**
 * The git dir that actually holds MERGE_HEAD & co. for this worktree — not `--git-common-dir`, which
 * would point at the main worktree's git dir for a linked worktree.
 */
export const absoluteGitDir = async (ctx: GitContext): Promise<string> => (await git(ctx, ['rev-parse', '--absolute-git-dir'])).trim();

export const readGitVersion = async (ctx: GitContext): Promise<string> => (await git(ctx, ['--version'])).trim();

export const configGet = async (ctx: GitContext, key: string): Promise<string | null> => {
  const out = await git(ctx, ['config', '--local', '--get', key], { allowFailure: true });
  return out.trim() || null;
};

const CONFIG_SCOPES: readonly string[] = ['system', 'global', 'local', 'worktree', 'command'];

export interface ConfigEntry {
  key: string;
  /** Null for a key written with no value at all. */
  value: string | null;
  scope: ConfigScope;
  origin: string;
}

/** `git config -z --show-scope --show-origin` writes `scope\0origin\0key\nvalue\0` per entry, lowest precedence first. */
export const parseConfigEntries = (raw: string): ConfigEntry[] => {
  const fields = raw.split('\0');
  const entries: ConfigEntry[] = [];
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const scope = fields[i]!.trim();
    const pair = fields[i + 2]!;
    const split = pair.indexOf('\n');
    entries.push({
      key: split === -1 ? pair : pair.slice(0, split),
      value: split === -1 ? null : pair.slice(split + 1),
      scope: (CONFIG_SCOPES.includes(scope) ? scope : 'unknown') as ConfigScope,
      origin: fields[i + 1]!.replace(/^file:/, ''),
    });
  }
  return entries;
};

/**
 * Every setting matching an extended regular expression, resolved the way Git resolves it for this
 * repository: local config, the user's global files and whatever their includeIf blocks pull in.
 * Keys are matched lowercased; `-c` options this client adds would show up with `command` scope.
 */
export const readConfigEntries = async (ctx: GitContext, pattern: string): Promise<ConfigEntry[]> => {
  const raw = await git(ctx, ['config', '-z', '--show-scope', '--show-origin', '--get-regexp', pattern], { allowFailure: true });
  return parseConfigEntries(raw);
};

export const configSet = async (ctx: GitContext, key: string, value: string | null): Promise<void> => {
  if (value === null) await git(ctx, ['config', '--local', '--unset-all', key], { allowFailure: true });
  else await git(ctx, ['config', '--local', key, value]);
};
