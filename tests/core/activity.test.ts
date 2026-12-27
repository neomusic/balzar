import { expect, test } from 'bun:test';
import { createActivities, parseProgress } from '../../web/core/activity';
import type { Activity } from '../../web/shared/model';

test("reads Git's progress lines", () => {
  expect(parseProgress('Receiving objects:  45% (450/1000), 1.20 MiB | 2.40 MiB/s\r')).toEqual({
    phase: 'Receiving objects',
    percent: 45,
    transfer: '1.20 MiB | 2.40 MiB/s',
  });
  expect(parseProgress('remote: Counting objects:  10% (1/10)\rremote: Counting objects:  20% (2/10)\r')).toEqual({
    phase: 'Counting objects',
    percent: 20,
    transfer: null,
  });
  expect(parseProgress('Writing objects: 100% (3/3), 280 bytes | 280.00 KiB/s, done.\n')?.transfer).toBe('280 bytes | 280.00 KiB/s');
  expect(parseProgress('To github.com:a/b.git\n')).toBeNull();
  expect(parseProgress('')).toBeNull();
});

test('an activity lives as long as its command, even one that fails', async () => {
  const activities = createActivities();
  const seen: (readonly Activity[])[] = [];
  const unsubscribe = activities.subscribe((list) => seen.push(list));
  const result = { code: 0, stdout: '', stderr: '' };
  await activities.track('Fetch', async ({ onStderr }) => {
    onStderr('Resolving deltas:  50% (1/2)\r');
    onStderr('hint: something else\n');
    return result;
  });
  expect(seen.map((list) => list[0]?.progress?.percent)).toEqual([undefined, undefined, 50, undefined]);
  await expect(activities.track('Fetch', () => Promise.reject(new Error('no route')))).rejects.toThrow('no route');
  expect(seen.at(-1)).toEqual([]);
  unsubscribe();
});
