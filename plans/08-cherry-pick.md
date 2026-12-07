# 08 — Cherry-pick (drag & drop in stile Tower)

> **Priorità:** P0 · **Stima:** 2,5 giorni · **Dipende da:** 01, 02, 04, 07 · **Migliorato da:** 18 (multi-selezione), 19 (undo)

## Obiettivo

- Trascinare uno o più commit dalla History su un branch della sidebar → cherry-pick su quel branch.
  Sul branch corrente (o sulla riga HEAD) → cherry-pick classico. Su un branch **non** corrente →
  cherry-pick **senza cambiare il working copy** dell'utente.
- Trascinarli sul "Working copy" → applica le modifiche senza committare (`--no-commit`).
- Stesse azioni dal menu contestuale del commit e dalla barra menu (Commit → Cherry-pick).
- Opzioni: aggiungi "(cherry picked from commit …)" (`-x`), commit di merge (mainline).
- Conflitti, commit diventati vuoti, sequenze di più commit: banner + flusso del doc 07.

## Core

### Ordine di applicazione

La selezione arriva nell'ordine della History (più recente in alto). `git cherry-pick A B` applica
**nell'ordine dato** (verificato su Git 2.43: `cherry-pick c3 c1` produce `c3` poi `c1`). Quindi il
core ordina dal più vecchio al più recente, in modo indipendente dalla UI:

```ts
/** Oldest first, following the graph rather than dates: `--no-walk=sorted` would order by commit time. */
async function inApplicationOrder(ctx: GitContext, hashes: string[]): Promise<string[]> {
  if (hashes.length < 2) return hashes;
  const wanted = new Set(hashes);
  const base = (await git(ctx, ['merge-base', '--octopus', ...hashes], { allowFailure: true })).trim();
  // Stop the walk at the base's parents, not at the base: the base itself may be one of the picks.
  const stop = base ? ['--not', `${base}^@`] : [];
  const out = await git(ctx, ['rev-list', '--topo-order', '--reverse', ...hashes, ...stop]);
  return out.split('\n').filter((h) => wanted.has(h));
}
```

Verificato su Git 2.43 con `c1` antenato di `c3`: l'output contiene `c1` poi `c3`. Usare `--not <base>`
avrebbe escluso `c1`, che è proprio la base. Senza base comune (storie non correlate) la visita è
completa: accettabile, è un caso raro. Test d'integrazione obbligatorio con commit da due branch diversi
e con un commit antenato dell'altro.

### Argomenti

```ts
export interface CherryPickOptions {
  recordOrigin: boolean; // -x
  noCommit: boolean; // --no-commit: apply to index + worktree only
  /** Parent number for merge commits (`-m`), 1 = the branch the merge was made on. */
  mainline?: number;
}

export function cherryPickArgs(hashes: readonly string[], options: CherryPickOptions): string[] {
  return [
    'cherry-pick',
    ...(options.recordOrigin ? ['-x'] : []),
    ...(options.noCommit ? ['--no-commit'] : []),
    ...(options.mainline ? ['-m', String(options.mainline)] : []),
    '--end-of-options',
    ...hashes,
  ];
}
```

- Commit di merge nella selezione: `-m` vale per tutti i commit della sequenza e **fallisce sui
  commit normali** ("mainline was specified but commit is not a merge"). Regola: se la selezione mescola
  merge e non-merge → rifiutare con spiegazione; solo merge → dialog che chiede il parent (default 1,
  con i nomi: "1 — main (where it was merged)", "2 — feature/x").
- `recordOrigin` ha default dalle impostazioni (nuova opzione `GitBehaviour.cherryPickRecordOrigin`,
  default `false` come Fork/Tower).

### Strategia A — target = branch corrente

```ts
async cherryPick(projectId, hashes, options) {
  const gitDir = await gitDirOf(projectId);
  await assertIdle(gitDir);
  const ctx = await commitCtx(projectId);
  return runStateful(ctx, gitDir, cherryPickArgs(await inApplicationOrder(ctx, hashes), options));
}
```

Esiti: `completed`; `stopped` con conflitti (banner "Cherry-picking 2 of 5 · 1 conflict", Skip
disponibile); `stopped` **senza** conflitti quando un commit diventa vuoto (già presente sul
target) → banner "This commit is already applied — Skip it or commit it as empty".

### Strategia B — target = branch non corrente (worktree temporaneo)

Il cherry-pick lavora sul working tree. Per non toccare quello dell'utente si usa un worktree usa-e-getta
dentro il git dir, invisibile a `git status` (verificato: `git worktree add .git/balzar/wt/<id> <branch>`
funziona e il repo principale resta pulito).

```ts
export type CherryPickResult = OperationOutcome | { kind: 'needs-checkout'; conflicts: string[] };

async function cherryPickIntoOtherBranch(
  ctx: GitContext,
  commonDir: string,
  branch: string,
  hashes: string[],
  options: CherryPickOptions,
): Promise<CherryPickResult> {
  const dir = joinPath(commonDir, 'balzar', 'worktrees', crypto.randomUUID());
  // Fails with branch-checked-out-elsewhere when another worktree holds the branch: reported as is.
  await git({ ...ctx, env: { ...ctx.env, GIT_LFS_SKIP_SMUDGE: '1' } }, ['worktree', 'add', '--quiet', dir, branch]);
  const wt: GitContext = { ...ctx, cwd: dir };
  try {
    const result = await gitRaw(wt, cherryPickArgs(hashes, { ...options, noCommit: false }));
    if (result.code === 0) return { kind: 'completed', output: result.stdout.trim() };
    const conflicts = parseStatus(await git(wt, ['status', '--porcelain=v2', '-z']))
      .changes.filter((c) => c.conflict)
      .map((c) => c.path);
    await git(wt, ['cherry-pick', '--abort'], { allowFailure: true });
    if (conflicts.length === 0) throw classifyGitError(['cherry-pick'], result);
    return { kind: 'needs-checkout', conflicts };
  } finally {
    await git(ctx, ['worktree', 'remove', '--force', dir], { allowFailure: true });
    await git(ctx, ['worktree', 'prune'], { allowFailure: true });
  }
}
```

- `commonDir` = `git rev-parse --git-common-dir` risolto in assoluto (il worktree va nel repo comune,
  non nel git dir di un worktree collegato).
- `GIT_LFS_SKIP_SMUDGE=1`: senza, `worktree add` scaricherebbe dal server tutti i file LFS del branch.
- Il branch viene aggiornato dal cherry-pick dentro il worktree: nessun `update-ref` manuale, la firma e
  gli hook funzionano come in un cherry-pick normale.
- In caso di conflitti **non** si lascia l'utente in un worktree nascosto: si annulla, e la UI propone
  "Cherry-pick into _b_ stopped on conflicts in 2 files. Check out _b_ and cherry-pick there?" →
  `switchTo` (doc 05) + strategia A, dove il flusso conflitti è quello standard.
- All'avvio dell'app: `git worktree prune` sul progetto aperto e rimozione di cartelle orfane in
  `balzar/worktrees` (crash a metà operazione).

Costo: per repository molto grandi `worktree add` esegue un checkout completo (secondi). Accettato:
è l'unico modo che conserva firma, hook e `-x`. Alternativa futura per Git ≥ 2.44: `git replay
--advance <branch> <range>` lavora in memoria senza worktree, ma è sperimentale, non firma i commit e
non esegue hook — da valutare solo come percorso veloce quando l'identità non firma.

### API

```ts
cherryPick(projectId: string, hashes: string[], options: CherryPickOptions, target?: { branch: string }): Promise<CherryPickResult>;
```

`target` assente o uguale al branch corrente → strategia A; altrimenti B. Se il working copy è
sporco, la strategia A con `noCommit: false` lascia fare a git (rifiuta solo se i file si toccano:
errore `local-changes-overwritten` → dialog "Stash and retry").

## UI

### Drag & drop (matrice del doc 04)

| Sorgente                | Target                                | Intento                            |
| ----------------------- | ------------------------------------- | ---------------------------------- |
| 1+ commit dalla History | branch corrente (sidebar) o riga HEAD | `commit.cherry-pick` (strategia A) |
| 1+ commit               | altro branch locale                   | `commit.cherry-pick` (strategia B) |
| 1+ commit               | "Working copy"                        | `commit.apply-no-commit`           |

- Ghost: "Cherry-pick 3 commits onto release/2.1".
- **Esecuzione immediata** al rilascio, senza dialog (come Tower), quando: nessun merge commit nella
  selezione e le opzioni di default bastano. Il toast di successo offre **Undo** (doc 19; per la
  strategia B l'undo è un `update-ref` del branch al valore precedente, registrato prima
  dell'operazione). Finché il doc 19 non c'è, mostrare un dialog di conferma compatto.
- Con merge commit o con `Alt` al rilascio → `CherryPickDialog` (opzioni `-x`, mainline, no-commit).

### Menu

- Commit (singolo o multiplo): "Cherry-pick onto _current_", "Cherry-pick onto ▸ _branch_…" (submenu
  con i branch locali recenti, max 10, + "Other branch…" con RefPicker), "Apply changes without
  committing".
- Barra menu: Commit → Cherry-pick (selezione in History).

### Inspector

Se il messaggio del commit contiene `(cherry picked from commit <sha>)`, riga "Picked from" con link
al commit originale (se caricato) — utile per orientarsi nei backport.

## Casi limite e trappole

- **Commit già antenato del target:** scartarlo prima di eseguire (`git merge-base --is-ancestor`
  per ciascuno); se tutti lo sono → "Nothing to cherry-pick: already on _b_".
- **Commit equivalenti già applicati** (stesso patch-id, SHA diverso): git li rende vuoti e si ferma.
  Con Git ≥ 2.45 `--empty=drop` li salta da solo; prima di allora, banner con Skip.
- **Branch target protetto/condiviso** (es. `main` con upstream): nessun blocco, ma il toast ricorda
  "main is now 3 commits ahead of origin/main".
- **Firma con 1Password nel worktree temporaneo:** l'env di `commitCtx` va passato anche al processo
  nel worktree (fatto: `wt` eredita `ctx.env`).
- **Operazione già in corso** → `assertIdle` lo impedisce con motivo, anche per la strategia B
  (che altrimenti funzionerebbe tecnicamente, ma confonderebbe).

## Test

- `cherryPickArgs` con tutte le combinazioni; `--end-of-options` presente.
- Integrazione: ordine di applicazione con selezione data al contrario; strategia A pulita; A con
  conflitto → `stopped` + `--continue` dopo risoluzione; A con commit vuoto → `stopped` senza conflitti;
  strategia B pulita → branch avanzato, working copy dell'utente identico (hash di `git status` e di
  `git stash create` invariati), worktree rimosso; B con conflitto → `needs-checkout`, branch target
  **non** modificato, nessun worktree residuo (`git worktree list` ha una riga sola); B su branch
  checked out in un altro worktree → errore classificato.

## Checklist di completezza

- [ ] DnD su branch corrente, altro branch, riga HEAD e Working copy funzionanti.
- [ ] Nessuno scenario lascia worktree temporanei o operazioni a metà nascoste all'utente.
- [ ] Multi-selezione applicata sempre dal più vecchio al più recente.
- [ ] Merge commit gestiti con scelta del parent; selezione mista rifiutata con spiegazione.
- [ ] Equivalenti da menu contestuale e barra menu.
