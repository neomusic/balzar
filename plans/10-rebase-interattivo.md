# 10 — Rebase interattivo e "Edit history" (reword, squash, fixup, drop, riordino)

> **Priorità:** P1 · **Stima:** 4 giorni · **Dipende da:** 01, 02, 04, 09 · **Migliorato da:** 19 (undo)

Fork, Tower e GitKraken permettono di riscrivere la storia locale senza terminale: editor del rebase
interattivo con drag per riordinare, più azioni rapide dal menu del commit ("Squash into parent",
"Reword…", "Drop"). È la feature che più distingue un client grafico dalla CLI.

## Obiettivo

- **Azioni rapide** dal menu del commit (sottomenu "Edit history"): Reword…, Squash into parent,
  Fixup into parent, Drop…, Move up, Move down — eseguite senza mostrare l'editor.
- **Editor del rebase interattivo** ("Interactive rebase from here…"): lista dei commit, azione per
  riga (pick, reword, edit, squash, fixup, drop), riordino con drag o `Alt+↑/↓`, anteprima dei messaggi.
- Reword del commit HEAD = amend del messaggio (nessun rebase).
- Stesso motore per tutto: un **todo generato da Balzar** consegnato a git.

## Core

### Come si consegna il todo a git

`git rebase -i` genera il todo e invoca `GIT_SEQUENCE_EDITOR <file>`. Balzar sostituisce quel file con
il proprio. Serve un programma che copi un file su un altro **su tutti gli OS** e senza dipendere da
coreutils.

**Scelta: modalità helper del binario Balzar.** `src/main.rs`:

```rust
fn main() {
    // `balzar --sequence-editor <prepared todo> <git's todo>`: invoked by git, never by the user.
    if let Some(code) = balzar_lib::helper::run_from_args(std::env::args_os()) {
        std::process::exit(code);
    }
    balzar_lib::run()
}
```

`src/helper.rs` (nuovo):

```rust
use std::ffi::OsString;
use std::path::PathBuf;

/// Returns Some(exit code) when the process was started as a git helper; None to start the app.
pub fn run_from_args(args: impl IntoIterator<Item = OsString>) -> Option<i32> {
    let mut args = args.into_iter().skip(1);
    if args.next()?.to_str()? != "--sequence-editor" {
        return None;
    }
    let (Some(source), Some(target)) = (args.next().map(PathBuf::from), args.next().map(PathBuf::from)) else {
        return Some(2);
    };
    // Only todos Balzar wrote itself, from its own data folder, are accepted.
    if !source.components().any(|c| c.as_os_str() == "rebase-todos") {
        return Some(2);
    }
    match std::fs::copy(&source, &target) {
        Ok(_) => Some(0),
        Err(e) => {
            eprintln!("balzar: cannot write rebase todo: {e}");
            Some(1)
        }
    }
}
```

Comando Tauri `helper_command()` che restituisce `std::env::current_exe()`; in TS:

```ts
/** GIT_SEQUENCE_EDITOR runs through Git's sh: quote the exe (macOS bundle paths contain spaces) and use forward slashes on Windows. */
async function sequenceEditorEnv(id: string, todoText: string): Promise<Env> {
  const exe = shPath(await native.helperCommand());
  const todo = shPath(await native.writeAppFile(`rebase-todos/${id}/todo.txt`, todoText));
  return { GIT_SEQUENCE_EDITOR: `${shQuote(exe)} --sequence-editor ${shQuote(todo)}` };
}
```

(`shPath`/`shQuote` esistono in `web/core/identity.ts`: spostarli in `platform.ts` ed esportarli.)

Alternative scartate: `GIT_SEQUENCE_EDITOR="cp '<file>'"` (manca `cp` in alcune installazioni Git per
Windows come MinGit); scrivere direttamente `.git/rebase-merge/git-rebase-todo` dopo un `--exec`
fittizio (dettaglio interno di git, fragile). Il binario con `windows_subsystem = "windows"` funziona
come processo figlio senza console: git aspetta solo il codice d'uscita.

### Modello del piano

```ts
export type TodoAction = 'pick' | 'reword' | 'edit' | 'squash' | 'fixup' | 'drop';

export interface TodoEntry {
  sha: string;
  action: TodoAction;
  /** reword, or the final message of a squash group (set on the group's first commit). */
  message?: string;
}

export interface RebasePlan {
  /** Commit the edited range sits on (exclusive); its parent-less case uses --root. */
  base: string | null;
  /** Oldest first, as git applies them. */
  entries: TodoEntry[];
  updateRefs: boolean;
  autostash: boolean;
}
```

Validazione (pura): la prima voce non può essere `squash`/`fixup`; nessun merge commit nel range
(il v1 non supporta `--rebase-merges` nell'editor — rifiutare con spiegazione e lasciare il rebase
normale del doc 09); tutte le `sha` appartengono al range `base..HEAD`; nessuna duplicata.

### Generazione del todo

I messaggi personalizzati non passano dall'editor di git (che è `true`): si usa `exec` subito dopo il
commit interessato.

```ts
export function renderTodo(plan: RebasePlan, messageFile: (index: number) => string): string {
  const lines: string[] = [];
  plan.entries.forEach((entry, i) => {
    const action = entry.action === 'reword' ? 'pick' : entry.action;
    lines.push(`${action} ${entry.sha}`);
    const next = plan.entries[i + 1];
    const endsSquashGroup =
      (entry.action === 'squash' || entry.action === 'fixup') && next?.action !== 'squash' && next?.action !== 'fixup';
    const custom = entry.action === 'reword' ? entry.message : endsSquashGroup ? groupMessage(plan.entries, i) : undefined;
    if (custom !== undefined) {
      // `--only` with no paths amends the message alone; --no-verify: hooks already ran when the commit was made.
      lines.push(`exec git commit --amend --only --no-verify --allow-empty -F ${shQuote(shPath(messageFile(i)))}`);
    }
  });
  return `${lines.join('\n')}\n`;
}
```

- `groupMessage`: il messaggio scelto dall'utente per il gruppo squash (default: messaggi
  concatenati separati da riga vuota, come fa git; per `fixup` il messaggio del primo commit del gruppo).
- I file dei messaggi stanno in `rebase-todos/<id>/msg-<n>.txt` (stessa cartella app, puliti a fine
  operazione).
- `exec` gira con `GIT_EDITOR=true` ereditato: nessun editor. La firma usa l'env di `commitCtx`.

### Esecuzione

```ts
async interactiveRebase(projectId, plan) {
  const gitDir = await gitDirOf(projectId);
  await assertIdle(gitDir);
  validatePlan(plan);
  const ctx = await commitCtx(projectId);
  const id = crypto.randomUUID();
  const messages = await writeMessages(id, plan);       // app-data/rebase-todos/<id>/msg-<n>.txt
  const env = await sequenceEditorEnv(id, renderTodo(plan, (i) => messages[i]!));
  const args = ['rebase', '--interactive', '--no-autosquash', '--reschedule-failed-exec',
    ...(plan.autostash ? ['--autostash'] : ['--no-autostash']),
    ...(plan.updateRefs ? ['--update-refs'] : []),
    ...(plan.base ? ['--end-of-options', plan.base] : ['--root'])];
  // Message files must outlive a stop (conflict, edit): they are removed when the rebase is over, not here.
  return runStateful({ ...ctx, env: { ...ctx.env, ...env } }, gitDir, args);
}
```

Verificato su Git 2.43 con `GIT_SEQUENCE_EDITOR="cp '<todo>'"` (equivalente dell'helper): un todo
`pick c2` + `exec git commit --amend --only --no-verify --allow-empty -F msg.txt` + `pick c3` produce
`c1 | reworded c2 | c3`.

`--no-autosquash` esplicito: con `rebase.autoSquash=true` git riordinerebbe i `fixup!` per conto suo,
ma il todo viene comunque sostituito; l'opzione evita sorprese se un giorno si legge il todo generato.

Pulizia di `rebase-todos/<id>` quando `parseOperation` non riporta più un rebase (hook nel reload) o
all'avvio per cartelle più vecchie di 7 giorni.

### Azioni rapide = piani pre-costruiti

| Azione             | Piano (range = `parent(target)..HEAD`, o `parent(parent)` per squash/fixup) |
| ------------------ | --------------------------------------------------------------------------- |
| Reword…            | HEAD → `git commit --amend --only -F -`; altrimenti `reword` sul target     |
| Squash into parent | target → `squash`, messaggio = dialog precompilato con entrambi             |
| Fixup into parent  | target → `fixup`                                                            |
| Drop…              | target → `drop` (conferma con subject)                                      |
| Move up / down     | scambia target con il vicino nell'ordine                                    |

Condizioni (calcolate dai dati della history): il target è sulla catena **first-parent** di HEAD,
nessun merge tra target e HEAD, non detached, nessuna operazione in corso.

## UI

### Editor — `web/ui/repo/rebase/InteractiveRebase.tsx`

Vista a pieno pannello (non modale: può essere lunga), aperta da "Interactive rebase from here…":

```
Interactive rebase of feature/login — 6 commits on top of 9e8d7c6 (main)
⚠ 2 commits are already on origin/feature/login: you'll need to force-push.

 ⠿  [pick  ▾]  a1b2c3d  Add session refresh
 ⠿  [squash▾]  b2c3d4e  fix typo                 ┐ combined message:
 ⠿  [squash▾]  c3d4e5f  more fixes               ┘ [ Add session refresh … ]
 ⠿  [reword▾]  d4e5f6a  wip  →  [ Handle expired refresh tokens ]
 ⠿  [drop  ▾]  e5f6a7b  debug logging            (strikethrough)
 ⠿  [pick  ▾]  f6a7b8c  Update docs

 [x] Stash my changes during the rebase   [x] Also move stacked branches (2)
                                   [Cancel]  [Rebase 6 commits]
```

- Ordine: **dal più vecchio in alto** (ordine di git) con etichetta "Oldest first", perché i gruppi
  squash si leggono dall'alto verso il basso. La History resta newest-first; l'inversione è dichiarata.
- Riordino: drag sulla maniglia ⠿ (infrastruttura doc 04 in modalità lista) e `Alt+↑/↓`.
- Scorciatoie per riga: `p` `r` `e` `s` `f` `d` come in git.
- Validazione live: squash in prima riga evidenziato in rosso con motivo; bottone disabilitato.
- Messaggi: textarea che si apre sotto il gruppo squash o il reword; contatori 50/72 riusando
  `checkMessage` di `web/shared/defaults.ts`.

### Punti d'ingresso

Menu commit → "Edit history ▸ …" e "Interactive rebase from here…"; barra menu Branch → Interactive
Rebase… (chiede la base con RefPicker, default: upstream o merge-base con il branch principale).

## Casi limite e trappole

- **Range con merge commit:** rifiutato nell'editor v1 (con alternativa "Rebase without editing").
- **Commit root nel range** (`base === null`): `--root`; drop del root ammesso solo se non è l'unico.
- **`edit`:** il rebase si ferma (banner "Paused at … — make your changes, commit with Amend, then
  Continue"); il checkbox Amend del Working copy è preselezionato.
- **Conflitti durante il riordino:** comuni e attesi → flusso doc 07; Abort ripristina tutto.
- **`exec` fallito** (firma rifiutata, 1Password bloccato): senza opzioni, `rebase --continue` **non**
  ri-esegue l'exec fallito e il messaggio personalizzato andrebbe perso in silenzio. Per questo
  `--reschedule-failed-exec`: l'exec fallito torna in testa al todo e Continue lo ritenta (verificato
  su 2.43). Il banner mostra "Message update failed: <stderr>" con Continue/Abort.
- **Repository con `core.commentChar`/`commit.cleanup` personalizzati:** il messaggio arriva da file
  con `-F`, la cleanup di default rimuove righe `#`: avvisare se un messaggio contiene righe che
  iniziano con il commentChar.
- **Pubblicati:** come doc 09 — avviso e push forzato con lease dopo.

## Test

- `renderTodo`: pick semplice; reword → `pick` + `exec`; gruppo squash di 3 con messaggio solo dopo
  l'ultimo; fixup senza messaggio personalizzato → nessun `exec`; quoting di path con spazi e apici.
- `validatePlan`: squash in testa, sha fuori range, duplicati, merge nel range.
- Rust: `helper::run_from_args` rifiuta sorgenti fuori da `rebase-todos`, copia correttamente.
- Integrazione (con il binario helper sostituito da uno script di test equivalente): riordino di 3
  commit → ordine atteso; squash con messaggio personalizzato; reword non-HEAD; drop; edit → stop →
  amend → continue; conflitto da riordino → abort riporta HEAD a `ORIG_HEAD`.

## Checklist di completezza

- [ ] Ogni azione rapida produce lo stesso risultato del comando CLI equivalente.
- [ ] Nessun editor di git si apre mai (todo e messaggi sempre forniti da Balzar).
- [ ] File temporanei in `rebase-todos` rimossi a operazione conclusa o abortita.
- [ ] I commit riscritti sono firmati se l'identità firma.
- [ ] Avviso pubblicati + force-with-lease suggerito al push.
- [ ] Funziona su macOS (path del bundle con spazi), Windows (backslash), Linux.
