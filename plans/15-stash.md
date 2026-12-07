# 15 — Gestione completa degli stash

> **Priorità:** P1 · **Stima:** 1,5 giorni · **Dipende da:** 01, 02, 07 · **DnD:** 04

## Stato attuale

- Toolbar "Stash" = `git stash push` senza messaggio (chiamato con `''`), quindi stash anonimi
  "WIP on main: …" indistinguibili.
- Sidebar: stash elencati, doppio click = apply/pop (secondo `applyStashDelete`). Nessun'altra azione.
- Non si vede il contenuto di uno stash, non si può eliminare, rinominare, creare un branch, fare stash
  di singoli file, né mantenere lo staging (`--keep-index`).
- Apply con conflitti: nessun feedback oltre allo stderr.

## Obiettivo

Parità con Fork/Tower: dialog di stash con messaggio e opzioni, vista del contenuto, apply/pop/drop,
branch da stash, stash di file selezionati, gestione conflitti.

## Core

### Identità degli stash

`stash@{n}` **cambia** a ogni push/drop: tra la lettura della sidebar e il click l'indice può puntare
a un altro stash (es. uno stash creato da terminale nel frattempo). Ogni operazione identifica lo stash
con l'SHA e lo riverifica:

```ts
export interface Stash {
  index: number;
  ref: string; // stash@{n}
  sha: string; // new: %H of the stash commit
  message: string;
  date: string; // new: %cI
  branch: string | null; // parsed from "WIP on <branch>:" / "On <branch>:"
}

/** Resolves the current index of a stash by its commit, so a shifted list never drops the wrong one. */
async function stashRef(ctx: GitContext, sha: string): Promise<string> {
  const list = await git(ctx, ['stash', 'list', '--format=%gd%x1f%H']);
  for (const line of list.split('\n')) {
    const [ref, hash] = line.split(FIELD);
    if (hash === sha) return ref!;
  }
  throw new Error('This stash no longer exists. The list has been refreshed.');
}
```

`parseStashes` e il formato in `readOverview` vanno estesi con `%H` e `%cI`.

### API

```ts
stashSave(projectId: string, options: { message: string; includeUntracked: boolean; keepIndex: boolean; paths?: string[]; staged?: boolean }): Promise<void>;
stashApply(projectId: string, sha: string, options: { pop: boolean; restoreIndex: boolean }): Promise<OperationOutcome>;
stashDrop(projectId: string, sha: string): Promise<void>;
stashShow(projectId: string, sha: string): Promise<string>;           // unified diff
stashBranch(projectId: string, sha: string, name: string): Promise<void>;
stashRename(projectId: string, sha: string, message: string): Promise<void>;
```

### Comandi

| Operazione  | Comando                                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------- |
| Save        | `git stash push [-u] [--keep-index] [--staged] -m <msg> [-- <paths>]` (`--staged`: Git ≥ 2.35)                   |
| Apply / Pop | `git stash apply\|pop [--index] <ref>` via `runStateful`                                                         |
| Drop        | `git stash drop <ref>`                                                                                           |
| Show        | `git stash show -p --include-untracked <ref>` (Git ≥ 2.32; sotto: senza `-u` e nota "untracked files not shown") |
| Branch      | `git stash branch <name> <ref>`                                                                                  |
| Rename      | `git stash drop <ref>` + `git stash store -m <msg> <sha>` (non esiste un rename nativo)                          |

`stashSaveArgs` in `commands.ts` va esteso (ed è già testato in `tests/core/commands.test.ts`):

```ts
export function stashSaveArgs(git: GitBehaviour, options: StashSaveOptions): string[] {
  return [
    'stash',
    'push',
    ...((options.includeUntracked ?? git.stashIncludeUntracked) ? ['--include-untracked'] : []),
    ...(options.keepIndex ? ['--keep-index'] : []),
    ...(options.staged ? ['--staged'] : []),
    ...(options.message.trim() ? ['-m', options.message.trim()] : []),
    ...(options.paths?.length ? ['--', ...options.paths] : []),
  ];
}
```

### Apply e conflitti

`git stash apply` in conflitto **non crea un'operazione** (nessun `*_HEAD`): esce 1 lasciando i file
`UU`. `runStateful` (doc 01) vede conflitti senza operazione → serve un ramo dedicato:

```ts
async stashApply(projectId, sha, { pop, restoreIndex }) {
  const ctx = repoCtx(projectId);
  const ref = await stashRef(ctx, sha);
  const result = await gitRaw(ctx, ['stash', 'apply', ...(restoreIndex ? ['--index'] : []), ref]);
  const conflicts = await conflictedPaths(ctx);
  if (result.code !== 0 && conflicts.length === 0) throw classifyGitError(['stash', 'apply'], result);
  // pop = apply + drop, but only on a clean apply: git keeps the stash on conflicts, and so do we.
  if (pop && conflicts.length === 0) await git(ctx, ['stash', 'drop', await stashRef(ctx, sha)]);
  return conflicts.length
    ? { kind: 'stopped', operation: { kind: 'stash-apply' as const, incoming: sha }, conflicts }
    : { kind: 'completed', output: '' };
}
```

Si aggiunge `'stash-apply'` a `OperationKind` solo come esito (non rilevabile da file di stato): il
Working copy mostra la sezione Conflicts (doc 07) con lati "_current_" / "stash _message_" e, a
risoluzione completata, il toast "Conflicts resolved — drop the stash?" (perché `pop` non l'ha fatto).

`--index` (ripristina anche lo staging) fallisce se lo staging non si può ricostruire: in caso d'errore
riprovare senza `--index` dopo conferma ("Restore without the staged state?").

## UI

### `StashDialog` (toolbar Stash, `CmdOrCtrl+Shift+S`)

```
Stash changes
  Message  [ WIP: session refresh                     ]
  [x] Include untracked files       (default: setting)
  [ ] Keep staged changes in the working copy (--keep-index)
  ( ) All changes  ( ) Only staged changes  ( ) Selected files (3)
                                         [Cancel]  [Stash]
```

"Selected files" disponibile quando il Working copy ha una selezione (multi-selezione nella lista file).

### Vista stash

Click su uno stash in sidebar → nuova `View` `{ kind: 'stash'; sha }`: header con messaggio, branch
d'origine, data; diff con `CommitDiff` da `stashShow`; bottoni Apply / Pop / Drop / Create branch.

### Menu contestuale stash (doc 02)

Apply · Pop · Apply without staged state · — · Create branch from stash… · Rename… · — · Drop… ·
Copy message.

### DnD (doc 04)

- Stash → "Working copy" = Apply (primario) / Pop.
- File unstaged → gruppo "Stashes" della sidebar = stash dei soli file trascinati (apre lo
  `StashDialog` con i file preselezionati).

## Casi limite e trappole

- **Stash con file non tracciati** + `show` su Git < 2.32: i non tracciati non compaiono; nota esplicita.
- **Conflitti tra file non tracciati dello stash e file esistenti:** `stash apply` fallisce senza
  conflitti ("already exists, no checkout") → errore classificato, nessuna modifica.
- **Drop accidentale:** conferma con messaggio dello stash; Undo (doc 19) = `git stash store -m <msg> <sha>`
  con lo SHA registrato.
- **Stash di sottomoduli modificati:** non inclusi da git; nessuna logica speciale.
- **Messaggio vuoto:** il default di git ("WIP on …") va bene; il dialog propone il subject dell'ultimo
  commit + data come placeholder.

## Test

- `stashSaveArgs` con tutte le opzioni; il test esistente va aggiornato alla nuova firma.
- `parseStashes` con `%H`, `%cI` e branch estratto da "WIP on x:" / "On x:".
- Integrazione: save di file selezionati lascia gli altri modificati; `stashRef` dopo un push
  intermedio risolve l'indice giusto; apply in conflitto → `stopped` e stash ancora presente anche con
  `pop: true`; rename conserva contenuto (stesso SHA) e cambia messaggio; branch da stash.

## Checklist di completezza

- [ ] Nessuna operazione su stash usa un indice letto in precedenza senza riverifica SHA.
- [ ] Contenuto degli stash visibile prima di applicarli.
- [ ] Conflitti da apply gestiti con la stessa UI del doc 07.
- [ ] Toolbar, menu, sidebar e DnD coerenti (stesse azioni del registro).
