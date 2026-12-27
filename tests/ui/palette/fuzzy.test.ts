import { expect, test } from 'bun:test';
import { fuzzyScore } from '../../../web/ui/palette/fuzzy';

const order = (query: string, texts: string[]) =>
  texts.filter((text) => fuzzyScore(query, text) !== null).sort((a, b) => fuzzyScore(query, b)! - fuzzyScore(query, a)!);

test('initials beat letters scattered inside words', () => {
  expect(order('mic', ['Atomic commit', 'Merge into current'])[0]).toBe('Merge into current');
  expect(order('sa', ['Rebase', 'Discard All Changes', 'Stage All'])[0]).toBe('Stage All');
});

test('an unbroken run beats a broken one, and the shorter text wins a tie', () => {
  expect(order('push', ['Pull upstream hash', 'Push To…', 'Push'])).toEqual(['Push', 'Push To…', 'Pull upstream hash']);
});

test('finds the best place for a letter, not the first', () => {
  expect(fuzzyScore('log', 'local/login')!).toBeGreaterThan(fuzzyScore('log', 'local/along')!);
});

test('letters have to be there, in order, whatever the case and spaces', () => {
  expect(fuzzyScore('hsup', 'Push')).toBeNull();
  expect(fuzzyScore('STAGE all', 'Stage All')).not.toBeNull();
  expect(fuzzyScore('', 'anything')).not.toBeNull();
  expect(fuzzyScore('x', '')).toBeNull();
});
