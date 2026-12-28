import { useEffect, useState } from 'react';
import type { EditorBehaviour, GitBehaviour, GraphBehaviour, GitVersion, Settings as SettingsModel } from '../../shared/model';
import type { OsKind } from '../../core/native';
import { Button, Card, Checkbox, Field, Page, PageHeader, SectionTitle, Select, inputClass } from '../components';
import { useApp } from '../context';
import { cx } from '../cx';
import { useUpdateStatus } from '../useUpdateStatus';

const MIN_GIT_VERSION = { major: 2, minor: 26 };

const MERGE_TOOLS: { id: string; label: string; os?: OsKind }[] = [
  { id: 'vscode', label: 'Visual Studio Code' },
  { id: 'meld', label: 'Meld' },
  { id: 'kdiff3', label: 'KDiff3' },
  { id: 'p4merge', label: 'P4Merge' },
  { id: 'bc', label: 'Beyond Compare' },
  { id: 'opendiff', label: 'FileMerge', os: 'macos' },
];

const isOutdated = (version: GitVersion): boolean =>
  version.major < MIN_GIT_VERSION.major || (version.major === MIN_GIT_VERSION.major && version.minor < MIN_GIT_VERSION.minor);

const GIT_OPTIONS: { key: keyof GitBehaviour; label: string }[] = [
  { key: 'fetchAllRemotes', label: 'Fetch from all remotes' },
  { key: 'fetchPrune', label: 'Prune deleted remote branches on fetch' },
  { key: 'fetchAllTags', label: 'Fetch all tags' },
  { key: 'pullRebase', label: 'Pull with rebase instead of merge' },
  { key: 'pushAllTags', label: 'Push all tags' },
  { key: 'stashIncludeUntracked', label: 'Include untracked files when stashing' },
  { key: 'applyStashDelete', label: 'Delete a stash after applying it' },
  { key: 'createBranchCheckout', label: 'Check out new branches' },
  { key: 'discardWithoutAsking', label: 'Discard changes without asking' },
  { key: 'confirmEmptyCommits', label: 'Ask before creating empty commits' },
];

/** Applies at once: the first-launch question sets the same preference, and a stale draft must not undo it. */
const UpdateSettings = () => {
  const { api, attempt } = useApp();
  const status = useUpdateStatus();
  const [version, setVersion] = useState('');

  useEffect(() => {
    void api.appVersion().then(setVersion);
  }, [api]);

  const { updates } = api;
  if (!updates || !status) return null;
  return (
    <>
      <SectionTitle>Updates</SectionTitle>
      <Card>
        <Checkbox checked={status.autoCheck} onChange={(enabled) => attempt(() => updates.setAutoCheck(enabled))}>
          Check for updates automatically
        </Checkbox>
        <p className="mt-1.5 mb-0 text-[11.5px] text-faint">Applies immediately. You have Balzar {version}.</p>
      </Card>
    </>
  );
};

export function Settings() {
  const { api, snapshot, attempt } = useApp();
  const [draft, setDraft] = useState<SettingsModel>(snapshot.settings);
  const [gitVersion, setGitVersion] = useState<GitVersion | null>(null);

  useEffect(() => {
    let live = true;
    api.gitVersion().then((v) => live && setGitVersion(v));
    return () => {
      live = false;
    };
  }, [api, snapshot.settings.gitPath]);

  const set = <K extends keyof SettingsModel>(key: K, value: SettingsModel[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setGit = (key: keyof GitBehaviour, value: boolean) => setDraft((d) => ({ ...d, git: { ...d.git, [key]: value } }));
  const setEditor = <K extends keyof EditorBehaviour>(key: K, value: EditorBehaviour[K]) =>
    setDraft((d) => ({ ...d, editor: { ...d.editor, [key]: value } }));
  const setGraph = <K extends keyof GraphBehaviour>(key: K, value: GraphBehaviour[K]) =>
    setDraft((d) => ({ ...d, graph: { ...d.graph, [key]: value } }));

  const browseCloneRoot = async () => {
    const dir = await attempt(() => api.chooseDirectory());
    if (dir) set('cloneRoot', dir);
  };

  const limit = (value: string, fallback: number, min = 10, max = 200) =>
    Math.max(min, Math.min(max, Number.parseInt(value, 10) || fallback));

  return (
    <Page narrow>
      <PageHeader title="Settings" subtitle="Defaults shared by every project.">
        <Button variant="primary" icon="check" onClick={() => attempt(() => api.saveSettings(draft), 'Settings saved')}>
          Save
        </Button>
      </PageHeader>

      <Card>
        <Field label="Default identity" hint="Used for new projects and for projects without their own identity.">
          <Select value={draft.defaultIdentityId ?? ''} onChange={(e) => set('defaultIdentityId', e.target.value || undefined)}>
            <option value="">Global Git configuration</option>
            {snapshot.identities.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title} · {i.userEmail}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Clone into">
          <div className="flex gap-2">
            <input className={`${inputClass} font-mono`} value={draft.cloneRoot} onChange={(e) => set('cloneRoot', e.target.value)} />
            <Button icon="folder" onClick={browseCloneRoot}>
              Browse
            </Button>
          </div>
        </Field>
        <Field label="Git executable" hint="A command on PATH or an absolute path.">
          <input className={`${inputClass} font-mono`} value={draft.gitPath} onChange={(e) => set('gitPath', e.target.value)} />
          {gitVersion && (
            <span className={cx('mt-1.5 block text-[11.5px]', isOutdated(gitVersion) ? 'text-warning' : 'text-faint')}>
              {`Resolved to git ${gitVersion.major}.${gitVersion.minor}.${gitVersion.patch}`}
              {isOutdated(gitVersion) && ` — Balzar needs at least ${MIN_GIT_VERSION.major}.${MIN_GIT_VERSION.minor}.`}
            </span>
          )}
        </Field>
        <Field label="Merge tool" hint="Opens files that are in conflict. Its command must be on PATH.">
          <Select value={draft.mergeTool} onChange={(e) => set('mergeTool', e.target.value)}>
            <option value="">Use Git configuration</option>
            {MERGE_TOOLS.filter((t) => !t.os || t.os === snapshot.os).map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="1Password SSH agent"
          hint={
            snapshot.os === 'windows'
              ? 'Windows uses the OpenSSH named pipe served by 1Password.'
              : 'Socket created by 1Password when its SSH agent is on.'
          }
        >
          <input
            className={`${inputClass} font-mono`}
            value={draft.onePasswordAgentPath}
            onChange={(e) => set('onePasswordAgentPath', e.target.value)}
          />
        </Field>
      </Card>

      <SectionTitle>Git commands</SectionTitle>
      <Card>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2.5">
          {GIT_OPTIONS.map((option) => (
            <Checkbox key={option.key} checked={draft.git[option.key]} onChange={(v) => setGit(option.key, v)}>
              {option.label}
            </Checkbox>
          ))}
        </div>
      </Card>

      <SectionTitle>Commit message</SectionTitle>
      <Card>
        <div className="grid grid-cols-2 gap-3.5">
          <Field label="Subject line limit">
            <input
              type="number"
              className={inputClass}
              value={draft.editor.subjectLimit}
              onChange={(e) => setEditor('subjectLimit', limit(e.target.value, 50))}
            />
          </Field>
          <Field label="Body line limit">
            <input
              type="number"
              className={inputClass}
              value={draft.editor.bodyLineLimit}
              onChange={(e) => setEditor('bodyLineLimit', limit(e.target.value, 72))}
            />
          </Field>
        </div>
        <div className="flex gap-6">
          <Checkbox checked={draft.editor.showSubjectCounter} onChange={(v) => setEditor('showSubjectCounter', v)}>
            Always show the subject counter
          </Checkbox>
          <Checkbox checked={draft.editor.showGuide} onChange={(v) => setEditor('showGuide', v)}>
            Warn about long body lines
          </Checkbox>
        </div>
      </Card>

      <SectionTitle>Commit graph</SectionTitle>
      <Card>
        <Field
          label="Maximum visible lanes"
          hint="Branches beyond this count share a single line in the history graph instead of their own."
        >
          <input
            type="number"
            className={inputClass}
            value={draft.graph.maxVisibleLanes}
            onChange={(e) => setGraph('maxVisibleLanes', limit(e.target.value, draft.graph.maxVisibleLanes, 4, 40))}
          />
        </Field>
      </Card>

      <UpdateSettings />
    </Page>
  );
}
