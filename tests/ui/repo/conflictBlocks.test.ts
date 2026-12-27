import { expect, test } from 'bun:test';
import { editable, mergedText, parseConflicts, type ConflictBlock } from '../../../web/ui/repo/conflictBlocks';

const FILE = ['top', '<<<<<<< HEAD', 'a', '=======', 'b', 'c', '>>>>>>> side', 'bottom', ''].join('\n');

test('splits the file into text and conflicts', () => {
  expect(parseConflicts(FILE, 7)).toEqual([
    { kind: 'text', lines: ['top'] },
    { kind: 'conflict', ours: ['a'], base: null, theirs: ['b', 'c'] },
    { kind: 'text', lines: ['bottom', ''] },
  ]);
});

test('reads the original too, when Git writes it, even with markers of its own inside', () => {
  const text = ['<<<<<<< HEAD', '||||||| base', '<<<<<<<<< x', 'o', '=========', '>>>>>>>>> y', '=======', 'b', '>>>>>>> side'].join('\n');
  expect(parseConflicts(text, 7)).toEqual([
    { kind: 'conflict', ours: [], base: ['<<<<<<<<< x', 'o', '=========', '>>>>>>>>> y'], theirs: ['b'] },
  ]);
});

test('leaves alone what only looks like a marker', () => {
  for (const text of ['Title\n=======\ntext\n', '<<<<<<< HEAD\nnever closed\n', '<<<<<<<\n=======\n', '>>>>>>> x\n']) {
    const blocks = parseConflicts(text, 7);
    expect(blocks.every((b) => b.kind === 'text')).toBe(true);
    expect(mergedText(blocks, {})).toBe(text);
  }
  expect(parseConflicts(FILE, 10)).toHaveLength(1);
});

test('puts the file back together with what was chosen', () => {
  const blocks = parseConflicts(FILE, 7);
  expect(mergedText(blocks, { 1: 'x\ny' })).toBe('top\nx\ny\nbottom\n');
  expect(mergedText(blocks, { 1: '' })).toBe('top\nbottom\n');
  expect(mergedText(blocks, { 1: '\n' })).toBe('top\n\nbottom\n');
  expect(() => mergedText(blocks, {})).toThrow('left to settle');
});

test('keeps CRLF line endings', () => {
  const blocks = parseConflicts(FILE.replaceAll('\n', '\r\n'), 7);
  const { theirs } = blocks[1] as ConflictBlock;
  expect(editable(theirs)).toBe('b\nc\n');
  expect(mergedText(blocks, { 1: editable(theirs) })).toBe('top\r\nb\r\nc\r\nbottom\r\n');
});
