import type { MergeFile } from '../shared/model';
import { git, type GitContext } from './git';
import { checkoutBlob } from './undo';

const DEFAULT_MARKER_SIZE = 7;

/** The file on disk as Git would store it, so that line endings and filters are not the editor's concern. */
const storeFile = async (ctx: GitContext, path: string): Promise<string> => (await git(ctx, ['hash-object', '-w', '--', path])).trim();

/** The mode of a merged file, by index stage; the side that changed it wins, as in Git's own merge. */
const unmergedMode = async (ctx: GitContext, path: string): Promise<string> => {
  const stages = await git(ctx, ['--literal-pathspecs', 'ls-files', '--unmerged', '-z', '--', path]);
  const modes = new Map(
    stages.split('\0').flatMap((entry) => {
      const [, mode, stage] = /^(\d+) [0-9a-f]+ (\d)\t/.exec(entry) ?? [];
      return mode && stage ? [[stage, mode] as const] : [];
    }),
  );
  const [base, ours, theirs] = ['1', '2', '3'].map((stage) => modes.get(stage));
  if (!ours || !theirs) throw new Error(`${path} is no longer in conflict`);
  if (![ours, theirs].every((mode) => mode.startsWith('100'))) throw new Error(`${path} is not a regular file`);
  return ours === base ? theirs : ours;
};

export const readMergeFile = async (ctx: GitContext, path: string): Promise<MergeFile> => {
  await unmergedMode(ctx, path);
  const [blob, attribute] = await Promise.all([storeFile(ctx, path), git(ctx, ['check-attr', '-z', 'conflict-marker-size', '--', path])]);
  const text = await git(ctx, ['cat-file', 'blob', blob]);
  // Bytes that are not UTF-8 arrive as U+FFFD, and could not be written back.
  if (/[\0\uFFFD]/.test(text)) throw new Error(`${path} is not a UTF-8 text file. Use one side of it, or a merge tool.`);
  return { text, blob, markerSize: Number(attribute.split('\0')[2]) || DEFAULT_MARKER_SIZE };
};

/** Writes the merged text and stages it, as long as the file is still the one that was read. */
export const saveMergeFile = async (ctx: GitContext, gitDir: string, path: string, blob: string, text: string): Promise<void> => {
  const mode = await unmergedMode(ctx, path);
  if ((await storeFile(ctx, path)) !== blob) throw new Error(`${path} has changed on disk in the meantime. Open it again.`);
  const merged = (await git(ctx, ['hash-object', '-w', '--stdin'], { input: text })).trim();
  await checkoutBlob(ctx, gitDir, mode, merged, path);
  await git(ctx, ['--literal-pathspecs', 'add', '--', path]);
};
