import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../shared/model';
import { ActivityPanel } from './ActivityPanel';
import type { CommandContext } from './actions/appMenu';
import { useAppMenu } from './actions/useAppMenu';
import { useApp } from './context';
import { cx } from './cx';
import { Icon, Logo, type IconName } from './icons';
import { CommandPalette } from './palette/CommandPalette';
import { RepoView } from './repo/RepoView';
import { Accounts } from './screens/Accounts';
import { Identities } from './screens/Identities';
import { KeyboardShortcuts } from './screens/KeyboardShortcuts';
import { Repositories } from './screens/Repositories';
import { Settings } from './screens/Settings';
import { UpdatePanel } from './UpdatePanel';

type Screen = 'repositories' | 'accounts' | 'identities' | 'settings' | 'shortcuts';

const NAV: { screen: Screen; icon: IconName; label: string }[] = [
  { screen: 'repositories', icon: 'repo', label: 'Repositories' },
  { screen: 'accounts', icon: 'cloud', label: 'Accounts' },
  { screen: 'identities', icon: 'user', label: 'Identities' },
];

const TOAST_TONES = { info: 'border-line-strong', success: 'border-success/55', error: 'border-danger/55' } as const;

function RailButton({ icon, label, active, onClick }: { icon: IconName; label: string; active: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className={cx(
        'relative grid size-11 cursor-pointer place-items-center rounded-[10px]',
        active
          ? 'bg-accent-soft text-white before:absolute before:inset-y-2.5 before:-left-2.5 before:w-[3px] before:rounded-sm before:bg-linear-to-b before:from-accent before:to-accent-2'
          : 'text-muted hover:bg-panel hover:text-fg',
      )}
    >
      <Icon name={icon} size={20} />
    </button>
  );
}

export function App({ openOnStart, screenshot = false }: { openOnStart?: string; screenshot?: boolean }) {
  const { api, snapshot, toasts, notify, dismiss, attempt } = useApp();
  const [screen, setScreen] = useState<Screen>('repositories');
  const [openProjectId, setOpenProjectId] = useState<string | null>(() =>
    openOnStart ? null : (snapshot.projects.find((p) => p.id === snapshot.settings.lastOpenedProjectId)?.id ?? null),
  );
  const openProject = snapshot.projects.find((p) => p.id === openProjectId);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const startedWith = useRef<string | undefined>(undefined);

  const closeProject = useCallback(() => {
    setOpenProjectId(null);
    void api.saveSettings({ lastOpenedProjectId: undefined });
  }, [api]);

  const go = useCallback(
    (target: Screen) => {
      setScreen(target);
      closeProject();
    },
    [closeProject],
  );

  const open = useCallback((project: Project) => {
    setScreen('repositories');
    setOpenProjectId(project.id);
  }, []);

  useEffect(() => {
    if (!openOnStart || startedWith.current === openOnStart) return;
    startedWith.current = openOnStart;
    void attempt(() => api.addProject(openOnStart)).then((project) => project && open(project));
  }, [api, attempt, open, openOnStart]);

  const commands = useMemo<CommandContext>(
    () => ({
      api,
      attempt,
      openProject: open,
      goToSettings: () => go('settings'),
      goToRepositories: () => go('repositories'),
      goToShortcuts: () => go('shortcuts'),
      // Not on top of a dialog, whose work it could pull away from under it.
      togglePalette: () => setPaletteOpen((isOpen) => !isOpen && !document.querySelector('[role="dialog"]')),
      checkForUpdates: () =>
        void attempt(async () => {
          if ((await api.updates?.check()) === null) notify('success', 'Balzar is up to date');
        }),
    }),
    [api, attempt, go, notify, open],
  );
  useAppMenu(screenshot, commands);

  return (
    <div className="grid h-full grid-cols-[64px_1fr]">
      <nav className="flex flex-col items-center gap-1.5 border-r border-line bg-sunken py-3.5">
        <div className="mb-3.5">
          <Logo />
        </div>
        {NAV.map((item) => (
          <RailButton
            key={item.screen}
            icon={item.icon}
            label={item.label}
            active={screen === item.screen}
            onClick={() => go(item.screen)}
          />
        ))}
        <span className="flex-1" />
        <RailButton icon="settings" label="Settings" active={screen === 'settings'} onClick={() => go('settings')} />
      </nav>

      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="flex min-h-0 flex-1 flex-col">
          {screen === 'repositories' && openProject ? (
            <RepoView key={openProject.id} project={openProject} onBack={closeProject} onOpen={open} />
          ) : screen === 'repositories' ? (
            <Repositories onOpen={open} />
          ) : screen === 'accounts' ? (
            <Accounts />
          ) : screen === 'identities' ? (
            <Identities />
          ) : screen === 'shortcuts' ? (
            <KeyboardShortcuts os={snapshot.os} />
          ) : (
            <Settings />
          )}
        </div>
        <footer className="flex h-[26px] items-center gap-3.5 border-t border-line bg-sunken px-3.5 text-[11.5px] text-faint">
          <span>{snapshot.projects.length} repositories</span>
          <span>{snapshot.accounts.length} accounts</span>
          <span>{snapshot.identities.length} identities</span>
          <span className="flex-1" />
          <span>Balzar · {snapshot.os}</span>
        </footer>
      </div>

      {paletteOpen && <CommandPalette commands={commands} onClose={() => setPaletteOpen(false)} />}

      <div className="fixed right-4.5 bottom-4.5 z-[80] flex max-w-[440px] flex-col gap-2">
        <UpdatePanel />
        <ActivityPanel />
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              'rounded-[9px] border bg-panel-hover px-3.5 py-2.5 whitespace-pre-wrap shadow-[0_10px_30px_rgba(0,0,0,0.35)] select-text',
              TOAST_TONES[t.kind],
            )}
          >
            {t.text}
            {t.action && (
              <button
                type="button"
                className="ml-3 cursor-pointer font-medium text-accent hover:underline"
                onClick={() => {
                  dismiss(t.id);
                  t.action!.run();
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
