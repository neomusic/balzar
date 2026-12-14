import { expect, test } from 'bun:test';
import { parseOperation } from '../../web/core/repoState';

test('reports no operation when the git dir has no state files', () => {
  expect(parseOperation({})).toBeNull();
});

test('reads a merge in progress', () => {
  const operation = parseOperation({
    MERGE_HEAD: '242a60e17cfad61e1832d6183bce4754aea39d74\n',
    MERGE_MSG: "Merge branch 'main' into other\n\n# Conflicts:\n#\tf.txt\n",
  });
  expect(operation).toEqual({
    kind: 'merge',
    incoming: '242a60e17cfad61e1832d6183bce4754aea39d74',
    message: "Merge branch 'main' into other\n\n# Conflicts:\n#\tf.txt",
  });
});

test('reads a single-commit cherry-pick with no sequencer directory', () => {
  const operation = parseOperation({ CHERRY_PICK_HEAD: '242a60e17cfad61e1832d6183bce4754aea39d74\n' });
  expect(operation).toEqual({
    kind: 'cherry-pick',
    incoming: '242a60e17cfad61e1832d6183bce4754aea39d74',
    message: undefined,
    step: undefined,
  });
});

test('reads a multi-commit cherry-pick stopped on the first of several queued picks', () => {
  const operation = parseOperation({
    CHERRY_PICK_HEAD: '74b4f0d221ca745dda19562aebb6e51de8c3cfea',
    MERGE_MSG: 'c1\n\n# Conflicts:\n#\tf.txt',
    'sequencer/todo': 'pick 74b4f0d c1\npick 463663f c2\npick 242a60e c3\n',
  });
  expect(operation).toMatchObject({ kind: 'cherry-pick', step: { current: 1, total: 3 } });
});

test('reads a revert with its queue shrunk after continuing past the first conflict', () => {
  const operation = parseOperation({
    REVERT_HEAD: '463663fddf6612316bb163b8a74024cd37f9d822',
    MERGE_MSG: 'Revert "c2"',
    'sequencer/todo': 'pick 242a60e c3\n',
  });
  expect(operation).toMatchObject({ kind: 'revert', step: { current: 1, total: 1 } });
});

test('reads a rebase stopped on the merge backend', () => {
  const operation = parseOperation({
    'rebase-merge/head-name': 'refs/heads/other\n',
    'rebase-merge/onto': '242a60e17cfad61e1832d6183bce4754aea39d74\n',
    'rebase-merge/msgnum': '1\n',
    'rebase-merge/end': '2\n',
    'rebase-merge/stopped-sha': '77afdbfd078db6da29f970d78cc6d3ed71103005\n',
    REBASE_HEAD: '77afdbfd078db6da29f970d78cc6d3ed71103005\n',
  });
  expect(operation).toEqual({
    kind: 'rebase',
    branch: 'other',
    onto: '242a60e17cfad61e1832d6183bce4754aea39d74',
    incoming: '77afdbfd078db6da29f970d78cc6d3ed71103005',
    step: { current: 1, total: 2 },
  });
});

test('reads a rebase stopped on the apply backend', () => {
  const operation = parseOperation({
    'rebase-apply/rebasing': '',
    'rebase-apply/head-name': 'refs/heads/other\n',
    'rebase-apply/onto': '242a60e17cfad61e1832d6183bce4754aea39d74\n',
    'rebase-apply/next': '2\n',
    'rebase-apply/last': '3\n',
  });
  expect(operation).toMatchObject({ kind: 'rebase', branch: 'other', step: { current: 2, total: 3 } });
});

test('reads am applying a mailbox patch', () => {
  expect(parseOperation({ 'rebase-apply/applying': '' })).toEqual({ kind: 'am' });
});

test('reads a squash in progress', () => {
  const operation = parseOperation({ SQUASH_MSG: 'Squashed commit of the following:\n\ncommit 242a60e\n' });
  expect(operation).toEqual({ kind: 'squash', message: 'Squashed commit of the following:\n\ncommit 242a60e' });
});
