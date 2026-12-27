import { copyText } from '../components';
import { confirmAction } from '../confirm';
import type { Action } from './types';
import { openCommitFile } from './web';

/** A file as a commit left it. */
export const commitFileActions: readonly Action<'commit-file'>[] = [
  {
    id: 'commitFile.history',
    target: 'commit-file',
    group: 'inspect',
    label: () => 'File history',
    run: ({ hash, path }, ctx) => ctx.repo.setView({ kind: 'file-history', path, ref: hash }),
  },
  {
    id: 'commitFile.blame',
    target: 'commit-file',
    group: 'inspect',
    label: () => 'Blame at this commit',
    visible: (target) => !target.deleted,
    run: ({ hash, path }, ctx) => ctx.repo.setView({ kind: 'blame', path, rev: hash }),
  },
  {
    id: 'commitFile.compare',
    target: 'commit-file',
    group: 'inspect',
    label: () => 'Compare with working copy',
    run: ({ hash, path }, ctx) => ctx.repo.setView({ kind: 'compare', from: hash.slice(0, 7), to: null, path }),
  },
  {
    id: 'commitFile.restore',
    target: 'commit-file',
    group: 'restore',
    opensDialog: true,
    label: () => 'Restore this version',
    visible: (target) => !target.deleted,
    run: async ({ hash, path, currentPath = path }, ctx) => {
      const version = `the version of ${hash.slice(0, 7)}`;
      const edited = ctx.facts.overview.status.changes.some((c) => c.path === currentPath);
      const warning = edited ? ' Its uncommitted changes are replaced; Undo brings them back only until you close Balzar.' : '';
      if (!(await confirmAction(`Replace ${currentPath} with ${version}?${warning}`, 'Restore file', 'Restore'))) return;
      const done = await ctx.repo.act(async () => {
        await ctx.api.restoreFile(ctx.facts.project.id, hash, path, currentPath);
        return true;
      }, `Restored ${currentPath}`);
      if (done) ctx.repo.setView({ kind: 'changes' });
    },
  },
  openCommitFile,
  {
    id: 'commitFile.copyPath',
    target: 'commit-file',
    group: 'copy',
    label: () => 'Copy relative path',
    run: async ({ path }, ctx) => {
      await copyText(path);
      ctx.notify('success', 'Copied relative path');
    },
  },
];
