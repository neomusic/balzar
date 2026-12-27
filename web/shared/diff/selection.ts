import type { DiffFile } from './parseDiff';

/** Changes are named `hunk:line`, by position in the parsed diff. */
export const changedLines = (file: DiffFile, onlyHunk?: number): string[] =>
  file.hunks.flatMap((hunk, h) =>
    onlyHunk === undefined || onlyHunk === h ? hunk.lines.flatMap((line, l) => (line.type === 'context' ? [] : [`${h}:${l}`])) : [],
  );

/** The changes between two lines, whichever comes first. */
export const changesBetween = (file: DiffFile, from: string, to: string): string[] => {
  const position = (key: string) => key.split(':').map(Number) as [number, number];
  const compare = (a: string, b: string) => {
    const [aHunk, aLine] = position(a);
    const [bHunk, bLine] = position(b);
    return aHunk - bHunk || aLine - bLine;
  };
  const [first, last] = compare(from, to) <= 0 ? [from, to] : [to, from];
  return changedLines(file).filter((key) => compare(key, first) >= 0 && compare(key, last) <= 0);
};

/**
 * Whether part of a file can be staged. Not when it is unmerged, a symlink or a submodule, nor when
 * it is not UTF-8: its undecodable bytes are already lost, and a patch would not match.
 */
export const splitsByLine = (file: DiffFile): boolean =>
  !file.binary &&
  file.hunks.length > 0 &&
  file.header[0]!.startsWith('diff --git ') &&
  !file.header.some((line) => /(^| )1[26]0000$/.test(line)) &&
  !file.hunks.some((hunk) => hunk.lines.some((line) => line.text.includes('\uFFFD')));
