import { expect, test } from 'bun:test';
import type { Commit } from '../../../web/shared/model';
import { entriesOf, groupsOf, moveStep, problemWith, type Step, type StepAction } from '../../../web/ui/repo/rewrite';

const steps = (...actions: StepAction[]): Step[] =>
  actions.map((action, i) => ({ action, commit: { hash: 'abcdef'[i]!, subject: `subject ${'abcdef'[i]}`, body: '' } as Commit }));

test('a squash suggests both messages, a fixup only the first', () => {
  const [first, second] = groupsOf(steps('pick', 'squash', 'fixup', 'pick', 'fixup'));
  expect(first!.suggested).toBe('subject a\n\nsubject b');
  expect(second!.suggested).toBeNull();
});

test('a dropped commit does not break a group up', () => {
  const [group] = groupsOf(steps('pick', 'drop', 'squash'));
  expect(group!.suggested).toBe('subject a\n\nsubject c');
  expect(entriesOf(steps('pick', 'drop', 'squash'), {})).toEqual([
    { hash: 'a', action: 'pick', message: 'subject a\n\nsubject c' },
    { hash: 'b', action: 'drop' },
    { hash: 'c', action: 'fixup' },
  ]);
});

test('a message is sent only where one is asked for and it differs', () => {
  const messages = { a: 'typed earlier', b: 'new' };
  expect(entriesOf(steps('pick', 'reword', 'reword'), messages)).toEqual([
    { hash: 'a', action: 'pick' },
    { hash: 'b', action: 'pick', message: 'new' },
    { hash: 'c', action: 'pick' },
  ]);
});

test('tells what is wrong', () => {
  expect(problemWith(steps('drop', 'squash'), {})).toContain('none before it');
  expect(problemWith(steps('drop', 'drop'), {})).toContain('has to stay');
  expect(problemWith(steps('reword'), { a: '  ' })).toContain('needs a message');
  expect(problemWith(moveStep(steps('squash', 'pick'), 0, 1), {})).toBeNull();
});
