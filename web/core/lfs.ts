import type { LfsState } from '../shared/model';
import { git, gitRaw, type GitContext } from './git';

/** Whether tracked files go through Git LFS here, and whether this computer can handle them. */
export const readLfsState = async (ctx: GitContext): Promise<LfsState> => {
  const attributes = await gitRaw(ctx, ['grep', '--quiet', '--fixed-strings', '-e', 'filter=lfs', '--', ':(glob)**/.gitattributes']);
  if (attributes.code !== 0) return 'unused';
  const [command, filter] = await Promise.all([
    gitRaw(ctx, ['lfs', 'version']),
    git(ctx, ['config', '--get', 'filter.lfs.clean'], { allowFailure: true }),
  ]);
  if (command.code !== 0) return 'missing';
  // Without the filters, Git would commit large files as they are.
  return filter ? 'ready' : 'not-set-up';
};
