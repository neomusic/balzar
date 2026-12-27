import type { FileChange, Submodule } from '../shared/model';
import { git, type GitContext } from './git';
import { native } from './native';

/** Path to URL, from the output of `git config -z --get-regexp`. */
export const parseGitmodules = (raw: string): Map<string, string> => {
  const settings = new Map<string, { path?: string; url?: string }>();
  for (const record of raw.split('\0')) {
    // A submodule's name can hold anything, dots included.
    const [, name, key, value = ''] = /^submodule\.(.*)\.(path|url)\n([\s\S]*)$/.exec(record) ?? [];
    if (name !== undefined && key) settings.set(name, { ...settings.get(name), [key]: value });
  }
  return new Map([...settings.values()].flatMap(({ path, url }) => (path ? [[path, url ?? ''] as const] : [])));
};

/** Reads `changes` rather than run `git submodule status`, which starts several processes for each submodule. */
export const readSubmodules = async (ctx: GitContext, changes: readonly FileChange[]): Promise<Submodule[]> => {
  if (!(await native.pathExists(`${ctx.cwd}/.gitmodules`))) return [];
  const raw = await git(ctx, ['config', '--file', '.gitmodules', '-z', '--get-regexp', '^submodule\\..*\\.(path|url)$'], {
    allowFailure: true,
  });
  return Promise.all(
    [...parseGitmodules(raw)].map(async ([path, url]) => {
      const change = changes.find((c) => c.path === path);
      const downloaded = await native.pathExists(`${ctx.cwd}/${path}/.git`);
      const state = change?.conflict ? 'conflict' : !downloaded ? 'missing' : change?.submodule?.moved ? 'moved' : 'current';
      return { path, url, state, dirty: change?.submodule?.dirty ?? false };
    }),
  );
};

/** Prints the submodules, nested ones too, that are at a commit nobody recorded and no branch holds. */
const FIND_UNREACHABLE = [
  'test "$(git rev-parse HEAD)" = "$sha1"',
  'test -z "$(git rev-list -n1 HEAD --not --branches --tags --remotes)"',
  'printf "%s\\n" "$displaypath"',
].join(' || ');

/** Checks out what the repository records for them, downloading them first if need be. */
export const updateSubmodulesArgs = async (ctx: GitContext, submodules: readonly Submodule[]): Promise<string[]> => {
  const unreachable = (await git(ctx, ['submodule', '--quiet', 'foreach', '--recursive', FIND_UNREACHABLE])).split('\n');
  const atRisk = unreachable.find((path) => submodules.some((s) => path === s.path || path.startsWith(`${s.path}/`)));
  if (atRisk) throw new Error(`${atRisk} has commits that are on no branch. Open it and create a branch for them first.`);
  return ['submodule', 'update', '--init', '--recursive', '--progress', '--', ...submodules.map((s) => s.path)];
};
