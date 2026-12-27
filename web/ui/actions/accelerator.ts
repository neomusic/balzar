const SYMBOLS: Record<string, string> = { CmdOrCtrl: '⌘', Shift: '⇧', Alt: '⌥' };

export const formatAccelerator = (accelerator: string, os: 'windows' | 'macos' | 'linux'): string => {
  const parts = accelerator.split('+').map((part) => (os === 'macos' ? (SYMBOLS[part] ?? part) : part === 'CmdOrCtrl' ? 'Ctrl' : part));
  return os === 'macos' ? parts.join('') : parts.join('+');
};
