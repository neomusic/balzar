import { useEffect } from 'react';
import type { Project } from '../../shared/model';
import { useApp } from '../context';
import { appMenuModel } from './appMenu';
import { AppMenu } from './native';

let installed: Promise<AppMenu> | null = null;

/** Lets `usePublishLiveActionContext`'s effect (deep under `RepoProvider`) resync this app-wide singleton. */
export const getAppMenu = (): Promise<AppMenu> | null => installed;

export const useAppMenu = (options: {
  screenshot: boolean;
  openProject: (project: Project) => void;
  goToSettings: () => void;
  goToRepositories: () => void;
  goToShortcuts: () => void;
}): void => {
  const { api, snapshot, attempt } = useApp();
  const { screenshot, openProject, goToSettings, goToRepositories, goToShortcuts } = options;

  /** Installed once per page load — `installed` is a module singleton, so React's dev-mode double effect is a no-op the second time. */
  useEffect(() => {
    if (screenshot || installed) return;
    installed = AppMenu.install(
      appMenuModel(snapshot.os),
      { api, attempt, openProject, goToSettings, goToRepositories, goToShortcuts },
      snapshot.os,
    );
  }, [api, attempt, screenshot, snapshot.os, openProject, goToSettings, goToRepositories, goToShortcuts]);

  useEffect(() => {
    void installed?.then((menu) => menu.syncRecentProjects(snapshot.projects));
  }, [snapshot.projects]);
};
