import { useEffect, useMemo, useState } from 'react';
import { authorEntry, describeRepoIdentity, sourceOf } from '../../shared/identity';
import type { Project, RemoteRepository, RepoIdentity } from '../../shared/model';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Empty,
  Field,
  List,
  ListRow,
  Modal,
  Page,
  PageHeader,
  ProviderMark,
  Select,
  Spinner,
  inputClass,
  relativeTime,
} from '../components';
import { useApp } from '../context';

/**
 * Shown when no Balzar identity covers the project: Git may still have one for that folder, through
 * `~/.gitconfig` or an includeIf rule. Undefined means not read yet, so nothing is claimed too early.
 */
function RepoIdentityBadge({ repo }: { repo: RepoIdentity | null | undefined }) {
  if (repo === undefined) return null;
  const author = authorEntry(repo);
  const described = describeRepoIdentity(repo);
  if (!author?.value || !described) return <Badge tone="warning">No identity</Badge>;
  return (
    <Badge icon="user" title={`${described}\nFrom ${sourceOf(author)}`}>
      {author.value}
    </Badge>
  );
}

export function Repositories({ onOpen }: { onOpen(project: Project): void }) {
  const { api, snapshot, attempt } = useApp();
  const [cloning, setCloning] = useState(false);
  const [filter, setFilter] = useState('');
  const [resolved, setResolved] = useState<Record<string, RepoIdentity> | null>(null);

  // What each repository really commits as, which for a per-folder setup lives outside .git/config.
  const projectIds = snapshot.projects.map((p) => p.id).join(' ');
  useEffect(() => {
    let live = true;
    const keep = (all: Record<string, RepoIdentity>) => live && setResolved(all);
    api.repoIdentities().then(keep, () => keep({}));
    return () => void (live = false);
  }, [api, projectIds]);

  const projects = useMemo(() => {
    const query = filter.trim().toLowerCase();
    return [...snapshot.projects]
      .filter((p) => !query || `${p.name} ${p.path}`.toLowerCase().includes(query))
      .sort((a, b) => (b.lastOpenedAt ?? b.addedAt).localeCompare(a.lastOpenedAt ?? a.addedAt));
  }, [snapshot.projects, filter]);

  const identityOf = (id?: string) => snapshot.identities.find((i) => i.id === (id ?? snapshot.settings.defaultIdentityId));
  const accountOf = (id?: string) => snapshot.accounts.find((a) => a.id === id);

  const actions = (
    <>
      <Button icon="folder" onClick={() => attempt(() => api.addProject())}>
        Add existing
      </Button>
      <Button icon="plus" onClick={() => attempt(() => api.initProject())}>
        New
      </Button>
      <Button icon="download" variant="primary" onClick={() => setCloning(true)}>
        Clone
      </Button>
    </>
  );

  return (
    <Page>
      <PageHeader title="Repositories" subtitle="Every project keeps its own identity, SSH key and hosting account.">
        {actions}
      </PageHeader>

      {snapshot.projects.length > 0 && (
        <input
          className={`${inputClass} mb-4 max-w-[360px]`}
          placeholder="Filter repositories"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}

      {snapshot.projects.length === 0 ? (
        <Card>
          <Empty icon="repo" title="No repositories yet">
            <span>Add a folder that already uses Git, create a new one or clone from any of your hosting accounts.</span>
            <div className="mt-2 flex gap-2">
              <Button icon="folder" onClick={() => attempt(() => api.addProject())}>
                Add existing
              </Button>
              <Button icon="download" variant="primary" onClick={() => setCloning(true)}>
                Clone repository
              </Button>
            </div>
          </Empty>
        </Card>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3.5">
          {projects.map((project) => {
            const identity = identityOf(project.identityId);
            const account = accountOf(project.accountId);
            const parent = snapshot.projects.find((p) => p.id === project.parentId);
            return (
              <Card key={project.id} onClick={() => onOpen(project)}>
                <div className="flex items-start gap-2">
                  <Avatar name={project.name} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold">{project.name}</div>
                    <div className="truncate font-mono text-xs text-muted" title={project.path}>
                      {project.path}
                    </div>
                  </div>
                  <Button
                    small
                    variant="ghost"
                    icon="trash"
                    title="Remove from list (files stay on disk)"
                    onClick={(e) => {
                      e.stopPropagation();
                      void attempt(() => api.removeProject(project.id));
                    }}
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {identity ? (
                    <Badge tone="accent" icon="user">
                      {identity.title}
                    </Badge>
                  ) : (
                    <RepoIdentityBadge repo={resolved === null ? undefined : (resolved[project.id] ?? null)} />
                  )}
                  {identity && identity.ssh.kind !== 'default' && (
                    <Badge icon="key">{identity.ssh.kind === 'onepassword' ? '1Password' : 'Key file'}</Badge>
                  )}
                  {parent && (
                    <Badge icon="folder" title={parent.path}>
                      {`Part of ${parent.name}`}
                    </Badge>
                  )}
                  {account && <Badge icon="cloud">{account.label}</Badge>}
                  <span className="flex-1 text-right text-faint">{relativeTime(project.lastOpenedAt ?? project.addedAt)}</span>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {cloning && <CloneDialog onClose={() => setCloning(false)} onCloned={onOpen} />}
    </Page>
  );
}

function CloneDialog({ onClose, onCloned }: { onClose(): void; onCloned(project: Project): void }) {
  const { api, snapshot, attempt, busy } = useApp();
  const [url, setUrl] = useState('');
  const [accountId, setAccountId] = useState(snapshot.accounts[0]?.id ?? '');
  const [identityId, setIdentityId] = useState(snapshot.settings.defaultIdentityId ?? '');
  const [remote, setRemote] = useState<RemoteRepository[] | null>(null);
  const [query, setQuery] = useState('');
  const account = snapshot.accounts.find((a) => a.id === accountId);

  const browse = async () => {
    if (!accountId) return;
    setRemote(null);
    setRemote((await attempt(() => api.listRemoteRepositories(accountId))) ?? []);
  };

  const pick = (repo: RemoteRepository) => setUrl(account?.cloneProtocol === 'ssh' && repo.sshUrl ? repo.sshUrl : repo.httpsUrl);

  const clone = async () => {
    const project = await attempt(() => api.cloneProject(url.trim(), accountId || undefined, identityId || undefined), 'Repository cloned');
    if (project) {
      onClose();
      onCloned(project);
    }
  };

  const visible = (remote ?? []).filter((r) => r.fullName.toLowerCase().includes(query.toLowerCase()));

  return (
    <Modal
      title="Clone repository"
      wide
      onClose={onClose}
      footer={
        <>
          {busy && <Spinner />}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="download" disabled={!url.trim() || busy} onClick={clone}>
            Clone
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3.5">
        <Field label="Account">
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">None (public or SSH only)</option>
            {snapshot.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Identity for this project">
          <Select value={identityId} onChange={(e) => setIdentityId(e.target.value)}>
            <option value="">Global Git configuration</option>
            {snapshot.identities.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title} · {i.userEmail}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label="Repository URL" hint={`Cloned into ${snapshot.settings.cloneRoot}`}>
        <input
          className={`${inputClass} font-mono`}
          placeholder="https://… or git@host:group/project.git"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </Field>

      {account && account.provider !== 'custom' && (
        <>
          <div className="mb-2.5 flex items-center gap-2">
            <Button small icon="cloud" onClick={browse}>
              Browse {account.label}
            </Button>
            {remote && (
              <input
                className={`${inputClass} max-w-[260px]`}
                placeholder="Search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
          </div>
          {remote && (
            <List className="max-h-[280px] overflow-auto">
              {visible.length === 0 && <ListRow>No repositories found</ListRow>}
              {visible.map((r) => (
                <ListRow key={r.fullName} active={url === r.httpsUrl || url === r.sshUrl} onClick={() => pick(r)}>
                  <ProviderMark kind={account.provider} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{r.fullName}</div>
                    {r.description && <div className="truncate text-muted">{r.description}</div>}
                  </div>
                  {r.private && <Badge icon="lock">private</Badge>}
                  <span className="text-faint">{relativeTime(r.updatedAt)}</span>
                </ListRow>
              ))}
            </List>
          )}
        </>
      )}
    </Modal>
  );
}
