import { expect, test } from 'bun:test';
import { refTree, type RefNode } from '../../../web/ui/repo/refTree';

const outline = (nodes: RefNode<{ name: string }>[]): unknown[] =>
  nodes.map((node) => (node.kind === 'ref' ? node.label : { [node.label]: outline(node.children) }));
const tree = (...names: string[]) => outline(refTree(names.map((name) => ({ name }))));

test('names without a shared folder stay flat', () => {
  expect(tree('main', 'fix/typo', 'develop')).toEqual(['main', 'fix/typo', 'develop']);
});

test('a folder stands where its first member was, and nests', () => {
  expect(tree('feat/a', 'main', 'feat/ui/x', 'feat/ui/y', 'feat/one/z')).toEqual([{ feat: ['a', { ui: ['x', 'y'] }, 'one/z'] }, 'main']);
});

test('a folder that only holds another is merged with it', () => {
  expect(tree('origin/team/a', 'origin/team/b')).toEqual([{ 'origin/team': ['a', 'b'] }]);
});
