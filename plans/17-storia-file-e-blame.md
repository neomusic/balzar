# 17 — Storia di un file e blame

> **Priorità:** P2 · **Stima:** 2,5 giorni · **Dipende da:** 02, 18 (virtualizzazione liste)

Tutti i client di riferimento hanno "File History" (commit che hanno toccato un file, seguendo le
rinomine) e "Blame/Annotate" (chi ha scritto ogni riga e in quale commit). Balzar non ha nessuna
delle due.

## Storia di un file

### Core

```ts
fileHistory(projectId: string, path: string, options: { ref?: string; limit: number; skip: number }): Promise<FileHistoryEntry[]>;

export interface FileHistoryEntry extends Commit {
  /** Path of the file in this commit: differs from the requested one before a rename. */
  path: string;
  status: 'A' | 'M' | 'D' | 'R' | 'C' | 'T';
}
```

```ts
const args = [
  'log',
  `--format=${RECORD_START}${LOG_FORMAT}`,
  '--follow',
  '--name-status',
  '-z',
  `-n${limit}`,
  `--skip=${skip}`,
  ref ?? 'HEAD',
  '--',
  path,
];
```

- `--follow` funziona con **un solo path** ed è euristico (rilevamento rinomine per similarità); va
  bene per un file, non per cartelle (per una cartella: niente `--follow`).
- `--name-status -z` dopo ogni record dà il path del file in quel commit (per le rinomine: vecchio e
  nuovo). Il parser va scritto apposta (record separati da un marcatore iniziale, non da `%x1e`
  finale, perché il blocco name-status segue il formato); test con rinomina, spazi e Unicode nel path.
- Per mostrare il diff di quel file in un commit: `git show --format= --find-renames <sha> -- <oldPath> <newPath>`.

### UI

Nuova `View` `{ kind: 'file-history'; path }`: lista commit a sinistra (righe della History senza
grafo, con il path quando differisce: "_as src/old.ts_"), diff del solo file a destra (`FileDiff`).
Azioni sul commit selezionato: "Restore this version…" (`git restore --source=<sha> -- <path>`), "Open
this version", "Blame at this commit", "Compare with working tree" (doc 12).

Punti d'ingresso: menu file nel Working copy, menu file in un commit, barra menu (View → File History…
con picker di file tracciati via `git ls-files -z`).

## Blame

### Core

```ts
blame(projectId: string, path: string, rev?: string): Promise<BlameResult>;

export interface BlameLine { line: number; text: string; commit: string; origLine: number }
export interface BlameCommit { sha: string; author: string; authorMail: string; authorTime: number; summary: string; previous?: { sha: string; path: string }; boundary: boolean }
export interface BlameResult { lines: BlameLine[]; commits: Map<string, BlameCommit> }
```

Comando: `git blame --porcelain [-w] [-M] [-C] <rev|nothing> -- <path>`.

- Senza `rev` il blame è sul **working tree**: le righe non committate hanno commit
  `0000000000000000000000000000000000000000` → mostrate come "Not committed yet".
- `--porcelain`: ogni commit è descritto per intero alla sua prima comparsa, poi solo
  `<sha> <orig> <final> [<count>]`. Parser a macchina di stati (puro, testato): header riga, chiavi
  (`author`, `author-mail`, `author-time`, `summary`, `previous`, `boundary`, `filename`), riga di
  contenuto che inizia con TAB.
- Opzioni nella UI: "Ignore whitespace" (`-w`), "Detect moved lines" (`-M`), "…and copied from other
  files" (`-C`, lento). Rispettare `blame.ignoreRevsFile` dell'utente (git lo applica da solo) e
  mostrarlo come nota se impostato.
- Performance: su file lunghi con storia profonda `git blame` può durare secondi. Spinner e
  **annullamento** (doc 20 introduce la cancellazione dei processi; prima di allora, nessun blocco
  della UI perché la chiamata è asincrona e i risultati vecchi si scartano come in `History.tsx`).
- `run_process` non ha streaming: per file > 20k righe mostrare un avviso e chiedere conferma.

### UI

Nuova `View` `{ kind: 'blame'; path; rev? }`:

```
  a1b2c3d  Ada   3 months ago │ 12 │ export function refresh(token: string) {
                              │ 13 │   if (!token) return null;
  9e8d7c6  Bob   2 days ago   │ 14 │   const res = await fetch(url, {
```

- Colonna sinistra raggruppata per blocchi consecutivi dello stesso commit (autore/data solo sulla
  prima riga del blocco); colore di sfondo per età (heatmap tenue, scala logaritmica sul tempo).
- Hover su un blocco: tooltip con subject completo; click: seleziona il commit (apre la History su
  quel commit). Azione "Blame previous revision" (usa `previous` del porcelain: salta il commit che ha
  toccato la riga per vedere chi l'aveva scritta prima — la funzione più utile del blame).
- Syntax highlight riusando `highlightLine` di `web/ui/repo/diff/highlight.ts`.
- Lista **virtualizzata** (doc 18): migliaia di righe.

## Casi limite e trappole

- **File binario:** blame rifiutato da git; voce di menu disabilitata per file con diff binario.
- **File non tracciato:** nessuna storia/blame (voci nascoste).
- **File cancellato nel working copy:** blame su `HEAD` (non sul working tree).
- **Encoding:** il testo arriva via `from_utf8_lossy`; per file non UTF-8 compaiono `�` — solo
  visualizzazione, accettabile.
- **`--follow` e merge:** la storia può mostrare commit di merge con modifiche risolte; filtrare con
  `--no-merges` come opzione "Hide merges".

## Test

- Parser `fileHistory` con rinomina (A → R), file con spazi, `-z`.
- Parser porcelain: commit ripetuto, `boundary`, `previous`, riga vuota, riga che inizia con TAB nel
  contenuto, righe non committate.
- Integrazione: storia segue la rinomina; blame del working tree con una riga modificata → commit zero.

## Checklist di completezza

- [ ] Storia file con rinomine seguite e diff per commit.
- [ ] Blame su working tree e su qualsiasi revisione, con "blame previous revision".
- [ ] Entrambi raggiungibili da menu file (Working copy e commit) e barra menu.
- [ ] Liste virtualizzate: nessun freeze su file da 10k righe.
