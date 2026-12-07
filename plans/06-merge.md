# 06 — Merge

> **Priorità:** P0 · **Stima:** 2 giorni · **Dipende da:** 01, 02, 07 (per completare un merge con
> conflitti) · **DnD:** 04

Oggi un merge avviene solo implicitamente con `pull --no-rebase`. Non si può unire un branch locale in
un altro, e se il pull va in conflitto l'utente resta con un merge aperto che l'app non mostra.

## Obiettivo

- "Merge _x_ into _current_…" da menu branch/remoto/tag/commit, barra menu (`CmdOrCtrl+Shift+M`) e
  drag di un branch sul branch corrente.
- Dialog con **anteprima prima di toccare il working copy**: già aggiornato / fast-forward / merge con
  N commit / **conflitti previsti in questi file**.
- Strategie: default (ff se possibile), sempre commit di merge (`--no-ff`), solo fast-forward, squash.
- Merge in un branch **non** corrente: fast-forward senza checkout quando possibile; altrimenti
  checkout guidato.
- Conflitti → banner + risoluzione (doc 07).

## Core

### Tipi

```ts
export type MergeStrategy = 'default' | 'no-ff' | 'ff-only' | 'squash';

export interface MergeOptions {
  strategy: MergeStrategy;
  /** Only for a merge commit; ignored by ff-only and squash (squash prepares SQUASH_MSG instead). */
  message?: string;
  autostash: boolean;
  allowUnrelated: boolean;
}

export interface MergePreview {
  relation: 'up-to-date' | 'fast-forward' | 'diverged' | 'unrelated';
  /** Commits `source` brings in (HEAD..source). */
  incoming: number;
  /** Files that would conflict; null when Git is too old to tell (merge-tree --write-tree needs 2.38). */
  conflicts: string[] | null;
  defaultMessage: string;
}
```

### Argomenti (puri, in `web/core/commands.ts`, testati come gli esistenti)

```ts
export function mergeArgs(source: string, options: MergeOptions): string[] {
  const args = ['merge', '--no-edit'];
  if (options.strategy === 'no-ff') args.push('--no-ff');
  if (options.strategy === 'ff-only') args.push('--ff-only');
  if (options.strategy === 'squash') args.push('--squash');
  if (options.autostash) args.push('--autostash');
  if (options.allowUnrelated) args.push('--allow-unrelated-histories');
  if (options.message?.trim() && (options.strategy === 'default' || options.strategy === 'no-ff')) {
    args.push('-m', options.message.trim());
  }
  return [...args, '--end-of-options', source];
}
```

`--no-edit` è ridondante con `GIT_MERGE_AUTOEDIT=no` (doc 01) ma esplicito per chi legge i log.
`--autostash` richiede Git 2.27; sotto quella versione l'opzione non si mostra.

### Anteprima (`web/core/ops/merge.ts`)

```ts
export async function previewMerge(ctx: GitContext, source: string, version: GitVersion | null): Promise<MergePreview> {
  const isAncestor = async (a: string, b: string) => (await gitRaw(ctx, ['merge-base', '--is-ancestor', a, b])).code === 0;
  const base = (await git(ctx, ['merge-base', 'HEAD', source], { allowFailure: true })).trim();
  const incoming = Number((await git(ctx, ['rev-list', '--count', `HEAD..${source}`])).trim());
  const defaultMessage = `Merge ${await describeSource(ctx, source)}`; // "branch 'x'", "remote-tracking branch 'origin/x'", "tag 'v1'", "commit 'abc1234'"

  if (!base) return { relation: 'unrelated', incoming, conflicts: null, defaultMessage };
  if (await isAncestor(source, 'HEAD')) return { relation: 'up-to-date', incoming: 0, conflicts: [], defaultMessage };
  if (await isAncestor('HEAD', source)) return { relation: 'fast-forward', incoming, conflicts: [], defaultMessage };
  return { relation: 'diverged', incoming, conflicts: await predictConflicts(ctx, source, version), defaultMessage };
}

/**
 * `merge-tree --write-tree` performs the real merge in memory: no index, no worktree, no refs touched.
 * Exit 0 = clean, 1 = conflicts (paths listed after the tree id), anything else = error.
 */
async function predictConflicts(ctx: GitContext, source: string, version: GitVersion | null): Promise<string[] | null> {
  if (!supports(version, 'mergeTreeWriteTree')) return null;
  const result = await gitRaw(ctx, ['merge-tree', '--write-tree', '--name-only', '--no-messages', 'HEAD', source]);
  if (result.code === 0) return [];
  if (result.code !== 1) return null;
  return result.stdout.split('\n').slice(1).filter(Boolean); // first line is the resulting tree id
}
```

Verificato su Git 2.43: con un conflitto su `f` l'output è `<tree>\nf\n` ed exit 1.

### Esecuzione

```ts
async merge(projectId, source, options) {
  const gitDir = await gitDirOf(projectId);
  await assertIdle(gitDir);
  return runStateful(await commitCtx(projectId), gitDir, mergeArgs(source, options));
}
```

`commitCtx` (doc 01) perché il commit di merge va firmato come gli altri.

Dopo uno **squash** git esce 0, non c'è `MERGE_HEAD` ma c'è `SQUASH_MSG`: `parseOperation` lo
riporta come `kind: 'squash'`, il banner dice "Squash merge staged — commit to finish" e il Working copy
precompila il messaggio da `SQUASH_MSG`. Il commit normale chiude tutto (git rimuove `SQUASH_MSG`).

### Merge in un branch non corrente

```ts
/** Moves `target` to `source` without touching the worktree — only when that is a fast-forward. */
async fastForwardBranch(projectId, target, source) {
  // `git fetch . src:dst` refuses non-fast-forwards and refuses a branch checked out in any worktree.
  await git(repoCtx(projectId), ['fetch', '.', `${source}:refs/heads/${target}`]);
}
```

Flusso UI per "Merge _x_ into _y_" con _y_ non corrente:

1. `previewMerge` calcolata con `y` al posto di `HEAD` (parametro `into`).
2. `fast-forward` → bottone "Fast-forward _y_" (nessun checkout).
3. `diverged` → testo "_y_ is not checked out. Check it out and merge?" → `switchTo` (doc 05,
   con la sua gestione del working copy) + `merge`.

## UI — `MergeDialog`

```
Merge  [ feature/login ▾ ]  into  main

  ● 7 commits will be merged — 2 files will conflict:
      src/auth/session.ts
      package.json

  Strategy   (•) Default   ( ) Merge commit   ( ) Fast-forward only   ( ) Squash
  Message    [ Merge branch 'feature/login'                         ]
  [x] Stash my uncommitted changes during the merge

                                              [Cancel]  [Merge]
```

- La sorgente è un `RefPicker` (doc 12), precompilata dal punto d'ingresso.
- Anteprima ricalcolata a ogni cambio sorgente (debounce 150 ms, richieste vecchie scartate con un
  contatore come già fa `History.tsx` con `live`).
- `up-to-date` → bottone disabilitato "Already up to date".
- `fast-forward` → strategia "Squash" e "Merge commit" restano scelte valide; "Default" mostra
  "Fast-forward main to feature/login".
- Conflitti previsti → bottone resta "Merge" (l'utente può volerli risolvere), etichetta arancione.
- `unrelated` → checkbox "Allow unrelated histories" visibile e richiesta.
- Working copy sporco → checkbox autostash preselezionata; senza, avviso: _"`git merge --abort` may
  not restore uncommitted changes."_ (limite documentato di git).

Esito: `operate('Merge', …)` (doc 01) — completato → toast; conflitti → vista Working copy + banner.

## Punti d'ingresso

| Superficie                       | Azione                                   |
| -------------------------------- | ---------------------------------------- |
| Menu branch locale/remoto, tag   | `branch.merge-into` (current)            |
| Menu commit con ref              | `commit.merge-into`                      |
| Barra menu Branch → Merge…       | dialog con sorgente vuota                |
| DnD branch → branch corrente     | intento primario                         |
| DnD branch → branch non corrente | `branch.merge-into-other` (flusso sopra) |

## Casi limite e trappole

- **Merge di un remote branch non aggiornato:** l'anteprima usa il ref locale `origin/x`; mostrare
  "as of last fetch, 2 h ago" (data di `FETCH_HEAD` letta via `read_git_state` aggiungendolo
  all'allowlist) e un link "Fetch first".
- **`merge.ff=false`/`only` nella config dell'utente:** "Default" non passa flag, quindi rispetta la
  config; il testo dell'anteprima va calcolato leggendo `merge.ff` (via `readConfigEntries`).
- **Hook `pre-merge-commit`/`commit-msg`** che falliscono: git esce ≠ 0 senza stato → errore mostrato
  così com'è.
- **Merge abortito con autostash:** git ripristina lo stash; se il ripristino va in conflitto lascia lo
  stash in lista — il toast deve dirlo (riconoscere "Autostash" nello stderr).
- **Firma fallita** (1Password bloccato): errore chiaro "Signing failed — unlock 1Password and continue";
  il merge resta aperto e il banner permette Continue.

## Test

- `tests/core/commands.test.ts`: `mergeArgs` per ogni strategia; `-m` ignorato con ff-only/squash;
  `--end-of-options` sempre prima della sorgente.
- Integrazione: preview `up-to-date`/`fast-forward`/`diverged` con e senza conflitti; merge pulito
  crea commit con due parent; merge in conflitto → `stopped` con path esatti; squash → `operation.kind
=== 'squash'` e `message` da `SQUASH_MSG`; `fastForwardBranch` rifiuta un non-ff e un branch
  checked out.

## Checklist di completezza

- [ ] Nessun merge parte senza anteprima, tranne il DnD con intento singolo su fast-forward (immediato, annullabile con Undo del doc 19).
- [ ] Squash merge chiude il ciclo dal Working copy con messaggio precompilato.
- [ ] Un pull con conflitti mostra lo stesso banner e lo stesso flusso di risoluzione.
- [ ] Merge commit firmati quando l'identità firma.
- [ ] Fallback senza `merge-tree --write-tree`: anteprima senza conflitti previsti e testo "Conflicts can't be predicted with Git < 2.38".
