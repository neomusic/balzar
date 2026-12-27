import { parseDiff, type DiffFile } from '../shared/diff/parseDiff';
import { changedLines, splitsByLine } from '../shared/diff/selection';
import type { LineAction, LineSelection } from '../shared/model';
import { git, type GitContext } from './git';
import { snapshotFiles, type FilesSnapshot } from './undo';

const NO_NEWLINE = '\\ No newline at end of file';

/** The side of the diff that the file being patched is at. */
type PatchBase = 'old' | 'new';

interface Entry {
  kind: ' ' | '-' | '+';
  text: string;
  noNewline: boolean;
}

/**
 * The marker belongs after the last line of a side. A line that ends one side without a newline but
 * not the other cannot stay as context, so it is written as a removal and an addition.
 */
const render = (entries: readonly Entry[]): string[] => {
  const lastOld = entries.findLastIndex((e) => e.kind !== '+');
  const lastNew = entries.findLastIndex((e) => e.kind !== '-');
  return entries.flatMap(({ kind, text, noNewline }, i) => {
    const endsOld = noNewline && kind !== '+' && i === lastOld;
    const endsNew = noNewline && kind !== '-' && i === lastNew;
    if (kind === ' ' && endsOld !== endsNew) {
      return [`-${text}`, ...(endsOld ? [NO_NEWLINE] : []), `+${text}`, ...(endsNew ? [NO_NEWLINE] : [])];
    }
    return [`${kind}${text}`, ...(endsOld || endsNew ? [NO_NEWLINE] : [])];
  });
};

/** A file that is new or deleted on the far side is only edited when part of it stays behind. */
const headerFor = (file: DiffFile, asEdit: boolean): string[] => {
  const header = file.header.filter((line) => !/^(old|new) mode /.test(line));
  if (!asEdit) return header;
  const oldName = header.find((line) => line.startsWith('--- a/'));
  const newName = header.find((line) => line.startsWith('+++ b/'));
  return [header[0]!, oldName ?? newName!.replace('+++ b/', '--- a/'), newName ?? oldName!.replace('--- a/', '+++ b/')];
};

/**
 * A patch with only the selected changes. An unselected one becomes context if the base has the line,
 * and is left out if it does not, so stage (`old`) and unstage or discard (`new`) differ.
 */
const buildPatch = (file: DiffFile, selected: ReadonlySet<string>, base: PatchBase): string | null => {
  const onBase = base === 'old' ? 'del' : 'add';
  const body: string[] = [];
  let delta = 0;
  file.hunks.forEach((hunk, h) => {
    const entries: Entry[] = [];
    let net = 0;
    let picked = false;
    hunk.lines.forEach(({ type, text, noNewline = false }, l) => {
      if (type !== 'context' && selected.has(`${h}:${l}`)) {
        picked = true;
        net += type === 'add' ? 1 : -1;
        entries.push({ kind: type === 'add' ? '+' : '-', text, noNewline });
      } else if (type === 'context' || type === onBase) {
        entries.push({ kind: ' ', text, noNewline });
      }
    });
    if (!picked) return;
    const start = base === 'old' ? [hunk.oldStart, hunk.oldStart + delta] : [hunk.newStart - delta, hunk.newStart];
    delta += net;
    body.push(`@@ -${start[0]} +${start[1]} @@`, ...render(entries));
  });
  if (!body.length) return null;
  const partial = changedLines(file).some((key) => !selected.has(key));
  const asEdit = partial && file.status === (base === 'old' ? 'deleted' : 'added');
  return `${[...headerFor(file, asEdit), ...body].join('\n')}\n`;
};

/** The context is pinned because `diff.context=0` would leave nothing to place a patch by. */
export const readFileDiff = (ctx: GitContext, path: string, staged: boolean): Promise<string> =>
  git(ctx, ['diff', '--no-ext-diff', '--unified=3', ...(staged ? ['--cached'] : []), '--find-renames', '--', path]);

const applyLines = async (ctx: GitContext, { path, diff, lines }: LineSelection, action: LineAction): Promise<void> => {
  // Lines are picked by position, so they mean something only in the diff they were picked from.
  if ((await readFileDiff(ctx, path, action === 'unstage')) !== diff) {
    throw new Error(`${path} has changed in the meantime. Nothing was done; check the updated diff and try again.`);
  }
  const file = parseDiff(diff)[0];
  if (!file || !splitsByLine(file)) throw new Error('Only text files can be split line by line');
  const patch = buildPatch(file, new Set(lines), action === 'stage' ? 'old' : 'new');
  if (!patch) return;
  const args = ['apply', '--recount', '--whitespace=nowarn'];
  if (action !== 'discard') args.push('--cached');
  if (action !== 'stage') args.push('--reverse');
  await git(ctx, [...args, '-'], { input: patch });
};

export const stageLines = (ctx: GitContext, selection: LineSelection): Promise<void> => applyLines(ctx, selection, 'stage');

export const unstageLines = (ctx: GitContext, selection: LineSelection): Promise<void> => applyLines(ctx, selection, 'unstage');

export const discardLines = (ctx: GitContext, gitDir: string, selection: LineSelection): Promise<FilesSnapshot> =>
  snapshotFiles(ctx, gitDir, [selection.path], () => applyLines(ctx, selection, 'discard'));
