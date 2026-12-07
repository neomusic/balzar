# 22 — Worktree, submodule, Git LFS

> **Priorità:** P3 · **Stima:** 3 giorni complessivi · **Dipende da:** 01, 02, 20

Funzioni presenti in Fork, Tower e GitKraken che diventano necessarie appena si apre un repository
"reale" di un'azienda. Oggi Balzar le ignora del tutto: un submodule appare come file modificato
incomprensibile, un file LFS non scaricato come un puntatore di testo.

## Worktree

### Perché

Lavorare su due branch contemporaneamente (hotfix mentre una feature è a metà) senza stash. Il doc 08
usa già worktree temporanei; questo documento li rende una funzione per l'utente.

### Core

```ts
listWorktrees(projectId: string): Promise<Worktree[]>;
addWorktree(projectId: string, input: { path: string; branch: string; createBranch?: { startPoint: string } }): Promise<Project>;
removeWorktree(projectId: string, path: string, force: boolean): Promise<void>;

export interface Worktree { path: string; head: string; branch: string | null; locked: boolean; prunable: boolean; main: boolean }
```

- Lista: `git worktree list --porcelain -z` (blocchi `worktree <path>`, `HEAD <sha>`, `branch
refs/heads/x` | `detached`, `locked [reason]`, `prunable [reason]`). Parser puro.
- **Escludere** i worktree temporanei di Balzar (`<common-dir>/balzar/worktrees/*`, doc 08).
- Aggiunta: `git worktree add [-b <new>] -- <path> <branch|start>`; il nuovo worktree viene
  **registrato come progetto** (stessa identità e account del progetto padre: altrimenti un commit
  nel worktree userebbe un'altra identità) e aperto.
- Rimozione: `git worktree remove [--force] -- <path>` + rimozione del progetto collegato.

### UI

Gruppo "Worktrees" in sidebar (se > 1): nome cartella + branch; azioni Open, Reveal, Remove…, Lock.
Menu branch: "Check out in new worktree…" (dialog: cartella, default `<repo>-<branch>` accanto al
repository). Il progetto worktree mostra un badge "worktree of _repo_" nella lista Repositories.

### Trappole

- `.git` del worktree è un **file**: controllare che `isRepository`/`topLevel` funzionino (sì, usano
  `rev-parse`) e che il comando `append_ignore_rule` del doc 02 risolva `info/exclude` via
  `--git-path`.
- Un branch non può essere checked out in due worktree: errore `branch-checked-out-elsewhere`
  (doc 01) con il path.

## Submodule

### Core

```ts
listSubmodules(projectId: string): Promise<Submodule[]>;
updateSubmodules(projectId: string, options: { init: boolean; recursive: boolean; paths?: string[] }): Promise<string>;

export interface Submodule { path: string; name: string; url: string; recorded: string; current: string | null; state: 'ok' | 'modified' | 'uninitialized' | 'conflict' }
```

- Lista: `git submodule status --recursive` (prefissi `-` non inizializzato, `+` SHA diverso da quello
  registrato, `U` conflitto) + `git config -f .gitmodules --get-regexp '^submodule\..*\.(path|url)$'`.
- Update: `git submodule update --progress [--init] [--recursive] -- <paths>` via `gitNetwork`
  (rete: account del submodule per host, doc 20).
- `parseStatus` già vede i submodule come entry `1`/`2` con il campo `sub` (`S<c><m><u>`):
  estrarlo (`N...` = non submodule) e marcare `FileChange.submodule = { commitChanged, modified, untracked }`
  invece di mostrarli come file normali.

### UI

- Gruppo "Submodules" in sidebar con stato; doppio click = apre il submodule come progetto (stessa
  identità del padre, con possibilità di cambiarla).
- Nel Working copy un submodule modificato mostra "Submodule _lib/x_: 3a2b… → 9f8e…" invece di un diff
  vuoto; azioni "Open submodule", "Update to recorded commit".
- Dopo checkout/pull/merge/reset che cambiano SHA registrati (docs 05, 06, 13, 20): toast "Submodules
  changed — Update" se `submodule.recurse` non è attivo.

## Git LFS

### Core

- Rilevamento: `.gitattributes` con `filter=lfs` (`git check-attr filter -- <path>` per i file
  mostrati) e presenza del comando (`git lfs version`, cache come la versione di git, doc 01).
- Se il repo usa LFS e `git lfs` manca: banner persistente "This repository uses Git LFS but it is
  not installed" con link alla pagina di installazione; diff dei file LFS mostrati come puntatori
  ("version https://git-lfs.github.com/spec/v1 …") con spiegazione.
- Con LFS installato: i diff dei file LFS sono puntatori → mostrare "LFS object changed (12.4 MB →
  13.1 MB)" leggendo `size` dal puntatore; `git lfs pull` / `git lfs fetch` nel menu Repository.
- Autenticazione: `git lfs` usa le credenziali di git; l'header `http.<origin>.extraHeader` iniettato
  da Balzar (MECHANICS.md) vale anche per le richieste LFS allo stesso origin. Verificare con GitHub e
  GitLab: alcuni server LFS stanno su un host diverso (es. `github-cloud.githubusercontent.com` per i
  download): lì l'header non deve finire, e va bene così (l'API batch restituisce URL firmati).

### Trappole

- `GIT_LFS_SKIP_SMUDGE=1` nei worktree temporanei (doc 08) evita download inutili.
- Le patch (doc 11) di file LFS contengono il puntatore, non il contenuto: corretto, va detto nel
  dialog.

## Test

- Parser `worktree list --porcelain -z`, `submodule status` (tutti i prefissi), campo `sub` di
  `status --porcelain=v2`.
- Integrazione: add/remove worktree con progetto registrato e identità ereditata; submodule locale
  (repo bare come URL) → uninitialized → update --init → ok → commit nel submodule → `+`.

## Checklist di completezza

- [ ] I worktree temporanei di Balzar non compaiono mai all'utente.
- [ ] Nessun submodule mostrato come file "vuoto" o incomprensibile.
- [ ] Repository LFS riconosciuti, con avviso chiaro se LFS manca.
- [ ] Identità coerente tra repository padre, worktree e submodule aperti come progetti.
