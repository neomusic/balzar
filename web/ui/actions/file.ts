import { copyText } from '../components';
import { confirmAction } from '../confirm';
import { conflictActions } from './conflict';
import { savePatch } from './patch';
import type { Action, ActionContext, TargetOf } from './types';

const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

const extensionOf = (path: string): string | null => {
  const base = basename(path);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1) : null;
};

const folderOf = (path: string): string | null => {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? null : path.slice(0, slash + 1);
};

const revealLabel = (os: 'windows' | 'macos' | 'linux'): string =>
  os === 'macos' ? 'Finder' : os === 'windows' ? 'Explorer' : 'file manager';

const isCommitted = ({ change }: TargetOf<'wc-file'>): boolean => change.worktree !== 'untracked' && change.index !== 'added';

const ignore = (ctx: ActionContext, rule: string, localOnly: boolean) =>
  ctx.repo.act(
    () => ctx.api.addIgnoreRule(ctx.facts.project.id, rule, localOnly),
    `Added to ${localOnly ? 'local excludes' : '.gitignore'}`,
  );

export const fileActions: readonly Action<'wc-file'>[] = [
  ...conflictActions,
  {
    id: 'file.stage',
    target: 'wc-file',
    group: 'stage',
    label: () => 'Stage',
    visible: (target) => !target.staged && !target.change.conflict,
    run: (target, ctx) => ctx.repo.act(() => ctx.api.stage(ctx.facts.project.id, [target.change.path])),
  },
  {
    id: 'file.unstage',
    target: 'wc-file',
    group: 'stage',
    label: () => 'Unstage',
    visible: (target) => target.staged,
    run: (target, ctx) => ctx.repo.act(() => ctx.api.unstage(ctx.facts.project.id, [target.change.path])),
  },
  {
    id: 'file.discard',
    target: 'wc-file',
    group: 'stage',
    opensDialog: true,
    label: () => 'Discard changes',
    visible: (target) => !target.staged && !target.change.conflict && !target.change.submodule,
    run: async (target, ctx) => {
      if (
        !ctx.settings.git.discardWithoutAsking &&
        !(await confirmAction(
          `Discard all local changes to ${target.change.path}? Undo brings them back only until you close Balzar.`,
          'Discard changes',
          'Discard',
        ))
      ) {
        return;
      }
      await ctx.repo.act(() => ctx.api.discard(ctx.facts.project.id, [target.change.path]), 'Changes discarded');
    },
  },
  {
    id: 'file.openSubmodule',
    target: 'wc-file',
    group: 'stage',
    label: () => 'Open submodule',
    visible: ({ change }) => change.submodule !== undefined && change.worktree !== 'deleted',
    run: ({ change }, ctx) => ctx.repo.openFolder(`${ctx.facts.project.path}/${change.path}`),
  },
  {
    id: 'file.stash',
    target: 'wc-file',
    group: 'stage',
    startsOperation: true,
    opensDialog: true,
    label: () => 'Stash this file',
    visible: (target) => !target.change.conflict && !target.change.submodule,
    run: (target, ctx) => ctx.repo.setDialog({ kind: 'stash', paths: [target.change.path] }),
  },
  {
    id: 'file.history',
    target: 'wc-file',
    group: 'compare',
    label: () => 'File history',
    visible: isCommitted,
    // A rename not committed yet is unknown to the log.
    run: ({ change }, ctx) => ctx.repo.setView({ kind: 'file-history', path: change.origPath ?? change.path }),
  },
  {
    id: 'file.blame',
    target: 'wc-file',
    group: 'compare',
    label: () => 'Blame',
    visible: (target) => isCommitted(target) && !target.change.conflict && !target.change.submodule,
    run: ({ change }, ctx) => {
      const gone = change.worktree === 'deleted' || change.index === 'deleted';
      ctx.repo.setView({ kind: 'blame', path: change.path, rev: gone ? 'HEAD' : undefined });
    },
  },
  {
    id: 'file.compare',
    target: 'wc-file',
    group: 'compare',
    opensDialog: true,
    label: () => 'Compare with branch',
    visible: (target) => target.change.worktree !== 'untracked' && !target.change.conflict,
    run: (target, ctx) => ctx.repo.setView({ kind: 'compare', from: '', to: null, path: target.change.path }),
  },
  {
    id: 'file.savePatch',
    target: 'wc-file',
    group: 'patch',
    opensDialog: true,
    label: () => 'Save as patch',
    visible: (target) => !target.change.conflict,
    run: ({ change, staged }, ctx) => savePatch(ctx, () => ctx.api.saveChangesPatch(ctx.facts.project.id, { path: change.path, staged })),
  },
  {
    id: 'file.copyPatch',
    target: 'wc-file',
    group: 'patch',
    label: () => 'Copy as patch',
    visible: (target) => !target.change.conflict,
    run: async ({ change, staged }, ctx) => {
      const copied = await ctx.repo.act(async () => {
        await copyText(await ctx.api.changesPatch(ctx.facts.project.id, change.path, staged));
        return true;
      });
      if (copied) ctx.notify('success', 'Copied patch');
    },
  },
  {
    id: 'file.ignore',
    target: 'wc-file',
    group: 'ignore',
    label: () => 'Ignore',
    visible: (target) => target.change.worktree === 'untracked',
    children: [
      {
        id: 'file.ignore.file',
        target: 'wc-file',
        group: 'ignore',
        label: () => 'This file',
        run: (target, ctx) => ignore(ctx, target.change.path, false),
      },
      {
        id: 'file.ignore.extension',
        target: 'wc-file',
        group: 'ignore',
        label: (target) => `All *.${extensionOf(target.change.path)}`,
        visible: (target) => extensionOf(target.change.path) !== null,
        run: (target, ctx) => ignore(ctx, `*.${extensionOf(target.change.path)}`, false),
      },
      {
        id: 'file.ignore.folder',
        target: 'wc-file',
        group: 'ignore',
        label: (target) => `Folder ${folderOf(target.change.path)}`,
        visible: (target) => folderOf(target.change.path) !== null,
        run: (target, ctx) => ignore(ctx, folderOf(target.change.path)!, false),
      },
      {
        id: 'file.ignore.local',
        target: 'wc-file',
        group: 'ignore',
        label: () => 'Exclude locally only',
        run: (target, ctx) => ignore(ctx, target.change.path, true),
      },
    ],
  },
  {
    id: 'file.open',
    target: 'wc-file',
    group: 'open',
    label: () => 'Open',
    visible: (target) => target.change.worktree !== 'deleted' && !target.change.submodule,
    run: (target, ctx) => ctx.repo.act(() => ctx.api.openFile(ctx.facts.project.id, target.change.path)),
  },
  {
    id: 'file.reveal',
    target: 'wc-file',
    group: 'open',
    label: (_target, facts) => `Reveal in ${revealLabel(facts.os)}`,
    visible: (target) => target.change.worktree !== 'deleted',
    run: (target, ctx) => ctx.repo.act(() => ctx.api.revealInFolder(`${ctx.facts.project.path}/${target.change.path}`)),
  },
  {
    id: 'file.copyPath',
    target: 'wc-file',
    group: 'copy',
    label: () => 'Copy path',
    run: async (target, ctx) => {
      await copyText(`${ctx.facts.project.path}/${target.change.path}`);
      ctx.notify('success', 'Copied path');
    },
  },
  {
    id: 'file.copyRelativePath',
    target: 'wc-file',
    group: 'copy',
    label: () => 'Copy relative path',
    run: async (target, ctx) => {
      await copyText(target.change.path);
      ctx.notify('success', 'Copied relative path');
    },
  },
];
