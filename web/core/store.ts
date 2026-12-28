import { EDITOR_DEFAULTS, GIT_DEFAULTS, GRAPH_DEFAULTS } from '../config';
import type { Account, Identity, Project, Settings, UpdatePreferences } from '../shared/model';
import { native } from './native';
import { defaultOnePasswordAgentPath } from './onepassword';
import { joinPath, platform } from './platform';

interface StoreData {
  version: 1;
  projects: Project[];
  accounts: Account[];
  identities: Identity[];
  settings: Settings;
  updates: UpdatePreferences;
}

function defaults(): StoreData {
  return {
    version: 1,
    projects: [],
    accounts: [],
    identities: [],
    updates: {},
    settings: {
      gitPath: 'git',
      onePasswordAgentPath: defaultOnePasswordAgentPath(),
      cloneRoot: joinPath(platform().home, 'Projects'),
      git: { ...GIT_DEFAULTS },
      editor: { ...EDITOR_DEFAULTS },
      graph: { ...GRAPH_DEFAULTS },
      mergeTool: '',
      globalIdentityImported: false,
    },
  };
}

function mergeSettings(base: Settings, stored: Partial<Settings> | undefined): Settings {
  return {
    ...base,
    ...stored,
    git: { ...base.git, ...stored?.git },
    editor: { ...base.editor, ...stored?.editor },
    graph: { ...base.graph, ...stored?.graph },
  };
}

const secretKey = (accountId: string): string => `account:${accountId}`;

/** JSON document in the app data folder; account tokens live in the OS keychain, never in the document. */
export class Store {
  private constructor(private data: StoreData) {}

  /** Falls back to the `.bck` copy written before every save when the main document is unreadable. */
  static async open(): Promise<Store> {
    const base = defaults();
    for (const backup of [false, true]) {
      const raw = await native.loadState(backup);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as Partial<StoreData>;
        return new Store({ ...base, ...parsed, settings: mergeSettings(base.settings, parsed.settings) });
      } catch {
        // try the backup next
      }
    }
    return new Store(base);
  }

  static newId(): string {
    return crypto.randomUUID();
  }

  get projects(): readonly Project[] {
    return this.data.projects;
  }

  get identities(): readonly Identity[] {
    return this.data.identities;
  }

  get accounts(): readonly Account[] {
    return this.data.accounts;
  }

  get settings(): Settings {
    return this.data.settings;
  }

  /** Apart from the settings, whose screen saves back everything it read when it opened. */
  get updates(): UpdatePreferences {
    return this.data.updates;
  }

  project(id: string): Project {
    const found = this.data.projects.find((p) => p.id === id);
    if (!found) throw new Error('Project not found');
    return found;
  }

  account(id: string): Account {
    const found = this.data.accounts.find((a) => a.id === id);
    if (!found) throw new Error('Account not found');
    return found;
  }

  identity(id: string | undefined): Identity | undefined {
    return id ? this.data.identities.find((i) => i.id === id) : undefined;
  }

  async token(accountId: string): Promise<string | undefined> {
    if (!this.data.accounts.find((a) => a.id === accountId)?.hasToken) return undefined;
    return (await native.secretGet(secretKey(accountId))) ?? undefined;
  }

  upsertProject(project: Project): Promise<Project> {
    return this.upsert(this.data.projects, project);
  }

  async removeProject(id: string): Promise<void> {
    this.data.projects = this.data.projects.filter((p) => p.id !== id);
    await this.save();
  }

  /** `token` undefined keeps the stored secret, empty string removes it. */
  async upsertAccount(account: Omit<Account, 'hasToken'>, token: string | undefined): Promise<Account> {
    const previous = this.data.accounts.find((a) => a.id === account.id);
    let hasToken = previous?.hasToken ?? false;
    if (token) {
      await native.secretSet(secretKey(account.id), token);
      hasToken = true;
    } else if (token === '') {
      await native.secretDelete(secretKey(account.id));
      hasToken = false;
    }
    return this.upsert(this.data.accounts, { ...account, hasToken });
  }

  async removeAccount(id: string): Promise<void> {
    await native.secretDelete(secretKey(id)).catch(() => undefined);
    this.data.accounts = this.data.accounts.filter((a) => a.id !== id);
    for (const p of this.data.projects) if (p.accountId === id) delete p.accountId;
    await this.save();
  }

  upsertIdentity(identity: Identity): Promise<Identity> {
    return this.upsert(this.data.identities, identity);
  }

  async removeIdentity(id: string): Promise<void> {
    this.data.identities = this.data.identities.filter((i) => i.id !== id);
    for (const p of this.data.projects) if (p.identityId === id) delete p.identityId;
    if (this.data.settings.defaultIdentityId === id) delete this.data.settings.defaultIdentityId;
    await this.save();
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    this.data.settings = mergeSettings(this.data.settings, patch);
    await this.save();
    return this.data.settings;
  }

  async saveUpdates(patch: UpdatePreferences): Promise<void> {
    this.data.updates = { ...this.data.updates, ...patch };
    await this.save();
  }

  private async upsert<T extends { id: string }>(list: T[], item: T): Promise<T> {
    const index = list.findIndex((x) => x.id === item.id);
    if (index >= 0) list[index] = item;
    else list.push(item);
    await this.save();
    return item;
  }

  private save(): Promise<void> {
    return native.saveState(JSON.stringify(this.data, null, 2));
  }
}
