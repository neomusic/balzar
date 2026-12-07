# 18 — History: paginazione, virtualizzazione, ricerca, multi-selezione

> **Priorità:** P1 (multi-selezione e paginazione), P2 (ricerca avanzata) · **Stima:** 3 giorni ·
> **Dipende da:** 02 · **Abilita:** multi-commit in 08, 10, 11, 12, 13

## Stato attuale

- `readHistory` carica **al massimo 300 commit** (`-n300`) e non c'è modo di vederne altri: in un
  repository reale la storia "finisce" dopo poche settimane.
- Tutte le righe e un unico `<svg>` alto `n × 56px` sono renderizzati: con migliaia di commit il DOM
  esplode.
- Selezione singola (`selected: Commit | null`). Multi-selezione assente: niente cherry-pick/patch/
  revert di più commit, niente confronto tra due commit.
- Nessuna ricerca (Fork, Tower, GitKraken: per messaggio, autore, SHA, contenuto, path).

## Paginazione

```ts
history(projectId: string, query: HistoryQuery): Promise<{ commits: Commit[]; hasMore: boolean }>;

export interface HistoryQuery {
  ref?: string;          // undefined = --all, as today
  limit: number;         // page size, 500
  skip: number;
  filter?: HistoryFilter; // see search
}
```

- `git log … --skip=<n> -n<limit+1>`: il commit in più dice se esiste una pagina successiva senza una
  seconda query.
- **Il grafo va ricalcolato sull'intera lista caricata** (`layoutGraph` è puro e O(n); 10k commit
  < 10 ms): appendere righe senza ricalcolo spezza le corsie al confine di pagina.
- Caricamento automatico quando lo scroll arriva a 2 schermate dalla fine; indicatore in coda.
- `--skip` con `--date-order` è stabile finché la storia non cambia; dopo un fetch/commit, il reload
  (`version`) riparte da zero mantenendo lo SHA selezionato e la posizione (ricerca dell'indice).

## Virtualizzazione

Righe a altezza fissa (`ROW_H = 56`) → virtualizzazione semplice senza librerie:

```tsx
/** Renders only the rows in view (+ overscan); the graph is drawn for the same slice. */
function useWindow(count: number, rowHeight: number, scroller: RefObject<HTMLElement>, overscan = 10) {
  const [range, setRange] = useState({ start: 0, end: 50 });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => {
      const start = Math.max(0, Math.floor(el.scrollTop / rowHeight) - overscan);
      const end = Math.min(count, Math.ceil((el.scrollTop + el.clientHeight) / rowHeight) + overscan);
      setRange((r) => (r.start === start && r.end === end ? r : { start, end }));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [count, rowHeight, scroller, overscan]);
  return range;
}
```

- Contenitore alto `count × ROW_H`; righe e porzione di grafo posizionate con `translateY(start × ROW_H)`.
- `CommitGraph` riceve `rows.slice(start, end)` e un `offset`: il disegno di ogni riga dipende solo
  dalla riga stessa (`passThrough`, `convergeFrom`, `divergeTo` già calcolati), quindi lo slicing è
  sicuro. La larghezza del gutter resta `laneCount` globale per non far "saltare" le colonne.
- Stessa utility per blame (doc 17), file history, liste file con migliaia di voci.

## Multi-selezione

Modello in `History.tsx`:

```ts
interface Selection {
  anchor: string | null;
  hashes: ReadonlySet<string>;
  focus: string | null;
}
```

- Click = seleziona solo quello; `Cmd/Ctrl+click` = toggle; `Shift+click` = intervallo dall'ancora
  (nell'ordine visualizzato); `Shift+↑/↓` estende; `Cmd/Ctrl+A` seleziona tutti i caricati.
- Inspector: con 1 commit come oggi; con N > 1 un riepilogo ("3 commits by 2 authors, 12 files
  changed" via `git diff --stat <oldest>^ <newest>` quando contigui) e le azioni multiple.
- La selezione è esposta al `RepoProvider` (`selectedCommits`) per i menu (doc 02), la barra menu
  (doc 03) e il DnD (doc 04: si trascina l'intera selezione se si parte da una riga selezionata).
- Ordinamento canonico nelle azioni: sempre quello del core (doc 08), mai l'ordine dei click.

## Ricerca e filtri

Barra sopra la History (`CmdOrCtrl+F`), con campo libero e modalità:

| Modalità          | Argomenti git                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| Message (default) | `--grep=<q> --regexp-ignore-case --fixed-strings`                                                       |
| Author            | `--author=<q> --regexp-ignore-case --fixed-strings`                                                     |
| SHA               | `rev-parse --verify <q>^{commit}` → salta a quel commit (caricando pagine se serve) o lo mostra isolato |
| Content (pickaxe) | `-S<q>` (occorrenze aggiunte/rimosse) — lento, avviso                                                   |
| Path              | `-- <q>` (path o glob `:(glob)<q>`)                                                                     |
| Date range        | `--since=<iso> --until=<iso>`                                                                           |

```ts
export interface HistoryFilter {
  text?: { mode: 'message' | 'author' | 'content'; value: string; regex: boolean };
  paths?: string[];
  since?: string;
  until?: string;
  noMerges?: boolean;
  firstParent?: boolean;
}

export function historyFilterArgs(filter: HistoryFilter): { options: string[]; paths: string[] } { … }
```

- `--fixed-strings` di default (l'utente cerca testo, non regex); checkbox "Regex" la toglie.
- **Con un filtro attivo il grafo non si disegna**: i parent dei commit filtrati non sono nella
  lista e le corsie sarebbero false. Lista piatta con nota "Filtered — graph hidden" (stessa scelta di
  Fork). Alternativa futura: "Highlight matches" (lista completa, non corrispondenti attenuati), che
  richiede il calcolo dei match con una seconda query `--format=%H`.
- Debounce 250 ms; richieste superate scartate (contatore `live` come oggi).
- `-S` e path su storie grandi possono impiegare secondi: spinner nella barra e annullamento quando
  il processo cancellabile del doc 20 esiste.
- Opzioni extra nel menu della barra: "First parent only" (`--first-parent`), "Hide merges".

## Casi limite e trappole

- **Selezione su commit non più presenti** dopo un reload: si conserva l'intersezione; se vuota, si
  seleziona HEAD.
- **Shallow clone:** `git log` si ferma al confine; `hasMore` falso e nota "Shallow clone — fetch
  full history" (`git fetch --unshallow`, doc 20).
- **`log.showSignature`, `log.decorate`, `format.pretty` dell'utente:** `--format` esplicito li
  neutralizza; aggiungere `--no-show-signature` per non avere output gpg mescolato nei record.
- **Ricerca SHA ambiguo:** `rev-parse` fallisce con "ambiguous" → mostrare i candidati
  (`git rev-parse --disambiguate=<prefix>`).

## Test

- `historyFilterArgs` per ogni modalità e combinazione; escape di input con `-` iniziale (`--grep=`
  in un solo argomento lo rende sicuro).
- `useWindow`: range corretto a scroll 0, metà, fine; resize.
- Integrazione: pagina 1 + 2 = `git log` completo, stesso ordine; `hasMore` falso all'ultima pagina.
- Selezione: shift+click inverso (dal basso verso l'alto), toggle, select all.

## Checklist di completezza

- [ ] Storia completa navigabile su un repository con > 50k commit senza rallentamenti percepibili.
- [ ] Multi-selezione disponibile e usata da cherry-pick, revert, patch, squash, compare.
- [ ] Ricerca per messaggio, autore, SHA, contenuto, path; grafo nascosto con filtro attivo.
- [ ] `--no-show-signature` presente in tutte le chiamate `log` (anche quelle esistenti).
