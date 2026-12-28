import { getVersion } from '@tauri-apps/api/app';
import { Channel, invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

export type Env = Record<string, string>;
export type OsKind = 'windows' | 'macos' | 'linux';

export interface PlatformInfo {
  os: OsKind;
  home: string;
  appData: string;
  localAppData: string | null;
}

export interface ProcessOutput {
  code: number;
  stdout: string;
  stderr: string;
}

export interface HttpResult {
  status: number;
  body: string;
}

/** Thin, typed surface over the Rust commands in src/lib.rs. */
export const native = {
  platform: () => invoke<PlatformInfo>('platform_info'),
  run: (program: string, args: readonly string[], options: { cwd?: string; env?: Env; stdin?: string; timeoutMs?: number } = {}) =>
    invoke<ProcessOutput>('run_process', {
      program,
      args,
      cwd: options.cwd ?? null,
      env: options.env ?? {},
      stdin: options.stdin ?? null,
      timeoutMs: options.timeoutMs ?? null,
    }),
  runCancellable: (
    id: string,
    program: string,
    args: readonly string[],
    options: { cwd?: string; env?: Env; onStderr: (chunk: string) => void },
  ) =>
    invoke<ProcessOutput>('run_cancellable', {
      id,
      program,
      args,
      cwd: options.cwd ?? null,
      env: options.env ?? {},
      onStderr: new Channel<string>(options.onStderr),
    }),
  cancelProcess: (id: string) => invoke<void>('cancel_process', { id }),
  httpGet: (url: string, headers: Record<string, string>, acceptInvalidCerts: boolean) =>
    invoke<HttpResult>('http_get', { url, headers, acceptInvalidCerts }),
  loadState: (backup = false) => invoke<string | null>('state_load', { backup }),
  saveState: (contents: string) => invoke<void>('state_save', { contents }),
  secretGet: (key: string) => invoke<string | null>('secret_get', { key }),
  secretSet: (key: string, value: string) => invoke<void>('secret_set', { key, value }),
  secretDelete: (key: string) => invoke<void>('secret_delete', { key }),
  writeAppFile: (relativePath: string, contents: string) => invoke<string>('write_app_file', { relativePath, contents }),
  pathExists: (path: string) => invoke<boolean>('path_exists', { path }),
  readGitState: (gitDir: string) => invoke<Record<string, string>>('read_git_state', { gitDir }),
  appendIgnoreRule: (cwd: string, gitPath: string, rule: string) => invoke<void>('append_ignore_rule', { cwd, gitPath, rule }),
  launchOptions: () => invoke<{ screenshot: string | null; open: string | null }>('launch_options'),
  saveScreenshot: (path: string, pngBase64: string) => invoke<void>('save_screenshot', { path, pngBase64 }),
  appVersion: () => getVersion(),
  updateSupported: () => invoke<boolean>('update_supported'),
  updateCheck: () => invoke<{ version: string; downloaded: boolean } | null>('update_check'),
  updateDownload: (onProgress: (percent: number) => void) =>
    invoke<void>('update_download', { onProgress: new Channel<number>(onProgress) }),
  updateInstall: () => invoke<void>('update_install'),
  setWindowTitle: (title: string) => getCurrentWindow().setTitle(title),
};
