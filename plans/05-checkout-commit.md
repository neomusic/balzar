# 05 — Checkout di un commit specifico (detached HEAD) e cambio branch sicuro

> **Priorità:** P1 · **Stima:** 1,5 giorni · **Dipende da:** 01, 02

Oggi si può fare il checkout solo di un branch (doppio click in sidebar) e `checkout()` in
`service.ts` non gestisce il working copy sporco: se git rifiuta, l'utente vede lo stderr grezzo. Non
c'è modo di andare su un commit o un tag, né un'indicazione chiara dello stato detached oltre al
testo "detached HEAD" nella toolbar.

## Obiettivo

- "Checkout this commit…" dal menu del commit (history, inspector), dei tag e dei branch remoti
  ("Checkout detached").
- Un solo percorso di cambio (`switchTo`) per branch e commit, con gestione del working copy sporco:
  **Stash and switch** / **Bring changes along** / Cancel.
- Stato detached evidente, con uscite chiare: creare un branch qui, tornare al branch precedente.
- Avviso prima di abbandonare commit fatti in detached HEAD che resterebbero irraggiungibili.

## Core

### API (`web/shared/api.ts`)

```ts
export type SwitchTarget = { kind: 'branch'; name: string } | { kind: 'commit'; rev: string };
export type DirtyStrategy = 'bring' | 'stash';

export interface SwitchPreview {
  dirty: boolean;
  /** Commits only HEAD reaches: leaving a detached HEAD would orphan them. */
  orphaned: Commit[];
  /** `@{-1}`, when it names a branch: offered as "Back to <name>". */
  previousBranch: string | null;
}

previewSwitch(projectId: string): Promise<SwitchPreview>;
switchTo(projectId: string, target: SwitchTarget, strategy: DirtyStrategy): Promise<void>;
```

Il vecchio `checkout(projectId, branch)` diventa un adattatore su `switchTo` (stessa risoluzione
locale/remoto di oggi) finché la UI non è migrata.

### Implementazione (`web/core/ops/switch.ts`, nuovo)

```ts
export async function previewSwitch(ctx: GitContext, status: RepoStatus): Promise<SwitchPreview> {
  const [orphanedRaw, previous] = await Promise.all([
    status.detached
      ? git(ctx, ['log', `--format=${LOG_FORMAT}`, 'HEAD', '--not', '--branches', '--tags', '--remotes'], { allowFailure: true })
      : Promise.resolve(''),
    git(ctx, ['rev-parse', '--abbrev-ref', '@{-1}'], { allowFailure: true }),
  ]);
  const name = previous.trim();
  return {
    dirty: status.changes.some((c) => c.worktree !== 'untracked'),
    orphaned: parseLog(orphanedRaw),
    // When @{-1} was itself a detached HEAD, Git 2.43 prints nothing (older versions may print the SHA): not a branch to go back to.
    previousBranch: name && !/^[0-9a-f]{40}$/.test(name) ? name : null,
  };
}

export async function switchTo(ctx: GitContext, gitDir: string, target: SwitchTarget, strategy: DirtyStrategy): Promise<void> {
  await assertIdle(gitDir);
  const rev = target.kind === 'commit' ? await verifyCommit(ctx, target.rev) : null;
  let stashed = false;
  if (strategy === 'stash') {
    const before = (await git(ctx, ['rev-parse', '-q', '--verify', 'refs/stash'], { allowFailure: true })).trim();
    await git(ctx, ['stash', 'push', '--include-untracked', '-m', `Balzar: before switching to ${describe(target)}`]);
    stashed = (await git(ctx, ['rev-parse', '-q', '--verify', 'refs/stash'], { allowFailure: true })).trim() !== before;
  }
  try {
    if (rev) await git(ctx, ['checkout', '--detach', rev]);
    else await checkoutBranch(ctx, (target as { name: string }).name); // existing local/remote resolution
  } catch (error) {
    // Put the user's work back exactly as it was before reporting the failure.
    if (stashed) await git(ctx, ['stash', 'pop', '--index'], { allowFailure: true });
    throw error;
  }
}

/** `^{commit}` peels annotated tags; --end-of-options keeps a user-typed "-x" from becoming a flag. */
async function verifyCommit(ctx: GitContext, rev: string): Promise<string> {
  const sha = (await git(ctx, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${rev}^{commit}`], { allowFailure: true })).trim();
  if (!sha) throw new Error(`${rev} is not a commit`);
  return sha;
}
```

Scelte:

- **Lo stash non viene ri-applicato automaticamente** dopo il cambio. Sul nuovo branch potrebbe
  andare in conflitto, e l'utente ha scelto "stash" proprio per partire pulito. Il toast finale dice
  "Your changes are in the stash _Balzar: before switching…_" con l'azione "Apply now" (doc 15).
- **`bring`** = `git checkout` semplice: git porta con sé le modifiche quando non toccano file che
  cambiano tra i due commit, altrimenti rifiuta con `local-changes-overwritten` (doc 01). In quel caso
  la UI riapre il dialog con "Stash and switch" preselezionato.
- `--detach` esplicito anche per i tag e i branch remoti in modalità detached: niente ambiguità tra
  nome di file e ref (`git checkout v1.0` con un file `v1.0` nel repo).
- `checkout` invece di `switch`: `switch` richiede 2.23, `checkout --detach` funziona dappertutto.

### Modello

`RepoStatus.head` (doc 01) dà lo SHA corrente; in detached la toolbar mostra
`detached at 3f2a1c9` + i tag che puntano lì (dai ref della history).

## UI

### Dialog `SwitchDialog` (`web/ui/repo/dialogs/SwitchDialog.tsx`)

Aperto solo se serve chiedere qualcosa — altrimenti il cambio è immediato:

```
Switch to 3f2a1c9 "Fix token refresh"

You have uncommitted changes in 4 files.
  ◉ Stash them and switch          (recommended)
  ○ Bring them along               (fails if a file differs between the two commits)

⚠ 2 commits made on this detached HEAD are not on any branch and will be hard to find:
    a1b2c3d  WIP parser
    d4e5f6a  try fix
  [Create branch "…" for them first]

                                        [Cancel]  [Switch]
```

### Banner detached (nel Working copy e in History, sotto la toolbar)

```
You are not on a branch — HEAD is at 3f2a1c9. Commits made here are not on any branch.
                                [Create branch here…]  [Back to main]
```

"Create branch here…" = `git checkout -b <name>` (doc 14 `createBranch` con `startPoint` HEAD e
checkout). "Back to _main_" = `switchTo({ kind: 'branch', name: previousBranch })`.

### Punti d'ingresso

| Dove                                   | Azione registro                                                  |
| -------------------------------------- | ---------------------------------------------------------------- |
| Menu commit                            | `commit.checkout`                                                |
| Menu tag                               | `tag.checkout`                                                   |
| Menu branch remoto                     | `remote-branch.checkout-detached`                                |
| Barra menu → Branch → Checkout…        | `repo.checkout-picker` (RefPicker del doc 12; accetta anche SHA) |
| Doppio click branch (esistente)        | `branch.checkout` → stesso `switchTo`                            |
| Barra menu → Commit → Checkout Commit… | selezione corrente in History                                    |

## Casi limite e trappole

- **Sottomoduli:** `git checkout` non aggiorna i sottomoduli. Se `.gitmodules` esiste e lo SHA dei
  sottomoduli cambia, toast "Submodules changed — Update submodules" (doc 22).
- **File non tracciati che verrebbero sovrascritti** (`untracked-overwritten`): "Bring along" fallisce,
  "Stash" funziona perché include i non tracciati.
- **Repository senza commit** (`head === null`): azioni di checkout commit nascoste.
- **Detached su un commit che è anche la punta di un branch:** proporre nel menu "Checkout _branch_"
  come prima voce, perché quasi sempre è ciò che l'utente vuole; il detached resta come seconda voce.
- **Conflitto nel ripristino dello stash dopo un errore:** `stash pop --index` con `allowFailure`; se
  fallisce, lo stash resta e il messaggio d'errore lo dice esplicitamente.
- **Hook `post-checkout` lenti** (husky, lfs): il cambio può durare secondi; spinner nella toolbar.

## Test

- Integrazione (`tests/integration/switch.test.ts`): checkout di commit pulito → `detached`; con
  modifiche compatibili + `bring` → modifiche presenti; con modifiche in conflitto + `bring` → errore
  `local-changes-overwritten`, working copy intatto; con `stash` → working copy pulito, nuovo stash in
  cima con il messaggio previsto; `previewSwitch` da detached con 2 commit nuovi → `orphaned.length === 2`;
  `@{-1}` dopo un detached → `previousBranch === null`.
- Unit: `verifyCommit` rifiuta input che inizia con `-`.

## Checklist di completezza

- [ ] Tutti i checkout passano da `switchTo` (nessun altro `git checkout` nella UI).
- [ ] In nessun caso un errore lascia le modifiche dell'utente solo nello stash senza dirlo.
- [ ] Banner detached visibile e azioni funzionanti; Push disabilitato con motivo.
- [ ] Avviso commit orfani prima di lasciare un detached HEAD.
- [ ] Voce nel menu contestuale di commit, tag, branch remoto e nella barra menu.
