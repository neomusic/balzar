import { afterEach } from 'bun:test';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GitContext } from '../../web/core/git';
import { native } from '../../web/core/native';
import { setRunner, type Runner } from '../../web/core/process';

const FIXED_ENV = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Ada Lovelace',
  GIT_AUTHOR_EMAIL: 'ada@example.com',
  GIT_AUTHOR_DATE: '2026-01-01T10:00:00',
  GIT_COMMITTER_NAME: 'Ada Lovelace',
  GIT_COMMITTER_EMAIL: 'ada@example.com',
  GIT_COMMITTER_DATE: '2026-01-01T10:00:00',
};

setRunner(((command, args, options) => {
  const proc = Bun.spawn([command, ...args], {
    cwd: options.cwd,
    env: { ...process.env, ...FIXED_ENV, ...options.env },
    stdin: options.input !== undefined ? 'pipe' : 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (options.input !== undefined) {
    proc.stdin.write(options.input);
    proc.stdin.end();
  }
  return Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]).then(([stdout, stderr, code]) => ({
    code,
    stdout,
    stderr,
  }));
}) satisfies Runner);

// Mirrors GIT_STATE_FILES in src/lib.rs — keep the two lists in sync.
const GIT_STATE_FILES = [
  'MERGE_HEAD',
  'MERGE_MSG',
  'MERGE_MODE',
  'SQUASH_MSG',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
  'REBASE_HEAD',
  'BISECT_LOG',
  'ORIG_HEAD',
  'rebase-merge/head-name',
  'rebase-merge/onto',
  'rebase-merge/msgnum',
  'rebase-merge/end',
  'rebase-merge/stopped-sha',
  'rebase-merge/amend',
  'rebase-merge/interactive',
  'rebase-apply/head-name',
  'rebase-apply/onto',
  'rebase-apply/next',
  'rebase-apply/last',
  'rebase-apply/applying',
  'rebase-apply/rebasing',
  'sequencer/todo',
];

native.readGitState = async (gitDir: string) => {
  const found: Record<string, string> = {};
  for (const name of GIT_STATE_FILES) {
    try {
      found[name] = await readFile(join(gitDir, name), 'utf8');
    } catch {
      // not in this state
    }
  }
  return found;
};

native.pathExists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

const createdDirs: string[] = [];

/** A real repository in a temp folder, torn down automatically after each test. */
export const makeRepo = async (): Promise<GitContext> => {
  const dir = await mkdtemp(join(tmpdir(), 'balzar-it-'));
  createdDirs.push(dir);
  return { gitPath: 'git', cwd: dir };
};

afterEach(async () => {
  await Promise.all(createdDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
