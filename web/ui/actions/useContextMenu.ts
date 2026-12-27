import { useCallback, useMemo } from 'react';
import type { MouseEvent as ReactMouseEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useApp } from '../context';
import { useRepo } from '../repo/RepoProvider';
import { buildMenu } from './build';
import { registry } from './index';
import { showContextMenu } from './native';
import type { Action, ActionContext, Target, TargetOf } from './types';

export const useActionContext = (): ActionContext | null => {
  const { api, snapshot, notify } = useApp();
  const repo = useRepo();
  return useMemo(() => {
    if (!repo.overview) return null;
    return {
      api,
      repo,
      notify,
      settings: snapshot.settings,
      facts: {
        project: repo.project,
        overview: repo.overview,
        currentBranch: repo.overview.status.detached ? null : repo.overview.status.branch,
        operation: repo.overview.operation,
        conflict: repo.conflict,
        dirty: repo.overview.status.changes.length > 0,
        accounts: snapshot.accounts,
        selection: repo.selectedCommits,
        os: snapshot.os,
      },
    };
  }, [api, notify, repo, snapshot]);
};

const centerOf = (element: HTMLElement): { x: number; y: number } => {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + 12, y: rect.top + rect.height / 2 };
};

export const useContextMenu = () => {
  const ctx = useActionContext();

  return useCallback(
    <K extends Target['kind']>(target: TargetOf<K>) =>
      (event: ReactMouseEvent | ReactKeyboardEvent) => {
        if ('key' in event && event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
        event.preventDefault();
        event.stopPropagation();
        if (!ctx) return;
        const actions = registry[target.kind] as unknown as readonly Action<K>[] | undefined;
        if (!actions) return;
        const spec = buildMenu(actions, target, ctx);
        const at = 'clientX' in event ? undefined : centerOf(event.currentTarget as HTMLElement);
        void showContextMenu(spec, at);
      },
    [ctx],
  );
};
