import { useEffect } from 'react';

const keyOf = (event: KeyboardEvent): string => (event.shiftKey ? `Shift+${event.key}` : event.key);

/** Pane-scoped keys; ignored while typing so Space or arrow keys never leave a text field. */
export const useHotkeys = (bindings: Record<string, (event: KeyboardEvent) => void>, active: boolean): void => {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as Element | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      const handler = (event.metaKey || event.ctrlKey ? bindings[`Mod+${keyOf(event)}`] : undefined) ?? bindings[keyOf(event)];
      if (!handler) return;
      event.preventDefault();
      handler(event);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bindings, active]);
};

export interface PaneHotkey {
  context: string;
  key: string;
  description: string;
}

/** The pane-scoped keys actually wired up (History.tsx, WorkingCopy.tsx, Modal) — kept here so the Keyboard Shortcuts screen can't drift from them. */
export const PANE_HOTKEYS: readonly PaneHotkey[] = [
  { context: 'History', key: '↑ / ↓', description: 'Move the commit selection' },
  { context: 'History', key: 'Shift+↑ / ↓', description: 'Extend the commit selection' },
  { context: 'History', key: 'CmdOrCtrl+A', description: 'Select every loaded commit' },
  { context: 'Working Copy', key: 'Space', description: 'Stage or unstage the selected lines, or the file' },
  { context: 'Working Copy', key: 'Backspace / Delete', description: 'Discard the selected lines, or the file (with confirmation)' },
  { context: 'Working Copy', key: 'Esc', description: 'Clear the selected lines' },
  {
    context: 'Edit History',
    key: 'P / R / E / S / F / D',
    description: 'Keep, change message, edit, squash, squash without message or drop',
  },
  { context: 'Edit History', key: 'Alt+↑ / ↓', description: 'Move the commit' },
  { context: 'Everywhere', key: 'Esc', description: 'Close the open dialog' },
];
