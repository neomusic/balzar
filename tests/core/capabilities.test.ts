import { expect, test } from 'bun:test';
import { parseGitVersion } from '../../web/core/capabilities';

test('parses a plain Linux version string', () => {
  expect(parseGitVersion('git version 2.43.0')).toEqual({ major: 2, minor: 43, patch: 0 });
});

test('parses the Apple Git build suffix', () => {
  expect(parseGitVersion('git version 2.39.3 (Apple Git-145)')).toEqual({ major: 2, minor: 39, patch: 3 });
});

test('parses the Git for Windows suffix', () => {
  expect(parseGitVersion('git version 2.45.1.windows.1')).toEqual({ major: 2, minor: 45, patch: 1 });
});

test('defaults the patch to 0 when the string has only major.minor', () => {
  expect(parseGitVersion('git version 2.30')).toEqual({ major: 2, minor: 30, patch: 0 });
});

test('returns null for anything that is not a version string', () => {
  expect(parseGitVersion('')).toBeNull();
  expect(parseGitVersion('zsh: command not found: got')).toBeNull();
});
