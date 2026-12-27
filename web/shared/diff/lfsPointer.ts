import type { DiffFile, DiffLine } from './parseDiff';

export interface LfsChange {
  /** In bytes; null on the side where the file does not exist. */
  before: number | null;
  after: number | null;
}

const VERSION = /^version https:\/\/(git-lfs|hawser)\.github\.com\/spec\//;
const FIELD = /^(version|oid|size|ext-\d+-\S+) /;

const sizeIn = (lines: readonly DiffLine[]): number | null => {
  const size = lines.map((line) => /^size (\d+)$/.exec(line.text)?.[1]).find(Boolean);
  return size === undefined ? null : Number(size);
};

/** What happened to a file in Git LFS, whose diff is only that of the few lines that stand in for it. */
export const lfsChange = (file: DiffFile): LfsChange | null => {
  const lines = file.hunks.flatMap((hunk) => hunk.lines);
  if (!lines.some((line) => VERSION.test(line.text)) || !lines.every((line) => FIELD.test(line.text))) return null;
  return { before: sizeIn(lines.filter((line) => line.type !== 'add')), after: sizeIn(lines.filter((line) => line.type !== 'del')) };
};
