import type { DiffLine } from '../../../shared/diff/parseDiff';

export interface Span {
  text: string;
  changed: boolean;
}

export interface LinePair {
  del: DiffLine;
  add: DiffLine;
}

export type DiffRow = DiffLine | LinePair;

function tokenize(line: string): string[] {
  return line.match(/\s+|\w+|[^\s\w]/g) ?? [];
}

export function wordDiff(oldLine: string, newLine: string): { oldSpans: Span[]; newSpans: Span[] } {
  const oldTokens = tokenize(oldLine);
  const newTokens = tokenize(newLine);
  const n = oldTokens.length;
  const m = newTokens.length;

  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const row = lcs[i]!;
      row[j] = oldTokens[i] === newTokens[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, row[j + 1]!);
    }
  }

  const oldChanged = new Array<boolean>(n).fill(true);
  const newChanged = new Array<boolean>(m).fill(true);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (oldTokens[i] === newTokens[j]) {
      oldChanged[i] = false;
      newChanged[j] = false;
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      i++;
    } else {
      j++;
    }
  }

  return { oldSpans: toSpans(oldTokens, oldChanged), newSpans: toSpans(newTokens, newChanged) };
}

function toSpans(tokens: string[], changed: boolean[]): Span[] {
  const spans: Span[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const text = tokens[k]!;
    const isChanged = changed[k]!;
    const last = spans[spans.length - 1];
    if (last && last.changed === isChanged) last.text += text;
    else spans.push({ text, changed: isChanged });
  }
  return spans;
}

export function pairLines(lines: DiffLine[]): DiffRow[] {
  const rows: DiffRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const current = lines[i]!;
    if (current.type !== 'del') {
      rows.push(current);
      i++;
      continue;
    }
    let delEnd = i;
    while (delEnd < lines.length && lines[delEnd]!.type === 'del') delEnd++;
    let addEnd = delEnd;
    while (addEnd < lines.length && lines[addEnd]!.type === 'add') addEnd++;
    const delCount = delEnd - i;
    const addCount = addEnd - delEnd;
    const pairCount = Math.min(delCount, addCount);
    for (let k = 0; k < pairCount; k++) rows.push({ del: lines[i + k]!, add: lines[delEnd + k]! });
    for (let k = pairCount; k < delCount; k++) rows.push(lines[i + k]!);
    for (let k = pairCount; k < addCount; k++) rows.push(lines[delEnd + k]!);
    i = addEnd;
  }
  return rows;
}

export function isPair(row: DiffRow): row is LinePair {
  return 'del' in row;
}
