import { useEffect, useState } from 'react';
import { authorEntry, describeRepoIdentity, matchesIdentity, pinnedLocally, sourceOf } from '../../shared/identity';
import type { ConfigValue, Project, Remote, RepoIdentity } from '../../shared/model';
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
import { confirmAction } from '../confirm';
import { useApp } from '../context';
import { Icon } from '../icons';
import { describeSsh } from '../screens/Identities';

const truncate = (value: string, max: number) => (value.length > max ? `${value.slice(0, max)}…` : value);

/** A resolved setting with the file behind it, so an inherited value never looks like a local one. */
function ConfigRow({ value, missing }: { value: ConfigValue | null; missing: string }) {
  if (!value) return <span className="text-faint">{missing}</span>;
  return (
    <>
      {value.value === null ? '(set)' : truncate(value.value, 64)}
      <span className="ml-2 font-sans text-[11px] text-faint">
        {pinnedLocally(value) ? 'this repository' : `inherited · ${sourceOf(value)}`}
      </span>
    </>
  );
}

export function ProjectSettings({ project, remotes }: { project: Project; remotes: Remote[] }) {
  const { api, snapshot, attempt } = useApp();
  const [repo, setRepo] = useState<RepoIdentity | null>(null);
  const identity = snapshot.identities.find((i) => i.id === (project.identityId ?? snapshot.settings.defaultIdentityId));
  const account = snapshot.accounts.find((a) => a.id === project.accountId);
  const origin = remotes.find((r) => r.name === 'origin') ?? remotes[0];
  const matched = !account && origin ? snapshot.accounts.find((a) => hostOf(a.baseUrl) === hostOf(origin.fetchUrl)) : undefined;

  useEffect(() => {
    api.repoIdentity(project.id).then(setRepo, () => setRepo(null));
  }, [api, project.id, project.identityId]);

  const update = (patch: Partial<Pick<Project, 'identityId' | 'accountId'>>) => attempt(() => api.updateProject(project.id, patch));

  const resolved = describeRepoIdentity(repo);
  const author = authorEntry(repo);
  const inherited = Boolean(author) && !pinnedLocally(author);
  const inSync = matchesIdentity(repo, identity);

  const apply = async () => {
    // Writing into .git/config wins over the user's own per-folder rules, so never do it behind their back.
    if (inherited && !inSync) {
      const confirmed = await confirmAction(
        `This repository commits as ${resolved}, inherited from ${sourceOf(author)}.\n\nWriting "${identity?.title}" into .git/config overrides that file here, for every Git tool.`,
        'Override the inherited identity',
        'Write anyway',
      );
      if (!confirmed) return;
    }
    const result = await attempt(() => api.applyIdentity(project.id), 'Identity written to the repository');
    if (result) setRepo(result);
  };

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
              <option value="">{snapshot.settings.defaultIdentityId ? 'Default identity' : 'Leave to the Git config'}</option>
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
            {identity ? (
              <Callout tone={inSync ? 'ok' : 'warn'} icon={inSync ? 'check' : 'shield'}>
                {inSync
                  ? 'The repository configuration matches this identity.'
                  : 'Write the identity into the repository so every Git tool (terminal, IDE) uses it too.'}
              </Callout>
            ) : resolved ? (
              <Callout tone="ok" icon="check">
                Git already commits here as {resolved}, from {sourceOf(author)}. Babele leaves that configuration alone.
              </Callout>
            ) : (
              <Callout tone="warn" icon="shield">
                Git resolves no name or email for this folder, so commits will be refused or attributed to the wrong author.
              </Callout>
            )}
          </div>
          <Button variant="primary" icon="check" disabled={!identity} onClick={apply}>
            Apply to repository
          </Button>
        </div>
      </Card>

      <SectionTitle>Git configuration in use here</SectionTitle>
      <Card className="mb-4">
        <KeyValues
          rows={[
            ['user.name', <ConfigRow key="n" value={repo?.userName ?? null} missing="— not configured" />],
            ['user.email', <ConfigRow key="e" value={repo?.userEmail ?? null} missing="— not configured" />],
            ['core.sshCommand', <ConfigRow key="s" value={repo?.sshCommand ?? null} missing="— default ssh" />],
            ['gpg.format', <ConfigRow key="f" value={repo?.gpgFormat ?? null} missing="—" />],
            ['user.signingkey', <ConfigRow key="k" value={repo?.signingKey ?? null} missing="—" />],
            ['commit.gpgsign', <ConfigRow key="g" value={repo?.commitSign ?? null} missing="— off" />],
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
