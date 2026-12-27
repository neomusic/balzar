import type { ConflictContext, ConflictKind, ConflictSide, OperationInProgress, RepoStatus } from '../shared/model';
import { git, gitRaw, type GitContext } from './git';

/** The commands that settle one path by taking one side, for every unmerged state. */
export const resolutionArgs = (kind: ConflictKind, side: ConflictSide, path: string): string[][] => {
  const keep = [['add', '--', path]];
  const remove = [['rm', '--quiet', '--', path]];
  const take = [['checkout', `--${side}`, '--', path], ...keep];
  switch (kind) {
    case 'both-modified':
    case 'both-added':
      return take;
    case 'deleted-by-them':
    case 'added-by-us':
      return side === 'ours' ? take : remove;
    case 'deleted-by-us':
    case 'added-by-them':
      return side === 'ours' ? remove : take;
    case 'both-deleted':
      return remove;
  }
};

/** `git diff --check` also reports whitespace problems, which say nothing about the conflict. */
export const parseLeftoverMarkers = (raw: string): string[] => {
  const paths = raw.split('\n').flatMap((line) => /^(.+):\d+: leftover conflict marker$/.exec(line)?.[1] ?? []);
  return [...new Set(paths)];
};

const filesWithMarkers = async (ctx: GitContext, paths: readonly string[]): Promise<string[]> =>
  parseLeftoverMarkers((await gitRaw(ctx, ['diff', '--check', '--', ...paths])).stdout);

/** Stages the paths, unless some still hold conflict markers: then nothing is staged and those are returned. */
export const markResolved = async (ctx: GitContext, paths: readonly string[], force: boolean): Promise<string[]> => {
  const unresolved = force ? [] : await filesWithMarkers(ctx, paths);
  if (unresolved.length === 0) await git(ctx, ['add', '--all', '--', ...paths]);
  return unresolved;
};

export const unmergedPaths = async (ctx: GitContext, paths: readonly string[]): Promise<string[]> => {
  const raw = await git(ctx, ['diff', '--name-only', '--diff-filter=U', '-z', '--', ...paths]);
  return [...new Set(raw.split('\0').filter(Boolean))];
};

/** Reads the source back from the message Git prepared, the only place it keeps the name rather than the SHA. */
const mergeSource = (message?: string): string | null => {
  const match = /^Merge (?:remote-tracking )?(?:branch|tag) '([^']+)'( of )?/.exec(message ?? '');
  if (!match) return null;
  return match[2] ? `${match[1]} from remote` : match[1]!;
};

/**
 * What each side is called on screen. "Ours" and "theirs" never reach the UI: during a rebase Git
 * swaps them, and "theirs" is the user's own commit.
 */
export const conflictSides = (
  operation: OperationInProgress | null,
  branch: string | null,
  names: { incoming: string; onto: string },
): Record<ConflictSide, string> => {
  const current = branch ?? 'HEAD';
  switch (operation?.kind) {
    case 'rebase':
      return { ours: names.onto || 'new base', theirs: names.incoming ? `your ${names.incoming}` : 'your commit' };
    case 'merge':
      return { ours: current, theirs: mergeSource(operation.message) ?? (names.incoming || 'incoming') };
    case 'revert':
      return { ours: current, theirs: names.incoming ? `revert of ${names.incoming}` : 'revert' };
    case 'cherry-pick':
    case 'am':
    case 'squash':
      return { ours: current, theirs: names.incoming || 'incoming' };
    case undefined:
      return { ours: current, theirs: 'incoming changes' };
  }
};

const nameOf = async (ctx: GitContext, sha: string): Promise<string> => {
  const refs = await git(ctx, ['for-each-ref', '--points-at', sha, '--format=%(refname:short)', 'refs/heads', 'refs/remotes'], {
    allowFailure: true,
  });
  return refs.split('\n').find(Boolean) ?? sha.slice(0, 7);
};

/** These draw in a terminal, and Git started from here has none. */
const TERMINAL_TOOL = /^(n?vimdiff\d?|emerge)$/;

export const mergeToolFor = async (ctx: GitContext, chosen: string): Promise<string | null> => {
  const tool = chosen || (await git(ctx, ['config', '--get', 'merge.tool'], { allowFailure: true })).trim();
  return tool && !TERMINAL_TOOL.test(tool) ? tool : null;
};

export const readConflictContext = async (
  ctx: GitContext,
  operation: OperationInProgress | null,
  status: RepoStatus,
  chosenTool: string,
): Promise<ConflictContext> => {
  const [onto, mergeTool] = await Promise.all([operation?.onto ? nameOf(ctx, operation.onto) : '', mergeToolFor(ctx, chosenTool)]);
  return { ...conflictSides(operation, status.branch, { incoming: operation?.incoming?.slice(0, 7) ?? '', onto }), mergeTool };
};

/** Blocks until the tool is closed; Git stages the file itself when the tool reports success. */
export const mergeToolArgs = (tool: string, path: string): string[] => [
  '-c',
  'mergetool.keepBackup=false',
  // Older Gits have no built-in entry for VS Code.
  ...(tool === 'vscode' ? ['-c', 'mergetool.vscode.cmd=code --wait --merge "$REMOTE" "$LOCAL" "$BASE" "$MERGED"'] : []),
  'mergetool',
  '--no-prompt',
  `--tool=${tool}`,
  '--',
  path,
];
