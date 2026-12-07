# 11 — Creare e applicare patch

> **Priorità:** P1 · **Stima:** 1,5 giorni · **Dipende da:** 01, 02

Nessuna funzione patch oggi. Tower, Fork e Sourcetree permettono di salvare uno o più commit come
patch (`format-patch`), di salvare/copiare le modifiche non committate come diff, e di applicare un
file `.patch`/`.diff` (come commit con `git am` o come modifiche con `git apply`).

## Obiettivo

| Azione                              | Comando                                                               | Da                                        |
| ----------------------------------- | --------------------------------------------------------------------- | ----------------------------------------- |
| Save commit as patch…               | `git format-patch -1 <sha> --output=<file>`                           | menu commit, barra menu Commit            |
| Save N commits as patches…          | `git format-patch -o <dir> --start-number=<n> -1 <sha>` per commit    | multi-selezione                           |
| Save N commits as one file…         | `git format-patch -o <tmp>` + concatenazione binary-safe (vedi sotto) | multi-selezione                           |
| Copy as patch                       | `git format-patch -1 <sha> --stdout` → clipboard                      | menu commit                               |
| Save working copy changes as patch… | `git diff --binary [--cached] --output=<file> [-- paths]`             | Working copy (pannello e menu file)       |
| Copy changes as patch               | `git diff [--cached] -- paths` → clipboard                            | menu file                                 |
| Apply patch… (as commits)           | `git am --3way <file>`                                                | barra menu Repository, drop file `.patch` |
| Apply patch… (as changes)           | `git apply --3way [--index] <file>`                                   | idem                                      |

## Decisione: git scrive i file, non JavaScript

`run_process` restituisce stdout passato per `String::from_utf8_lossy`: una patch con contenuti non
UTF-8 (file Latin-1, binari con `--binary`) **verrebbe corrotta**. Quindi:

- Salvataggio su file: sempre con opzioni che fanno scrivere git direttamente
  (`format-patch --output=<file>`, `format-patch -o <dir>`, `diff --output=<file>`). Verificato su Git
  2.43 che `format-patch -1 <sha> --output=<file>` crea il file. Dietro capability `formatPatchOutput`
  (doc 01); fallback: `-o <cartella temporanea>` + rinomina lato Rust.
- Clipboard: testo per definizione; se il diff contiene `GIT binary patch` o caratteri sostitutivi
  `�`, la copia è rifiutata con "This patch contains binary data — save it to a file instead".
- Nessun nuovo permesso filesystem lato webview: il path scelto nel dialog di salvataggio passa a git
  come argomento.

### Path di destinazione in modo sicuro

Il dialog JS `save()` restituisce un path arbitrario che poi finisce in un argomento di git. Il rischio
reale è un front-end compromesso che passi un path qualsiasi a `--output`: lo stesso front-end può già
eseguire `git` con argomenti arbitrari via `run_process`, quindi non si introduce una superficie nuova.
Restano due regole: nessun path costruito dalla UI senza dialog (mai `--output=${repo}/../x`), e
`--output` sempre nella forma `--output=<path>` (un solo argomento), così un nome file che inizia con
`-` non diventa un flag.

## Core

```ts
export interface PatchTarget {
  kind: 'commits'; hashes: string[]; mode: 'one-per-commit' | 'single-file';
}

savePatch(projectId: string, target: PatchTarget): Promise<string | null>;      // returns saved path or null if cancelled
copyPatch(projectId: string, hashes: string[]): Promise<void>;
saveWorkingCopyPatch(projectId: string, scope: { staged: boolean; paths?: string[] }): Promise<string | null>;
applyPatch(projectId: string, mode: 'commits' | 'changes', path?: string): Promise<OperationOutcome | null>;
```

### Salvataggio di commit

```ts
async savePatch(projectId, target) {
  const ctx = repoCtx(projectId);
  const ordered = await inApplicationOrder(ctx, target.hashes); // oldest first, doc 08
  const subject = (await git(ctx, ['log', '-1', '--format=%s', ordered[0]!])).trim(); // default file name
  if (target.mode === 'one-per-commit' && ordered.length > 1) {
    const dir = await pickDirectory('Save patches to');
    if (!dir) return null;
    // `<sha>^!` is exactly that commit; numbering keeps the application order in the file names.
    let index = 1;
    for (const sha of ordered) {
      await git(ctx, ['format-patch', '--quiet', `--start-number=${index++}`, '-o', dir, '-1', sha]);
    }
    return dir;
  }
  const file = await save({ title: 'Save patch', defaultPath: joinPath(platform().home, patchFileName(subject, ordered.length)),
    filters: [{ name: 'Patch', extensions: ['patch', 'diff'] }] });
  if (!file) return null;
  if (ordered.length === 1) await git(ctx, ['format-patch', '-1', ordered[0]!, `--output=${file}`]);
  else await concatPatches(ctx, ordered, file); // see below
  return file;
}
```

- `patchFileName` = `0001-<subject-slug>.patch` come git (slug: minuscole, `[^a-z0-9]+` → `-`, max 52).
- **Più commit in un file unico:** `format-patch --stdout` va su stdout (problema UTF-8). Due opzioni:
  (a) comando Rust `concat_files(sources, target)` che concatena i file generati con `-o <tmp>` — binary
  safe e banale; (b) un range contiguo `format-patch <base>..<tip> --stdout` non risolve comunque lo
  stdout. Scelta (a); `<tmp>` sotto la cartella dati app (`patches/<uuid>/`), rimossa dopo.
  `git am` accetta un file mbox con più patch concatenate, quindi il risultato resta applicabile.
- Commit di merge: `format-patch` li salta in silenzio. Rifiutare in anticipo con "Merge commits
  can't be exported as patches" se la selezione ne contiene.

### Modifiche non committate

```ts
async saveWorkingCopyPatch(projectId, { staged, paths }) {
  const file = await save({ title: 'Save changes as patch', defaultPath: …, filters: [...] });
  if (!file) return null;
  const ctx = repoCtx(projectId);
  // --binary keeps binary files applicable. Untracked files need the temporary index below.
  await git(ctx, ['diff', '--binary', ...(staged ? ['--cached'] : []), `--output=${file}`, '--', ...(paths ?? [])]);
  return file;
}
```

**File non tracciati:** `git diff` non li include. Tower/Fork li includono nella patch "unstaged".
Soluzione che non tocca l'index dell'utente: usare un **index temporaneo**:

```ts
const tmpIndex = joinPath(gitDir, `balzar-patch-${crypto.randomUUID()}.index`);
const env = { GIT_INDEX_FILE: tmpIndex };
await native.copyFile(joinPath(gitDir, 'index'), tmpIndex); // new tiny Rust command, git-dir scoped
await git({ ...ctx, env }, ['add', '--intent-to-add', '--', ...untrackedPaths]);
await git({ ...ctx, env }, ['diff', '--binary', `--output=${file}`, '--', ...paths]);
// finally: remove tmpIndex
```

L'index reale non viene mai modificato. Se si preferisce evitare il comando Rust di copia, `git
read-tree --index-output=<tmp> HEAD` non basta (perderebbe lo staging); la copia è il modo corretto.

### Applicazione

```ts
async applyPatch(projectId, mode, path) {
  const file = path ?? (await openDialog({ title: 'Apply patch', filters: [{ name: 'Patch', extensions: ['patch', 'diff', 'mbox', 'eml'] }] }));
  if (!file) return null;
  const gitDir = await gitDirOf(projectId);
  await assertIdle(gitDir);
  if (mode === 'changes') {
    // Dry run first: a clean refusal is better than a half-applied patch.
    const check = await gitRaw(repoCtx(projectId), ['apply', '--check', '--3way', file]);
    if (check.code !== 0) throw classifyGitError(['apply'], check);
    await git(repoCtx(projectId), ['apply', '--3way', file]);
    return { kind: 'completed', output: '' };
  }
  return runStateful(await commitCtx(projectId), gitDir, ['am', '--3way', '--keep-cr', file]);
}
```

- `git am` si ferma sui conflitti con stato `rebase-apply/applying` → `kind: 'am'` nel banner (doc 01):
  Continue (`am --continue`), Skip, Abort.
- `apply --3way` senza `--index` lascia i conflitti nel working tree con marcatori e i file in stato
  unmerged: il flusso del doc 07 si applica (senza banner, non essendoci un'operazione).
- Una patch generata da `git diff` (non mbox) passata alla modalità "commits" fallisce con "Patch
  format detection failed": la UI la riconosce e propone "Apply as changes instead".
- Rilevamento automatico: se il file inizia con `From <sha> ` → default "as commits", altrimenti
  "as changes". Il dialog di scelta mostra comunque entrambe le opzioni.

## UI

- `ApplyPatchDialog`: file scelto, modalità (rilevata), anteprima con `git apply --stat <file>`
  (testo, nessun rischio UTF-8 rilevante) e risultato del `--check`.
- Drop di un file `.patch`/`.diff` sulla finestra (evento `tauri://drag-drop`, doc 04) con repository
  aperto → apre lo stesso dialog.
- Toast di salvataggio con "Reveal" (`revealItemInDir`).

## Casi limite e trappole

- **CRLF:** `git am --keep-cr` conserva i `\r` delle patch generate su Windows; senza, le righe non
  combaciano. Per `apply`, `core.autocrlf` dell'utente fa già la cosa giusta.
- **Firma** dei commit creati da `am`: `commitCtx`.
- **Autore:** `am` conserva l'autore originale della patch (corretto); il committer è l'identità del
  progetto.
- **Encoding del subject** nelle patch: `format-patch` usa `i18n.commitEncoding`; nessun intervento.
- **Patch su un sottoinsieme di file** (multi-selezione nel Working copy): passare i path dopo `--`.
- **Nomi file con spazi o Unicode:** `core.quotepath=off` è già attivo in `git()`.

## Test

- Integrazione: save di 1 commit → file esistente che `git am` riapplica su un branch pulito con lo
  stesso tree; save di 3 commit in un file → `am` applica 3 commit in ordine; working copy con un
  file binario e uno non tracciato → `git apply --check` del risultato su un clone passa; l'index
  reale è invariato (hash di `git ls-files -s` prima/dopo); apply in conflitto (`am`) → `stopped`
  `kind: 'am'`; `apply --check` fallito → nessuna modifica nel working tree.
- Unit: `patchFileName` (caratteri speciali, lunghezza), rilevamento formato.

## Checklist di completezza

- [ ] Nessuna patch salvata passa per una stringa JS (solo copia in clipboard, con controllo binario).
- [ ] L'index dell'utente non viene mai toccato dalle esportazioni.
- [ ] `am` fermo su conflitti ha banner con Continue/Skip/Abort.
- [ ] Voci in menu commit (singolo/multiplo), menu file, pannello Working copy, barra menu Repository.
- [ ] File temporanei (`patches/<uuid>`, index temporanei) rimossi anche in caso d'errore.
