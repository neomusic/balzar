import type { Identity, RepoIdentity, Settings } from '../shared/model';
import { configSet, readConfigEntries, type GitContext } from './git';
import { native, type Env } from './native';
import { agentEnv, onePasswordSignerPath, sshBinary } from './onepassword';
import { isWindows, sha256Hex } from './platform';

/** core.sshCommand is run through sh (Git for Windows too), so forward slashes are safe everywhere. */
function shPath(path: string): string {
  return isWindows() ? path.replace(/\\/g, '/') : path;
}

function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Persist a 1Password public key so ssh can pin it via IdentityFile while the agent keeps the private half. */
export async function publicKeyFile(publicKey: string): Promise<string> {
  const name = (await sha256Hex(publicKey.trim())).slice(0, 16);
  return native.writeAppFile(`keys/${name}.pub`, `${publicKey.trim()}\n`);
}

export async function sshCommandFor(identity: Identity | undefined, settings: Settings): Promise<string | null> {
  if (!identity) return null;
  const { ssh } = identity;
  switch (ssh.kind) {
    case 'default':
      return null;
    case 'file':
      return `ssh -i ${shQuote(shPath(ssh.path))} -o IdentitiesOnly=yes`;
    case 'onepassword': {
      const keyFile = shQuote(shPath(await publicKeyFile(ssh.publicKey)));
      if (isWindows()) return `${shQuote(shPath(sshBinary(true)))} -o IdentitiesOnly=yes -i ${keyFile}`;
      // Single quotes keep the inner double quotes for ssh's own tokenizer (the macOS socket path has a space).
      return `ssh -o 'IdentityAgent="${settings.onePasswordAgentPath}"' -o IdentitiesOnly=yes -i ${keyFile}`;
    }
  }
}

/** Environment for git processes Balzar spawns, so the identity works even before it is written to the repo. */
export async function sshEnvFor(identity: Identity | undefined, settings: Settings): Promise<Env> {
  const command = await sshCommandFor(identity, settings);
  const env: Env = {};
  if (command) env.GIT_SSH_COMMAND = `${command} -o StrictHostKeyChecking=accept-new`;
  if (identity?.ssh.kind === 'onepassword') Object.assign(env, agentEnv(settings.onePasswordAgentPath));
  return env;
}

interface SigningConfig {
  format: string | null;
  key: string | null;
  program: string | null;
  sign: string | null;
}

async function signingFor(identity: Identity): Promise<SigningConfig> {
  const off: SigningConfig = { format: null, key: null, program: null, sign: null };
  if (identity.signing === 'openpgp') {
    return identity.gpgKeyId ? { format: 'openpgp', key: identity.gpgKeyId, program: null, sign: 'true' } : off;
  }
  if (identity.signing !== 'ssh') return off;
  if (identity.ssh.kind === 'onepassword') {
    return { format: 'ssh', key: `key::${identity.ssh.publicKey.trim()}`, program: await onePasswordSignerPath(), sign: 'true' };
  }
  if (identity.ssh.kind === 'file') {
    const pub = identity.ssh.path.endsWith('.pub') ? identity.ssh.path : `${identity.ssh.path}.pub`;
    return { format: 'ssh', key: shPath(pub), program: null, sign: 'true' };
  }
  return off;
}

/** Writing an identity pins it in `.git/config`, which shadows anything the user's own files set for this folder. */
export async function applyIdentity(ctx: GitContext, identity: Identity, settings: Settings): Promise<RepoIdentity> {
  const signing = await signingFor(identity);
  const entries: [string, string | null][] = [
    ['user.name', identity.userName || null],
    ['user.email', identity.userEmail || null],
    ['core.sshCommand', await sshCommandFor(identity, settings)],
    ['gpg.format', signing.format],
    ['user.signingkey', signing.key],
    ['gpg.ssh.program', signing.program],
    ['commit.gpgsign', signing.sign],
    ['tag.gpgsign', signing.sign],
  ];
  for (const [key, value] of entries) await configSet(ctx, key, value);
  return readRepoIdentity(ctx);
}

const IDENTITY_KEYS: Record<string, keyof RepoIdentity> = {
  'user.name': 'userName',
  'user.email': 'userEmail',
  'core.sshcommand': 'sshCommand',
  'user.signingkey': 'signingKey',
  'gpg.format': 'gpgFormat',
  'commit.gpgsign': 'commitSign',
};

const IDENTITY_PATTERN = '^(user\\.(name|email|signingkey)|core\\.sshcommand|gpg\\.format|commit\\.gpgsign)$';

/**
 * The identity Git really uses here. Reading the resolved config rather than `.git/config` alone is
 * what lets Balzar see a per-folder setup — `includeIf "gitdir:…"` in `~/.gitconfig` — instead of
 * reporting a repository as having no identity and offering to write one over it.
 */
export async function readRepoIdentity(ctx: GitContext): Promise<RepoIdentity> {
  const identity: RepoIdentity = {
    userName: null,
    userEmail: null,
    sshCommand: null,
    signingKey: null,
    gpgFormat: null,
    commitSign: null,
  };
  // Entries arrive lowest precedence first, so a later definition simply overwrites an earlier one.
  for (const entry of await readConfigEntries(ctx, IDENTITY_PATTERN)) {
    const field = IDENTITY_KEYS[entry.key];
    if (field) identity[field] = { value: entry.value, scope: entry.scope, origin: entry.origin };
  }
  return identity;
}
