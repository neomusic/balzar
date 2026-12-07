# 16 — Staging, unstaging e discard parziali (hunk e righe)

> **Priorità:** P1 · **Stima:** 3 giorni · **Dipende da:** 01, 02

Tower, Fork, GitKraken e Sourcetree permettono di mettere in stage un solo hunk o singole righe,
direttamente dal diff. Balzar lavora solo per file intero. È una delle funzioni più usate per fare
commit puliti e la sua assenza spinge l'utente al terminale (`git add -p`).

## Obiettivo

- Nel diff del Working copy, su ogni hunk: **Stage hunk** / **Discard hunk** (lato unstaged),
  **Unstage hunk** (lato staged).
- Selezione di righe (click, Shift+click, trascinamento sul gutter) → **Stage lines** / **Unstage
  lines** / **Discard lines**.
- Menu contestuale sul diff con le stesse voci (doc 02) e scorciatoie (`s` stage, `u` unstage,
  `d` discard, doc 03).

## Core

### Principio

Si costruisce una **patch minima** con le sole modifiche scelte e la si applica con `git apply`. Il punto
delicato è la **base**: il lato del diff a cui il file corrisponde _oggi_ nel punto di applicazione.

| Azione            | Diff di partenza              | Base  | Applicazione                                     |
| ----------------- | ----------------------------- | ----- | ------------------------------------------------ |
| Stage selezione   | `git diff -- <path>`          | `old` | `git apply --cached --recount -`                 |
| Unstage selezione | `git diff --cached -- <path>` | `new` | `git apply --cached --reverse --recount -`       |
| Discard selezione | `git diff -- <path>`          | `new` | `git apply --reverse --recount -` (working tree) |

Le righe **non selezionate** che esistono sulla base diventano contesto; quelle che non esistono sulla
base spariscono dalla patch. Con base `old` (stage) una riga `-` non scelta diventa contesto e una `+`
non scelta sparisce; con base `new` (unstage, discard) è l'inverso. Usare la stessa trasformazione in
entrambe le direzioni è l'errore classico: la patch inversa non combacia più con l'index o con il
working tree, e `git apply` la rifiuta.

`--recount` fa ricalcolare a git i conteggi degli header `@@`, così non si fa aritmetica fragile sui
conteggi. Gli start vanno comunque corretti per gli hunk precedenti applicati solo in parte (`delta`
sotto).

### Il parser va esteso

`web/ui/repo/diff/parseDiff.ts` oggi scarta ciò che serve per ricostruire una patch:

- le righe di header del file (`diff --git`, `index …`, `--- a/…`, `+++ b/…`, `new file mode`, …);
- il marcatore `\ No newline at end of file` (oggi saltato con `line.startsWith('\\')`): **senza, una
  patch che tocca l'ultima riga di un file senza newline finale non si applica**, o peggio aggiunge un
  newline;
- i `\r` finali (CRLF): `split('\n')` li conserva nel testo, bene, ma la ricostruzione deve
  riemetterli identici.

Il parser va spostato in `web/shared/diff/parseDiff.ts` (serve sia alla UI sia al core) ed esteso:

```ts
export interface DiffLine {
  type: 'add' | 'del' | 'context';
  oldNo?: number;
  newNo?: number;
  text: string;
  /** The following "\ No newline at end of file" applies to this line. */
  noNewline?: boolean;
}

export interface DiffFile {
  path: string;
  origPath?: string;
  status: DiffStatus;
  binary: boolean;
  /** Raw header lines from `diff --git` up to the first hunk, replayed verbatim in partial patches. */
  header: string[];
  hunks: DiffHunk[];
}
```

### Costruzione della patch — `web/core/partialPatch.ts` (nuovo, puro)

Algoritmo **validato contro git 2.43** con uno script che esegue stage, unstage e discard su repository
reali. Gli 11 scenari, tutti passati per le tre azioni: una riga di due aggiunte; `-` non scelta che
diventa contesto; solo la `-`; ultima riga senza newline modificata scegliendo solo la `+`, solo la
`-`, entrambe; aggiunta dopo una riga finale senza newline; solo il secondo di due hunk; CRLF; riga
finale rimossa con aggiunta precedente; newline finale tolto solo nel nuovo file. Quei casi diventano
i test di `tests/core/partialPatch.test.ts`.

```ts
const NO_NEWLINE = '\\ No newline at end of file';

/** The side of the diff the target (index or working tree) matches where nothing is selected. */
export type PatchBase = 'old' | 'new';

interface Entry {
  kind: ' ' | '-' | '+';
  text: string;
  /** The source line was the last line of its side and had no trailing newline. */
  eofNoNewline: boolean;
}

/** `selected` holds `${hunkIndex}:${lineIndex}` keys of add/del lines. Returns null when nothing is selected. */
export function buildPartialPatch(file: DiffFile, selected: ReadonlySet<string>, base: PatchBase): string | null {
  const baseType = base === 'old' ? 'del' : 'add';
  const out = [...file.header];
  let delta = 0; // lines added minus removed by the hunks emitted so far
  file.hunks.forEach((hunk, h) => {
    const picked = (l: number) => hunk.lines[l]!.type !== 'context' && selected.has(`${h}:${l}`);
    if (!hunk.lines.some((_, l) => picked(l))) return;
    const entries: Entry[] = [];
    hunk.lines.forEach((line, l) => {
      const eofNoNewline = line.noNewline ?? false;
      if (line.type === 'context') entries.push({ kind: ' ', text: line.text, eofNoNewline });
      else if (picked(l)) entries.push({ kind: line.type === 'add' ? '+' : '-', text: line.text, eofNoNewline });
      else if (line.type === baseType) entries.push({ kind: ' ', text: line.text, eofNoNewline }); // unselected, present on the base
      // unselected and absent from the base: not part of this patch
    });
    const net = entries.filter((e) => e.kind === '+').length - entries.filter((e) => e.kind === '-').length;
    const oldStart = base === 'old' ? hunk.oldStart : hunk.newStart - delta;
    const newStart = base === 'old' ? hunk.oldStart + delta : hunk.newStart;
    delta += net;
    out.push(`@@ -${oldStart} +${newStart} @@${hunk.header ? ` ${hunk.header}` : ''}`, ...renderEntries(entries));
  });
  return out.length > file.header.length ? `${out.join('\n')}\n` : null;
}

/**
 * "\ No newline at end of file" belongs after the last line of a side, and only when the line that ends
 * up last had no newline in its source. A context line that ends one side without a newline but not the
 * other cannot be expressed as context: it is split into a removal and an addition.
 */
function renderEntries(entries: readonly Entry[]): string[] {
  const lastOld = entries.findLastIndex((e) => e.kind !== '+');
  const lastNew = entries.findLastIndex((e) => e.kind !== '-');
  const oldNoNewline = (i: number) => i === lastOld && entries[i]!.eofNoNewline;
  const newNoNewline = (i: number) => i === lastNew && entries[i]!.eofNoNewline;
  const body: string[] = [];
  entries.forEach((entry, i) => {
    if (entry.kind === ' ' && oldNoNewline(i) !== newNoNewline(i)) {
      body.push(`-${entry.text}`, ...(oldNoNewline(i) ? [NO_NEWLINE] : []), `+${entry.text}`, ...(newNoNewline(i) ? [NO_NEWLINE] : []));
      return;
    }
    const marker = (entry.kind !== '+' && oldNoNewline(i)) || (entry.kind !== '-' && newNoNewline(i));
    body.push(`${entry.kind}${entry.text}`, ...(marker ? [NO_NEWLINE] : []));
  });
  return body;
}
```

"Stage hunk" = tutte le righe modificate dell'hunk selezionate: stesso codice, nessun caso speciale.

> **La selezione segue l'allineamento di git, non l'intuizione.** Esempio verificato: da `a b c` (senza
> newline finale) a `a X b`, git produce `-b -c +X +b`, non `+X … -c`. Scegliere solo `+X` porta
> l'index a `a b c X`. È corretto rispetto al diff mostrato, ed è il motivo per cui la UI seleziona
> righe del diff visualizzato e non "intenzioni".

### Applicazione e verifica

```ts
async applyPartial(projectId: string, path: string, selection: LineRef[], action: 'stage' | 'unstage' | 'discard') {
  const ctx = repoCtx(projectId);
  const diffText = await git(ctx, ['-c', 'diff.noprefix=false', 'diff', ...(action === 'unstage' ? ['--cached'] : []), '--no-ext-diff', '--', path]);
  const [file] = parseDiff(diffText);
  if (!file || file.binary) throw new Error('Only text changes can be staged line by line');
  const patch = buildPartialPatch(file, new Set(selection.map((s) => `${s.hunk}:${s.line}`)), action === 'stage' ? 'old' : 'new');
  if (!patch) return;
  const args = ['apply', '--recount', '--whitespace=nowarn',
    ...(action === 'discard' ? [] : ['--cached']),
    ...(action === 'stage' ? [] : ['--reverse'])];
  await git(ctx, [...args, '--check', '-'], { input: patch }); // dry run: fail before touching anything
  await git(ctx, [...args, '-'], { input: patch });
}
```

- Il diff si **rilegge al momento** dell'azione, non quello mostrato: se il file è cambiato nel
  frattempo, la selezione per indici potrebbe puntare ad altre righe. Si confronta un hash del testo
  del diff mostrato con quello appena letto; se diverso → "The file changed, the diff has been
  refreshed" e nessuna applicazione.
- Discard parziale: conferma (testo: "Discard 3 lines in session.ts?"), salvo `discardWithoutAsking`;
  per l'undo (doc 19) si salva prima la patch inversa in `undo/<id>.patch` (dati app).
- **Encoding:** `input` passa per una stringa JS (UTF-8). Se il diff contiene `�` (byte non
  UTF-8 decodificati da `from_utf8_lossy` in `run_process`), la patch non corrisponderebbe al file:
  disabilitare le azioni per righe su quel file con il motivo "File is not UTF-8".

### Casi da escludere (azione per file intero soltanto)

File binari, file non tracciati (non c'è un diff vs index: "Stage lines" su un nuovo file richiede
prima `git add --intent-to-add`, che modifica l'index — offrirlo come scelta esplicita "Track file,
then stage lines"), file in conflitto (doc 07), rinomine con modifiche (applicare con il path nuovo:
supportato da `git apply` se l'header è conservato), mode change puro.

## UI

`web/ui/repo/Diff.tsx`:

- `HunkView` riceve `actions?: { stage?(): void; unstage?(): void; discard?(): void }` e mostra i
  bottoni nell'header dell'hunk (visibili all'hover, sempre visibili da tastiera con focus).
- `LineRow` diventa selezionabile sul gutter (`40px` delle due colonne di numeri): mousedown + drag
  seleziona un intervallo, Shift+click estende, Cmd/Ctrl+click aggiunge. Solo righe `add`/`del` sono
  selezionabili; le righe di contesto no.
- Barra flottante sopra la selezione: "Stage 4 lines" · "Discard…".
- `FileDiff` (Working copy) passa le azioni in base a `selection.staged`; `CommitDiff` (History) no.
- Dopo l'azione: `onChanged()` → reload dello status e del diff; la posizione di scroll del diff si
  conserva (ancorare all'hunk successivo a quello modificato).

## Test

`tests/core/partialPatch.test.ts`: gli 11 scenari elencati sopra, ciascuno eseguito per stage,
unstage e discard su un repository temporaneo (harness del doc 01). Il risultato si verifica con
`git show :f` (stage/unstage) o leggendo il file (discard), confrontato con il contenuto atteso:

- stage → vecchio contenuto + sole modifiche scelte;
- unstage e discard → nuovo contenuto − modifiche scelte (= vecchio + modifiche non scelte).

In più: rinomina con modifiche (header `rename from/to` conservato); file con `\uFFFD` → azione
rifiutata; diff cambiato tra visualizzazione e azione → nessuna applicazione.

## Checklist di completezza

- [ ] Stage/unstage/discard di hunk e righe dal diff, dal menu contestuale e da tastiera.
- [ ] `\ No newline at end of file` e CRLF coperti da test d'integrazione.
- [ ] Nessuna applicazione su un diff diverso da quello mostrato.
- [ ] Ogni applicazione preceduta da `--check`; nessuno stato a metà in caso di errore.
- [ ] Discard parziale annullabile (doc 19).
