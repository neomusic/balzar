# 07 — Risoluzione dei conflitti

> **Priorità:** P0 (fase A), P2 (fase B: editor 3-way interno) · **Stima:** A 2 giorni, B 4 giorni ·
> **Dipende da:** 01 · **Necessario a:** 06 merge, 08 cherry-pick, 09/10 rebase, 13 revert, 15 stash apply, 20 pull

Merge, rebase, cherry-pick, revert e apply di uno stash si fermano sui conflitti. Oggi Balzar li mostra
come file con un "!" rosso nella lista unstaged, e l'unica azione possibile è "Stage", che li marca
risolti **anche se contengono ancora i marcatori** `<<<<<<<`. Tower, Fork, GitKraken hanno una sezione
dedicata, scelta rapida "mia/loro", integrazione con merge tool esterni; Fork e GitKraken anche un
editor di merge interno.

## Fase A — gestione completa senza editor interno

### Modello

`FileChange.conflict: ConflictKind` (doc 01) distingue i sette casi. I **nomi dei lati** dipendono
dall'operazione, ed è la trappola più comune:

| Operazione  | "ours" (`--ours`, stage :2)                         | "theirs" (`--theirs`, stage :3)                     |
| ----------- | --------------------------------------------------- | --------------------------------------------------- |
| merge, pull | branch corrente                                     | branch che si sta unendo (`MERGE_HEAD`)             |
| cherry-pick | branch corrente                                     | il commit applicato (`CHERRY_PICK_HEAD`)            |
| revert      | branch corrente                                     | l'inverso del commit (`REVERT_HEAD`)                |
| **rebase**  | **il branch su cui si ribasa** (`onto` + già fatti) | **il tuo commit** in riapplicazione (`REBASE_HEAD`) |
| stash apply | branch corrente                                     | lo stash                                            |

La UI **non mostra mai "ours/theirs"**: mostra le etichette risolte.

```ts
export interface ConflictSides {
  ours: string;
  theirs: string;
}

/** Labels shown on buttons: never "ours"/"theirs", which mean the opposite during a rebase. */
export function conflictSides(operation: OperationInProgress | null, status: RepoStatus, subjects: Map<string, string>): ConflictSides {
  const subject = (sha?: string) => (sha ? `${sha.slice(0, 7)} ${subjects.get(sha) ?? ''}`.trim() : 'incoming');
  switch (operation?.kind) {
    case 'rebase':
      return {
        ours: operation.onto ? `${shortRef(operation.onto)} (rebasing onto)` : 'upstream',
        theirs: `your commit ${subject(operation.incoming)}`,
      };
    case 'merge':
      return { ours: status.branch ?? 'HEAD', theirs: mergeSourceName(operation.message) ?? subject(operation.incoming) };
    case 'cherry-pick':
    case 'revert':
      return { ours: status.branch ?? 'HEAD', theirs: subject(operation.incoming) };
    default:
      return { ours: status.branch ?? 'HEAD', theirs: 'stash' };
  }
}
```

`mergeSourceName` estrae `x` da `MERGE_MSG` (`Merge branch 'x'`, `Merge remote-tracking branch 'origin/x'`).
I subject dei commit si leggono con un solo `git log --no-walk --format=%H%x1f%s <shas>`.

### Comandi di risoluzione (puri e testati)

```ts
export type Side = 'ours' | 'theirs';

/** Exact git commands that resolve one path by taking one side, for every unmerged state. */
export function resolutionArgs(kind: ConflictKind, side: Side, path: string): string[][] {
  const take = (s: Side) => [
    ['checkout', `--${s}`, '--', path],
    ['add', '--', path],
  ];
  const remove = [['rm', '--quiet', '--', path]];
  switch (kind) {
    case 'both-modified':
    case 'both-added':
      return take(side);
    case 'deleted-by-them': // we modified, they deleted
      return side === 'ours' ? [['add', '--', path]] : remove;
    case 'deleted-by-us': // we deleted, they modified
      return side === 'ours' ? remove : take('theirs');
    case 'added-by-us':
      return side === 'ours' ? [['add', '--', path]] : remove;
    case 'added-by-them':
      return side === 'ours' ? remove : take('theirs');
    case 'both-deleted':
      return remove;
  }
}
```

Service:

```ts
resolveConflict(projectId: string, path: string, side: Side): Promise<void>;
markResolved(projectId: string, paths: string[], force?: boolean): Promise<{ unresolved: string[] }>;
openMergeTool(projectId: string, path: string): Promise<void>;
```

### "Mark as resolved" con verifica dei marcatori

```ts
/** `git diff --check` flags "leftover conflict marker" lines (exit 2): refuse to stage those unless forced. */
async function filesWithMarkers(ctx: GitContext, paths: string[]): Promise<string[]> {
  const result = await gitRaw(ctx, ['diff', '--check', '--', ...paths]);
  const flagged = new Set<string>();
  for (const line of result.stdout.split('\n')) {
    const match = /^(.+):\d+: leftover conflict marker$/.exec(line);
    if (match) flagged.add(match[1]!);
  }
  return [...flagged];
}
```

Verificato su Git 2.43: su un file `UU` con marcatori, `git diff --check` stampa
`f:2: leftover conflict marker` ed esce con 2. Le altre segnalazioni di `--check` (spazi finali) vanno
ignorate: si filtra solo per quel messaggio.

Flusso: `markResolved` → se ci sono file con marcatori ritorna `{ unresolved }` → la UI chiede
"_session.ts_ still contains conflict markers. Mark as resolved anyway?" → `force: true`.
Anche lo **Stage** generico (`api.stage`) su un file in conflitto passa da questa verifica: è oggi il
modo più facile di committare marcatori per sbaglio.

### Merge tool esterno

```ts
async openMergeTool(projectId, path) {
  const tool = store.settings.mergeTool; // '' = use the user's git config (merge.tool)
  await git(repoCtx(projectId), [
    '-c', 'mergetool.keepBackup=false',   // no *.orig files left in the worktree
    'mergetool', '--no-prompt', ...(tool ? [`--tool=${tool}`] : []), '--', path,
  ]);
}
```

- `git mergetool` **blocca finché il tool non si chiude** (è voluto: git valuta l'esito e fa
  `git add` se il tool riporta successo). Non deve bloccare la UI: niente `busy` globale per questa
  chiamata (che oggi disabilita tutta la toolbar), ma uno stato locale "Waiting for _Meld_ to close…"
  sulla riga del file, con le altre azioni libere.
- Nuova impostazione `mergeTool` in Settings → Git: select con "Use Git configuration" (default),
  `vscode`, `meld`, `kdiff3`, `p4merge`, `bc`, `opendiff` (solo macOS), `vimdiff` escluso (serve un
  terminale). Per i tool non noti a git (`vscode` lo è dalla 2.40? — verificare; altrimenti fornire
  `-c mergetool.vscode.cmd='code --wait --merge "$REMOTE" "$LOCAL" "$BASE" "$MERGED"'`).
- Se `merge.tool` non è configurato e l'impostazione è vuota → voce disabilitata con motivo "Choose a
  merge tool in Settings".

### UI nel Working copy

Quando ci sono conflitti, sopra "Unstaged" compare una sezione **Conflicts** (i file in conflitto non
compaiono più in Unstaged/Staged):

```
CONFLICTS · 2                                     merging feature/login into main
  ⚠ src/auth/session.ts        both modified   [Use main] [Use feature/login] [Merge tool] [✓]
  ⚠ assets/logo.png            both modified   [Use main] [Use feature/login]            [✓]
```

- Icona per tipo (`both-modified`, `deleted-by-them`, …) e descrizione esplicita al hover
  ("You deleted this file; feature/login modified it").
- File binari (diff `Binary files … differ`): niente merge tool testuale proposto di default, solo
  scelta di un lato.
- Il diff a destra per un file in conflitto mostra il **combined diff** (`git diff -- path`, che per
  un unmerged produce il formato `@@@`): va esteso `parseDiff` per le righe a due colonne di marcatori
  (`++`, `+ `, ` +`, `--`…) oppure, più semplice per la fase A, mostrare il contenuto del working file
  con i marcatori evidenziati.
- Commit area: con operazione `merge`/`cherry-pick`/`revert`/`squash` il messaggio è precompilato da
  `operation.message`; il bottone dice "Conclude merge", "Commit cherry-pick", ecc. ed è disabilitato
  finché la sezione Conflicts non è vuota.
- Banner (doc 01) in alto con Continue/Skip/Abort.

## Fase B — editor di merge interno (P2)

Per chi non ha un merge tool: vista a tre colonne _mine | result | theirs_ come in Fork/GitKraken.

- **Lettura** dei tre lati senza toccare il working file: `git show :1:<path>` (base), `:2:` (ours),
  `:3:` (theirs). Il risultato iniziale è il working file con i marcatori.
- **Parser dei marcatori** (puro, testato), compatibile con `merge.conflictStyle` `merge`, `diff3` e
  `zdiff3` (non si cambia la config dell'utente):

```ts
export type Block =
  | { kind: 'text'; lines: string[] }
  | { kind: 'conflict'; ours: string[]; base: string[] | null; theirs: string[]; oursLabel: string; theirsLabel: string };

export function parseConflictMarkers(text: string, markerSize = 7): Block[] {
  const open = '<'.repeat(markerSize), base = '|'.repeat(markerSize), sep = '='.repeat(markerSize), close = '>'.repeat(markerSize);
  // State machine over lines; a marker counts only at column 0 followed by a space or end of line
  // (a line of "=======" inside a Markdown file is not a separator outside a conflict block).
  …
}
```

`markerSize` viene dall'attributo `conflict-marker-size` (`git check-attr conflict-marker-size -- path`).

- **Scrittura**: serve un comando Rust nuovo, limitato alla working tree del progetto:

```rust
/// Writes a file inside the repository's working tree; refuses anything that resolves outside it or inside .git.
#[tauri::command]
fn write_worktree_file(repo_root: String, relative_path: String, contents: String) -> CommandResult<()>;
```

con le stesse regole di `write_app_file` (solo componenti `Normal`), più: canonicalizzazione del
padre, prefisso `repo_root`, nessun componente `.git`. Line ending: preservare quelli del file
originale (rilevare `\r\n` e riapplicarli dopo la modifica).

- Per blocco: "Take mine", "Take theirs", "Take both (mine first / theirs first)", modifica manuale
  nella colonna centrale (textarea monospaced semplice; niente editor pesanti nel bundle).
- "Save and mark resolved" = scrittura + `git add`.

## Casi limite e trappole

- **Conflitti di rename** (`rename/rename`, `rename/delete`): compaiono come più path `u` (o `AU`/`UA`);
  la tabella `resolutionArgs` li copre path per path, ma l'etichetta deve dire "renamed differently on
  both sides" leggendo i messaggi di merge (`--no-messages` non va usato nel merge vero).
- **Sottomoduli in conflitto:** `git checkout --ours` non si applica; mostrare il messaggio "Resolve
  submodule conflicts from the terminal" (fuori scope).
- **File con CRLF/encoding non UTF-8:** l'editor interno lavora su testo; se `git check-attr` dice
  `binary` o il contenuto non è UTF-8 valido, solo scelta di un lato.
- **`rerere`:** se l'utente ha `rerere.enabled`, alcuni conflitti si risolvono da soli e il file non è
  più `u`: nessun problema, ma mostrare "Resolved using recorded resolution" se lo stderr lo dice.
- **Commit con conflitti risolti ma non tutti staged:** il bottone commit resta disabilitato fino a
  sezione vuota; un `git commit` da terminale fallirebbe comunque.

## Test

- `resolutionArgs`: tabella completa 7 tipi × 2 lati.
- `conflictSides`: nel rebase "theirs" è il commit riapplicato.
- `filesWithMarkers`: output reale con marcatori + avvisi whitespace mescolati.
- `parseConflictMarkers`: stile merge, diff3, zdiff3, `conflict-marker-size=10`, `=======` fuori da un
  conflitto, file che termina senza newline.
- Integrazione: merge con `UU`, `DU`, `UD` → risolti con ogni lato → `git status` pulito e
  `git commit` conclude il merge.

## Checklist di completezza

- [ ] Nessun percorso della UI permette di marcare risolto un file con marcatori senza conferma esplicita.
- [ ] Le etichette dei lati sono corrette per merge, rebase, cherry-pick, revert, stash.
- [ ] Il merge tool esterno non blocca il resto dell'interfaccia.
- [ ] Il bottone Continue/Commit si abilita da solo all'ultimo file risolto.
- [ ] Funziona anche con un repository a metà operazione aperto all'avvio.
