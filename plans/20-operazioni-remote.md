# 20 — Operazioni remote avanzate: push/pull/fetch con opzioni, force-with-lease, progresso e annullamento

> **Priorità:** P1 · **Stima:** 3,5 giorni · **Dipende da:** 01, 02 · **DnD:** 04

## Stato attuale e problemi concreti

- `push` imposta l'upstream **sempre su `origin`** (`pushArgs`): un repository senza `origin` (o con
  il fork in `origin` e il repo ufficiale in `upstream`) non può fare il primo push.
- `networkCtx` sceglie l'account dall'URL di **`origin`** anche quando l'operazione riguarda un altro
  remote: token e chiave SSH possono essere quelli sbagliati.
- Nessun force push: dopo un rebase (doc 09/10) l'utente deve andare al terminale.
- Nessun push/pull/fetch verso un remote o branch scelto; nessuna cancellazione di branch/tag remoti.
- `run_process` restituisce l'output solo alla fine: un clone o un push di minuti non mostra
  progresso, e non si può annullare (timeout fisso di 10 minuti).

## Remote e account corretti

```ts
async function networkCtx(projectId: string, remote: string): Promise<GitContext> {
  const project = store.project(projectId);
  const ctx = repoCtx(projectId);
  const remoteUrl = (await git(ctx, ['remote', 'get-url', '--', remote], { allowFailure: true })).trim();
  // The project's pinned account wins only when it actually serves this remote's host.
  const pinned = project.accountId ? store.account(project.accountId) : undefined;
  const account = pinned && accountMatchesUrl(pinned, remoteUrl) ? pinned : accountForUrl(store.accounts, remoteUrl);
  return { ...ctx, env: await authEnv(identityFor(project), account) };
}
```

Il remote di default per fetch/pull/push è quello dell'upstream del branch corrente
(`git rev-parse --abbrev-ref @{upstream}` → prefisso), poi `remote.pushDefault`, poi `origin`, poi
l'unico remote esistente; se ce ne sono più di uno e nessuna regola decide → dialog.

## Push

### Opzioni

```ts
export interface PushOptions {
  remote: string;
  /** Local branch to push; defaults to the current one. */
  branch: string;
  /** Remote branch name; defaults to the upstream's name or the local name. */
  remoteBranch?: string;
  setUpstream: boolean;
  force: 'none' | 'with-lease';
  tags: boolean;
}

export function pushArgs(options: PushOptions, expected?: string): string[][] {
  const refspec = `refs/heads/${options.branch}:refs/heads/${options.remoteBranch ?? options.branch}`;
  const lease =
    options.force === 'with-lease'
      ? // Explicit expected value: "overwrite only if the remote is still where I last saw it".
        [`--force-with-lease=refs/heads/${options.remoteBranch ?? options.branch}${expected ? `:${expected}` : ''}`, '--force-if-includes']
      : [];
  const push = [
    'push',
    '--progress',
    '--porcelain',
    ...(options.setUpstream ? ['--set-upstream'] : []),
    ...lease,
    '--',
    options.remote,
    refspec,
  ];
  return options.tags ? [push, ['push', '--progress', '--', options.remote, '--tags']] : [push];
}
```

- **Mai `--force` nudo.** `--force-with-lease` con valore atteso esplicito = SHA del ref
  remote-tracking letto prima del push; `--force-if-includes` (Git ≥ 2.30) protegge dal caso in cui un
  fetch in background abbia aggiornato il ref remoto senza che l'utente l'abbia integrato.
- `--porcelain` rende l'esito parsabile (`!` rejected, `+` forced, `=` up to date) per messaggi
  precisi: "Rejected: origin/main has commits you don't have. Pull first, or force-push if you
  rewrote history."
- I test esistenti in `tests/core/commands.test.ts` vanno aggiornati alla nuova firma.

### UI

- Toolbar **Push**: comportamento rapido invariato (branch corrente → suo upstream o remote di
  default con `--set-upstream`), ma:
  - se il branch è stato riscritto (rebase/amend/reset: upstream non antenato di HEAD) il bottone
    diventa **Force push** con badge, e chiede conferma mostrando i commit remoti che verranno
    sovrascritti (`git log HEAD..@{upstream}`);
  - se il push viene rifiutato per non-fast-forward, il toast offre "Pull" e (se c'è stata
    riscrittura locale) "Force push with lease".
- **PushDialog** (barra menu Repository → Push…, menu branch "Push _b_ to…", DnD branch → remote):
  remote, branch remoto (con autocompletamento dai remote-tracking), set upstream, include tags,
  force with lease (checkbox con avviso rosso).

### Branch e tag remoti

| Azione               | Comando                                                                         |
| -------------------- | ------------------------------------------------------------------------------- |
| Delete remote branch | `git push --porcelain -- <remote> --delete refs/heads/<b>`                      |
| Push tag             | `git push -- <remote> refs/tags/<t>`                                            |
| Delete remote tag    | `git push -- <remote> --delete refs/tags/<t>`                                   |
| Rename remote branch | push del nuovo nome con upstream + delete del vecchio (dialog dedicato, doc 14) |

Conferma sempre per le cancellazioni remote ("This deletes _feature/x_ on origin for everyone").

## Pull e fetch

```ts
export interface PullOptions {
  remote: string;
  branch: string;
  mode: 'merge' | 'rebase' | 'ff-only';
  autostash: boolean;
}
// git pull --progress --no-edit [--rebase|--no-rebase|--ff-only] [--autostash] -- <remote> <branch>
```

- Il risultato passa da `runStateful` (doc 01): conflitti → banner `merge` o `rebase`.
- Default da Settings (`pullRebase`); `PullDialog` per scegliere remote/branch/modalità una tantum.
- **Fetch**: toolbar = fetch del remote di default (o `--all` secondo Settings); menu remote "Fetch
  _remote_"; "Prune" (`git fetch --prune -- <remote>`); "Fetch all".
- **Fast-forward di un branch locale non corrente** dal suo upstream senza checkout (menu branch):
  `git fetch -- <remote> refs/heads/<rb>:refs/heads/<b>` (rifiuta non-ff e branch checked out:
  stessa garanzia del doc 06).
- Shallow clone: "Fetch full history" → `git fetch --unshallow`.

## Progresso in streaming e annullamento (Rust)

`run_process` attende la fine del processo. Per le operazioni di rete serve un comando nuovo che
emette l'output mentre arriva e che si può interrompere. Tauri 2 offre i **Channel** per lo streaming
verso il frontend.

`src/lib.rs`:

```rust
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum ProcessEvent {
    Stderr { chunk: String },
    Stdout { chunk: String },
}

#[derive(Default)]
struct Running(std::sync::Mutex<HashMap<String, tokio::sync::oneshot::Sender<()>>>);

#[tauri::command]
async fn run_process_streaming(
    running: State<'_, Running>,
    id: String,
    program: String,
    args: Vec<String>,
    cwd: Option<String>,
    env: HashMap<String, String>,
    timeout_ms: Option<u64>,
    on_event: tauri::ipc::Channel<ProcessEvent>,
) -> CommandResult<ProcessOutput> {
    let (cancel_tx, cancel_rx) = tokio::sync::oneshot::channel();
    running.0.lock().map_err(err)?.insert(id.clone(), cancel_tx);
    let result = spawn_and_stream(program, args, cwd, env, timeout_ms, on_event, cancel_rx).await;
    running.0.lock().map_err(err)?.remove(&id);
    result
}

#[tauri::command]
fn cancel_process(running: State<'_, Running>, id: String) -> CommandResult<bool> {
    Ok(running.0.lock().map_err(err)?.remove(&id).map(|tx| tx.send(()).is_ok()).unwrap_or(false))
}
```

`spawn_and_stream`: legge stdout e stderr in due task con `BufReader` a blocchi (non per riga: git
aggiorna il progresso con `\r` senza `\n`), inoltra i chunk sul channel, accumula l'output completo
come oggi, e fa `tokio::select!` tra fine processo, timeout e cancellazione. Alla cancellazione:
`child.kill()` (con `kill_on_drop(true)` già in uso). Su Windows `kill` termina `git.exe` ma non
sempre i figli (`git-remote-https`, `ssh`): usare un **Job Object** (crate `windows`/`win32job`) con
`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, altrimenti restano processi orfani che tengono lock nel repo.

TS: `native.runStreaming(id, program, args, options, onEvent)` e `native.cancelProcess(id)`;
`gitNetwork` passa a questa variante.

### Parser del progresso (puro)

```ts
/** "Receiving objects:  45% (450/1000), 1.20 MiB | 2.40 MiB/s" → { phase, percent, detail }. */
export function parseProgress(chunk: string): GitProgress | null {
  const last = chunk
    .split(/[\r\n]/)
    .filter(Boolean)
    .at(-1);
  const match = last && /^(?:remote: )?([A-Za-z ]+):\s+(\d+)% \(([^)]*)\)(?:,\s*(.*))?/.exec(last);
  return match
    ? { phase: match[1]!.trim(), percent: Number(match[2]), counts: match[3]!, detail: match[4]?.replace(/, done\.?$/, '') }
    : null;
}
```

Fasi pesate per una barra unica (Counting 5%, Compressing 10%, Receiving/Writing 70%, Resolving 15%).

### UI del progresso

Pannello "Activity" non modale in basso a destra (sostituisce lo spinner generico della toolbar per
le operazioni di rete): nome operazione, fase, barra, velocità, bottone **Cancel**. Clone dalla
schermata Repositories usa lo stesso pannello. Dopo una cancellazione di fetch/clone: pulizia di un
clone parziale (cartella creata da Balzar e non registrata come progetto) previa conferma.

## Casi limite e trappole

- **Credenziali per il remote giusto**: test con due remote su host diversi e due account.
- **`push.default`, `push.autoSetupRemote` dell'utente:** il refspec esplicito rende il comportamento
  indipendente dalla config.
- **Hook `pre-push`** lenti o che falliscono: il loro output arriva su stderr e va mostrato per
  intero nel pannello (non solo le ultime due righe come fa oggi `network` in `RepoView.tsx`).
- **Annullare un push a metà:** il server può aver già aggiornato il ref; dopo un cancel fare un
  `git fetch` del remote per riallineare i ref di tracking e dirlo all'utente.
- **Proxy/HTTP 401**: messaggi classificati ("Authentication failed for origin — check the token of
  account _X_") con link all'account.

## Test

- `pushArgs`: refspec esplicito, lease con e senza valore atteso, `--force-if-includes`, tags.
- `parseProgress`: righe reali di clone/fetch/push, prefisso `remote:`, `\r` multipli in un chunk.
- Integrazione con remote bare locale: primo push senza `origin` (remote chiamato `upstream`);
  force-with-lease rifiutato quando il remote è avanzato; delete remote branch; pull in conflitto →
  `stopped`; fast-forward di branch non corrente.
- Rust: cancellazione termina il processo (test con `sleep` / `ping -n` su Windows) e rimuove l'id.

## Checklist di completezza

- [ ] Nessuna operazione di rete presuppone `origin`.
- [ ] Account e chiave scelti in base al remote dell'operazione.
- [ ] Force push solo con lease, sempre con conferma e lista commit sovrascritti.
- [ ] Progresso visibile e annullabile per clone, fetch, pull, push.
- [ ] Nessun processo orfano dopo una cancellazione su Windows.
