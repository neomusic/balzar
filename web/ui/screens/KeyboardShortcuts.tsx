import { menuHotkeys } from '../actions/appMenu';
import { PANE_HOTKEYS } from '../actions/hotkeys';
import { Card, Page, PageHeader, SectionTitle } from '../components';

const SYMBOLS: Record<string, string> = { CmdOrCtrl: '⌘', Shift: '⇧', Alt: '⌥' };

const formatAccelerator = (accelerator: string, os: 'windows' | 'macos' | 'linux'): string => {
  const parts = accelerator.split('+').map((part) => (os === 'macos' ? (SYMBOLS[part] ?? part) : part === 'CmdOrCtrl' ? 'Ctrl' : part));
  return os === 'macos' ? parts.join('') : parts.join('+');
};

const Row = ({ context, keyLabel, description }: { context: string; keyLabel: string; description: string }) => (
  <div className="flex items-center gap-3 border-b border-line/60 py-2 last:border-0">
    <span className="w-28 shrink-0 text-faint">{context}</span>
    <span className="flex-1">{description}</span>
    <kbd className="rounded-md border border-line-strong bg-panel px-2 py-0.5 font-mono text-[11.5px]">{keyLabel}</kbd>
  </div>
);

export const KeyboardShortcuts = ({ os }: { os: 'windows' | 'macos' | 'linux' }) => {
  const menu = menuHotkeys(os);

  return (
    <Page narrow>
      <PageHeader
        title="Keyboard Shortcuts"
        subtitle="Every accelerator in the menu bar, plus the keys that only work in a focused pane."
      />

      <SectionTitle first>Menu</SectionTitle>
      <Card>
        {menu.map((hotkey) => (
          <Row
            key={`${hotkey.context}.${hotkey.key}`}
            context={hotkey.context}
            keyLabel={formatAccelerator(hotkey.key, os)}
            description={hotkey.description}
          />
        ))}
      </Card>

      <SectionTitle>Pane-scoped</SectionTitle>
      <Card>
        {PANE_HOTKEYS.map((hotkey) => (
          <Row key={`${hotkey.context}.${hotkey.key}`} context={hotkey.context} keyLabel={hotkey.key} description={hotkey.description} />
        ))}
      </Card>
    </Page>
  );
};
