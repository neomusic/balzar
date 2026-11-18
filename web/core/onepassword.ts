import type { OnePasswordKey, OnePasswordStatus } from '../shared/model';
import { native, type Env } from './native';
import { isWindows, joinPath, platform } from './platform';
import { run } from './process';

const WINDOWS_AGENT_PIPE = '\\\\.\\pipe\\openssh-ssh-agent';
const WINDOWS_OPENSSH_DIR = 'C:\\Windows\\System32\\OpenSSH';

export function defaultOnePasswordAgentPath(): string {
  const { os, home } = platform();
  if (os === 'windows') return WINDOWS_AGENT_PIPE;
  if (os === 'macos') return joinPath(home, 'Library', 'Group Containers', '2BUA8C4S2C.com.1password', 't', 'agent.sock');
  return joinPath(home, '.1password', 'agent.sock');
}

export async function onePasswordSignerPath(): Promise<string | null> {
  const { os, localAppData } = platform();
  const candidates =
    os === 'windows'
      ? [joinPath(localAppData ?? '', '1Password', 'app', '8', 'op-ssh-sign.exe'), 'C:\\Program Files\\1Password\\app\\8\\op-ssh-sign.exe']
      : os === 'macos'
        ? ['/Applications/1Password.app/Contents/MacOS/op-ssh-sign']
        : ['/opt/1Password/op-ssh-sign', '/usr/bin/op-ssh-sign'];
  for (const candidate of candidates) if (await native.pathExists(candidate)) return candidate;
  return null;
}

/**
 * On Windows only the native OpenSSH client speaks to the named pipe used by 1Password;
 * the ssh bundled with Git for Windows does not.
 */
export function sshBinary(forOnePassword: boolean, name: 'ssh' | 'ssh-add' = 'ssh'): string {
  return isWindows() && forOnePassword ? joinPath(WINDOWS_OPENSSH_DIR, `${name}.exe`) : name;
}

export function agentEnv(agentPath: string): Env {
  return isWindows() ? {} : { SSH_AUTH_SOCK: agentPath };
}

export async function fingerprintOf(publicKey: string): Promise<string | undefined> {
  const blob = publicKey.trim().split(/\s+/)[1];
  if (!blob) return undefined;
  try {
    const bytes = Uint8Array.from(atob(blob), (c) => c.charCodeAt(0));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return `SHA256:${btoa(String.fromCharCode(...digest)).replace(/=+$/, '')}`;
  } catch {
    return undefined;
  }
}

async function parseAgentKeys(output: string): Promise<OnePasswordKey[]> {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^(ssh-|ecdsa-|sk-)/.test(line));
  return Promise.all(
    lines.map(async (line) => {
      const [type, blob, ...comment] = line.split(/\s+/);
      const publicKey = `${type} ${blob}`;
      return { title: comment.join(' ') || publicKey.slice(0, 32), publicKey, fingerprint: await fingerprintOf(publicKey) };
    }),
  );
}

async function cliAvailable(): Promise<boolean> {
  const result = await run('op', ['--version'], { timeoutMs: 5000 }).catch(() => null);
  return result?.code === 0;
}

async function keysFromCli(): Promise<OnePasswordKey[]> {
  const list = await run('op', ['item', 'list', '--categories', 'SSH Key', '--format', 'json'], { timeoutMs: 30_000 });
  if (list.code !== 0) throw new Error(list.stderr.trim() || 'op item list failed');
  const items = JSON.parse(list.stdout) as { id: string; title: string }[];
  const keys = await Promise.all(
    items.map(async (item): Promise<OnePasswordKey | null> => {
      const got = await run('op', ['item', 'get', item.id, '--fields', 'label=public key'], { timeoutMs: 30_000 });
      const publicKey = got.stdout.trim().replace(/^"|"$/g, '');
      return publicKey ? { title: item.title, publicKey, fingerprint: await fingerprintOf(publicKey) } : null;
    }),
  );
  return keys.filter((k): k is OnePasswordKey => k !== null);
}

export async function onePasswordStatus(agentPath: string): Promise<OnePasswordStatus> {
  const status: OnePasswordStatus = { agentPath, agentReachable: false, cliAvailable: await cliAvailable(), keys: [] };
  try {
    const result = await run(sshBinary(true, 'ssh-add'), ['-L'], { env: agentEnv(agentPath), timeoutMs: 10_000 });
    status.keys = await parseAgentKeys(result.stdout);
    status.agentReachable = result.code === 0 || /no identities/i.test(result.stdout + result.stderr);
    if (!status.agentReachable) status.error = result.stderr.trim() || 'SSH agent not reachable';
  } catch (error) {
    status.error = String(error);
  }
  if (status.keys.length === 0 && status.cliAvailable) {
    try {
      status.keys = await keysFromCli();
    } catch (error) {
      status.error ??= String(error);
    }
  }
  return status;
}
