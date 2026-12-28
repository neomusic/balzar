import { toPng } from 'html-to-image';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createService, importGlobalIdentity } from './core/service';
import { native } from './core/native';
import { initPlatform } from './core/platform';
import { Store } from './core/store';
import { createUpdates } from './core/updates';
import { App } from './ui/App';
import { AppProvider } from './ui/context';

/** WebView2 and WebKitGTK show "Reload"/"Back" on right-click. Native menus (web/ui/actions) call preventDefault themselves, so this only catches the rest. */
window.addEventListener('contextmenu', (event) => {
  if (process.env.NODE_ENV !== 'production') return;
  const target = event.target as Element | null;
  if (target?.closest('input, textarea, [contenteditable="true"], .select-text')) return;
  event.preventDefault();
});

const SCREENSHOT_FRAMES = 120;

/** Waits roughly `frames` display frames; timers keep ticking when the window is covered or unfocused. */
const settle = (frames: number) => new Promise((resolve) => setTimeout(resolve, Math.round((frames * 1000) / 60)));

async function captureTo(path: string): Promise<void> {
  await settle(SCREENSHOT_FRAMES);
  await document.fonts.ready;
  const dataUrl = await toPng(document.body, {
    width: window.innerWidth,
    height: window.innerHeight,
    backgroundColor: getComputedStyle(document.body).backgroundColor,
    pixelRatio: window.devicePixelRatio || 1,
  });
  await native.saveScreenshot(path, dataUrl.slice(dataUrl.indexOf(',') + 1));
}

async function bootstrap(): Promise<void> {
  await initPlatform();
  const store = await Store.open();
  await importGlobalIdentity(store);
  const updates = (await native.updateSupported())
    ? createUpdates({ check: native.updateCheck, download: native.updateDownload, install: native.updateInstall }, store)
    : null;
  const api = createService(store, updates);
  const launch = await native.launchOptions();

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppProvider api={api}>
        <App openOnStart={launch.open ?? undefined} screenshot={!!launch.screenshot} />
      </AppProvider>
    </StrictMode>,
  );
  void updates?.start();

  if (launch.screenshot) await captureTo(launch.screenshot);
}

bootstrap().catch((error: unknown) => {
  document.body.textContent = `Balzar failed to start: ${error instanceof Error ? error.message : String(error)}`;
});
