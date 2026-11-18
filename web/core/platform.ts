import { native, type PlatformInfo } from './native';

let cached: PlatformInfo | null = null;

export async function initPlatform(): Promise<PlatformInfo> {
  cached ??= await native.platform();
  return cached;
}

export function platform(): PlatformInfo {
  if (!cached) throw new Error('Platform not initialised');
  return cached;
}

export const isWindows = (): boolean => platform().os === 'windows';

export function joinPath(...parts: string[]): string {
  const sep = isWindows() ? '\\' : '/';
  return parts
    .filter(Boolean)
    .map((part, i) => (i === 0 ? part.replace(/[\\/]+$/, '') : part.replace(/^[\\/]+|[\\/]+$/g, '')))
    .join(sep);
}

export function baseName(path: string): string {
  return (
    path
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ?? path
  );
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function base64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}
