# 01 — Fondamenta: motore delle operazioni, stato del repository, controller della vista

> **Priorità:** P0 — prerequisito di 05–13, 15, 16, 19, 20 · **Stima:** 3–4 giorni · **Dipende da:** nessuno

Prima di aggiungere merge, rebase e cherry-pick serve uno strato comune. Oggi ogni operazione in
`web/core/service.ts` è una chiamata `git()` a sé stante. Manca tutto ciò che rende sicure le
operazioni "a più fasi": non si sa se il repository è a metà di un merge o di un rebase, non c'è un
esito tipizzato per "fermato su conflitti", e nessun comando è protetto dall'apertura di un editor.
Questo documento definisce le fondamenta: se si salta, ogni feature successiva reinventa (male) la
stessa logica.

## Cosa c'è oggi (e cosa manca)

| Area                | Stato attuale                                                     | Problema                                                                                                                                        |
| ------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Esecuzione git      | `git()` in `web/core/git.ts`, `LC_ALL=C`, `GIT_TERMINAL_PROMPT=0` | nessun `GIT_EDITOR`: `git revert`, `rebase --continue`, `merge --continue` aprirebbero `vi` senza TTY e, senza timeout, **bloccano per sempre** |
| Rete                | `gitNetwork()`                                                    | non imposta `LC_ALL=C`: i messaggi d'errore localizzati non si possono classificare                                                             |
| Stato repo          | `parseStatus` vede i file `u` ma li appiattisce in `conflicted`   | si perde XY (`UU`, `AA`, `DU`, …): impossibile offrire "usa la mia / la loro" corretta                                                          |
| Operazioni in corso | nessuna rilevazione                                               | dopo un `pull` con conflitti l'utente non vede che c'è un merge aperto, né Continue/Abort                                                       |
| Firma dei commit    | solo `commit` passa `sshEnvFor(...)`                              | merge/cherry-pick/revert/rebase creano commit: senza lo stesso env la firma 1Password fallisce                                                  |
| Errori              | `GitError` con solo il messaggio                                  | la UI non può reagire ("modifiche locali verrebbero sovrascritte" → proponi stash)                                                              |
| Versione git        | mai letta                                                         | feature come `merge-tree --write-tree` (2.38) o `--update-refs` (2.38) vanno attivate per capability                                            |
| `RepoView.tsx`      | 326 righe: toolbar, sidebar, modale branch, reload                | ogni feature aggiungerebbe stato qui: diventa ingestibile                                                                                       |
| Test                | solo parser puri                                                  | nessun test contro un git reale: le sequenze multi-step non sono verificabili                                                                   |

## Design

### 1. Ambiente non interattivo per ogni processo git

`web/core/git.ts` — un solo punto definisce l'ambiente. Va usato anche da `gitNetwork`.

```ts
/**
 * No git process Balzar spawns may wait on a terminal. Without GIT_EDITOR, `git revert` or
 * `git rebase --continue` would start `vi` with no TTY and hang forever (local commands have no timeout).
 * `true` runs through Git's own sh on every platform, Git for Windows included.
 */
const NON_INTERACTIVE: Env = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_EDITOR: 'true',
  GIT_SEQUENCE_EDITOR: 'true',
  GIT_MERGE_AUTOEDIT: 'no',
  LC_ALL: 'C',
};

export async function git(ctx: GitContext, args: readonly string[], options: GitOptions = {}): Promise<string> {
  const result = await gitRaw(ctx, args, options);
  if (result.code !== 0 && !options.allowFailure) throw classifyGitError(args, result);
  return result.stdout;
}

/** Never throws on a non-zero exit: stateful operations (merge, rebase, cherry-pick) inspect the repo instead. */
export function gitRaw(ctx: GitContext, args: readonly string[], options: GitOptions = {}): Promise<RunResult> {
  return run(ctx.gitPath, ['-c', 'core.quotepath=off', '-c', 'color.ui=never', ...args], {
    cwd: ctx.cwd,
    env: { ...NON_INTERACTIVE, ...ctx.env },
    input: options.input,
    timeoutMs: options.timeoutMs,
  });
}
```

`ctx.env` viene **dopo**: il rebase interattivo (doc 10) sostituisce `GIT_SEQUENCE_EDITOR`.

### 2. Errori classificati — `web/core/errors.ts` (nuovo)

```ts
export type GitErrorCode =
  | 'local-changes-overwritten'
  | 'untracked-overwritten'
  | 'not-fully-merged'
  | 'non-fast-forward'
  | 'stale-lease'
  | 'nothing-to-commit'
  | 'unrelated-histories'
  | 'branch-checked-out-elsewhere'
  | 'operation-in-progress'
  | 'unknown';

const RULES: readonly (readonly [RegExp, GitErrorCode])[] = [
  [/Your local changes to the following files would be overwritten/, 'local-changes-overwritten'],
  [/untracked working tree files would be overwritten/, 'untracked-overwritten'],
  [/is not fully merged/, 'not-fully-merged'],
  [/\(non-fast-forward\)|Updates were rejected because the tip/, 'non-fast-forward'],
  [/\(stale info\)/, 'stale-lease'],
  [/nothing to commit/, 'nothing-to-commit'],
  [/refusing to merge unrelated histories/, 'unrelated-histories'],
  [/is already (checked out|used by worktree) at/, 'branch-checked-out-elsewhere'],
  [/You have not concluded your merge|cherry-pick is already in progress|rebase-merge directory/, 'operation-in-progress'],
];

export class GitError extends Error {
  constructor(
    readonly args: readonly string[],
    readonly result: RunResult,
    readonly code: GitErrorCode,
  ) {
    super((result.stderr || result.stdout).trim() || `git ${args[0]} failed with code ${result.code}`);
  }
}

export function classifyGitError(args: readonly string[], result: RunResult): GitError {
  const text = `${result.stderr}\n${result.stdout}`;
  return new GitError(args, result, RULES.find(([pattern]) => pattern.test(text))?.[1] ?? 'unknown');
}
```

`GitError` si sposta da `git.ts` a `errors.ts` (re-export da `git.ts` per non rompere import esistenti).
**Attenzione:** l'errore attraversa `BalzarApi` come `Error`; il campo `code` sopravvive perché core e UI
girano nello stesso processo JS. Se un giorno il core passasse in un worker, serializzarlo esplicitamente.

### 3. Stato del repository — `web/core/repoState.ts` (nuovo) + comando Rust

I marcatori di un'operazione in corso sono file nel git dir **del worktree** (`MERGE_HEAD`,
`CHERRY_PICK_HEAD`, `REVERT_HEAD`, `rebase-merge/`, `rebase-apply/`, `sequencer/`). Leggerli con N
chiamate `path_exists` costa N round-trip IPC: si aggiunge un comando Rust dedicato, con allowlist.

`src/lib.rs`:

```rust
/// Files Balzar may read from a git dir. Deny by default: nothing outside this list is ever opened.
const GIT_STATE_FILES: &[&str] = &[
    "MERGE_HEAD", "MERGE_MSG", "MERGE_MODE", "SQUASH_MSG", "CHERRY_PICK_HEAD", "REVERT_HEAD",
    "REBASE_HEAD", "BISECT_LOG", "ORIG_HEAD",
    "rebase-merge/head-name", "rebase-merge/onto", "rebase-merge/msgnum", "rebase-merge/end",
    "rebase-merge/stopped-sha", "rebase-merge/interactive",
    "rebase-apply/head-name", "rebase-apply/onto", "rebase-apply/next", "rebase-apply/last",
    "rebase-apply/applying", "rebase-apply/rebasing",
    "sequencer/todo",
];
const GIT_STATE_MAX_BYTES: u64 = 256 * 1024;

#[tauri::command]
fn read_git_state(git_dir: String) -> CommandResult<HashMap<String, String>> {
    let dir = std::fs::canonicalize(&git_dir).map_err(err)?;
    if !dir.join("HEAD").is_file() {
        return Err("Not a git directory".into());
    }
    let mut found = HashMap::new();
    for name in GIT_STATE_FILES {
        let path = dir.join(name);
        let Ok(meta) = std::fs::metadata(&path) else { continue };
        if !meta.is_file() || meta.len() > GIT_STATE_MAX_BYTES {
            continue;
        }
        found.insert((*name).to_string(), std::fs::read_to_string(&path).unwrap_or_default());
    }
    Ok(found)
}
```

Registrarlo in `generate_handler!` e in `native.ts` (`readGitState(gitDir)`).

Il git dir si ottiene una volta per progetto con `git rev-parse --absolute-git-dir` (Git ≥ 2.13, nessun
innalzamento del minimo) e si mette in cache nel service (mappa `projectId → gitDir`, invalidata se
`overview` fallisce).

Modello (`web/shared/model.ts`):

```ts
export type OperationKind = 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'am' | 'squash';

export interface OperationInProgress {
  kind: OperationKind;
  /** Rebase / multi-commit cherry-pick: 1-based step and total. */
  step?: { current: number; total: number };
  /** Rebase: the branch being rewritten (short name) and the commit it is replayed onto. */
  branch?: string;
  onto?: string;
  /** The commit being applied: MERGE_HEAD, CHERRY_PICK_HEAD, REVERT_HEAD or REBASE_HEAD. */
  incoming?: string;
  /** MERGE_MSG / SQUASH_MSG, used to prefill the commit message. */
  message?: string;
  /** True when the stop is not a conflict (rebase `edit`/`break`, empty cherry-pick). */
  paused?: boolean;
}

export type ConflictKind =
  'both-modified' | 'both-added' | 'both-deleted' | 'added-by-us' | 'added-by-them' | 'deleted-by-us' | 'deleted-by-them';

export interface FileChange {
  path: string;
  origPath?: string;
  index: ChangeKind;
  worktree: ChangeKind;
  /** Set only for unmerged entries. */
  conflict?: ConflictKind;
}

export interface RepoStatus {
  // …existing fields…
  /** `# branch.oid`; null before the first commit. */
  head: string | null;
}

export interface RepoOverview {
  // …existing fields…
  operation: OperationInProgress | null;
}
```

`parseStatus` (in `git.ts`) va esteso:

```ts
const CONFLICT_CODES: Record<string, ConflictKind> = {
  UU: 'both-modified', AA: 'both-added', DD: 'both-deleted',
  AU: 'added-by-us', UA: 'added-by-them', DU: 'deleted-by-us', UD: 'deleted-by-them',
};
// in the 'u' branch:
change.conflict = CONFLICT_CODES[xy] ?? 'both-modified';
// in the '# ' header branch:
else if (key === 'branch.oid') status.head = value === '(initial)' ? null : value;
```

Interpretazione dei file di stato (pura, testabile):

```ts
export function parseOperation(files: Record<string, string>): OperationInProgress | null {
  const read = (name: string) => files[name]?.trim() || undefined;
  const short = (ref?: string) => ref?.replace(/^refs\/heads\//, '');
  const message = read('MERGE_MSG');

  if ('rebase-merge/head-name' in files || 'rebase-apply/rebasing' in files) {
    const dir = 'rebase-merge/head-name' in files ? 'rebase-merge' : 'rebase-apply';
    const current = Number(read(`${dir}/${dir === 'rebase-merge' ? 'msgnum' : 'next'}`) ?? 0);
    const total = Number(read(`${dir}/${dir === 'rebase-merge' ? 'end' : 'last'}`) ?? 0);
    return {
      kind: 'rebase',
      branch: short(read(`${dir}/head-name`)),
      onto: read(`${dir}/onto`),
      incoming: read('REBASE_HEAD') ?? read('rebase-merge/stopped-sha'),
      ...(total ? { step: { current, total } } : {}),
      ...(message ? { message } : {}),
    };
  }
  if ('rebase-apply/applying' in files) return { kind: 'am' };
  if (read('MERGE_HEAD')) return { kind: 'merge', incoming: read('MERGE_HEAD')!.split('\n')[0], message };
  if (read('CHERRY_PICK_HEAD')) return { kind: 'cherry-pick', incoming: read('CHERRY_PICK_HEAD'), message, step: sequencerStep(files) };
  if (read('REVERT_HEAD')) return { kind: 'revert', incoming: read('REVERT_HEAD'), message, step: sequencerStep(files) };
  if (read('SQUASH_MSG')) return { kind: 'squash', message: read('SQUASH_MSG') };
  return null;
}
```

`readOverview` aggiunge una sesta lettura in `Promise.all`: `native.readGitState(gitDir).then(parseOperation)`.

> **Trappola:** `paused` (stop senza conflitti, es. `edit` nel rebase o cherry-pick diventato vuoto) si
> deriva in UI: operazione presente **e** nessun file con `conflict`.

### 4. Esito tipizzato delle operazioni stateful — `web/core/operations.ts` (nuovo)

```ts
export type OperationOutcome =
  { kind: 'completed'; output: string } | { kind: 'stopped'; operation: OperationInProgress; conflicts: string[] };

/**
 * Runs a command that may stop half-way (merge, cherry-pick, revert, rebase, am, stash apply).
 * A non-zero exit is not an error when the repository is now in an operation: that is a stop the
 * user resolves through the banner. Anything else is a real failure and is thrown, classified.
 */
export async function runStateful(ctx: GitContext, gitDir: string, args: readonly string[], input?: string): Promise<OperationOutcome> {
  const result = await gitRaw(ctx, args, { input });
  const [operation, status] = await Promise.all([
    native.readGitState(gitDir).then(parseOperation),
    git(ctx, ['status', '--porcelain=v2', '-z']).then(parseStatus),
  ]);
  if (operation && (result.code !== 0 || operation.kind !== 'squash')) {
    const conflicts = status.changes.filter((c) => c.conflict).map((c) => c.path);
    return { kind: 'stopped', operation, conflicts };
  }
  if (result.code !== 0) throw classifyGitError(args, result);
  return { kind: 'completed', output: `${result.stdout}${result.stderr}`.trim() };
}

/** A second sequencer operation on top of an open one corrupts the user's state: refuse early, explain why. */
export async function assertIdle(gitDir: string): Promise<void> {
  const operation = parseOperation(await native.readGitState(gitDir));
  if (operation && operation.kind !== 'squash') {
    throw new Error(`A ${operation.kind} is in progress. Continue or abort it first.`);
  }
}
```

Comandi generici di controllo, nel service:

```ts
continueOperation(projectId: string, message?: string): Promise<OperationOutcome>;
abortOperation(projectId: string): Promise<void>;
skipOperationStep(projectId: string): Promise<OperationOutcome>; // rebase / cherry-pick / revert only
```

| kind          | continue                                                                           | abort                            | skip                     |
| ------------- | ---------------------------------------------------------------------------------- | -------------------------------- | ------------------------ |
| `merge`       | `git commit -F -` (messaggio dalla UI, default `MERGE_MSG`)                        | `git merge --abort`              | —                        |
| `cherry-pick` | `git commit -F -` se c'è un messaggio modificato, poi `git cherry-pick --continue` | `git cherry-pick --abort`        | `git cherry-pick --skip` |
| `revert`      | come cherry-pick con `revert`                                                      | `git revert --abort`             | `git revert --skip`      |
| `rebase`      | `git rebase --continue`                                                            | `git rebase --abort`             | `git rebase --skip`      |
| `am`          | `git am --continue`                                                                | `git am --abort`                 | `git am --skip`          |
| `squash`      | `git commit -F -` (è un normale commit)                                            | `git reset --merge` (+ conferma) | —                        |

> **Perché `git commit -F -` e non `merge --continue`:** l'utente modifica il messaggio nella textarea del
> Working copy; `--continue` userebbe `MERGE_MSG` ignorando la modifica. `git commit` con `MERGE_HEAD`
> presente chiude il merge esattamente come `--continue`.

### 5. Contesto per le operazioni che creano commit

In `service.ts` oggi solo `commit` costruisce l'env di firma. Estrarre:

```ts
/** Every command that writes commits (commit, merge, cherry-pick, revert, rebase, am) needs the identity's env for signing. */
async function commitCtx(projectId: string): Promise<GitContext> {
  return { ...repoCtx(projectId), env: await sshEnvFor(identityFor(store.project(projectId)), store.settings) };
}
```

e usarlo in `commit` e in tutte le operazioni dei doc 05–13.

### 6. Capability della versione di git — `web/core/capabilities.ts` (nuovo)

```ts
export interface GitVersion {
  major: number;
  minor: number;
  patch: number;
}

/** Accepts "git version 2.43.0", "git version 2.39.3 (Apple Git-145)", "git version 2.45.1.windows.1". */
export function parseGitVersion(output: string): GitVersion | null {
  const match = /git version (\d+)\.(\d+)(?:\.(\d+))?/.exec(output);
  return match ? { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3] ?? 0) } : null;
}

export const FEATURES = {
  mergeTreeWriteTree: [2, 38], // conflict preview without touching the worktree (doc 06)
  rebaseUpdateRefs: [2, 38], // keep stacked branches in place (doc 09, 10)
  stashShowUntracked: [2, 32], // doc 15
  forceIfIncludes: [2, 30], // doc 20
  formatPatchOutput: [2, 30], // `format-patch --output=<file>` (doc 11) — verified on 2.43, confirm the minimum
} as const satisfies Record<string, readonly [number, number]>;

export function supports(version: GitVersion | null, feature: keyof typeof FEATURES): boolean {
  if (!version) return false;
  const [major, minor] = FEATURES[feature];
  return version.major > major || (version.major === major && version.minor >= minor);
}
```

Il service legge `git --version` una volta per `gitPath` (cache invalidata da `saveSettings` se
`gitPath` cambia) ed espone `gitVersion()` in `BalzarApi`. La schermata Settings mostra la versione e
avvisa sotto 2.26 (minimo già documentato in MECHANICS.md).

### 7. UI: controller del repository, dialog host, banner

Struttura nuova sotto `web/ui/repo/`:

```
web/ui/repo/
  RepoView.tsx            → solo composizione: <RepoProvider><Toolbar/><Sidebar/><Main/><OperationBanner/></RepoProvider>
  RepoProvider.tsx        (nuovo) stato del repo + azioni comuni, esposto con useRepo()
  Toolbar.tsx             (estratto da RepoView)
  Sidebar.tsx             (estratto da RepoView)
  OperationBanner.tsx     (nuovo)
  dialogs/DialogHost.tsx  (nuovo) dialog imperativi con Promise
```

`RepoProvider` sostituisce lo stato locale di `RepoView` (`overview`, `repoIdentity`, `version`, `view`,
`reload`, `act`, `network`) e aggiunge:

```ts
interface RepoController {
  project: Project;
  overview: RepoOverview | null;
  repoIdentity: RepoIdentity | null;
  version: number;
  view: View;
  setView(view: View): void;
  reload(): Promise<void>;
  /** attempt() + reload(). */
  act<T>(action: () => Promise<T>, success?: string): Promise<T | undefined>;
  /** Like act, for stateful operations: on a stop, switches to the Working copy and explains what to do next. */
  operate(label: string, action: () => Promise<OperationOutcome>): Promise<OperationOutcome | undefined>;
  dialogs: DialogHost;
}
```

```ts
const operate = async (label: string, action: () => Promise<OperationOutcome>) => {
  const outcome = await attempt(action);
  if (outcome?.kind === 'completed') notify('success', `${label} complete`);
  if (outcome?.kind === 'stopped') {
    setView({ kind: 'changes' });
    notify(
      'info',
      outcome.conflicts.length
        ? `${label} stopped on ${outcome.conflicts.length} conflict${outcome.conflicts.length === 1 ? '' : 's'}. Resolve them, then continue.`
        : `${label} paused. Continue when ready.`,
    );
  }
  await reload();
  return outcome;
};
```

**Dialog host imperativo** — le azioni dei menu (doc 02) devono poter chiedere input senza che ogni
componente gestisca il proprio `useState` di modale:

```tsx
export interface DialogHost {
  open<T>(render: (resolve: (value: T | null) => void) => ReactNode): Promise<T | null>;
}

export function useDialogHost(): [DialogHost, ReactNode] {
  const [stack, setStack] = useState<{ id: number; node: ReactNode }[]>([]);
  const nextId = useRef(1);
  const host = useMemo<DialogHost>(
    () => ({
      open: <T,>(render: (resolve: (value: T | null) => void) => ReactNode) =>
        new Promise<T | null>((done) => {
          const id = nextId.current++;
          const resolve = (value: T | null) => {
            setStack((s) => s.filter((d) => d.id !== id));
            done(value);
          };
          setStack((s) => [...s, { id, node: render(resolve) }]);
        }),
    }),
    [],
  );
  return [
    host,
    <>
      {stack.map((d) => (
        <Fragment key={d.id}>{d.node}</Fragment>
      ))}
    </>,
  ];
}
```

Uso: `const mode = await dialogs.open<ResetMode>((resolve) => <ResetDialog commit={c} onResolve={resolve} />);`

**OperationBanner** — barra sopra il `<main>` quando `overview.operation` non è null:

```
⚠ Rebasing feature onto 3f2a1c9 — step 3 of 7 · 2 conflicts      [Abort] [Skip] [Continue]
```

- `Continue` disabilitato finché esistono file con `conflict` (tooltip: "Resolve 2 conflicts first").
- `Abort` chiede conferma (`confirmAction`) e spiega cosa ripristina.
- `Skip` solo per `rebase`, `cherry-pick`, `revert`, `am`.
- Per `merge`/`cherry-pick`/`revert`/`squash` il bottone primario porta al Working copy, dove il commit
  con messaggio precompilato chiude l'operazione (doc 07).

### 8. Test d'integrazione contro git reale

`process.ts` diventa iniettabile:

```ts
export type Runner = (command: string, args: readonly string[], options: RunOptions) => Promise<RunResult>;

let runner: Runner = (command, args, options) =>
  native.run(command, args, { cwd: options.cwd, env: options.env, stdin: options.input, timeoutMs: options.timeoutMs });

/** Tests swap in a Bun.spawn runner so the core runs against a real git in a temp folder. */
export function setRunner(next: Runner): void {
  runner = next;
}

export function run(command: string, args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  return runner(command, args, options);
}
```

`tests/integration/harness.ts` (nuovo): `setRunner` con `Bun.spawn`, patch di `native.readGitState` /
`native.pathExists` con implementazioni `node:fs` (l'oggetto `native` è il seam), e
`makeRepo(script)` che crea un repo temporaneo con `GIT_CONFIG_GLOBAL=/dev/null`,
`GIT_CONFIG_NOSYSTEM=1` e date fisse (`GIT_AUTHOR_DATE`, `GIT_COMMITTER_DATE`) per risultati
deterministici. Ogni test pulisce la cartella in `afterEach`. `bun test tests` li esegue già; la CI
release (`check`) va estesa con `bun test`.

### 9. Refresh

Resta il refresh su `focus` + dopo ogni azione. Un watcher del filesystem (crate `notify`, debounce
300 ms, ignorando `.git/objects`) è fuori scope qui: serve solo quando si modifica il repo da terminale
con la finestra visibile, e costa un thread per progetto aperto.

## Dove si tocca

| File                                  | Modifica                                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| `src/lib.rs`                          | `read_git_state` + registrazione                                                             |
| `web/core/native.ts`                  | `readGitState`                                                                               |
| `web/core/process.ts`                 | `setRunner`                                                                                  |
| `web/core/git.ts`                     | `NON_INTERACTIVE`, `gitRaw`, `parseStatus` (`conflict`, `head`), `readOverview` (+operation) |
| `web/core/errors.ts`                  | nuovo                                                                                        |
| `web/core/repoState.ts`               | nuovo: `parseOperation`, `sequencerStep`                                                     |
| `web/core/operations.ts`              | nuovo: `runStateful`, `assertIdle`, continue/abort/skip                                      |
| `web/core/capabilities.ts`            | nuovo                                                                                        |
| `web/core/service.ts`                 | cache gitDir, `commitCtx`, `gitVersion`, continue/abort/skip                                 |
| `web/shared/model.ts`, `api.ts`       | tipi e metodi sopra                                                                          |
| `web/ui/repo/*`                       | split di RepoView, RepoProvider, DialogHost, OperationBanner                                 |
| `tests/core/*`, `tests/integration/*` | nuovi test                                                                                   |

## Casi limite e trappole

- **Worktree collegati:** `MERGE_HEAD` & co. vivono nel git dir del worktree (`.git/worktrees/<n>`),
  non nel common dir. `--absolute-git-dir` restituisce quello giusto; non usare `--git-common-dir`.
- **`GIT_EDITOR=true` su Windows:** Git for Windows esegue l'editor tramite il proprio `sh`, quindi
  `true` esiste. Da verificare anche con MinGit (installazioni minimali) — se manca, ripiegare su `:`.
- **`core.editor` / `sequence.editor` nella config dell'utente:** le variabili d'ambiente hanno
  precedenza sulla config, quindi l'override è affidabile.
- **Hook che aprono prompt** (es. `commit-msg` interattivi): fuori dal nostro controllo; restano
  limitati da `GIT_TERMINAL_PROMPT=0` e falliscono, non bloccano.
- **Lettura di `MERGE_MSG`:** contiene righe di commento `#` (conflitti). Per precompilare la textarea,
  rimuovere le righe che iniziano con `#` _solo_ se `commit.cleanup` non è `verbatim`/`whitespace`.
- **Concorrenza:** due click veloci su "Merge" non devono lanciare due processi. `assertIdle` +
  bottoni disabilitati quando `busy`.

## Test

- `tests/core/repoState.test.ts`: `parseOperation` per merge, cherry-pick multiplo (sequencer/todo),
  rebase merge-backend (`msgnum`/`end`), rebase apply-backend, am, squash, nessuna operazione.
- `tests/core/git.test.ts`: `parseStatus` con ogni XY di conflitto e `branch.oid` (incluso `(initial)`).
- `tests/core/errors.test.ts`: un caso per ciascuna regola con stderr reali (copiati da git 2.43).
- `tests/core/capabilities.test.ts`: stringhe di versione Linux, Apple Git, Windows.
- `tests/integration/operations.test.ts`: merge con conflitto → `stopped` con path giusto; abort
  ripristina HEAD; continue con messaggio personalizzato → il commit ha quel messaggio.

## Checklist di completezza

- [ ] Nessuna chiamata a git nel core bypassa `gitRaw` (grep `run(ctx.gitPath` → 1 sola occorrenza).
- [ ] `gitNetwork` usa lo stesso ambiente `NON_INTERACTIVE` (più il timeout di 10 minuti).
- [ ] Un `pull` che va in conflitto mostra il banner "Merging…" con Abort funzionante.
- [ ] Riaprendo l'app durante un rebase interrotto da terminale, il banner compare.
- [ ] `commit`, e tutte le operazioni che creano commit, usano `commitCtx`.
- [ ] `read_git_state` rifiuta un percorso che non è un git dir e non legge nulla fuori dall'allowlist.
- [ ] `RepoView.tsx` < 120 righe dopo lo split; nessun comportamento visibile cambiato (screenshot prima/dopo con `--screenshot`).
- [ ] `bun run typecheck`, `bun test`, `cargo clippy -- -D warnings` puliti.
