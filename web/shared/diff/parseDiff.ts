export type DiffStatus = 'modified' | 'added' | 'deleted' | 'renamed';

export interface DiffLine {
  type: 'add' | 'del' | 'context';
  oldNo?: number;
  newNo?: number;
  text: string;
  /** The last line of its side, with no newline after it. */
  noNewline?: boolean;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  newStart: number;
  lines: DiffLine[];
}

export interface DiffFile {
  path: string;
  origPath?: string;
  status: DiffStatus;
  binary: boolean;
  /** Everything before the first hunk, as Git wrote it. */
  header: string[];
  hunks: DiffHunk[];
}

/** An unmerged file diffs against both sides at once, with one marker column per side. */
const COMBINED_FILE_HEADER = /^diff --(?:cc|combined) (.+)$/;
const COMBINED_HUNK_HEADER = /^(@@@+) -(\d+)\S* .*\+(\d+)\S* @@@+ ?(.*)$/;
const FILE_HEADER = /^diff --git a\/.+ b\/(.+)$/;
const RENAME_FROM = /^rename from (.+)$/;
const RENAME_TO = /^rename to (.+)$/;
const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/;
const BINARY = /^Binary files .* differ$/;

export function parseDiff(text: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;
  let columns = 1;

  for (const line of text.split('\n')) {
    const fileHeader = FILE_HEADER.exec(line) ?? COMBINED_FILE_HEADER.exec(line);
    if (fileHeader) {
      if (file) files.push(file);
      file = { path: fileHeader[1]!, status: 'modified', binary: false, header: [line], hunks: [] };
      hunk = null;
      columns = 1;
      continue;
    }
    if (!file) continue;
    if (!hunk && !line.startsWith('@@') && line) file.header.push(line);

    if (line.startsWith('new file mode')) {
      file.status = 'added';
      continue;
    }
    if (line.startsWith('deleted file mode')) {
      file.status = 'deleted';
      continue;
    }
    const renameFrom = RENAME_FROM.exec(line);
    if (renameFrom) {
      file.status = 'renamed';
      file.origPath = renameFrom[1];
      continue;
    }
    const renameTo = RENAME_TO.exec(line);
    if (renameTo) {
      file.path = renameTo[1]!;
      continue;
    }
    if (BINARY.test(line)) {
      file.binary = true;
      continue;
    }

    const hunkHeader = HUNK_HEADER.exec(line);
    if (hunkHeader) {
      oldNo = Number(hunkHeader[1]);
      newNo = Number(hunkHeader[2]);
      hunk = { header: hunkHeader[3]!, oldStart: oldNo, newStart: newNo, lines: [] };
      file.hunks.push(hunk);
      continue;
    }
    const combinedHeader = COMBINED_HUNK_HEADER.exec(line);
    if (combinedHeader) {
      columns = combinedHeader[1]!.length - 1;
      oldNo = Number(combinedHeader[2]);
      newNo = Number(combinedHeader[3]);
      hunk = { header: combinedHeader[4]!, oldStart: oldNo, newStart: newNo, lines: [] };
      file.hunks.push(hunk);
      continue;
    }
    if (hunk && line.startsWith('\\')) {
      const last = hunk.lines.at(-1);
      if (last) last.noNewline = true;
      continue;
    }
    if (!hunk || !line) continue;

    const markers = line.slice(0, columns);
    const marker = markers.includes('+') ? '+' : markers.includes('-') ? '-' : line[0];
    const content = line.slice(columns);
    if (marker === ' ') {
      hunk.lines.push({ type: 'context', oldNo, newNo, text: content });
      oldNo++;
      newNo++;
    } else if (marker === '-') {
      hunk.lines.push({ type: 'del', oldNo, text: content });
      oldNo++;
    } else if (marker === '+') {
      hunk.lines.push({ type: 'add', newNo, text: content });
      newNo++;
    }
  }
  if (file) files.push(file);
  return files;
}
