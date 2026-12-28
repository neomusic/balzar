import { useEffect } from 'react';
import { useApp } from '../context';
import { appMenuModel, type CommandContext } from './appMenu';
import { AppMenu } from './native';

let installed: Promise<AppMenu> | null = null;

/** Lets `usePublishLiveActionContext`'s effect (deep under `RepoProvider`) resync this app-wide singleton. */
export const getAppMenu = (): Promise<AppMenu> | null => installed;

export const useAppMenu = (screenshot: boolean, commands: CommandContext): void => {
  const { api, snapshot } = useApp();

  /** Installed once per page load — `installed` is a module singleton, so React's dev-mode double effect is a no-op the second time. */
  useEffect(() => {
    if (screenshot || installed) return;
    installed = AppMenu.install(appMenuModel(snapshot.os, api.updates !== null), commands, snapshot.os);
  }, [api, commands, screenshot, snapshot.os]);

  useEffect(() => {
    void installed?.then((menu) => menu.syncRecentProjects(snapshot.projects));
  }, [snapshot.projects]);
};
