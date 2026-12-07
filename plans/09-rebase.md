# 09 — Rebase (non interattivo)

> **Priorità:** P0 · **Stima:** 1,5 giorni · **Dipende da:** 01, 02, 07 · **DnD:** 04 · **Esteso da:** 10

Oggi il rebase esiste solo come opzione del pull (`pullRebase`). Non si può ribasare il branch
corrente su un altro, e un rebase fermato su conflitti non è visibile.

## Obiettivo

- "Rebase _current_ onto _x_…" da menu di branch/remoti/tag/commit, barra menu (`CmdOrCtrl+Shift+R`) e
  drag di un branch sul branch corrente (intento secondario, o `Alt` al rilascio — doc 04).
- Dialog con anteprima: quanti commit verranno riscritti, se qualcuno è già pubblicato, conflitti previsti.
- Opzioni: autostash, `--update-refs` (Git ≥ 2.38), preservare merge (`--rebase-merges`).
- Flusso fermata/continue/skip/abort dal banner (doc 01) con etichette lati corrette (doc 07).

## Core

### Anteprima

```ts
export interface RebasePreview {
  /** Commits of HEAD not in `onto` that will be rewritten (newest first). */
  commits: Commit[];
  /** Subset already reachable from a remote-tracking branch: rewriting them needs a force push. */
  published: string[];
  alreadyUpToDate: boolean; // `onto` is an ancestor of HEAD → nothing to do
  fastForward: boolean; // HEAD is an ancestor of `onto` → becomes a fast-forward
  hasMerges: boolean; // range contains merge commits: flattened unless rebaseMerges
  conflicts: string[] | null; // see below
  stackedBranches: string[]; // local branches pointing inside the range (candidates for --update-refs)
}
```

- `commits`: `git log --format=… onto..HEAD`.
- `published`: `git rev-list onto..HEAD --not --remotes` = i **non** pubblicati; per differenza si
  ottengono quelli pubblicati. Se ce ne sono, avviso: _"3 of these commits are on origin/feature. After
  the rebase you'll need to force-push."_
- `stackedBranches`: `git for-each-ref --contains <oldest-in-range> --no-contains HEAD refs/heads`
  ristretto a quelli che puntano dentro il range (`--points-at` per ciascun commit è troppo costoso;
  meglio leggere `%(objectname)` di tutti i branch e intersecare con l'insieme del range).
- `conflicts`: previsione **approssimata** con `merge-tree --write-tree onto HEAD` (doc 06). Il rebase
  applica commit uno per uno, quindi può andare in conflitto anche se il merge complessivo è pulito
  (e viceversa). Il testo dice "may conflict in…", non "will".

### Argomenti

```ts
export interface RebaseOptions {
  autostash: boolean;
  updateRefs: boolean; // Git ≥ 2.38
  rebaseMerges: boolean;
}

export function rebaseArgs(onto: string, options: RebaseOptions): string[] {
  return [
    'rebase',
    ...(options.autostash ? ['--autostash'] : ['--no-autostash']), // explicit: overrides rebase.autoStash either way
    ...(options.updateRefs ? ['--update-refs'] : []),
    ...(options.rebaseMerges ? ['--rebase-merges'] : []),
    '--end-of-options',
    onto,
  ];
}
```

Esecuzione: `runStateful(await commitCtx(projectId), gitDir, rebaseArgs(...))` dopo `assertIdle`.
`commitCtx` perché i commit riscritti vengono firmati di nuovo.

> **Trappola firma:** con firma attiva ogni commit riscritto chiede una firma. Con 1Password = un
> prompt di approvazione per commit (a meno di "approve for all applications" nella sessione). Il
> dialog lo dice quando `identity.signing !== 'none'` e il range ha > 3 commit.

### Rebase di un branch non corrente

`git rebase <onto> <branch>` fa prima il checkout di `branch`: cambia il working copy. Si espone
come azione esplicita "Rebase _b_ onto _x_" (dal DnD di _x_ su _b_ non corrente) con testo "Balzar will
check out _b_ first" e passa da `switchTo` (doc 05) per la gestione del working copy sporco, poi
`rebase`. Non si usa la forma a due argomenti: così il cambio branch ha la stessa UX di ogni altro.

### Continue/Skip/Abort

Già definiti nel doc 01. Specifico del rebase:

- `continue` = `git rebase --continue` con `GIT_EDITOR=true` (mantiene il messaggio del commit
  fermato). Durante un rebase la textarea del commit è **in sola lettura**, con il messaggio del
  commit in corso e la nota "Reword it after the rebase (Edit history ▸ Reword)". Motivo: durante un
  conflitto il commit non esiste ancora, quindi `commit --amend` non è applicabile, e scrivere in
  `.git/rebase-merge/message` dipende da dettagli interni di git che cambiano tra versioni. Il reword
  è nel doc 10.
- `skip` = `git rebase --skip` (scarta il commit corrente: conferma esplicita con il subject).
- Stop `edit`/`break` (solo da rebase interattivo): banner "Paused at _abc1234_ — amend it, then Continue".

## UI — `RebaseDialog`

```
Rebase  feature/login  onto  [ main ▾ ]

  7 commits will be rewritten:
    a1b2c3d  Add session refresh
    …
  ⚠ 3 are already on origin/feature/login — you'll need to force-push afterwards.
  ⚠ May conflict in: src/auth/session.ts
  ⚠ Contains 1 merge commit — it will be flattened.  [x] Keep merges (--rebase-merges)

  [x] Stash my uncommitted changes and restore them afterwards
  [x] Also move feature/login-ui, feature/login-api (stacked on this branch)

                                       [Cancel]  [Rebase 7 commits]
```

- `fastForward` → bottone "Fast-forward to main" (è un rebase banale, nessuna riscrittura).
- `alreadyUpToDate` → disabilitato "Already based on main".
- La lista commit riusa la riga della History (Avatar + subject + sha) in sola lettura.

## Punti d'ingresso

| Superficie                               | Azione                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------- |
| Menu branch locale/remoto/tag            | `branch.rebase-onto`                                                      |
| Menu commit (non antenato di HEAD)       | `commit.rebase-onto`                                                      |
| Barra menu Branch → Rebase…              | dialog con `onto` vuoto                                                   |
| DnD branch _x_ → branch corrente         | intento secondario "Rebase _current_ onto _x_"                            |
| DnD branch _x_ → branch _b_ non corrente | "Rebase _b_ onto _x_" (con checkout)                                      |
| Toolbar Pull                             | invariato (`pullRebase` in Settings) — i conflitti ora mostrano il banner |

Dopo un rebase riuscito con commit pubblicati, il bottone Push della toolbar diventa "Force push"
(doc 20, `--force-with-lease`), con badge "rewritten".

## Casi limite e trappole

- **Etichette conflitti invertite:** nel rebase "ours" è `onto` (doc 07). Errore più frequente nei client.
- **`rebase.autoStash`, `rebase.updateRefs` nella config utente:** i flag espliciti `--no-autostash` /
  `--no-update-refs` evitano comportamenti diversi da quelli mostrati nel dialog (aggiungere
  `--no-update-refs` quando l'opzione è spenta e Git lo supporta).
- **Hook `pre-rebase`** che rifiuta: errore senza stato → mostrato così com'è.
- **Rebase su un ref remoto vecchio:** come nel merge, mostrare l'età dell'ultimo fetch.
- **`--rebase-merges` con conflitti sui merge:** i merge rifatti possono andare in conflitto anche se
  erano puliti; normale, gestito dal banner.
- **Abort dopo autostash:** git riapplica lo stash; se fallisce lo lascia nella lista → toast esplicito.

## Test

- `rebaseArgs`: combinazioni; `--no-autostash` quando spento.
- Integrazione: rebase pulito (HEAD ha nuovi SHA, stesso numero di commit, `onto` antenato);
  conflitto → `stopped` con `step` corretto (`msgnum`/`end`); skip; abort ripristina HEAD esatto
  (`ORIG_HEAD`); `--update-refs` sposta il branch impilato; anteprima `published` corretta con un
  remote finto (`git init --bare` locale).

## Checklist di completezza

- [ ] Nessun rebase parte senza dialog (eccezione: nessuna; riscrive la storia).
- [ ] L'avviso "già pubblicati" compare sempre quando applicabile.
- [ ] Banner con step N di M, Continue/Skip/Abort funzionanti anche per un rebase avviato da terminale.
- [ ] Il pull con rebase in conflitto usa lo stesso flusso.
- [ ] Push successivo propone force-with-lease e mai `--force` nudo.
