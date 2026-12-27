import { expect, test } from 'bun:test';
import { lfsChange } from '../../web/shared/diff/lfsPointer';
import { parseDiff } from '../../web/shared/diff/parseDiff';

const read = (...lines: string[]) =>
  lfsChange(parseDiff(['diff --git a/a.png b/a.png', '--- a/a.png', '+++ b/a.png', '@@ -1,3 +1,3 @@', ...lines, ''].join('\n'))[0]!);
const VERSION = 'version https://git-lfs.github.com/spec/v1';

test('reads the sizes from a changed, a new and a deleted file', () => {
  expect(read(` ${VERSION}`, '-oid sha256:aa', '-size 12', '+oid sha256:bb', '+size 3400')).toEqual({ before: 12, after: 3400 });
  expect(read(`+${VERSION}`, '+oid sha256:bb', '+size 0')).toEqual({ before: null, after: 0 });
  expect(read(`-${VERSION}`, '-oid sha256:bb', '-size 7')).toEqual({ before: 7, after: null });
  expect(read(` ${VERSION}`, '-oid sha256:aa', '+oid sha256:bb', ' size 5')).toEqual({ before: 5, after: 5 });
});

test('a file that moves into Git LFS, or only quotes a pointer, keeps its own diff', () => {
  expect(read('-hello', `+${VERSION}`, '+oid sha256:bb', '+size 5')).toBeNull();
  expect(read(`+Pointers start with ${VERSION}`)).toBeNull();
});
