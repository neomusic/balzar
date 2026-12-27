import { beforeEach, expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { discardChanges } from '../../web/core/discard';
import { absoluteGitDir, git, parseStatus, type GitContext } from '../../web/core/git';
import { parseGitmodules, readSubmodules, updateSubmodulesArgs } from '../../web/core/submodules';
import { makeRepo } from './harness';

const PATH = 'third party/lib.è';
let app: GitContext;
let sub: GitContext;
const out = async (ctx: GitContext, ...args: string[]) => (await git(ctx, args)).trim();
const changes = async () => parseStatus(await git(app, ['status', '--porcelain=v2', '-z'])).changes;
const read = async () => readSubmodules(app, await changes());
const state = async () => (await read())[0]!.state;
const update = async () => git(app, await updateSubmodulesArgs(app, await read()));

beforeEach(async () => {
  const root = await makeRepo();
  // Git no longer clones submodules from local paths unless told to.
  const at = (name: string): GitContext => ({ ...root, cwd: join(root.cwd, name), env: { GIT_ALLOW_PROTOCOL: 'file' } });
  const lib = at('lib');
  app = at('app');
  sub = { ...app, cwd: join(app.cwd, PATH) };
  for (const ctx of [lib, app]) {
    await mkdir(ctx.cwd);
    await git(ctx, ['init', '-q', '-b', 'main']);
    await git(ctx, ['commit', '-q', '--allow-empty', '-m', 'one']);
  }
  await git(app, ['submodule', '--quiet', 'add', '--', lib.cwd, PATH]);
  await git(app, ['commit', '-q', '-m', 'add']);
});

test('follows a submodule through its states', async () => {
  expect(await read()).toEqual([{ path: PATH, url: join(app.cwd, '../lib'), state: 'current', dirty: false }]);
  await writeFile(join(sub.cwd, 'new'), 'x');
  expect(await read()).toMatchObject([{ state: 'current', dirty: true }]);
  await git(sub, ['add', '.']);
  await git(sub, ['commit', '-q', '-m', 'two']);
  expect(await changes()).toMatchObject([{ path: PATH, submodule: { moved: true, dirty: false } }]);
  expect(await state()).toBe('moved');
  await git(app, ['submodule', '--quiet', 'deinit', '--force', '--', PATH]);
  expect(await state()).toBe('missing');
});

test('downloads a missing one, and brings back one that moved', async () => {
  const recorded = await out(app, 'rev-parse', `HEAD:${PATH}`);
  await git(app, ['submodule', '--quiet', 'deinit', '--force', '--', PATH]);
  await update();
  expect(await state()).toBe('current');
  await git(sub, ['checkout', '-q', 'main']);
  await git(sub, ['commit', '-q', '--allow-empty', '-m', 'on a branch']);
  await update();
  expect(await out(sub, 'rev-parse', 'HEAD')).toBe(recorded);
});

test('refuses to leave commits behind that are on no branch', async () => {
  await git(sub, ['checkout', '-q', '--detach']);
  await git(sub, ['commit', '-q', '--allow-empty', '-m', 'detached']);
  await expect(update()).rejects.toThrow('on no branch');
});

test('looks for such commits in nested submodules too', async () => {
  const lib = { ...app, cwd: join(app.cwd, '../lib') };
  const deep = { ...app, cwd: join(app.cwd, '../deep') };
  await mkdir(deep.cwd);
  await git(deep, ['init', '-q', '-b', 'main']);
  await git(deep, ['commit', '-q', '--allow-empty', '-m', 'deep']);
  await git(lib, ['submodule', '--quiet', 'add', '--', deep.cwd, 'deep']);
  await git(lib, ['commit', '-q', '-m', 'nested']);
  await git(sub, ['pull', '-q', 'origin', 'main']);
  await git(sub, ['submodule', '--quiet', 'update', '--init']);
  await git({ ...app, cwd: join(sub.cwd, 'deep') }, ['commit', '-q', '--allow-empty', '-m', 'lost']);
  await expect(update()).rejects.toThrow(`${PATH}/deep has commits`);
});

test('discarding everything else leaves submodules alone', async () => {
  await git(sub, ['commit', '-q', '--allow-empty', '-m', 'two']);
  await writeFile(join(app.cwd, 'file'), 'x');
  await discardChanges(app, await absoluteGitDir(app), ['file', PATH]);
  expect((await changes()).map((c) => c.path)).toEqual([PATH]);
});

test('a repository without submodules has none', async () => {
  expect(await readSubmodules({ ...app, cwd: join(app.cwd, '../lib') }, [])).toEqual([]);
});

test('reads names with dots, and skips one that has no path', () => {
  const raw = 'submodule.a.b.path\nlibs/a\0submodule.a.b.url\n../a.git\0submodule.broken.url\nx\0';
  expect([...parseGitmodules(raw)]).toEqual([['libs/a', '../a.git']]);
});
