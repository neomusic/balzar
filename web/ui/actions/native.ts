import { LogicalPosition } from '@tauri-apps/api/dpi';
import {
  CheckMenuItem,
  Menu,
  MenuItem,
  Submenu,
  type MenuItemOptions,
  type PredefinedMenuItemOptions,
  type SubmenuOptions,
} from '@tauri-apps/api/menu';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { Project } from '../../shared/model';
import { labelOf, REPO_TARGET, repoActionsById, type AppMenuEntry, type CommandContext } from './appMenu';
import { availabilityOf } from './build';
import { getLiveActionContext } from './liveContext';
import { EMPTY_REPO_FACTS } from './repo';
import type { MenuSpec } from './types';

type NativeItem = MenuItemOptions | SubmenuOptions | PredefinedMenuItemOptions;

const toNative = (spec: MenuSpec): NativeItem => {
  switch (spec.kind) {
    case 'separator':
      return { item: 'Separator' };
    case 'submenu':
      return { text: spec.label, items: spec.items.map(toNative) };
    case 'item':
      return { id: spec.id, text: spec.label, enabled: spec.enabled, accelerator: spec.accelerator, action: spec.run };
  }
};

let open: Menu | null = null;

/** One IPC round-trip to build, one to show. The previous menu is released here, not on close, so its handlers stay alive until chosen. */
export const showContextMenu = async (spec: MenuSpec[], at?: { x: number; y: number }): Promise<void> => {
  if (spec.length === 0) return;
  const menu = await Menu.new({ items: spec.map(toNative) });
  await open?.close();
  open = menu;
  await menu.popup(at ? new LogicalPosition(at.x, at.y) : undefined);
};

const toAppMenuItem = (entry: AppMenuEntry, commandCtx: CommandContext): NativeItem => {
  switch (entry.kind) {
    case 'separator':
      return { item: 'Separator' };
    case 'predefined':
      return entry.text ? { item: entry.item, text: entry.text } : { item: entry.item };
    case 'submenu':
      return { text: entry.label, items: entry.entries.map((e) => toAppMenuItem(e, commandCtx)) };
    case 'dynamic':
      return { id: entry.id, text: 'Open Recent', items: [] };
    case 'command':
      return { id: entry.id, text: entry.label, accelerator: entry.accelerator, action: () => void entry.run(commandCtx) };
    case 'action': {
      const action = repoActionsById.get(entry.id);
      return {
        id: entry.id,
        text: action ? labelOf(action, EMPTY_REPO_FACTS) : entry.id,
        accelerator: action?.accelerator,
        enabled: false,
        action: () => {
          const ctx = getLiveActionContext();
          const found = repoActionsById.get(entry.id);
          if (ctx && found) void found.run?.(REPO_TARGET, ctx);
        },
      };
    }
  }
};

const recentProjects = (projects: readonly Project[]): Project[] =>
  [...projects].sort((a, b) => (b.lastOpenedAt ?? b.addedAt).localeCompare(a.lastOpenedAt ?? a.addedAt)).slice(0, 10);

type Enableable = MenuItem | CheckMenuItem;

interface CollectedItems {
  actionItems: Map<string, Enableable>;
  recentSubmenu: Submenu | null;
}

/** `Menu`/`Submenu.get` only search their own direct children, never nested ones, so both are found here by walking every level with `items()` instead. */
const collectMenuItems = async (container: Menu | Submenu, actionIds: ReadonlySet<string>, out: CollectedItems): Promise<void> => {
  for (const item of await container.items()) {
    if ((item instanceof MenuItem || item instanceof CheckMenuItem) && actionIds.has(item.id)) out.actionItems.set(item.id, item);
    if (item instanceof Submenu) {
      if (item.id === 'recent-projects') out.recentSubmenu = item;
      await collectMenuItems(item, actionIds, out);
    }
  }
};

/** Built once at startup; afterwards only `enabled`/`text` change, so syncing costs one IPC call per changed item. */
export class AppMenu {
  private readonly actionItems: ReadonlyMap<string, Enableable>;
  private readonly commandCtx: CommandContext;
  private readonly recentSubmenu: Submenu | null;
  private lastRecentKey = '';
  private last = new Map<string, { enabled: boolean; text: string }>();

  private constructor(actionItems: ReadonlyMap<string, Enableable>, recentSubmenu: Submenu | null, commandCtx: CommandContext) {
    this.actionItems = actionItems;
    this.recentSubmenu = recentSubmenu;
    this.commandCtx = commandCtx;
  }

  static async install(model: AppMenuEntry[], commandCtx: CommandContext, os: 'windows' | 'macos' | 'linux'): Promise<AppMenu> {
    const actionIds = new Set<string>();
    const collectIds = (entries: AppMenuEntry[]) => {
      for (const entry of entries) {
        if (entry.kind === 'action') actionIds.add(entry.id);
        if (entry.kind === 'submenu') collectIds(entry.entries);
      }
    };
    collectIds(model);

    const menu = await Menu.new({ items: model.map((entry) => toAppMenuItem(entry, commandCtx)) });
    const previous = os === 'macos' ? await menu.setAsAppMenu() : await menu.setAsWindowMenu(getCurrentWindow());
    await previous?.close();

    const collected: CollectedItems = { actionItems: new Map(), recentSubmenu: null };
    await collectMenuItems(menu, actionIds, collected);
    return new AppMenu(collected.actionItems, collected.recentSubmenu, commandCtx);
  }

  async syncActions(): Promise<void> {
    const ctx = getLiveActionContext();
    const updates: Promise<void>[] = [];
    for (const [id, item] of this.actionItems) {
      const action = repoActionsById.get(id);
      if (!action) continue;
      const enabled = ctx ? availabilityOf(action, REPO_TARGET, ctx.facts) === true : false;
      const text = ctx ? labelOf(action, ctx.facts) : (this.last.get(id)?.text ?? labelOf(action, EMPTY_REPO_FACTS));
      const previous = this.last.get(id);
      if (previous?.enabled !== enabled) updates.push(item.setEnabled(enabled));
      if (previous?.text !== text) updates.push(item.setText(text));
      this.last.set(id, { enabled, text });
    }
    await Promise.all(updates);
  }

  async syncRecentProjects(projects: readonly Project[]): Promise<void> {
    const recent = recentProjects(projects);
    const key = recent.map((p) => p.id).join(',');
    if (key === this.lastRecentKey || !this.recentSubmenu) return;
    this.lastRecentKey = key;
    for (const item of await this.recentSubmenu.items()) await this.recentSubmenu.remove(item);
    if (recent.length) {
      await this.recentSubmenu.append(recent.map((p) => ({ text: p.name, action: () => this.commandCtx.openProject(p) })));
    }
  }
}
