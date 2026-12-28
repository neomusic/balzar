import type { PredefinedMenuItemOptions } from '@tauri-apps/api/menu';
import type { BalzarApi } from '../../shared/api';
import type { Project } from '../../shared/model';
import { registry } from './index';
import { EMPTY_REPO_FACTS } from './repo';
import type { Action, RepoFacts, TargetOf } from './types';

export interface CommandContext {
  api: BalzarApi;
  attempt: <T>(action: () => Promise<T>, success?: string) => Promise<T | undefined>;
  openProject: (project: Project) => void;
  goToSettings: () => void;
  goToRepositories: () => void;
  goToShortcuts: () => void;
  togglePalette: () => void;
  checkForUpdates: () => void;
}

export type AppMenuEntry =
  /** `id` from the `repo` registry; the target is always `{ kind: 'repo' }`. */
  | { kind: 'action'; id: string }
  | { kind: 'command'; id: string; label: string; accelerator?: string; run: (ctx: CommandContext) => void | Promise<void> }
  | { kind: 'predefined'; item: PredefinedMenuItemOptions['item']; text?: string }
  | { kind: 'separator' }
  | { kind: 'submenu'; label: string; entries: AppMenuEntry[] }
  | { kind: 'dynamic'; id: 'recent-projects' };

const CHECK_FOR_UPDATES: AppMenuEntry = {
  kind: 'command',
  id: 'app.checkForUpdates',
  label: 'Check for Updates…',
  run: (ctx) => ctx.checkForUpdates(),
};

/** The window menu bar, as data. The command palette lists the same entries. */
export const appMenuModel = (os: 'windows' | 'macos' | 'linux', canUpdate = false): AppMenuEntry[] => [
  ...(os === 'macos'
    ? [
        {
          kind: 'submenu' as const,
          label: 'Balzar',
          entries: [
            { kind: 'predefined' as const, item: { About: null } },
            ...(canUpdate ? [CHECK_FOR_UPDATES] : []),
            { kind: 'separator' as const },
            {
              kind: 'command' as const,
              id: 'app.settings',
              label: 'Settings…',
              accelerator: 'CmdOrCtrl+,',
              run: (ctx: CommandContext) => ctx.goToSettings(),
            },
            { kind: 'separator' as const },
            { kind: 'predefined' as const, item: 'Services' as const },
            { kind: 'separator' as const },
            { kind: 'predefined' as const, item: 'Hide' as const },
            { kind: 'predefined' as const, item: 'HideOthers' as const },
            { kind: 'predefined' as const, item: 'ShowAll' as const },
            { kind: 'separator' as const },
            { kind: 'predefined' as const, item: 'Quit' as const },
          ],
        },
      ]
    : []),
  {
    kind: 'submenu',
    label: 'File',
    entries: [
      {
        kind: 'command',
        id: 'app.newRepo',
        label: 'New Repository…',
        accelerator: 'CmdOrCtrl+Alt+N',
        run: (ctx) => {
          ctx.goToRepositories();
          return ctx.attempt(() => ctx.api.initProject());
        },
      },
      {
        kind: 'command',
        id: 'app.addRepo',
        label: 'Add Existing Repository…',
        accelerator: 'CmdOrCtrl+O',
        run: (ctx) => {
          ctx.goToRepositories();
          return ctx.attempt(() => ctx.api.addProject());
        },
      },
      {
        kind: 'command',
        id: 'app.cloneRepo',
        label: 'Clone Repository…',
        accelerator: 'CmdOrCtrl+Shift+O',
        run: (ctx) => ctx.goToRepositories(),
      },
      { kind: 'dynamic', id: 'recent-projects' },
      { kind: 'separator' },
      { kind: 'action', id: 'repo.close' },
      { kind: 'action', id: 'repo.reveal' },
      ...(os !== 'macos'
        ? [
            { kind: 'separator' as const },
            {
              kind: 'command' as const,
              id: 'app.settings',
              label: 'Settings…',
              accelerator: 'Ctrl+,',
              run: (ctx: CommandContext) => ctx.goToSettings(),
            },
            ...(os === 'windows' ? [{ kind: 'predefined' as const, item: 'Quit' as const, text: 'Exit' }] : []),
          ]
        : []),
    ],
  },
  {
    kind: 'submenu',
    label: 'Edit',
    entries: [
      { kind: 'predefined', item: 'Undo' },
      { kind: 'predefined', item: 'Redo' },
      { kind: 'separator' },
      { kind: 'action', id: 'repo.undo' },
      { kind: 'separator' },
      { kind: 'predefined', item: 'Cut' },
      { kind: 'predefined', item: 'Copy' },
      { kind: 'predefined', item: 'Paste' },
      { kind: 'predefined', item: 'SelectAll' },
    ],
  },
  {
    kind: 'submenu',
    label: 'View',
    entries: [
      { kind: 'action', id: 'repo.viewChanges' },
      { kind: 'action', id: 'repo.viewHistory' },
      { kind: 'action', id: 'repo.viewSettings' },
      { kind: 'separator' },
      { kind: 'action', id: 'repo.refresh' },
      {
        kind: 'command',
        id: 'app.palette',
        label: 'Command Palette…',
        accelerator: 'CmdOrCtrl+P',
        run: (ctx) => ctx.togglePalette(),
      },
      { kind: 'separator' },
      {
        kind: 'command',
        id: 'app.shortcuts.view',
        label: 'Keyboard Shortcuts',
        accelerator: 'CmdOrCtrl+/',
        run: (ctx) => ctx.goToShortcuts(),
      },
      { kind: 'separator' },
      { kind: 'predefined', item: 'Fullscreen' },
    ],
  },
  {
    kind: 'submenu',
    label: 'Repository',
    entries: [
      { kind: 'action', id: 'repo.fetch' },
      { kind: 'action', id: 'repo.pull' },
      { kind: 'action', id: 'repo.push' },
      { kind: 'action', id: 'repo.branch.push' },
      { kind: 'action', id: 'repo.updateSubmodules' },
      { kind: 'action', id: 'repo.pullLfs' },
      { kind: 'separator' },
      { kind: 'action', id: 'repo.stash' },
      { kind: 'action', id: 'repo.savePatch' },
      { kind: 'action', id: 'repo.applyPatch' },
      { kind: 'action', id: 'repo.viewReflog' },
      { kind: 'separator' },
      { kind: 'action', id: 'repo.viewRequests' },
      { kind: 'action', id: 'repo.openWeb' },
    ],
  },
  {
    kind: 'submenu',
    label: 'Branch',
    entries: [
      { kind: 'action', id: 'repo.checkout' },
      { kind: 'action', id: 'repo.createBranch' },
      { kind: 'action', id: 'repo.branch.rename' },
      { kind: 'action', id: 'repo.branch.upstream' },
      { kind: 'action', id: 'repo.branch.worktree' },
      { kind: 'separator' },
      { kind: 'action', id: 'repo.merge' },
      { kind: 'action', id: 'repo.rebase' },
      { kind: 'action', id: 'repo.reset' },
      { kind: 'separator' },
      { kind: 'action', id: 'repo.compare' },
      { kind: 'action', id: 'repo.branch.createRequest' },
    ],
  },
  {
    kind: 'submenu',
    label: 'Commit',
    entries: [
      { kind: 'action', id: 'repo.stageAll' },
      { kind: 'action', id: 'repo.unstageAll' },
      { kind: 'action', id: 'repo.discardAll' },
      { kind: 'separator' },
      { kind: 'action', id: 'repo.commit.checkout' },
      { kind: 'action', id: 'repo.commit.cherryPick' },
      { kind: 'action', id: 'repo.commit.revert' },
      { kind: 'action', id: 'repo.commit.reset' },
    ],
  },
  {
    kind: 'submenu',
    label: 'Window',
    entries: [
      { kind: 'predefined', item: 'Minimize' },
      { kind: 'predefined', item: 'Maximize' },
      ...(os === 'macos' ? [{ kind: 'predefined' as const, item: 'BringAllToFront' as const }] : []),
    ],
  },
  {
    kind: 'submenu',
    label: 'Help',
    entries: [
      { kind: 'command', id: 'app.shortcuts.help', label: 'Keyboard Shortcuts', run: (ctx) => ctx.goToShortcuts() },
      ...(canUpdate && os !== 'macos' ? [CHECK_FOR_UPDATES] : []),
    ],
  },
];

export const REPO_TARGET: TargetOf<'repo'> = { kind: 'repo' };
export const repoActionsById = new Map(registry.repo.map((action) => [action.id, action]));

export const labelOf = (action: Action<'repo'>, facts: RepoFacts): string => {
  const text = action.label(REPO_TARGET, facts);
  return action.opensDialog ? `${text}…` : text;
};

export interface MenuHotkey {
  context: string;
  key: string;
  description: string;
}

/** Every accelerator in the menu bar, read back from the same model and registry that build it. */
export const menuHotkeys = (os: 'windows' | 'macos' | 'linux'): MenuHotkey[] => {
  const out: MenuHotkey[] = [];
  const walk = (entries: AppMenuEntry[], context: string) => {
    for (const entry of entries) {
      if (entry.kind === 'submenu') walk(entry.entries, entry.label);
      else if (entry.kind === 'action') {
        const action = repoActionsById.get(entry.id);
        if (action?.accelerator) out.push({ context, key: action.accelerator, description: labelOf(action, EMPTY_REPO_FACTS) });
      } else if (entry.kind === 'command' && entry.accelerator) {
        out.push({ context, key: entry.accelerator, description: entry.label });
      }
    }
  };
  walk(appMenuModel(os), '');
  return out;
};
