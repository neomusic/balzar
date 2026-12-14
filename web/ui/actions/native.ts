import { LogicalPosition } from '@tauri-apps/api/dpi';
import { Menu, type MenuItemOptions, type PredefinedMenuItemOptions, type SubmenuOptions } from '@tauri-apps/api/menu';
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
