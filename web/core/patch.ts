import type { PatchPreview } from '../shared/model';
import { classifyGitError } from './errors';
import { git, gitRaw, parseStatus, type GitContext } from './git';
import { applicationOrder } from './pick';
import { withScratchIndex } from './undo';

/*
 * Git writes these files itself. Its output reaches us decoded as UTF-8, which would damage binary
 * changes and any other encoding, so only patches bound for the clipboard pass through here.
 */

const BINARY = /^GIT binary patch$|\uFFFD/m;

const asText = (patch: string): string => {
  if (BINARY.test(patch)) throw new Error('This patch holds binary data, which the clipboard would damage. Save it to a file instead.');
  return patch;
};

const formatPatchArgs = async (ctx: GitContext, hashes: readonly string[], destination: string): Promise<string[]> => {
  // `--no-walk` numbers its commits backwards, and with a single one it means "since that commit".
  const commits = hashes.length === 1 ? ['-1', hashes[0]!] : ['--no-walk=unsorted', ...(await applicationOrder(ctx, hashes)).reverse()];
  return ['-c', 'format.noprefix=false', 'format-patch', '--quiet', '--no-cover-letter', destination, ...commits];
};

export const saveCommits = async (ctx: GitContext, hashes: readonly string[], file: string): Promise<void> => {
  await git(ctx, await formatPatchArgs(ctx, hashes, `--output=${file}`));
};

export const commitsAsText = async (ctx: GitContext, hashes: readonly string[]): Promise<string> =>
  asText(await git(ctx, await formatPatchArgs(ctx, hashes, '--stdout')));

const DIFF = ['diff', '--binary', '--no-ext-diff', '--no-textconv', '--unified=3'];

const diffFile = async (ctx: GitContext, gitDir: string, path: string, staged: boolean, options: string[]): Promise<string> => {
  const tracked = staged || (await git(ctx, ['ls-files', '--', path])) !== '';
  if (tracked) return git(ctx, [...DIFF, ...(staged ? ['--cached'] : []), ...options, '--', path]);
  return withScratchIndex(ctx, gitDir, async (scratch) => {
    await git(scratch, ['add', '--force', '--intent-to-add', '--', path]);
    return git(scratch, [...DIFF, ...options, '--', path]);
  });
};

export const saveFileChanges = async (ctx: GitContext, gitDir: string, path: string, staged: boolean, file: string): Promise<void> => {
  await diffFile(ctx, gitDir, path, staged, [`--output=${file}`]);
};

export const fileChangesAsText = async (ctx: GitContext, gitDir: string, path: string, staged: boolean): Promise<string> =>
  asText(await diffFile(ctx, gitDir, path, staged, []));

/** Everything since the last commit, staged or not, new files included. */
export const saveAllChanges = (ctx: GitContext, gitDir: string, file: string): Promise<void> =>
  withScratchIndex(ctx, gitDir, async (scratch) => {
    await git(scratch, ['read-tree', 'HEAD']);
    await git(scratch, ['add', '--intent-to-add', '--all']);
    await git(scratch, [...DIFF, `--output=${file}`, 'HEAD']);
  });

/** A name like the ones `git format-patch` gives. */
export const patchFileName = (subject: string): string => {
  const slug = subject
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .slice(0, 52)
    .replace(/^-|-$/g, '');
  return `${slug || 'changes'}.patch`;
};

const splitPath = (file: string): [folder: string, name: string] => {
  const slash = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return [file.slice(0, slash + 1), file.slice(slash + 1)];
};

export const previewPatch = async (ctx: GitContext, file: string): Promise<PatchPreview> => {
  const [folder, name] = splitPath(file);
  const grep = ['--literal-pathspecs', 'grep', '--no-index', '--text', '-h', '-c', '-E', '-e', '^From [0-9a-f]{40,64} ', '--', name];
  const [stat, commits] = await Promise.all([
    git(ctx, ['apply', '--numstat', '-z', file]),
    // Run next to the file, because grep takes nothing from outside the folder it is in.
    git({ ...ctx, cwd: folder }, grep, { allowFailure: true }),
  ]);
  const files = stat
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const [added = '', deleted = '', ...path] = line.split('\t');
      return { path: path.join('\t'), added: Number(added) || 0, deleted: Number(deleted) || 0 };
    });
  return { commits: Number(commits.trim()) || 0, files };
};

/**
 * Applies a patch to the files alone, falling back on a three-way merge, which also stages, where it
 * no longer fits. Resolves to the files in conflict.
 */
export const applyAsChanges = async (ctx: GitContext, file: string): Promise<string[]> => {
  const plain = ['apply', '--whitespace=nowarn', file];
  const failure = await gitRaw(ctx, plain);
  if (failure.code === 0) return [];
  const merged = await gitRaw(ctx, ['apply', '--whitespace=nowarn', '--3way', file]);
  if (merged.code === 0) return [];
  const { changes } = parseStatus(await git(ctx, ['status', '--porcelain=v2', '-z']));
  const conflicts = changes.filter((c) => c.conflict).map((c) => c.path);
  if (conflicts.length === 0) throw classifyGitError(plain, failure);
  return conflicts;
};

export const applyAsCommitsArgs = (file: string): string[] => ['am', '--3way', '--keep-cr', '--', file];
