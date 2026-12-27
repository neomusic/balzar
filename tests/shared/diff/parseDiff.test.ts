import { describe, expect, test } from 'bun:test';
import { parseDiff } from '../../../web/shared/diff/parseDiff';

describe('parseDiff', () => {
  test('parses a modified file with context, additions and deletions', () => {
    const text = [
      'diff --git a/src/foo.ts b/src/foo.ts',
      'index abc123..def456 100644',
      '--- a/src/foo.ts',
      '+++ b/src/foo.ts',
      '@@ -1,3 +1,4 @@ function foo() {',
      ' line1',
      '-line2',
      '+line2 changed',
      '+line3 new',
      ' line4',
    ].join('\n');

    expect(parseDiff(text)).toMatchObject([
      {
        path: 'src/foo.ts',
        status: 'modified',
        binary: false,
        hunks: [
          {
            header: 'function foo() {',
            oldStart: 1,
            newStart: 1,
            lines: [
              { type: 'context', oldNo: 1, newNo: 1, text: 'line1' },
              { type: 'del', oldNo: 2, text: 'line2' },
              { type: 'add', newNo: 2, text: 'line2 changed' },
              { type: 'add', newNo: 3, text: 'line3 new' },
              { type: 'context', oldNo: 3, newNo: 4, text: 'line4' },
            ],
          },
        ],
      },
    ]);
  });

  test('marks a new file as added', () => {
    const text = [
      'diff --git a/src/new.ts b/src/new.ts',
      'new file mode 100644',
      'index 0000000..abc123',
      '--- /dev/null',
      '+++ b/src/new.ts',
      '@@ -0,0 +1,2 @@',
      '+hello',
      '+world',
    ].join('\n');

    const files = parseDiff(text);

    expect(files[0]).toMatchObject({ path: 'src/new.ts', status: 'added' });
    expect(files[0].hunks[0]).toMatchObject({
      oldStart: 0,
      newStart: 1,
      lines: [
        { type: 'add', newNo: 1, text: 'hello' },
        { type: 'add', newNo: 2, text: 'world' },
      ],
    });
  });

  test('marks a removed file as deleted', () => {
    const text = [
      'diff --git a/src/old.ts b/src/old.ts',
      'deleted file mode 100644',
      'index abc123..0000000',
      '--- a/src/old.ts',
      '+++ /dev/null',
      '@@ -1,2 +0,0 @@',
      '-bye',
      '-world',
    ].join('\n');

    const files = parseDiff(text);

    expect(files[0]).toMatchObject({ path: 'src/old.ts', status: 'deleted' });
    expect(files[0].hunks[0].lines).toMatchObject([
      { type: 'del', oldNo: 1, text: 'bye' },
      { type: 'del', oldNo: 2, text: 'world' },
    ]);
  });

  test('parses a rename with content changes', () => {
    const text = [
      'diff --git a/src/old.ts b/src/new.ts',
      'similarity index 80%',
      'rename from src/old.ts',
      'rename to src/new.ts',
      'index abc123..def456 100644',
      '--- a/src/old.ts',
      '+++ b/src/new.ts',
      '@@ -1 +1 @@',
      '-old content',
      '+new content',
    ].join('\n');

    const files = parseDiff(text);

    expect(files[0]).toMatchObject({ path: 'src/new.ts', origPath: 'src/old.ts', status: 'renamed' });
    expect(files[0].hunks[0].lines).toMatchObject([
      { type: 'del', oldNo: 1, text: 'old content' },
      { type: 'add', newNo: 1, text: 'new content' },
    ]);
  });

  test('parses a pure rename with no content change', () => {
    const text = ['diff --git a/src/old.ts b/src/new.ts', 'similarity index 100%', 'rename from src/old.ts', 'rename to src/new.ts'].join(
      '\n',
    );

    expect(parseDiff(text)).toMatchObject([{ path: 'src/new.ts', origPath: 'src/old.ts', status: 'renamed', binary: false, hunks: [] }]);
  });

  test('marks binary files and emits no hunks', () => {
    const text = ['diff --git a/img.png b/img.png', 'index abc123..def456 100644', 'Binary files a/img.png and b/img.png differ'].join(
      '\n',
    );

    expect(parseDiff(text)).toMatchObject([{ path: 'img.png', status: 'modified', binary: true, hunks: [] }]);
  });

  test('ignores "no newline at end of file" markers', () => {
    const text = [
      'diff --git a/src/foo.ts b/src/foo.ts',
      'index abc123..def456 100644',
      '--- a/src/foo.ts',
      '+++ b/src/foo.ts',
      '@@ -1 +1 @@',
      '-old',
      '\\ No newline at end of file',
      '+new',
      '\\ No newline at end of file',
    ].join('\n');

    const files = parseDiff(text);

    expect(files[0].hunks[0].lines).toMatchObject([
      { type: 'del', oldNo: 1, text: 'old' },
      { type: 'add', newNo: 1, text: 'new' },
    ]);
  });

  test('parses multiple files from one patch', () => {
    const text = [
      'diff --git a/a.ts b/a.ts',
      'index 111..222 100644',
      '--- a/a.ts',
      '+++ b/a.ts',
      '@@ -1 +1 @@',
      '-a',
      '+A',
      'diff --git a/b.ts b/b.ts',
      'index 333..444 100644',
      '--- a/b.ts',
      '+++ b/b.ts',
      '@@ -1 +1 @@',
      '-b',
      '+B',
    ].join('\n');

    const files = parseDiff(text);

    expect(files.map((f) => f.path)).toMatchObject(['a.ts', 'b.ts']);
    expect(files[0].hunks[0].lines[1]).toEqual({ type: 'add', newNo: 1, text: 'A' });
    expect(files[1].hunks[0].lines[1]).toEqual({ type: 'add', newNo: 1, text: 'B' });
  });
});
