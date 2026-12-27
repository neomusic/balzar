import type { ConflictSide } from '../../shared/model';

export interface ConflictBlock extends Record<ConflictSide, string[]> {
  kind: 'conflict';
  /** What both sides started from; null unless Git is set to write it down. */
  base: string[] | null;
}

/** Lines are as in the file, so with a CRLF file they end in `\r`. */
export type Block = { kind: 'text'; lines: string[] } | ConflictBlock;

export const parseConflicts = (text: string, markerSize: number): Block[] => {
  const marker = (char: string) => new RegExp(`^${char === '|' ? '\\|' : char}{${markerSize}}( .*)?\\r?$`);
  const [open, original, separator, close] = ['<', '|', '=', '>'].map(marker) as [RegExp, RegExp, RegExp, RegExp];
  const blocks: Block[] = [];
  const addText = (lines: readonly string[]) => {
    const last = blocks.at(-1);
    if (last?.kind === 'text') last.lines.push(...lines);
    else if (lines.length) blocks.push({ kind: 'text', lines: [...lines] });
  };
  let conflict: ConflictBlock | null = null;
  let part: 'ours' | 'base' | 'theirs' = 'ours';
  /** The conflict being read, markers included, in case it turns out not to be one. */
  let raw: string[] = [];

  for (const line of text.split('\n')) {
    if (open.test(line)) {
      addText(raw);
      raw = [line];
      conflict = { kind: 'conflict', ours: [], base: null, theirs: [] };
      part = 'ours';
      continue;
    }
    if (!conflict) {
      addText([line]);
      continue;
    }
    raw.push(line);
    if (part === 'ours' && original.test(line)) {
      conflict.base = [];
      part = 'base';
    } else if (part !== 'theirs' && separator.test(line)) {
      part = 'theirs';
    } else if (part === 'theirs' && close.test(line)) {
      blocks.push(conflict);
      conflict = null;
      raw = [];
    } else {
      (part === 'base' ? conflict.base! : conflict[part]).push(line);
    }
  }
  addText(raw);
  return blocks;
};

/** As the user edits it: every line ends in a newline, which tells one blank line from none at all. */
export const editable = (lines: readonly string[]): string => lines.map((line) => `${line.replace(/\r$/, '')}\n`).join('');

/** The whole file, with what each conflict was settled to; `results` goes by position in `blocks`. */
export const mergedText = (blocks: readonly Block[], results: Readonly<Record<number, string>>): string => {
  const lines = blocks.flatMap((block, i) => {
    if (block.kind === 'text') return block.lines;
    const result = results[i];
    if (result === undefined) throw new Error('There are conflicts left to settle');
    if (!result) return [];
    const crlf = [...block.ours, ...block.theirs].some((line) => line.endsWith('\r'));
    return result
      .replace(/\n$/, '')
      .split('\n')
      .map((line) => (crlf ? `${line}\r` : line));
  });
  return lines.join('\n');
};
