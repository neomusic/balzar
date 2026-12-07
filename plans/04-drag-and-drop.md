# 04 — Drag & drop in stile Tower

> **Priorità:** P1 · **Stima:** 2,5 giorni (infrastruttura + matrice) · **Dipende da:** 01, 02 ·
> **Usato da:** 06 merge, 08 cherry-pick, 09 rebase, 10 rebase interattivo, 15 stash, 20 push

In Tower il drag & drop è il modo principale di fare le operazioni tra oggetti: si trascina un commit
su un branch per farne il cherry-pick, un branch su un altro per merge o rebase, un branch su un
remote per il push. Balzar oggi non ha alcun DnD. Questo documento definisce l'infrastruttura comune e
la matrice "cosa si può lasciare dove"; le operazioni vere stanno nei rispettivi documenti.

## Decisione: DnD con pointer events, non HTML5

| Criterio                     | HTML5 `draggable`                                                                                                          | Pointer events (scelta)                              |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Windows (WebView2)           | il drop handler di Tauri intercetta il drag: serve `disable_drag_drop_handler()`, perdendo il drop di cartelle dal sistema | nessuna interferenza                                 |
| Anteprima trascinata         | immagine statica, limitata e diversa per OS                                                                                | componente React (contatore, etichetta dell'intento) |
| Modificatori durante il drag | `dropEffect` inaffidabile, `altKey` letto male su WebKitGTK                                                                | `event.altKey`/`shiftKey` su ogni `pointermove`      |
| Auto-scroll della sidebar    | dipende dal browser                                                                                                        | controllato da noi                                   |
| Testabilità                  | difficile                                                                                                                  | logica pura separata (matrice, hit-test)             |

Costo: ~250 righe d'infrastruttura. Il drop dal sistema (trascinare una cartella nella finestra per
aggiungere un repository) resta disponibile tramite l'evento `tauri://drag-drop` della finestra, che con
i pointer events non va disattivato.

## Design

### File

```
web/ui/dnd/
  types.ts           DragPayload, DropTargetSpec, DropIntent
  matrix.ts          intentsFor(payload, target, facts): DropIntent[]   (puro, testato)
  DragProvider.tsx   stato del drag, ghost, hit-test, auto-scroll, Esc
  useDraggable.ts
  useDropTarget.ts
  DragGhost.tsx
```

### Tipi

```ts
export type DragPayload =
  | { kind: 'commits'; commits: Commit[] } // newest first, as selected in History
  | { kind: 'branch'; name: string; remote: boolean }
  | { kind: 'tag'; name: string }
  | { kind: 'stash'; stash: Stash }
  | { kind: 'files'; paths: string[]; staged: boolean };

export type DropTargetSpec =
  | { kind: 'local-branch'; name: string; current: boolean }
  | { kind: 'remote'; name: string } // header of a remote group in the sidebar
  | { kind: 'remote-branch'; name: string }
  | { kind: 'head-row' } // the HEAD row in History
  | { kind: 'commit-row'; commit: Commit } // only inside the interactive rebase editor
  | { kind: 'working-copy' } // sidebar item and the Working copy pane
  | { kind: 'stash-area' } // "Stashes" sidebar group
  | { kind: 'staged-area' }
  | { kind: 'unstaged-area' };

export interface DropIntent {
  actionId: string; // registry id from doc 02: dropping runs exactly what the menu would
  label: string; // "Cherry-pick 3 commits onto main"
  primary?: boolean; // executed directly when it is the only intent, first in the chooser otherwise
}
```

### Matrice dei drop — `matrix.ts`

| Trascinato ↓ / Rilasciato su → | Branch locale corrente                         | Branch locale non corrente                                                                           | Remote (header)                                  | Working copy                                        | Stashes             |
| ------------------------------ | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------- | ------------------- |
| **Commit(s)**                  | Cherry-pick onto _b_ ★                         | Cherry-pick onto _b_ ★ (worktree temporaneo, doc 08)                                                 | —                                                | Apply changes without committing (`cherry-pick -n`) | —                   |
| **Branch locale _x_**          | Merge _x_ into _b_ ★ · Rebase _b_ onto _x_     | Merge _x_ into _b_ · Rebase _b_ onto _x_ (richiedono checkout di _b_, o fast-forward senza checkout) | Push _x_ to _remote_ ★ · Push and create PR (21) | —                                                   | —                   |
| **Branch remoto _r/x_**        | Merge _r/x_ into _b_ ★ · Rebase _b_ onto _r/x_ | come sopra                                                                                           | —                                                | Checkout as local branch ★                          | —                   |
| **Tag**                        | Merge tag into _b_                             | —                                                                                                    | Push tag to _remote_ ★                           | Checkout (detached)                                 | —                   |
| **Stash**                      | —                                              | —                                                                                                    | —                                                | Apply stash ★ · Pop stash                           | —                   |
| **File(s) unstaged**           | —                                              | —                                                                                                    | —                                                | —                                                   | Stash these files ★ |
| **File(s)** tra aree           | —                                              | —                                                                                                    | —                                                | Stage ★ / Unstage ★ (unstaged ↔ staged)             | —                   |

★ = intento primario. Senza intenti il target non si evidenzia e il cursore resta `not-allowed`.
Commit trascinati sul proprio branch (già antenati) → nessun intento, con motivo nell'etichetta del
ghost ("Already on main").

```ts
export function intentsFor(payload: DragPayload, target: DropTargetSpec, facts: RepoFacts): DropIntent[] {
  switch (payload.kind) {
    case 'commits': {
      if (target.kind !== 'local-branch' && target.kind !== 'head-row' && target.kind !== 'working-copy') return [];
      const n = payload.commits.length;
      const what = n === 1 ? payload.commits[0]!.shortHash : `${n} commits`;
      if (target.kind === 'working-copy')
        return [{ actionId: 'commit.apply-no-commit', label: `Apply ${what} to working copy`, primary: true }];
      const branch = target.kind === 'head-row' ? facts.currentBranch : target.name;
      if (!branch) return [];
      return [{ actionId: 'commit.cherry-pick', label: `Cherry-pick ${what} onto ${branch}`, primary: true }];
    }
    case 'branch': {
      if (target.kind === 'remote' && !payload.remote) {
        return [{ actionId: 'branch.push-to', label: `Push ${payload.name} to ${target.name}`, primary: true }];
      }
      if (target.kind !== 'local-branch' || target.name === payload.name) return [];
      return [
        { actionId: 'branch.merge-into', label: `Merge ${payload.name} into ${target.name}`, primary: true },
        { actionId: 'branch.rebase-onto', label: `Rebase ${target.name} onto ${payload.name}` },
      ];
    }
    // tag, stash, files: as in the table
  }
  return [];
}
```

### Rilascio: uno, nessuno o più intenti

- 1 intento → si esegue l'azione del registro (che a sua volta può aprire il suo dialog di conferma).
- \>1 intenti → **menu nativo** nel punto di rilascio (`showContextMenu` del doc 02) con il primario in
  cima. Tenere premuto **Alt/Option** al rilascio esegue direttamente il secondo intento (per gli
  utenti esperti; mostrato nel ghost: "⌥ to rebase instead").
- Annullare il menu = nessuna operazione.

### DragProvider

Punti chiave dell'implementazione:

```tsx
const THRESHOLD_PX = 4;
const EDGE_PX = 32;

export function DragProvider({ children }: { children: ReactNode }) {
  const targets = useRef(new Map<string, { spec: DropTargetSpec; element: HTMLElement }>());
  const [drag, setDrag] = useState<ActiveDrag | null>(null);
  // ActiveDrag: payload, pointer position, hovered target id, intents for it, altKey
  …
}
```

1. **Avvio:** `useDraggable(payload)` registra `onPointerDown` (solo tasto primario, non su `button`
   interni). Il drag parte solo dopo `THRESHOLD_PX` di movimento: click e doppio click esistenti
   (checkout di un branch, apply di uno stash) restano invariati.
2. **Pointer capture:** `element.setPointerCapture(pointerId)`. **Trappola:** con il capture attivo
   gli eventi `pointerenter/leave` non arrivano ai target. Il target sotto il puntatore si trova con
   `document.elementFromPoint(x, y)?.closest('[data-drop-id]')` a ogni `pointermove` (throttled con
   `requestAnimationFrame`), poi lookup nella mappa `targets`.
3. **Ghost:** portal in `document.body`, `position: fixed`, `pointer-events: none`, trasformato con
   `translate3d` (niente re-render di layout). Mostra icona, contatore ("3 commits") e l'etichetta
   dell'intento primario del target corrente.
4. **Evidenziazione target:** il target con intenti riceve `data-drop-active` (anello `ring-accent`);
   gli altri target compatibili, durante tutto il drag, un'evidenziazione tenue — l'utente vede subito
   dove può rilasciare.
5. **Auto-scroll:** se il puntatore è entro `EDGE_PX` dal bordo del contenitore scrollabile più vicino
   (`closest('[data-autoscroll]')`), scroll proporzionale in un loop `requestAnimationFrame`.
6. **Annullamento:** Esc, `pointercancel`, `blur` della finestra, rilascio fuori da target.
7. **Selezione testo:** il body è già `select-none`; durante il drag aggiungere `cursor: grabbing` al
   `documentElement`.

`useDropTarget(spec)` restituisce `{ ref, 'data-drop-id': id, 'data-drop-active': … }` da spalmare
sull'elemento; si registra/deregistra nella mappa in `useLayoutEffect`.

### Dove si aggancia

| Elemento                                          | Ruolo                          | File                             |
| ------------------------------------------------- | ------------------------------ | -------------------------------- |
| Riga commit in History (anche selezione multipla) | sorgente `commits`             | `History.tsx`                    |
| Riga HEAD in History                              | target `head-row`              | `History.tsx`                    |
| Branch locali / remoti / tag / stash in sidebar   | sorgente e target              | `Sidebar.tsx` (doc 01)           |
| Header remote in sidebar                          | target `remote`                | `Sidebar.tsx`                    |
| Voce "Working copy" e pannello Working copy       | target `working-copy`          | `Sidebar.tsx`, `WorkingCopy.tsx` |
| File unstaged/staged                              | sorgente `files` e aree target | `WorkingCopy.tsx`                |
| Righe dell'editor di rebase interattivo           | riordinamento (sortable)       | doc 10                           |

Il DnD del rebase interattivo è un riordinamento in lista: riusa `DragProvider` con un target per
"spazio tra righe" (indicatore di inserimento) anziché per riga.

## Casi limite e trappole

- **Operazione in corso:** se `facts.operation` non è null, nessun intento che avvia un'operazione
  (stessa regola `startsOperation` del doc 02) — il ghost dice perché.
- **Selezione multipla di commit non contigui:** ammessa per il cherry-pick; l'ordine di applicazione
  è dal più vecchio al più recente (doc 08), non l'ordine di click.
- **Drop sul branch dei commit stessi:** nessun intento ("Already on _b_"), calcolato con i dati della
  history caricata; verifica definitiva al run con `git merge-base --is-ancestor`.
- **Scroll durante il drag:** il hit-test usa coordinate client, quindi resta corretto anche mentre
  sidebar o history scorrono.
- **Finestra persa di focus durante il drag** (Cmd+Tab): annullare, mai eseguire al ritorno.
- **Accessibilità:** il DnD è una scorciatoia; ogni intento ha la stessa azione nel menu contestuale
  e nella barra menu (doc 02/03). Checklist sotto.

## Test

- `tests/ui/dnd/matrix.test.ts`: tutte le celle della tabella, inclusi i "nessun intento" (branch su sé
  stesso, commit su detached HEAD, qualsiasi drop con operazione in corso).
- Manuale per OS: click e doppio click invariati; drag con soglia; Esc; auto-scroll; Alt al rilascio;
  drop di una cartella dal file manager ancora funzionante (`tauri://drag-drop`).

## Checklist di completezza

- [ ] Ogni intento della matrice esegue un'azione del registro (nessuna logica git nel livello DnD).
- [ ] Ogni intento è raggiungibile anche senza mouse.
- [ ] Nessuna operazione parte senza che il puntatore sia stato rilasciato su un target con intenti.
- [ ] Il ghost non provoca reflow (nessun cambio di layout misurabile nel profiler durante il drag).
- [ ] Funziona identico su macOS, Windows, Linux.
