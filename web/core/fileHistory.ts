import type { Blame, BlameCommit, BlameLine, FileCommit, FileHistoryPage, HistoryQuery } from '../shared/model';
import { git, LOG_FORMAT, parseLog, type GitContext } from './git';
import { verifyCommit } from './revisions';
import { snapshotFiles, withScratchIndex, type FilesSnapshot } from './undo';

/** Goes before each commit, since the file names come after the format and its own separator. */
const START = '\x1d';
const END = '\x1e';

export const parseFileLog = (raw: string, path: string): FileCommit[] =>
  raw
    .split(START)
    .slice(1)
    .flatMap((record) => {
      const end = record.indexOf(END) + 1;
      const [code = '', first, second] = record
        .slice(end)
        .split('\0')
        .map((field) => field.replace(/^\n/, ''))
        .filter(Boolean);
      const names = second === undefined ? { path: first ?? path } : { path: second, previousPath: first };
      return parseLog(record.slice(0, end)).map((commit) => ({ ...commit, ...names, deleted: code === 'D' }));
    });

export const readFileHistory = async (ctx: GitContext, path: string, { ref, skip, limit }: HistoryQuery): Promise<FileHistoryPage> => {
  const start = ref ? await verifyCommit(ctx, ref) : 'HEAD';
  const args = ['--literal-pathspecs', 'log', '--follow', '--name-status', '-z', `--format=%x1d${LOG_FORMAT}`];
  const log = await git(ctx, [...args, `--skip=${skip}`, `-n${limit + 1}`, start, '--', path]);
  const commits = parseFileLog(log, path);
  return { commits: commits.slice(0, limit), hasMore: commits.length > limit };
};

export const commitFileDiff = (ctx: GitContext, hash: string, paths: readonly string[]): Promise<string> =>
  git(ctx, ['--literal-pathspecs', 'show', '--no-ext-diff', '--format=', '--find-renames', hash, '--', ...paths]);

/** Puts a file back to what it was in a commit, where it may have had another name. The index is left alone. */
export const restoreFile = async (ctx: GitContext, gitDir: string, hash: string, from: string, to: string): Promise<FilesSnapshot> => {
  const entry = await git(ctx, ['--literal-pathspecs', 'ls-tree', '-z', hash, '--', from]);
  const [, mode, blob] = /^(\d+) blob ([0-9a-f]+)\t/.exec(entry) ?? [];
  if (!mode) throw new Error(`${from} is not in ${hash.slice(0, 7)}`);
  return snapshotFiles(ctx, gitDir, [to], () =>
    withScratchIndex(ctx, gitDir, async (scratch) => {
      await git(scratch, ['update-index', '--add', '--cacheinfo', `${mode},${blob},${to}`]);
      await git(scratch, ['checkout-index', '--force', '--', to]);
    }),
  );
};

const HEADER = /^([0-9a-f]{40,64}) \d+ \d+/;

export const parseBlame = (raw: string): Blame => {
  const commits: Record<string, BlameCommit> = {};
  const lines: BlameLine[] = [];
  let hash = '';
  for (const line of raw.split('\n')) {
    // Checked first: the text of a line may look like anything else.
    if (line.startsWith('\t')) {
      lines.push({ hash, text: line.slice(1).replace(/\r$/, '') });
      continue;
    }
    const header = HEADER.exec(line);
    if (header) {
      hash = header[1]!;
      commits[hash] ??= { author: '', date: '', summary: '', path: '', uncommitted: /^0+$/.test(hash) };
      continue;
    }
    const space = line.indexOf(' ');
    const value = line.slice(space + 1);
    const commit = commits[hash];
    if (!commit || space < 0) continue;
    switch (line.slice(0, space)) {
      case 'author':
        commit.author = value;
        break;
      case 'author-time':
        commit.date = new Date(Number(value) * 1000).toISOString();
        break;
      case 'summary':
        commit.summary = value;
        break;
      case 'filename':
        commit.path = value;
        break;
      case 'previous':
        commit.previous = { hash: value.slice(0, value.indexOf(' ')), path: value.slice(value.indexOf(' ') + 1) };
        break;
    }
  }
  return { commits, lines };
};

/** Without a `rev`, the file as it is on disk, uncommitted lines included. */
export const readBlame = async (ctx: GitContext, path: string, rev: string | undefined, ignoreWhitespace: boolean): Promise<Blame> => {
  const at = rev ? [await verifyCommit(ctx, rev)] : [];
  return parseBlame(await git(ctx, ['blame', '--porcelain', ...(ignoreWhitespace ? ['-w'] : []), ...at, '--', path]));
};
