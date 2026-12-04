import { useState } from 'react';
import type { Account, AccountDraft, ProviderKind } from '../../shared/model';
import { PROVIDERS, providerInfo } from '../../shared/providers';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Empty,
  Field,
  List,
  ListRow,
  Modal,
  Page,
  PageHeader,
  ProviderMark,
  SectionTitle,
  Segmented,
  Spinner,
  inputClass,
  relativeTime,
} from '../components';
import { useApp } from '../context';
import { cx } from '../cx';

export function Accounts() {
  const { api, snapshot, attempt } = useApp();
  const [editing, setEditing] = useState<AccountDraft | null>(null);

  const startNew = () =>
    setEditing({ provider: 'github', label: '', baseUrl: '', username: '', cloneProtocol: 'https', trustServer: false });

  const edit = (a: Account) =>
    setEditing({
      id: a.id,
      provider: a.provider,
      label: a.label,
      baseUrl: a.baseUrl,
      username: a.username,
      cloneProtocol: a.cloneProtocol,
      trustServer: a.trustServer,
    });

  const groups = [
    { title: 'Cloud services', accounts: snapshot.accounts.filter((a) => !providerInfo(a.provider).selfHosted) },
    { title: 'Enterprise & self-hosted', accounts: snapshot.accounts.filter((a) => providerInfo(a.provider).selfHosted) },
  ].filter((g) => g.accounts.length > 0);

  return (
    <Page>
      <PageHeader
        title="Accounts"
        subtitle="Connect cloud services and your company's own servers. Tokens are kept in the system keychain."
      >
        <Button icon="plus" variant="primary" onClick={startNew}>
          Add account
        </Button>
      </PageHeader>

      {groups.length === 0 ? (
        <Card>
          <Empty icon="cloud" title="No accounts connected">
            <span>GitHub, GitLab, Bitbucket, Azure DevOps and Gitea — in the cloud or on your own servers.</span>
            <Button icon="plus" variant="primary" onClick={startNew}>
              Add account
            </Button>
          </Empty>
        </Card>
      ) : (
        groups.map((group, index) => (
          <section key={group.title}>
            <SectionTitle first={index === 0}>{group.title}</SectionTitle>
            <List>
              {group.accounts.map((a) => (
                <ListRow key={a.id}>
                  <ProviderMark kind={a.provider} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <strong className="truncate">{a.label}</strong>
                      <Badge>{providerInfo(a.provider).label}</Badge>
                      {a.trustServer && (
                        <Badge tone="warning" icon="shield">
                          custom certificate
                        </Badge>
                      )}
                    </div>
                    <div className="truncate text-muted">
                      {a.displayName ?? (a.username || '—')} · <span className="font-mono">{a.baseUrl}</span>
                    </div>
                  </div>
                  {a.verifiedAt ? (
                    <Badge tone="success" icon="check" title={new Date(a.verifiedAt).toLocaleString()}>
                      verified {relativeTime(a.verifiedAt)}
                    </Badge>
                  ) : (
                    <Badge>not verified</Badge>
                  )}
                  <Button small icon="refresh" onClick={() => attempt(() => api.verifyAccount(a.id), `${a.label} is working`)}>
                    Verify
                  </Button>
                  <Button small onClick={() => edit(a)}>
                    Edit
                  </Button>
                  <Button
                    small
                    variant="ghost"
                    icon="trash"
                    title="Remove account"
                    onClick={() => attempt(() => api.removeAccount(a.id))}
                  />
                </ListRow>
              ))}
            </List>
          </section>
        ))
      )}

      {editing && <AccountDialog draft={editing} onClose={() => setEditing(null)} />}
    </Page>
  );
}

function ProviderTile({ kind, active, onSelect }: { kind: ProviderKind; active: boolean; onSelect(): void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cx(
        'flex cursor-pointer items-center gap-2.5 rounded-[9px] border bg-panel p-2.5 text-left',
        active ? 'border-accent ring-3 ring-accent-soft' : 'border-line hover:border-[#3d4560]',
      )}
    >
      <ProviderMark kind={kind} />
      <span>{providerInfo(kind).label}</span>
    </button>
  );
}

function AccountDialog({ draft: initial, onClose }: { draft: AccountDraft; onClose(): void }) {
  const { api, attempt, busy } = useApp();
  const [draft, setDraft] = useState(initial);
  const info = providerInfo(draft.provider);
  const set = <K extends keyof AccountDraft>(key: K, value: AccountDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const selectProvider = (kind: ProviderKind) => {
    const next = providerInfo(kind);
    setDraft((d) => ({
      ...d,
      provider: kind,
      baseUrl: next.selfHosted ? (providerInfo(d.provider).selfHosted ? d.baseUrl : '') : next.defaultUrl,
    }));
  };

  const save = async (verify: boolean) => {
    const account = await attempt(() => api.saveAccount(draft));
    if (!account) return;
    if (verify) await attempt(() => api.verifyAccount(account.id), `Connected to ${account.label}`);
    onClose();
  };

  const needsUrl = info.selfHosted || info.family === 'azure';
  const groups = [
    { title: 'Cloud', providers: PROVIDERS.filter((p) => !p.selfHosted) },
    { title: 'Enterprise & self-hosted', providers: PROVIDERS.filter((p) => p.selfHosted) },
  ];

  return (
    <Modal
      title={initial.id ? 'Edit account' : 'Add account'}
      wide
      onClose={onClose}
      footer={
        <>
          {busy && <Spinner />}
          <Button onClick={onClose}>Cancel</Button>
          <Button onClick={() => save(false)} disabled={busy}>
            Save
          </Button>
          <Button variant="primary" icon="check" onClick={() => save(true)} disabled={busy}>
            Save & verify
          </Button>
        </>
      }
    >
      {!initial.id &&
        groups.map((group, index) => (
          <div key={group.title} className="mb-4.5">
            <SectionTitle first={index === 0}>{group.title}</SectionTitle>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(178px,1fr))] gap-2">
              {group.providers.map((p) => (
                <ProviderTile key={p.kind} kind={p.kind} active={draft.provider === p.kind} onSelect={() => selectProvider(p.kind)} />
              ))}
            </div>
          </div>
        ))}

      {needsUrl && (
        <Field
          label={info.family === 'azure' ? (info.selfHosted ? 'Collection URL' : 'Organization URL') : 'Server URL'}
          hint={info.family === 'azure' && info.selfHosted ? 'Include the collection, e.g. /tfs/DefaultCollection' : undefined}
        >
          <input
            className={`${inputClass} font-mono`}
            placeholder={info.urlHint}
            value={draft.baseUrl}
            onChange={(e) => set('baseUrl', e.target.value)}
          />
        </Field>
      )}

      <div className="grid grid-cols-2 gap-3.5">
        <Field label={info.usernameRequired ? 'Username' : 'Username (optional)'}>
          <input className={inputClass} value={draft.username} onChange={(e) => set('username', e.target.value)} />
        </Field>
        <Field label="Name in Balzar">
          <input className={inputClass} placeholder={info.label} value={draft.label} onChange={(e) => set('label', e.target.value)} />
        </Field>
      </div>

      <Field label={info.tokenLabel} hint={initial.id ? `${info.tokenHelp}. Leave empty to keep the saved one.` : info.tokenHelp}>
        <input
          className={`${inputClass} font-mono`}
          type="password"
          autoComplete="off"
          value={draft.token ?? ''}
          onChange={(e) => set('token', e.target.value || undefined)}
        />
      </Field>

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-muted">Clone with</span>
          <Segmented
            value={draft.cloneProtocol}
            options={[
              { value: 'https', label: 'HTTPS' },
              { value: 'ssh', label: 'SSH' },
            ]}
            onChange={(v) => set('cloneProtocol', v)}
          />
        </div>
        {info.selfHosted && (
          <Checkbox
            checked={draft.trustServer}
            onChange={(v) => set('trustServer', v)}
            title="Needed for servers using a self-signed or internal certificate"
          >
            Trust the server certificate
          </Checkbox>
        )}
      </div>
    </Modal>
  );
}
