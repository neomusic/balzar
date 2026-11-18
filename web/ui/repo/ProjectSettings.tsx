import { useEffect, useState } from 'react';
import type { AppliedIdentity, Project, Remote } from '../../shared/model';
import { hostOf, providerInfo } from '../../shared/providers';
import {
  Button,
  Callout,
  Card,
  Field,
  KeyValues,
  List,
  ListRow,
  Page,
  PageHeader,
  ProviderMark,
  SectionTitle,
  Select,
} from '../components';
import { useApp } from '../context';
import { Icon } from '../icons';
import { describeSsh } from '../screens/Identities';

const truncate = (value: string, max: number) => (value.length > max ? `${value.slice(0, max)}…` : value);

export function ProjectSettings({ project, remotes }: { project: Project; remotes: Remote[] }) {
  const { api, snapshot, attempt } = useApp();
  const [applied, setApplied] = useState<AppliedIdentity | null>(null);
  const identity = snapshot.identities.find((i) => i.id === (project.identityId ?? snapshot.settings.defaultIdentityId));
  const account = snapshot.accounts.find((a) => a.id === project.accountId);
  const origin = remotes.find((r) => r.name === 'origin') ?? remotes[0];
  const matched = !account && origin ? snapshot.accounts.find((a) => hostOf(a.baseUrl) === hostOf(origin.fetchUrl)) : undefined;

  useEffect(() => {
    api.appliedIdentity(project.id).then(setApplied, () => setApplied(null));
  }, [api, project.id, project.identityId]);

  const update = (patch: Partial<Pick<Project, 'identityId' | 'accountId'>>) => attempt(() => api.updateProject(project.id, patch));

  const apply = async () => {
    const result = await attempt(() => api.applyIdentity(project.id), 'Identity written to the repository');
    if (result) setApplied(result);
  };

  const inSync = Boolean(applied && identity && applied.userName === identity.userName && applied.userEmail === identity.userEmail);

  return (
    <Page narrow>
      <PageHeader title="Project configuration" subtitle={<span className="font-mono">{project.path}</span>}>
        <Button icon="folder" onClick={() => attempt(() => api.revealInFolder(project.path))}>
          Show in folder
        </Button>
      </PageHeader>

      <Card className="mb-4">
        <div className="grid grid-cols-2 gap-3.5">
          <Field label="Identity" hint="Name, email, SSH key and signing used for this project only.">
            <Select value={project.identityId ?? ''} onChange={(e) => update({ identityId: e.target.value || undefined })}>
              <option value="">Default identity</option>
              {snapshot.identities.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title} · {i.userEmail}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Hosting account"
            hint={matched ? `Matched automatically: ${matched.label}` : 'Used for HTTPS authentication on fetch, pull and push.'}
          >
            <Select value={project.accountId ?? ''} onChange={(e) => update({ accountId: e.target.value || undefined })}>
              <option value="">Match by remote host</option>
              {snapshot.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label} ({providerInfo(a.provider).label})
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {identity && (
          <KeyValues
            rows={[
              ['Commits as', `${identity.userName} <${identity.userEmail}>`],
              ['SSH key', describeSsh(identity.ssh)],
              ['Signing', identity.signing === 'none' ? 'off' : identity.signing],
            ]}
          />
        )}

        <div className="mt-4 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <Callout tone={inSync ? 'ok' : 'warn'} icon={inSync ? 'check' : 'shield'}>
              {inSync
                ? 'The repository configuration matches this identity.'
                : 'Write the identity into the repository so every Git tool (terminal, IDE) uses it too.'}
            </Callout>
          </div>
          <Button variant="primary" icon="check" disabled={!identity} onClick={apply}>
            Apply to repository
          </Button>
        </div>
      </Card>

      <SectionTitle>Repository configuration (.git/config)</SectionTitle>
      <Card className="mb-4">
        <KeyValues
          rows={[
            ['user.name', applied?.userName ?? '— (global)'],
            ['user.email', applied?.userEmail ?? '— (global)'],
            ['core.sshCommand', applied?.sshCommand ?? '— (default ssh)'],
            ['gpg.format', applied?.gpgFormat ?? '—'],
            ['user.signingkey', applied?.signingKey ? truncate(applied.signingKey, 64) : '—'],
          ]}
        />
      </Card>

      <SectionTitle>Remotes</SectionTitle>
      <List>
        {remotes.length === 0 && <ListRow>No remotes configured</ListRow>}
        {remotes.map((r) => {
          const remoteAccount = account ?? snapshot.accounts.find((a) => hostOf(a.baseUrl) === hostOf(r.fetchUrl));
          return (
            <ListRow key={r.name}>
              {remoteAccount ? <ProviderMark kind={remoteAccount.provider} /> : <Icon name="server" />}
              <div className="min-w-0 flex-1">
                <strong>{r.name}</strong>
                <div className="truncate font-mono text-xs text-muted">{r.fetchUrl}</div>
              </div>
              {r.name === 'origin' && (
                <Button small icon="link" onClick={() => attempt(() => api.testConnection(project.id), 'Connection works')}>
                  Test connection
                </Button>
              )}
            </ListRow>
          );
        })}
      </List>
    </Page>
  );
}
