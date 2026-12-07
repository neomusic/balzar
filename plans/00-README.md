# Balzar — analisi delle feature mancanti e piani d'implementazione

Analisi del codice al commit `2cff986` (React 19 + core TypeScript che pilota il `git` di sistema,
shell Tauri 2), confrontato con Tower, Fork, GitKraken e Sourcetree (il client di Atlassian/Bitbucket).
Ogni file di questa cartella è un piano autonomo: obiettivo, dove intervenire, codice di riferimento,
trappole, test e checklist di completezza.

## Sintesi brutale

Balzar oggi è un ottimo **gestore di identità e account** con un client Git di base: status,
stage/unstage per file, commit/amend, fetch/pull/push, branch (creazione dal HEAD e checkout), stash
(salva e applica), una History di 300 commit con grafo e diff curati. Tutto ciò che **cambia la storia
o unisce linee di sviluppo** manca: merge, rebase, cherry-pick, revert, reset, conflitti, patch. Mancano
anche menu contestuali, barra dei menu, drag & drop e scorciatoie, cioè proprio le superfici da cui
quelle operazioni si usano negli altri client.

Il rischio maggiore non è nessuna feature singola, ma aggiungerle una a una sopra `service.ts` e
`RepoView.tsx` così come sono. Senza lo strato comune del **doc 01** (stato del repository, esito
"fermato su conflitti", ambiente non interattivo, firma dei commit), ogni feature reinventa la stessa
logica e i bug si moltiplicano. Il primo intervento è quindi infrastrutturale, anche se non si vede.

## Problemi trovati nel codice attuale (indipendenti dalle nuove feature)

| #   | Problema                                                                                     | Dove                         | Effetto                                                                          | Risolto in |
| --- | -------------------------------------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------- | ---------- |
| 1   | Nessun `GIT_EDITOR` e nessun timeout per i comandi locali                                    | `web/core/git.ts`            | un comando che apre l'editor (revert, `rebase --continue`) **blocca per sempre** | 01         |
| 2   | `gitNetwork` non imposta `LC_ALL=C`                                                          | `git.ts`                     | errori di rete localizzati, impossibili da classificare                          | 01         |
| 3   | I conflitti perdono il tipo (`UU`/`DU`/…)                                                    | `parseStatus`                | impossibile offrire "mia/loro" corretta                                          | 01, 07     |
| 4   | "Stage" su un file in conflitto lo marca risolto anche con i marcatori                       | `WorkingCopy.tsx`            | commit con `<<<<<<<` dentro                                                      | 07         |
| 5   | Un merge o rebase interrotto (pull con conflitti, terminale) non è visibile                  | —                            | l'utente non sa di essere a metà operazione                                      | 01         |
| 6   | `push` imposta l'upstream sempre su `origin`                                                 | `commands.ts` `pushArgs`     | primo push impossibile senza `origin`                                            | 20         |
| 7   | L'account per la rete si sceglie sempre dall'URL di `origin`                                 | `service.ts` `networkCtx`    | credenziali sbagliate su altri remote                                            | 20         |
| 8   | `deleteBranch` esiste nell'API ma nessuna UI lo usa                                          | `service.ts`, `api.ts`       | funzione irraggiungibile                                                         | 14         |
| 9   | Tag in sidebar troncati a 40 senza indicazione                                               | `RepoView.tsx`               | tag "spariti"                                                                    | 14         |
| 10  | History limitata a 300 commit, nessuna paginazione né virtualizzazione                       | `readHistory`, `History.tsx` | storia incompleta; DOM enorme se si alza il limite                               | 18         |
| 11  | `run_process` decodifica stdout con `from_utf8_lossy`                                        | `src/lib.rs`                 | contenuti non UTF-8 corrotti (patch, diff Latin-1)                               | 11, 16     |
| 12  | Menu del browser (Reload/Back) col tasto destro su Windows/Linux                             | —                            | aspetto da pagina web, azioni pericolose                                         | 02         |
| 13  | Stash anonimi, identificati per indice                                                       | toolbar, `stashApply`        | messaggi inutili; indice che può puntare a un altro stash                        | 15         |
| 14  | `diff.noprefix`/`diff.mnemonicPrefix` dell'utente rompono il parser del diff                 | `parseDiff.ts`               | diff vuoti con certe config                                                      | 12         |
| 15  | `log.showSignature` dell'utente sporca i record di `git log`                                 | `readHistory`                | history malformata con firma attiva                                              | 18         |
| 16  | Con `tag.gpgsign=true` (scritto da Balzar quando l'identità firma) `git tag <nome>` fallisce | futuro `createTag`           | i tag leggeri non si possono creare — verificato su Git 2.43                     | 14         |

## Confronto con gli altri client

Legenda: ✅ completo · ◐ parziale · ❌ assente. Le colonne degli altri client riflettono le versioni
attuali come documentate pubblicamente; vanno ricontrollate sulle release più recenti prima di usarle
in materiale esterno.

| Area                                                        | Balzar oggi       | Tower | Fork | GitKraken | Sourcetree | Piano              |
| ----------------------------------------------------------- | ----------------- | ----- | ---- | --------- | ---------- | ------------------ |
| Menu contestuali su ogni oggetto                            | ❌                | ✅    | ✅   | ✅        | ✅         | 02                 |
| Barra menu con tutte le operazioni + scorciatoie            | ❌                | ✅    | ✅   | ✅        | ✅         | 03                 |
| Command palette                                             | ❌                | ✅    | ✅   | ✅        | ❌         | 03                 |
| Drag & drop (merge/rebase/cherry-pick/push)                 | ❌                | ✅    | ◐    | ✅        | ◐          | 04                 |
| Checkout di commit/tag (detached)                           | ❌                | ✅    | ✅   | ✅        | ✅         | 05                 |
| Merge con opzioni                                           | ◐ (solo via pull) | ✅    | ✅   | ✅        | ✅         | 06                 |
| Risoluzione conflitti (lati, merge tool)                    | ❌                | ✅    | ✅   | ✅        | ✅         | 07 A               |
| Editor di merge interno                                     | ❌                | ◐     | ✅   | ✅        | ❌         | 07 B               |
| Cherry-pick                                                 | ❌                | ✅    | ✅   | ✅        | ✅         | 08                 |
| Rebase                                                      | ◐ (solo via pull) | ✅    | ✅   | ✅        | ✅         | 09                 |
| Rebase interattivo / squash / reword                        | ❌                | ✅    | ✅   | ✅        | ✅         | 10                 |
| Patch (crea/applica)                                        | ❌                | ✅    | ✅   | ◐         | ✅         | 11                 |
| Confronto file/branch con altro ref                         | ❌                | ✅    | ✅   | ✅        | ◐          | 12                 |
| Reset / revert                                              | ❌                | ✅    | ✅   | ✅        | ✅         | 13                 |
| Rename/delete branch, upstream, tag                         | ◐                 | ✅    | ✅   | ✅        | ✅         | 14                 |
| Stash completo (vista, drop, parziale)                      | ◐                 | ✅    | ✅   | ✅        | ✅         | 15                 |
| Stage di hunk e righe                                       | ❌                | ✅    | ✅   | ✅        | ✅         | 16                 |
| Storia file e blame                                         | ❌                | ✅    | ✅   | ✅        | ✅         | 17                 |
| History completa, ricerca, multi-selezione                  | ◐                 | ✅    | ✅   | ✅        | ✅         | 18                 |
| Undo / reflog                                               | ❌                | ✅    | ◐    | ✅        | ❌         | 19                 |
| Push/pull con opzioni, force-with-lease, progresso          | ◐                 | ✅    | ✅   | ✅        | ✅         | 20                 |
| Pull request dal client                                     | ❌                | ✅    | ◐    | ✅        | ◐          | 21                 |
| Worktree, submodule, LFS                                    | ❌                | ✅    | ✅   | ✅        | ◐          | 22                 |
| **Identità per progetto + 1Password + provider enterprise** | ✅                | ◐     | ◐    | ◐         | ◐          | — (punto di forza) |

## Indice dei piani

| Doc                                               | Feature                                                                                        | Priorità | Stima     | Dipende da     |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------- | --------- | -------------- |
| [01](01-fondamenta-operazioni.md)                 | Fondamenta: stato repo, esiti, errori, env non interattivo, controller UI, test d'integrazione | P0       | 3–4 g     | —              |
| [02](02-menu-contestuali-e-azioni.md)             | Registro azioni e menu contestuali nativi                                                      | P0       | 3 g       | 01             |
| [03](03-menu-finestra-scorciatoie-palette.md)     | Barra menu della finestra, scorciatoie, command palette                                        | P0/P2    | 2 + 1,5 g | 02             |
| [04](04-drag-and-drop.md)                         | Drag & drop stile Tower (infrastruttura + matrice)                                             | P1       | 2,5 g     | 01, 02         |
| [05](05-checkout-commit.md)                       | Checkout di un commit (detached) e cambio branch sicuro                                        | P1       | 1,5 g     | 01, 02         |
| [06](06-merge.md)                                 | Merge con anteprima conflitti                                                                  | P0       | 2 g       | 01, 02, 07     |
| [07](07-risoluzione-conflitti.md)                 | Risoluzione conflitti (A: lati + merge tool; B: editor interno)                                | P0/P2    | 2 + 4 g   | 01             |
| [08](08-cherry-pick.md)                           | Cherry-pick con drag & drop, anche su branch non corrente                                      | P0       | 2,5 g     | 01, 02, 04, 07 |
| [09](09-rebase.md)                                | Rebase                                                                                         | P0       | 1,5 g     | 01, 02, 07     |
| [10](10-rebase-interattivo.md)                    | Rebase interattivo e azioni "Edit history"                                                     | P1       | 4 g       | 09, 04         |
| [11](11-patch.md)                                 | Creare e applicare patch                                                                       | P1       | 1,5 g     | 01, 02         |
| [12](12-confronto-e-diff-tra-ref.md)              | Diff di un file con un altro branch, confronto branch/commit, RefPicker                        | P1       | 2,5 g     | 01, 02         |
| [13](13-reset-revert.md)                          | Reset (soft/mixed/keep/hard) e revert                                                          | P1       | 1,5 g     | 01, 02, 07     |
| [14](14-branch-e-tag.md)                          | Gestione completa di branch e tag                                                              | P1       | 2 g       | 02, 12         |
| [15](15-stash.md)                                 | Gestione completa degli stash                                                                  | P1       | 1,5 g     | 01, 02, 07     |
| [16](16-staging-parziale.md)                      | Stage/unstage/discard di hunk e righe                                                          | P1       | 3 g       | 01, 02         |
| [17](17-storia-file-e-blame.md)                   | Storia di un file e blame                                                                      | P2       | 2,5 g     | 02, 18         |
| [18](18-history-ricerca-paginazione-selezione.md) | History: paginazione, virtualizzazione, ricerca, multi-selezione                               | P1/P2    | 3 g       | 02             |
| [19](19-reflog-e-undo.md)                         | Undo delle operazioni e reflog                                                                 | P1       | 3 g       | 01             |
| [20](20-operazioni-remote.md)                     | Push/pull/fetch avanzati, force-with-lease, progresso e annullamento                           | P1       | 3,5 g     | 01, 02         |
| [21](21-pull-request-e-link-provider.md)          | Pull request e link al provider                                                                | P2/P3    | 0,5 + 4 g | 02, 20         |
| [22](22-worktree-submodule-lfs.md)                | Worktree, submodule, Git LFS                                                                   | P3       | 3 g       | 01, 02, 20     |

Totale indicativo: ~60 giorni-persona per tutto, ~25 per le milestone 1–2.

## Roadmap consigliata

**Milestone 1 — "le operazioni che mancano" (≈ 15 g):** 01 → 02 → 07A → 06 → 09 → 08 (senza DnD) →
05 → 13. Alla fine: merge, rebase, cherry-pick, revert, reset, checkout di commit, conflitti, tutto
dal menu contestuale. Include la correzione dei problemi 1–5.

**Milestone 2 — "si usa come Tower" (≈ 10 g):** 03 (senza palette) → 04 → DnD in 08/06/09 → 18
(multi-selezione + paginazione) → 19 (undo, che rende sicuro il DnD senza conferma).

**Milestone 3 — produttività (≈ 15 g):** 12 → 11 → 16 → 14 → 15 → 20.

**Milestone 4 — completezza (≈ 20 g):** 10 → 17 → 03 palette → 07B → 21 → 22.

Perché questo ordine: 06/08/09 senza 07 lasciano l'utente bloccato al primo conflitto; il DnD senza
undo (19) obbliga a una conferma a ogni rilascio, che toglie metà del valore; il rebase interattivo
(10) è la feature più complessa e richiede tutto il resto stabile.

## Principi trasversali (valgono per ogni piano)

1. **Il core decide, la UI chiede.** Ogni operazione git sta in `web/core` (argomenti puri in
   funzioni testabili come `commands.ts`, esecuzione nel service). La UI non costruisce argomenti git
   né path.
2. **Un'azione, tre superfici.** Menu contestuale, barra menu/palette, drag & drop chiamano la stessa
   azione del registro (doc 02). Nessuna operazione esiste in una sola superficie.
3. **Anteprima prima della modifica, undo dopo.** Le operazioni che riscrivono o uniscono mostrano
   cosa succederà (commit coinvolti, conflitti previsti, commit pubblicati); quelle immediate
   (DnD) sono annullabili.
4. **Mai uno stato a metà nascosto.** Ogni stop di git diventa banner con Continue/Skip/Abort; ogni
   file temporaneo, index temporaneo o worktree temporaneo viene rimosso anche in caso di errore.
5. **Rispetto della config dell'utente, ma parser blindati.** Non si cambia la config globale; si
   forzano con `-c` solo le opzioni che romperebbero il parsing (`diff.noprefix`,
   `log.showSignature`, `color.ui`, `core.quotepath`).
6. **Argomenti sicuri.** `--end-of-options` prima di revisioni fornite dall'utente, `--` prima dei
   path, `--opzione=valore` in un solo argomento.
7. **Identità ovunque.** Ogni comando che crea commit o tag usa l'env di firma dell'identità
   (`commitCtx`, doc 01); ogni comando di rete usa l'account del remote coinvolto (doc 20).
8. **Test contro git reale.** Parser e generatori di argomenti con unit test; ogni operazione
   stateful con test d'integrazione su repository temporanei (harness del doc 01).

## Verifiche fatte durante l'analisi

Comportamenti di Git su cui i piani si basano, verificati su Git 2.43 in repository temporanei:

- `git merge-tree --write-tree --name-only --no-messages` → exit 1 e path in conflitto (06).
- `git rev-parse --absolute-git-dir` per i marcatori di operazione per-worktree (01).
- Con `tag.gpgsign=true`, `git tag <nome>` fallisce con `fatal: no tag message?`;
  `-c tag.gpgSign=false` crea il tag leggero (14).
- `git fetch . src:dst` fa fast-forward di un branch non corrente, rifiuta i non-ff e i branch
  checked out (06, 20).
- `git diff --check` riporta `leftover conflict marker` con exit 2 (07).
- `git stash create` produce uno snapshot senza modificare nulla (19).
- `git format-patch -1 <sha> --output=<file>` scrive il file direttamente (11).
- `git cherry-pick A B` applica nell'ordine dato, non in ordine cronologico (08); ordinamento
  topologico corretto con `rev-list --topo-order --reverse … --not <base>^@` (08).
- Worktree dentro `.git/balzar/…` funzionante e invisibile a `git status` (08).
- Reword via `exec git commit --amend --only -F` nel todo del rebase; `--reschedule-failed-exec` fa
  ripetere l'exec fallito al Continue (10).
- `git rev-list --stdin` con ref negati `^ref` (13).
- Builder delle patch parziali: 11 scenari (incluso `\ No newline at end of file` e CRLF) passati per
  stage, unstage e discard (16).
- Forme `git push --porcelain --force-with-lease=<ref>:<sha> --force-if-includes -- <remote> <refspec>` (20).

Da verificare in implementazione (segnalato nei rispettivi documenti): `GIT_EDITOR=true` con MinGit
su Windows, `Menu.new` con sottomenu annidati come opzioni (Tauri JS API), versione minima di
`format-patch --output`, comportamento di `CmdOrCtrl+R` su WebView2.
