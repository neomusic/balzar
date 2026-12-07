import { describe, expect, test } from 'bun:test';
import { highlightLine, langForPath } from '../../../../web/ui/repo/diff/highlight';

describe('langForPath', () => {
  test('maps known extensions', () => {
    expect(langForPath('src/foo.ts')).toBe('ts');
    expect(langForPath('src/foo.rs')).toBe('rs');
    expect(langForPath('src/foo.CSS')).toBe('css');
  });

  test('returns null for unknown extensions', () => {
    expect(langForPath('src/foo.xyz')).toBeNull();
    expect(langForPath('Makefile')).toBeNull();
  });
});

describe('highlightLine', () => {
  test('classifies ts keywords, plain text and strings', () => {
    expect(highlightLine("const x = 'hello'", 'ts')).toEqual([
      { text: 'const', kind: 'keyword' },
      { text: ' x = ', kind: 'plain' },
      { text: "'hello'", kind: 'string' },
    ]);
  });

  test('classifies a line comment and stops scanning', () => {
    expect(highlightLine('// a comment', 'ts')).toEqual([{ text: '// a comment', kind: 'comment' }]);
  });

  test('classifies rust keywords', () => {
    expect(highlightLine('fn main() {', 'rs')).toEqual([
      { text: 'fn', kind: 'keyword' },
      { text: ' main() {', kind: 'plain' },
    ]);
  });

  test('classifies css block comments', () => {
    expect(highlightLine('/* comment */', 'css')).toEqual([{ text: '/* comment */', kind: 'comment' }]);
  });

  test('falls back to plain text for an unrecognized language', () => {
    expect(highlightLine('const x = 1', null)).toEqual([{ text: 'const x = 1', kind: 'plain' }]);
  });

  test('returns an empty array for an empty line', () => {
    expect(highlightLine('', 'ts')).toEqual([]);
  });
});
