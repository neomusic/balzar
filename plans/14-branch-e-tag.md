# 14 — Gestione completa di branch e tag

> **Priorità:** P1 · **Stima:** 2 giorni · **Dipende da:** 02, 12 (RefPicker) · **Remoto:** 20

## Stato attuale

- Creazione branch solo dal HEAD (`createBranch(name, checkout)`), modale inline in `RepoView.tsx`.
- `deleteBranch` esiste in `BalzarApi` e in `service.ts` ma **nessuna UI lo chiama**; usa `-d` e su un
  branch non mergiato fallisce con lo stderr grezzo.
- Nessun rename, set/unset upstream, creazione da commit/tag/remoto.
- Tag: solo lista (`git tag --sort=-creatordate`), troncata a 40 in sidebar **senza indicarlo**; nessuna
  creazione/cancellazione/push.

## Branch

### API

```ts
createBranch(projectId: string, input: { name: string; startPoint?: string; checkout: boolean; track?: boolean }): Promise<void>;
renameBranch(projectId: string, from: string, to: string): Promise<void>;
deleteBranch(projectId: string, name: string, options: { force: boolean }): Promise<void>;
setUpstream(projectId: string, branch: string, upstream: string | null): Promise<void>;
validateBranchName(projectId: string, name: string): Promise<string | null>; // null = valid, otherwise why not
```

L'attuale `createBranch(projectId, name, checkout)` diventa la forma a oggetto (aggiornare la sola
chiamata in `RepoView.tsx`).

### Comandi

| Operazione         | Comando                                                                           | Note                                                                      |
| ------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Crea (no checkout) | `git branch [--track\|--no-track] -- <name> [<start>]`                            | `--` impedisce che un nome sia letto come opzione                         |
| Crea + checkout    | `git checkout [--track\|--no-track] -b <name> [<start>]`                          | passa da `switchTo` (doc 05) se il working copy è sporco e `start` ≠ HEAD |
| Rinomina           | `git branch -m -- <from> <to>`                                                    | sposta anche config e reflog; upstream invariato                          |
| Elimina            | `git branch -d -- <name>`; se `not-fully-merged` → conferma → `-D`                | errore classificato (doc 01)                                              |
| Upstream           | `git branch --set-upstream-to=<up> -- <b>` / `git branch --unset-upstream -- <b>` |                                                                           |
| Validazione        | `git check-ref-format --branch <name>`                                            | stessa regola di git, niente regex a mano                                 |

`--track` automatico quando `startPoint` è un branch remoto (`origin/x`), con nome proposto `x`.

### Validazione live del nome

`validateBranchName` = `check-ref-format --branch` + esistenza (`rev-parse --verify -q refs/heads/<n>`).
Il campo nel dialog mostra "Already exists" / "Invalid: cannot contain '..'" con debounce 150 ms. La
sostituzione spazi → `-` già presente in `RepoView` resta.

### Eliminazione sicura

```ts
async deleteBranch(projectId, name, { force }) {
  const ctx = repoCtx(projectId);
  if (name === (await currentBranch(ctx))) throw new Error('Switch to another branch before deleting this one');
  try {
    await git(ctx, ['branch', force ? '-D' : '-d', '--', name]);
  } catch (error) {
    if (error instanceof GitError && error.code === 'not-fully-merged') throw new UnmergedBranchError(name, await unmergedCommits(ctx, name));
    throw error;
  }
}
```

`unmergedCommits` = commit di `<name>` non raggiungibili da nessun altro ref: stesso schema
`git rev-list --stdin` del doc 13 (`refs/heads/<name>` positivo, tutti gli altri ref negati). La UI cattura `UnmergedBranchError` e mostra: _"feature/x has 3 commits
that are on no other branch. Delete anyway?"_ con la lista, poi `force: true`. Il toast offre **Undo**
(doc 19: `git branch <name> <sha>` con lo SHA registrato prima).

Checkbox "Also delete _origin/x_" nel dialog di eliminazione quando esiste un upstream → doc 20
(`git push <remote> --delete <x>`).

### UI

- `CreateBranchDialog` (sostituisce il modale inline): nome, **Start from** con `RefPicker` (default
  HEAD; precompilato dal punto d'ingresso: commit, tag, branch remoto, stash del doc 15), checkbox
  checkout (default `createBranchCheckout`), track per i remoti.
- `RenameBranchDialog`: nome precompilato e selezionato; avviso se ha upstream: _"The remote branch
  keeps its old name; push to create origin/<new> and delete the old one?"_ (azione separata, doc 20).
- Rename inline in sidebar con F2 / doppio click lento (opzionale).
- Sidebar: **raggruppamento per cartelle** dei nomi con `/` (`feature/login`, `feature/api` sotto
  `feature ▸`), espandibili, stato persistito per progetto — come Fork/Tower/Sourcetree. Filtro testo in
  cima alla sidebar quando i branch sono > 15.

## Tag

### API e comandi

```ts
createTag(projectId: string, input: { name: string; target: string; message?: string; sign?: boolean }): Promise<void>;
deleteTag(projectId: string, name: string): Promise<void>;
listTags(projectId: string): Promise<TagEntry[]>; // name, target sha, annotated, tagger date, subject
```

| Operazione   | Comando                                                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------- |
| Tag leggero  | `git -c tag.gpgSign=false tag -- <name> <sha>`                                                            |
| Tag annotato | `git tag -a [-s\|--no-sign] -F - -- <name> <sha>` (messaggio su stdin)                                    |
| Elimina      | `git tag -d -- <name>`                                                                                    |
| Lista        | `for-each-ref --sort=-creatordate refs/tags` con `%(objecttype)`, `%(*objectname)`, `%(contents:subject)` |

> **Trappola verificata (Git 2.43):** Balzar scrive `tag.gpgsign=true` quando l'identità firma
> (`applyIdentity` in `web/core/identity.ts`). Con quella config `git tag <name>` **non crea un tag
> leggero**: tenta un tag firmato, chiede un messaggio e, senza editor, fallisce con `fatal: no tag
message?`. Per i tag leggeri serve `-c tag.gpgSign=false`.

- Firma dei tag annotati: segue l'identità (`tag.gpgsign` già in config); `commitCtx` per l'env di
  1Password.
- `listTags` sostituisce `overview.tags: string[]` con `TagEntry[]` (aggiornare `readOverview` e la
  sidebar). La sidebar mostra i primi 40 **più** "Show all _N_ tags…" (oggi i restanti spariscono).

### UI

- `CreateTagDialog`: nome (validato con `check-ref-format "refs/tags/<name>"`), target con RefPicker
  (precompilato dal commit), tipo Lightweight / Annotated (default Annotated se l'identità firma),
  messaggio, checkbox "Push to _origin_ after creating" (doc 20).
- Inspector: per i tag annotati mostrare tagger e messaggio al click sul badge.

## Punti d'ingresso (riassunto)

| Azione                  | Menu contestuale                  | Barra menu                 |
| ----------------------- | --------------------------------- | -------------------------- |
| Create branch here…     | commit, tag, branch remoto, stash | Branch → New Branch…       |
| Create branch from _b_… | branch                            | —                          |
| Rename…                 | branch                            | Branch → Rename _current_… |
| Delete…                 | branch non corrente, tag          | Branch → Delete Branch…    |
| Set/Unset upstream      | branch                            | Branch → Set Upstream…     |
| Create tag here…        | commit, branch                    | Commit → Create Tag Here…  |

## Casi limite e trappole

- **Nome branch uguale a un file o a un tag:** `--` nei comandi; ambiguità segnalata da git come
  warning, non errore — mostrare un avviso in creazione se esiste un tag con lo stesso nome.
- **Branch checked out in un altro worktree:** delete/rename falliscono con
  `branch-checked-out-elsewhere`; messaggio con il path del worktree.
- **Rename del branch corrente:** consentito (`git branch -m`), aggiorna anche il titolo della
  finestra (doc 03) e `RepoStatus.branch` al reload.
- **Case-insensitive FS** (macOS, Windows): rinominare `Feature` → `feature` con `-m` fallisce su
  alcuni setup; usare `-M` solo quando i nomi differiscono solo per maiuscole.
- **Tag già esistente:** errore chiaro; nessun `-f` esposto (spostare un tag pubblicato è quasi sempre
  un errore — fuori scope).

## Test

- Unit: argomenti con `--`; mappatura tipo tag → argomenti, `-c tag.gpgSign=false` per i leggeri.
- Integrazione: crea da commit/da remoto (tracking impostato); rename con upstream conservato; delete
  non mergiato → `UnmergedBranchError` con commit corretti → force; tag leggero con
  `tag.gpgsign=true` in config → creato; annotato con messaggio multilinea; `listTags` con annotati
  (peeled sha corretto).

## Checklist di completezza

- [ ] `deleteBranch` finalmente raggiungibile dalla UI, con gestione "non mergiato".
- [ ] Creazione branch da qualsiasi ref, non solo HEAD.
- [ ] Nessun tag nascosto in sidebar senza indicazione.
- [ ] Tag leggeri funzionanti anche con firma attiva.
- [ ] Nomi validati con le regole di git, non con regex locali.
