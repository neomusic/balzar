# 19 — Undo delle operazioni e reflog

> **Priorità:** P1 · **Stima:** 3 giorni · **Dipende da:** 01 · **Usato da:** 05, 06, 08, 13, 14, 15, 16

GitKraken e Tower hanno un **Undo** (⌘Z / ⌥⌘Z) che annulla l'ultima operazione Git: commit, merge,
reset, checkout, cancellazione di branch, discard. È ciò che rende sicuro il drag & drop "senza
conferma" (doc 04/08). Balzar non ha undo, e non mostra il reflog, cioè l'unico posto da cui un utente
esperto recupera un errore.

## Decisione: journal delle operazioni di Balzar + vista reflog

- **Undo** = journal in memoria (per progetto, ultimi 20 passi) delle operazioni fatte **da Balzar**,
  ciascuna con lo stato necessario per invertirla. Non si deducono le operazioni dal reflog: il reflog
  non distingue un reset da un rebase in modo affidabile, e non contiene le modifiche non committate.
- **Reflog** = vista in sola lettura (con azioni) per tutto il resto, comprese le operazioni fatte da
  terminale.

## Journal

### Tipi (`web/core/undo.ts`)

```ts
export type UndoStep =
  | { kind: 'move-head'; label: string; branch: string | null; before: string; after: string } // commit, amend, merge, cherry-pick, revert, reset, rebase
  | { kind: 'move-ref'; label: string; ref: string; before: string | null; after: string | null } // branch create/delete/force, cherry-pick into other branch
  | { kind: 'checkout'; label: string; before: { branch: string | null; sha: string } }
  | { kind: 'restore-worktree'; label: string; snapshot: string; paths: string[] | null } // discard, hard reset: `git stash create` commit
  | { kind: 'restore-patch'; label: string; patchFile: string; target: 'index' | 'worktree' } // partial discard/stage (doc 16)
  | { kind: 'restore-stash'; label: string; sha: string; message: string }; // stash drop/pop

export interface UndoEntry {
  id: string;
  at: string;
  steps: UndoStep[];
  repoHeadAfter: string;
}
```

Un'operazione può produrre più passi (un reset hard = `restore-worktree` + `move-head`): si annullano
in ordine inverso.

### Registrazione

Il service avvolge le operazioni mutanti:

```ts
async function recorded<T>(projectId: string, label: string, capture: () => Promise<UndoStep[]>, action: () => Promise<T>): Promise<T> {
  const before = await capture(); // e.g. HEAD sha + branch, `git stash create`, ref value
  const result = await action();
  if (!isStopped(result)) journal(projectId).push({ id: uuid(), at: now(), steps: before, repoHeadAfter: await headSha(projectId) });
  return result;
}
```

- `git stash create` (verificato su 2.43): crea un commit con lo stato di index + working tree
  **senza modificare nulla** e senza aggiungerlo alla lista stash. Prima di un discard o di un reset
  hard si salva quello SHA → l'undo fa `git stash apply --index <sha>`.
- `stash create` non include i file **non tracciati**, che il discard cancella con `git clean`. Per
  quelli si usa un index temporaneo, senza toccare quello dell'utente né scrivere file da Rust:

  ```ts
  /** Snapshot of untracked files as a commit: restorable with `git restore --source=<sha> --worktree -- <paths>`. */
  async function snapshotUntracked(ctx: GitContext, gitDir: string, paths: string[]): Promise<string> {
    const env = { ...ctx.env, GIT_INDEX_FILE: joinPath(gitDir, `balzar-undo-${crypto.randomUUID()}.index`) };
    try {
      await git({ ...ctx, env }, ['add', '--force', '--', ...paths]); // writes the blobs, fills the temp index only
      const tree = (await git({ ...ctx, env }, ['write-tree'])).trim();
      // --no-gpg-sign: an internal snapshot must never trigger a 1Password signing prompt.
      return (await git(ctx, ['commit-tree', '--no-gpg-sign', '-m', 'Balzar undo snapshot', tree])).trim();
    } finally {
      await native.removeGitDirFile(env.GIT_INDEX_FILE); // tiny Rust command scoped to the git dir, like read_git_state
    }
  }
  ```

  L'undo usa `git restore --source=<sha> --worktree -- <paths>`, che ricrea i file senza toccare l'index
  (Git ≥ 2.23). `--force` serve per i file ignorati che l'utente ha scelto esplicitamente di
  cancellare.

- **Protezione dal garbage collector:** gli SHA del journal non sono raggiungibili da ref; `git gc`
  li potrebbe eliminare (di default dopo 2 settimane, `gc.pruneExpire`). Per i passi con snapshot si
  crea un ref `refs/balzar/undo/<id>` (invisibile in sidebar perché fuori da `refs/heads|remotes|tags`)
  e lo si cancella quando il passo esce dal journal o all'apertura del progetto per quelli più vecchi
  di 7 giorni.

### Annullamento

```ts
async undo(projectId: string): Promise<string /* label */> {
  const entry = journal(projectId).peek();
  if (!entry) throw new Error('Nothing to undo');
  await assertIdle(gitDir);
  // Refuse when the repository moved on outside Balzar since the step was recorded: undoing would discard that work.
  if ((await headSha(projectId)) !== entry.repoHeadAfter) throw new Error('The repository changed since this action. Use the reflog instead.');
  for (const step of [...entry.steps].reverse()) await revertStep(projectId, step);
  journal(projectId).pop();
  return entry.steps[0]!.label;
}
```

| Passo              | Inversione                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------- |
| `move-head`        | `git reset --keep <before>` (rifiuta se perderebbe modifiche locali successive)                      |
| `move-ref`         | `git update-ref <ref> <before> <after>` (CAS: fallisce se il ref è cambiato) / `-d` se `before` null |
| `checkout`         | `switchTo` (doc 05) verso branch o SHA precedente                                                    |
| `restore-worktree` | `git stash apply --index <snapshot>`                                                                 |
| `restore-patch`    | `git apply [--cached] <patchFile>`                                                                   |
| `restore-stash`    | `git stash store -m <message> <sha>`                                                                 |

`update-ref` con il valore atteso (terzo argomento) rende l'undo **atomico e sicuro**: se il branch è
stato spostato da qualcun altro, l'operazione fallisce invece di sovrascrivere.

Redo: fuori scope v1 (raro, e raddoppia la complessità).

### Operazioni non annullabili (dichiarate)

Push, fetch, eliminazione di branch remoti, creazione di PR: effetti sul server. Il toast di queste
operazioni non mostra Undo; la voce di menu "Undo" mostra l'etichetta dell'ultima operazione
annullabile o è disabilitata.

## Vista reflog

`View` `{ kind: 'reflog'; ref: 'HEAD' | string }` dalla barra menu (Repository → Reflog) e dal menu
branch ("Show reflog").

```ts
reflog(projectId: string, ref: string, limit: number): Promise<ReflogEntry[]>;
// git reflog show --format=%H%x1f%gd%x1f%gs%x1f%ci%x1f%s -n<limit> <ref>
export interface ReflogEntry { sha: string; selector: string; action: string; date: string; subject: string }
```

Lista: "2 h ago · reset: moving to HEAD~3 · a1b2c3d Add session refresh". Azioni per voce: Checkout
(detached, doc 05), Create branch here… (doc 14), Reset _current_ to here… (doc 13), Cherry-pick
(doc 08), Compare with HEAD (doc 12). È l'"undo universale" per esperti.

## UI

- Barra menu Edit → "Undo _Cherry-pick 3 commits_" `CmdOrCtrl+Alt+Z` (doc 03; non ⌘Z, che serve ai
  campi di testo).
- Toast di successo con bottone **Undo** per 8 s (il componente toast attuale è solo testo: aggiungere
  `action?: { label: string; run(): void }` al tipo `Toast` in `web/ui/context.tsx`).
- Dopo un undo: toast "Undid _Reset main to 3f2a1c9_".

## Casi limite e trappole

- **Journal in memoria:** si perde alla chiusura dell'app; i ref `refs/balzar/undo/*` si puliscono
  all'apertura successiva. Persisterlo su disco non vale la complessità (gli SHA restano nel reflog).
- **Commit firmati:** l'undo di un commit lo rimuove, non lo "ri-firma" — nessun problema.
- **Undo di un merge con conflitti risolti a mano:** è un `move-head`; il lavoro di risoluzione è nel
  commit di merge che si rimuove. Messaggio di conferma: "This removes the merge commit and your
  conflict resolutions."
- **Worktree collegati:** `refs/balzar/undo` è condiviso tra worktree; l'id univoco evita collisioni.

## Test

- Integrazione per ogni tipo di passo: esegui → undo → stato identico (SHA HEAD, `git status`
  porcelain, contenuto file, lista stash).
- Undo rifiutato quando HEAD è cambiato da "terminale" (commit fatto con `git` diretto nel test).
- `update-ref` CAS: ref spostato nel frattempo → errore, nessuna modifica.
- Pulizia ref `refs/balzar/undo` all'apertura.

## Checklist di completezza

- [ ] Ogni operazione locale mutante di Balzar è annullabile, o dichiara di non esserlo.
- [ ] Nessun undo può distruggere lavoro fatto dopo l'operazione (verifica `repoHeadAfter`, CAS, `reset --keep`).
- [ ] Discard e reset hard recuperabili.
- [ ] Vista reflog con azioni di recupero.
- [ ] Nessun ref `refs/balzar/*` dimenticato (pulizia verificata).
