# 12 — Confronti: file con un altro branch, branch con branch, commit con commit

> **Priorità:** P1 · **Stima:** 2,5 giorni · **Dipende da:** 01, 02 · **Fornisce:** `RefPicker` usato da 05, 06, 08, 09, 10, 14, 20

Oggi un diff è sempre "file vs index" (Working copy) o "commit vs suo parent" (History). Non si può
vedere com'è un file su un altro branch, né cosa contiene un branch rispetto a un altro prima di un
merge — operazioni quotidiane in Tower ("Compare"), Fork e GitKraken.

## Obiettivo

1. **File vs altro ref**: dal menu di un file (Working copy o commit) "Compare with branch…" → diff del
   file tra il ref scelto e la versione corrente (working tree, o il commit da cui si parte).
2. **Branch vs branch**: "Compare _x_ with _current_" → vista con due schede: _Commits_ (cosa c'è in
   _x_ che non c'è in _current_ e viceversa) e _Files_ (diff complessivo).
3. **Commit vs commit / range**: multi-selezione di due commit → "Compare _a_…_b_".
4. **Commit vs working tree**: dal menu commit, "Compare with working tree".
5. Componente **RefPicker** riutilizzabile.

## Semantica dei diff (da scegliere esplicitamente nella UI)

| Confronto                      | Comando                      | Significato                                                                                                                                   |
| ------------------------------ | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| file: working tree vs ref      | `git diff <ref> -- <path>`   | cosa cambierebbe nel file passando da _ref_ al mio stato attuale                                                                              |
| file: ref A vs ref B           | `git diff <A> <B> -- <path>` | differenza diretta tra le due versioni                                                                                                        |
| branch: "cosa porta _x_"       | `git diff <current>...<x>`   | modifiche di _x_ dal punto di divergenza (quello che un merge introdurrebbe, ignorando ciò che è cambiato su _current_) — default, come le PR |
| branch: differenza diretta     | `git diff <current> <x>`     | stato finale vs stato finale                                                                                                                  |
| commit su _x_ non su _current_ | `git log <current>..<x>`     | "Incoming"                                                                                                                                    |
| commit su _current_ non su _x_ | `git log <x>..<current>`     | "Outgoing"                                                                                                                                    |

La vista branch mostra un selettore **"Changes since divergence (…)"** / **"Direct difference (..)"**
con la spiegazione al hover: è la fonte di confusione principale tra due e tre punti.

## Core

```ts
export type DiffSide = { kind: 'worktree' } | { kind: 'index' } | { kind: 'rev'; rev: string };

export interface CompareRequest {
  from: DiffSide;
  to: DiffSide;
  paths?: string[];
  /** Three-dot: diff `to` against merge-base(from, to). Only for rev/rev. */
  sinceDivergence?: boolean;
}

compare(projectId: string, request: CompareRequest): Promise<string>;                 // unified diff text
compareStat(projectId: string, request: CompareRequest): Promise<DiffStatEntry[]>;    // file list with counts
compareCommits(projectId: string, a: string, b: string): Promise<{ incoming: Commit[]; outgoing: Commit[] }>;
resolveRef(projectId: string, input: string): Promise<ResolvedRef | null>;
listRefs(projectId: string): Promise<RefEntry[]>;
```

```ts
export function compareArgs(request: CompareRequest): string[] {
  const { from, to } = request;
  const args = ['diff', '--find-renames', '--no-ext-diff'];
  if (from.kind === 'rev' && to.kind === 'rev') {
    args.push(request.sinceDivergence ? `${from.rev}...${to.rev}` : from.rev, ...(request.sinceDivergence ? [] : [to.rev]));
  } else if (from.kind === 'rev' && to.kind === 'worktree') {
    args.push(from.rev);
  } else if (from.kind === 'rev' && to.kind === 'index') {
    args.push('--cached', from.rev);
  } else if (from.kind === 'index' && to.kind === 'worktree') {
    // plain `git diff`
  } else {
    throw new Error('Unsupported comparison'); // worktree→rev is expressed with --reverse by the caller, see below
  }
  return [...args, '--', ...(request.paths ?? [])];
}
```

- Direzione invertita (es. "ref vs working tree" vs "working tree vs ref"): `--reverse` invece di
  combinazioni speciali; la UI ha un pulsante ⇄ "Swap sides".
- `--no-ext-diff`: un `diff.external` dell'utente romperebbe il parser.
- Il ref è sempre risolto prima con `resolveRef` (`rev-parse --verify --end-of-options <x>^{commit}`)
  e passato come SHA: così un nome ambiguo (branch e file omonimi) non cambia significato e
  `--end-of-options` non serve nel diff stesso.
- **File rinominati tra i due ref:** `git diff A B -- path` con il solo nuovo path mostra il file come
  aggiunto. Per il confronto di un singolo file si usa `--find-renames` senza limitare ai path, poi si
  filtra la voce del file (o del suo `origPath`) dall'output `--name-status`; il diff vero viene poi
  chiesto con entrambi i path (`-- old new`). Documentare nel tooltip "Followed rename from …".
- **File assente nel ref:** il diff lo mostra come aggiunto/rimosso; la UI lo dice in chiaro
  ("_session.ts_ does not exist on _main_").

`compareStat` usa `git diff --numstat -z` (stessi argomenti) per la lista file con +/−, e
`--name-status -z` per lo stato (A/M/D/R). Formato `-z` per path con spazi/newline.

`compareCommits`: `git log --format=<LOG_FORMAT> a..b` e `b..a`, limitati a 500 con `-n` e indicazione
"500+".

### RefPicker — dati

```ts
export interface RefEntry {
  name: string;                          // short name
  kind: 'local' | 'remote' | 'tag';
  sha: string;
  date: string;                          // committerdate, for "recent first"
  current?: boolean;
}

/** One for-each-ref call: branches, remote branches and tags, newest first. */
export async function listRefs(ctx: GitContext): Promise<RefEntry[]> {
  const raw = await git(ctx, ['for-each-ref', '--sort=-committerdate',
    `--format=%(refname)${FIELD}%(refname:short)${FIELD}%(objectname)${FIELD}%(committerdate:iso-strict)${FIELD}%(HEAD)${FIELD}%(*objectname)`,
    'refs/heads', 'refs/remotes', 'refs/tags']);
  // tags: use %(*objectname) (peeled) when present so annotated tags resolve to their commit
  …
}
```

## UI

### `RefPicker` (`web/ui/components/RefPicker.tsx`)

Input con dropdown (combobox ARIA): gruppi _Branches_, _Remote branches_, _Tags_, _Recent_; filtro
fuzzy (stesso `fuzzy.ts` della palette, doc 03); accetta anche uno SHA o un'espressione (`HEAD~3`,
`v1.2^`), validata con `resolveRef` dopo 200 ms di pausa, mostrando il subject del commit risolto o
"Unknown revision". Navigazione da tastiera completa; `Enter` conferma, `Esc` chiude. Props:
`{ value, onChange, exclude?: string[], kinds?: RefEntry['kind'][], allowRevision?: boolean }`.

### Vista Compare (`web/ui/repo/compare/CompareView.tsx`)

Nuova `View` di `RepoView`: `{ kind: 'compare'; from: DiffSide; to: DiffSide; paths?: string[] }`.

```
Compare  [ main ▾ ]  ⇄  [ feature/login ▾ ]   (•) Changes since divergence  ( ) Direct difference

[ Commits  7 incoming · 2 outgoing ]  [ Files  12 ]
┌ file list (+/−, status) ┐┌ diff (CommitDiff/FileDiff esistenti) ┐
```

- Scheda Files riusa `CommitDiff` (`web/ui/repo/Diff.tsx`), già con collapse per file e statistiche.
  Per diff grandi caricare il testo **per file** al click (`compare` con `paths: [file]`), non tutto
  insieme: `MAX_LINES = 4000` in `Diff.tsx` tronca altrimenti il diff complessivo.
- Scheda Commits riusa le righe della History (senza grafo), cliccabili → apre il commit in History.
- Azioni contestuali nella vista: "Merge _x_ into _current_…" (doc 06), "Create pull request" (doc 21),
  "Save diff as patch…" (doc 11, `diff --output`).
- Per un singolo file la vista apre direttamente il diff a tutta larghezza, con header
  "_path_ — working tree vs _main_" e il bottone "Restore this version from _main_…"
  (`git restore --source=<sha> -- <path>`, conferma se il file ha modifiche).

### Punti d'ingresso

| Superficie                                    | Richiesta                                                  |
| --------------------------------------------- | ---------------------------------------------------------- |
| Menu file Working copy → Compare with branch… | `from: rev(picked)`, `to: worktree`, `paths: [file]`       |
| Menu file in un commit → Compare with…        | `from: rev(picked)`, `to: rev(commit)`, `paths: [file]`    |
| Menu commit → Compare with working tree       | `from: rev(commit)`, `to: worktree`                        |
| Menu commit → Compare with HEAD               | `from: rev(commit)`, `to: rev(HEAD)`                       |
| Multi-selezione 2 commit → Compare            | `from: rev(older)`, `to: rev(newer)`                       |
| Menu branch → Compare with _current_          | `from: rev(current)`, `to: rev(branch)`, `sinceDivergence` |
| Barra menu Branch → Compare Branches…         | vista vuota con due RefPicker                              |

## Casi limite e trappole

- **Submodule:** il diff mostra `Subproject commit a..b`; `parseDiff` lo deve riconoscere come voce
  "submodule" invece di un file testuale vuoto (aggiungere il caso in `parseDiff.ts`).
- **Binari:** già gestiti (`Binary files … differ`).
- **Diff enormi** (lockfile, vendor): numstat prima, diff su richiesta, file con > 5000 righe cambiate
  collassati di default con "Show anyway".
- **`diff.noprefix`, `diff.mnemonicPrefix` nella config utente** cambiano i prefissi `a/` `b/` e rompono
  `FILE_HEADER` in `parseDiff.ts`: forzare `-c diff.noprefix=false -c diff.mnemonicPrefix=false` in
  tutte le chiamate diff (anche quelle esistenti in `service.ts`).
- **Ref cancellato mentre la vista è aperta:** al reload, errore "_x_ no longer exists" con ritorno alla
  scelta.

## Test

- `compareArgs`: tutte le combinazioni ammesse e l'errore per quelle non ammesse.
- `listRefs`: tag annotato risolto al commit (`%(*objectname)`), branch corrente marcato.
- Integrazione: file modificato su un branch → diff vs worktree corretto; file rinominato su _x_ →
  diff seguito con `origPath`; tre punti vs due punti differiscono quando _current_ è avanzato.
- `parseDiff`: voce submodule, prefissi forzati.

## Checklist di completezza

- [ ] Il file corrente si può confrontare con qualsiasi branch/tag/SHA da menu contestuale.
- [ ] Vista branch-vs-branch con commit incoming/outgoing e file, con semantica 2/3 punti spiegata.
- [ ] `RefPicker` usato da tutti i dialog che chiedono un ref (merge, rebase, checkout, nuovo branch…).
- [ ] Nessun diff ignora la config `diff.*` dell'utente in modo da rompere il parser.
- [ ] Diff grandi caricati per file, nessun freeze oltre 100 ms nel rendering.
