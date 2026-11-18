import { useEffect, useState } from 'react';
import type { Identity, OnePasswordKey, OnePasswordStatus, SigningMode, SshKeySource } from '../../shared/model';
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Card,
  Empty,
  Field,
  List,
  ListRow,
  Modal,
  Page,
  PageHeader,
  SectionTitle,
  Segmented,
  Spinner,
  inputClass,
} from '../components';
import { useApp } from '../context';
import { Icon } from '../icons';

type Draft = Omit<Identity, 'id'> & { id?: string };

const blank: Draft = { title: '', userName: '', userEmail: '', ssh: { kind: 'default' }, signing: 'none' };

export function describeSsh(ssh: SshKeySource): string {
  switch (ssh.kind) {
    case 'default':
      return 'System SSH agent';
    case 'file':
      return ssh.path;
    case 'onepassword':
      return `1Password · ${ssh.title ?? ssh.publicKey.slice(0, 24)}`;
  }
}

const SSH_LABEL: Record<SshKeySource['kind'], string> = { default: 'SSH agent', file: 'Key file', onepassword: '1Password' };

export function Identities() {
  const { api, snapshot, attempt } = useApp();
  const [editing, setEditing] = useState<Draft | null>(null);
  const usage = (id: string) => snapshot.projects.filter((p) => p.identityId === id).length;

  return (
    <Page>
      <PageHeader title="Identities" subtitle="Name, email and SSH key used for commits and connections. Pick one per project.">
        <Button icon="plus" variant="primary" onClick={() => setEditing({ ...blank })}>
          New identity
        </Button>
      </PageHeader>

      {snapshot.identities.length === 0 ? (
        <Card>
          <Empty icon="user" title="No identities yet">
            <span>Create one for work and one for personal projects; Babele writes the right one into each repository.</span>
            <Button icon="plus" variant="primary" onClick={() => setEditing({ ...blank })}>
              New identity
            </Button>
          </Empty>
        </Card>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3.5">
          {snapshot.identities.map((identity) => {
            const isDefault = snapshot.settings.defaultIdentityId === identity.id;
            const count = usage(identity.id);
            return (
              <Card key={identity.id}>
                <div className="flex items-start gap-2">
                  <Avatar name={identity.userName} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold">{identity.title}</div>
                    <div className="truncate text-muted">
                      {identity.userName} &lt;{identity.userEmail}&gt;
                    </div>
                  </div>
                  {isDefault && <Badge tone="accent">default</Badge>}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Badge icon="key" title={describeSsh(identity.ssh)}>
                    {SSH_LABEL[identity.ssh.kind]}
                  </Badge>
                  {identity.signing !== 'none' && (
                    <Badge tone="success" icon="shield">
                      signs with {identity.signing === 'ssh' ? 'SSH' : 'GPG'}
                    </Badge>
                  )}
                  <span className="flex-1 text-right text-faint">
                    {count} project{count === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="mt-3.5 flex items-center gap-2">
                  <Button small onClick={() => setEditing({ ...identity })}>
                    Edit
                  </Button>
                  {!isDefault && (
                    <Button small variant="ghost" onClick={() => attempt(() => api.saveSettings({ defaultIdentityId: identity.id }))}>
                      Make default
                    </Button>
                  )}
                  <span className="flex-1" />
                  <Button
                    small
                    variant="ghost"
                    icon="trash"
                    title="Delete identity"
                    onClick={() => attempt(() => api.removeIdentity(identity.id))}
                  />
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {editing && <IdentityDialog draft={editing} onClose={() => setEditing(null)} />}
    </Page>
  );
}

function IdentityDialog({ draft: initial, onClose }: { draft: Draft; onClose(): void }) {
  const { api, attempt, busy } = useApp();
  const [draft, setDraft] = useState<Draft>(initial);
  const [onePassword, setOnePassword] = useState<OnePasswordStatus | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const loadOnePassword = async () => {
    setOnePassword(null);
    setOnePassword((await attempt(() => api.onePasswordStatus())) ?? null);
  };

  useEffect(() => {
    if (draft.ssh.kind === 'onepassword' && !onePassword) void loadOnePassword();
  }, [draft.ssh.kind]);

  const setSshKind = (kind: SshKeySource['kind']) => {
    if (kind === draft.ssh.kind) return;
    if (kind === 'default') set('ssh', { kind });
    else if (kind === 'file') set('ssh', { kind, path: '' });
    else set('ssh', { kind, publicKey: '' });
  };

  const browseKey = async () => {
    const path = await attempt(() => api.chooseFile('Choose a private SSH key'));
    if (path) set('ssh', { kind: 'file', path });
  };

  const save = async () => {
    if (await attempt(() => api.saveIdentity(draft), 'Identity saved')) onClose();
  };

  const sshValid = draft.ssh.kind === 'default' || (draft.ssh.kind === 'file' ? Boolean(draft.ssh.path) : Boolean(draft.ssh.publicKey));

  return (
    <Modal
      title={initial.id ? 'Edit identity' : 'New identity'}
      wide
      onClose={onClose}
      footer={
        <>
          {busy && <Spinner />}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="check" onClick={save} disabled={busy || !sshValid}>
            Save identity
          </Button>
        </>
      }
    >
      <Field label="Name in Babele">
        <input
          className={inputClass}
          placeholder="Work, Personal, Client…"
          value={draft.title}
          onChange={(e) => set('title', e.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3.5">
        <Field label="Git user name">
          <input
            className={inputClass}
            placeholder="Ada Lovelace"
            value={draft.userName}
            onChange={(e) => set('userName', e.target.value)}
          />
        </Field>
        <Field label="Git email">
          <input
            className={inputClass}
            placeholder="ada@company.com"
            value={draft.userEmail}
            onChange={(e) => set('userEmail', e.target.value)}
          />
        </Field>
      </div>

      <SectionTitle first>SSH key</SectionTitle>
      <Segmented
        value={draft.ssh.kind}
        options={[
          { value: 'default', label: 'System agent' },
          { value: 'file', label: 'Key file' },
          { value: 'onepassword', label: '1Password' },
        ]}
        onChange={setSshKind}
      />

      <div className="mt-3">
        {draft.ssh.kind === 'default' && <Callout>Uses whatever your SSH agent and ~/.ssh/config already provide.</Callout>}

        {draft.ssh.kind === 'file' && (
          <Field label="Private key" hint="The matching .pub file next to it is used for SSH commit signing.">
            <div className="flex gap-2">
              <input
                className={`${inputClass} font-mono`}
                value={draft.ssh.path}
                onChange={(e) => set('ssh', { kind: 'file', path: e.target.value })}
                placeholder="~/.ssh/id_ed25519"
              />
              <Button icon="folder" onClick={browseKey}>
                Browse
              </Button>
            </div>
          </Field>
        )}

        {draft.ssh.kind === 'onepassword' && (
          <OnePasswordPicker
            status={onePassword}
            selected={draft.ssh.publicKey}
            onReload={loadOnePassword}
            onPick={(key) => set('ssh', { kind: 'onepassword', publicKey: key.publicKey, title: key.title })}
          />
        )}
      </div>

      <SectionTitle>Commit signing</SectionTitle>
      <Segmented<SigningMode>
        value={draft.signing}
        options={[
          { value: 'none', label: 'Off' },
          { value: 'ssh', label: 'SSH key' },
          { value: 'openpgp', label: 'GPG' },
        ]}
        onChange={(v) => set('signing', v)}
      />
      {draft.signing === 'openpgp' && (
        <div className="mt-3">
          <Field label="GPG key id">
            <input
              className={`${inputClass} font-mono`}
              value={draft.gpgKeyId ?? ''}
              onChange={(e) => set('gpgKeyId', e.target.value)}
              placeholder="3AA5C34371567BD2"
            />
          </Field>
        </div>
      )}
      {draft.signing === 'ssh' && draft.ssh.kind === 'default' && (
        <div className="mt-3">
          <Callout tone="warn">Choose a key file or a 1Password key to sign with SSH.</Callout>
        </div>
      )}
    </Modal>
  );
}

function OnePasswordPicker({
  status,
  selected,
  onReload,
  onPick,
}: {
  status: OnePasswordStatus | null;
  selected: string;
  onReload(): void;
  onPick(key: OnePasswordKey): void;
}) {
  if (!status) {
    return (
      <Callout>
        <Spinner /> Asking the 1Password SSH agent for keys…
      </Callout>
    );
  }
  return (
    <div className="flex flex-col gap-2.5">
      <Callout tone={status.agentReachable ? 'ok' : 'warn'} icon={status.agentReachable ? 'check' : 'shield'}>
        <div className="min-w-0 flex-1">
          {status.agentReachable ? (
            <>
              1Password SSH agent reachable at <span className="font-mono">{status.agentPath}</span>
            </>
          ) : (
            <>
              Turn on “Use the SSH agent” in 1Password → Settings → Developer, then reload.
              {status.error && <div className="text-faint">{status.error}</div>}
            </>
          )}
          {status.cliAvailable && <div className="text-faint">1Password CLI detected</div>}
        </div>
        <Button small icon="refresh" onClick={onReload}>
          Reload
        </Button>
      </Callout>
      {status.keys.length > 0 && (
        <List className="max-h-[220px] overflow-auto">
          {status.keys.map((key) => (
            <ListRow key={key.publicKey} active={key.publicKey === selected} onClick={() => onPick(key)}>
              <Icon name="key" size={16} />
              <div className="min-w-0 flex-1">
                <div className="truncate">{key.title}</div>
                <div className="truncate font-mono text-xs text-faint">{key.fingerprint ?? key.publicKey.slice(0, 48)}</div>
              </div>
              {key.publicKey === selected && <Badge tone="accent">selected</Badge>}
            </ListRow>
          ))}
        </List>
      )}
    </div>
  );
}
