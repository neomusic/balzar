# 13 — Reset del branch a un commit e revert

> **Priorità:** P1 · **Stima:** 1,5 giorni · **Dipende da:** 01, 02, 07 · **Migliorato da:** 19 (undo)

Fork e Tower hanno "Reset _branch_ to here" (soft/mixed/hard) e "Revert commit" nel menu del commit.
Balzar non ha né l'uno né l'altro: l'unico modo di annullare un commit è l'amend dell'ultimo.

## Revert

### Core

```ts
export interface RevertOptions {
  /** Parent number for merge commits (`-m`). */
  mainline?: number;
  /** Stage the inverse changes without committing. */
  noCommit: boolean;
}

export function revertArgs(hashes: readonly string[], options: RevertOptions): string[] {
  return [
    'revert',
    '--no-edit',
    ...(options.noCommit ? ['--no-commit'] : []),
    ...(options.mainline ? ['-m', String(options.mainline)] : []),
    '--end-of-options',
    ...hashes,
  ];
}
```

- `--no-edit` **obbligatorio**: senza, `git revert` apre l'editor (con `GIT_EDITOR=true` del doc 01 non
  si bloccherebbe, ma il flag rende esplicita l'intenzione).
- Ordine per più commit: **dal più recente al più vecchio** (l'opposto del cherry-pick), così ogni
  revert si applica sullo stato già "ripulito" dei successivi: `inApplicationOrder(...).reverse()`.
- Merge commit → dialog per il parent (come doc 08), con testo "Revert the changes _feature/x_
  brought into _main_" per `-m 1`.
- Esecuzione con `runStateful(commitCtx…)`: conflitti → banner `revert` con Continue/Skip/Abort.

### UI

Menu commit (singolo e multiplo) "Revert commit" / "Revert _N_ commits"; barra menu Commit → Revert.
Esecuzione immediata senza dialog per un commit non-merge (operazione non distruttiva: aggiunge un
commit), con toast "Reverted _abc1234_ — Undo". Opzione "Revert without committing" nel sottomenu.

## Reset

### Modalità

| Modalità | Comando                 | Effetto sul working copy                                 | Pericolo |
| -------- | ----------------------- | -------------------------------------------------------- | -------- |
| Soft     | `git reset --soft <c>`  | modifiche dei commit rimossi restano **staged**          | basso    |
| Mixed    | `git reset --mixed <c>` | restano **unstaged**                                     | basso    |
| Keep     | `git reset --keep <c>`  | come hard, ma **rifiuta** se perderebbe modifiche locali | medio    |
| Hard     | `git reset --hard <c>`  | working copy = _c_, modifiche locali **perse**           | alto     |

Si espone anche **Keep** (assente in molti client): è la versione sicura di Hard e quella che quasi
sempre si intende ("butta questi commit ma non le mie modifiche in corso"). Nel dialog è la scelta
consigliata quando il working copy è sporco.

### Core

```ts
export type ResetMode = 'soft' | 'mixed' | 'keep' | 'hard';

export interface ResetPreview {
  /** Commits that leave the branch (HEAD not reachable from target), newest first. */
  removed: Commit[];
  /** Subset not reachable from any other ref: after the reset they are only in the reflog. */
  orphaned: string[];
  /** Subset already on the upstream: the next push will need a force. */
  published: string[];
  /** Target is ahead of HEAD (a "reset forward"): no commits removed, files will change. */
  forward: boolean;
  dirty: boolean;
}

previewReset(projectId: string, target: string): Promise<ResetPreview>;
reset(projectId: string, target: string, mode: ResetMode): Promise<void>;
```

- `removed`: `git log <target>..HEAD`.
- `orphaned`: commit di HEAD non raggiungibili da `<target>` né da **altri** ref. Si elencano i ref con
  `git for-each-ref --format=%(refname) refs/heads refs/tags refs/remotes`, si toglie il branch
  corrente, e si passa tutto a `git rev-list --stdin` come righe negative, senza limiti di lunghezza
  della riga di comando anche con migliaia di ref:

  ```ts
  const input = ['HEAD', `^${target}`, ...otherRefs.map((ref) => `^${ref}`)].join('\n');
  const orphaned = (await git(ctx, ['rev-list', '--stdin'], { input })).split('\n').filter(Boolean);
  ```

  Verificato su Git 2.43 (`HEAD`, `^<sha>`, `^refs/heads/main` da stdin).

- `published`: `git rev-list <target>..HEAD` ∩ raggiungibili da `@{upstream}`.
- `reset` = `git reset --<mode> --end-of-options <sha>` dopo `assertIdle`; prima registra
  l'operazione per l'undo (doc 19: `HEAD` precedente; per hard anche `git stash create` delle modifiche
  locali, così perfino un hard reset è annullabile).

### UI — `ResetDialog`

```
Reset main to 3f2a1c9 "Fix token refresh"

  4 commits will be removed from main:
    a1b2c3d  Add session refresh
    …
  ⚠ 2 of them are not on any other branch: they'll only be recoverable from the reflog (Undo works).
  ⚠ 1 is already on origin/main — pushing will need a force.

  ( ) Soft    Keep the changes of those commits staged
  ( ) Mixed   Keep them as unstaged changes
  (•) Keep    Discard them, but keep my uncommitted changes      ← recommended: you have local changes
  ( ) Hard    Discard them and all uncommitted changes (4 files)

                                    [Cancel]  [Reset main]   ← red when Hard
```

- Default: Mixed con working copy pulito, Keep con working copy sporco.
- Hard con working copy sporco: seconda conferma con l'elenco dei file che si perdono.
- `forward` (target discendente di HEAD): testo "main will move forward by N commits" e solo
  Soft/Mixed/Hard (Keep equivale a un fast-forward e va bene, lasciarlo).

### Punti d'ingresso

Menu commit "Reset _current_ to here ▸ Soft / Mixed / Keep / Hard…" (le voci aprono il dialog con la
modalità preselezionata); barra menu Commit → Reset to Here; menu branch locale non corrente
"Reset _b_ to…" — **senza checkout**: `git branch --force <b> <sha>` (rifiutato da git se _b_ è
checked out in un worktree), sempre con conferma perché sposta un ref.

## Casi limite e trappole

- **Reset durante un'operazione in corso:** `git reset --merge` è il modo per uscire da un merge; ma
  esponiamo Abort nel banner. Qui `assertIdle`.
- **Reset su un commit non antenato** (es. su un altro branch): legale e utile ("sposta main lì"); il
  dialog lo dice: "main will point to a commit from feature/x".
- **Sottomoduli:** `reset --hard` non aggiorna i sottomoduli (come checkout, doc 05).
- **Revert di un revert:** funziona, ma il messaggio "Revert "Revert …"" va lasciato com'è.
- **Revert di un merge già revertato** e poi ri-mergiato: caso git noto (serve revertare il revert);
  nessuna logica speciale, ma il dialog del merge (doc 06) potrebbe mostrare 0 file cambiati —
  documentare in help.

## Test

- `revertArgs`, ordine invertito per più commit.
- Integrazione: revert pulito (nuovo commit, tree = parent del revertato se era l'ultimo); revert in
  conflitto → `stopped` `kind: 'revert'`; revert di merge con `-m 1`.
- Integrazione reset: preview `removed`/`orphaned`/`published` con un remote bare locale; soft lascia
  staged; keep con file modificato non toccato dai commit → riesce e conserva la modifica; keep con
  file toccato → errore e niente cambiato; hard → pulito; `branch --force` su branch non corrente.

## Checklist di completezza

- [ ] Reset disponibile in 4 modalità con spiegazione e default sensato.
- [ ] Ogni reset mostra cosa si perde e se è recuperabile.
- [ ] Revert singolo/multiplo/merge con conflitti gestiti dal banner.
- [ ] Undo disponibile dopo ogni reset (quando il doc 19 è implementato).
