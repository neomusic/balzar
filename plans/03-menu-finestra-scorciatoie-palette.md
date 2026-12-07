# 03 — Barra dei menu della finestra, scorciatoie da tastiera, command palette

> **Priorità:** P0 (barra menu + scorciatoie base), P2 (palette) · **Stima:** 2 giorni + 1,5 per la palette ·
> **Dipende da:** 02 (registro azioni)

`src/lib.rs` non imposta alcun menu. Su macOS Tauri 2 crea il menu di default (App, Edit, View, Window)
le cui voci non fanno nulla di specifico per Balzar; su Windows e Linux la finestra non ha menu. Tower,
Fork, Sourcetree e GitKraken espongono tutto da barra menu con scorciatoie: è anche il modo in cui le
funzioni diventano scopribili.

## Decisione: menu costruito in TypeScript dal registro azioni

Il menu dell'app si costruisce lato JS con `Menu.new(...)` + `menu.setAsAppMenu()` di
`@tauri-apps/api/menu`. Alternativa scartata: costruirlo in Rust con `MenuBuilder` ed emettere eventi
verso il frontend — duplicherebbe id, etichette e abilitazioni in due linguaggi e richiederebbe un
protocollo di sincronizzazione. In TS la sorgente di verità resta il registro del doc 02.

Rust non cambia, salvo per il titolo della finestra (permesso sotto).

## Struttura del menu

Gli acceleratori sono `CmdOrCtrl` (⌘ su macOS, Ctrl altrove). Le voci tra `[ ]` sono predefinite
(`PredefinedMenuItem`). "→ doc" indica chi implementa l'operazione.

**Balzar** (solo macOS: il primo sottomenu diventa sempre il menu app, qualunque sia il suo testo)
`[About Balzar]` · Settings… `⌘,` · `[Services]` · `[Hide]` `[Hide Others]` `[Show All]` · `[Quit]`

**File**
New Repository… `CmdOrCtrl+Alt+N` · Add Existing Repository… `CmdOrCtrl+O` · Clone Repository…
`CmdOrCtrl+Shift+O` · Open Recent ▸ (ultimi 10 per `lastOpenedAt`) · — · Close Repository `CmdOrCtrl+W` ·
Reveal Repository in Finder/Explorer · Open in Terminal (setting `terminalCommand`) · — · _(Win/Linux)_
Settings… `Ctrl+,` · Exit

**Edit**
`[Undo]` `[Redo]` — `[Cut]` `[Copy]` `[Paste]` `[Select All]` — Undo _last Git operation_ `CmdOrCtrl+Alt+Z`
(→ 19) · Find in History… `CmdOrCtrl+F` (→ 18)

> **Trappola macOS:** se il menu personalizzato non contiene Cut/Copy/Paste/Select All predefiniti,
> **⌘C/⌘V smettono di funzionare in tutti i campi di testo** della webview. Il sottomenu Edit con le
> voci predefinite è obbligatorio, e "Undo" Git non può usare ⌘Z.

**View**
Working Copy `CmdOrCtrl+1` · History `CmdOrCtrl+2` · Project Configuration `CmdOrCtrl+3` · — ·
Refresh `CmdOrCtrl+R` · Command Palette… `CmdOrCtrl+P` · Keyboard Shortcuts `CmdOrCtrl+/` · — ·
`[Fullscreen]`

**Repository**
Fetch `CmdOrCtrl+Shift+F` · Pull `CmdOrCtrl+Shift+L` · Push `CmdOrCtrl+Shift+P` · Fetch/Pull/Push… (dialog
con remote e opzioni, → 20) · — · Stash Changes… `CmdOrCtrl+Shift+S` · Pop Latest Stash
`CmdOrCtrl+Alt+Shift+S` (→ 15) · — · Apply Patch… (→ 11) · — · Continue / Skip / Abort _operation_
(abilitate solo durante un'operazione, → 01) · — · Open on _provider_ (→ 21)

**Branch**
New Branch… `CmdOrCtrl+Shift+B` · Checkout… `CmdOrCtrl+B` (picker, → 12 RefPicker) · — · Merge into
_current_… `CmdOrCtrl+Shift+M` (→ 06) · Rebase _current_ onto… `CmdOrCtrl+Shift+R` (→ 09) · Interactive
Rebase… (→ 10) · — · Rename _current_… · Set Upstream… · Delete Branch… (→ 14) · — · Compare Branches…
(→ 12) · Create Pull Request… (→ 21)

**Commit**
Commit `CmdOrCtrl+Enter` · Amend Last Commit (toggle, `CheckMenuItem`) · Stage All `CmdOrCtrl+Shift+A` ·
Unstage All `CmdOrCtrl+Shift+U` · Discard All Changes… · — · _(sul commit selezionato in History)_
Checkout Commit… · Cherry-pick · Revert · Reset to Here ▸ · Create Branch Here… · Create Tag Here… ·
Save as Patch… · Copy SHA `CmdOrCtrl+Shift+C`

**Window** `[Minimize]` `[Maximize]` · _(macOS)_ `[Bring All to Front]`

**Help** Balzar Documentation · Keyboard Shortcuts · Report an Issue… · Show Log Folder

Le voci "sul commit selezionato" usano come target la selezione della history (doc 18), quindi la
barra menu e il menu contestuale mostrano la stessa azione con lo stesso stato.

## Design

### Modello — `web/ui/actions/appMenu.ts`

```ts
export type AppMenuEntry =
  | { kind: 'action'; id: string; resolve: TargetResolver } // id from the registry
  | { kind: 'predefined'; item: PredefinedMenuItemOptions['item'] }
  | { kind: 'separator' }
  | { kind: 'submenu'; label: string; id?: string; entries: AppMenuEntry[] }
  | { kind: 'dynamic'; id: 'recent-projects' };

/** Where a menu-bar action finds its target: the open repo, the selected commits, the selected file… */
export type TargetResolver = (state: AppMenuState) => Target | null;

export interface AppMenuState {
  os: 'windows' | 'macos' | 'linux';
  facts: RepoFacts | null; // null on the repositories / accounts / settings screens
  selection: { commits: Commit[]; file: FileChange | null };
  projects: Project[];
}

export function appMenuModel(os: AppMenuState['os']): AppMenuEntry[] {
  /* the tree above, as data; macOS-only and Win/Linux-only entries filtered by `os` */
}
```

### Installazione e sincronizzazione

```ts
/** Built once; afterwards only `enabled` and `text` change, so syncing costs one IPC call per changed item. */
export class AppMenu {
  private items = new Map<string, MenuItem | CheckMenuItem>();
  private last = new Map<string, { enabled: boolean; text: string }>();

  static async install(model: AppMenuEntry[], handlers: AppMenuHandlers): Promise<AppMenu> {
    /* Menu.new + setAsAppMenu */
  }

  async sync(state: AppMenuState): Promise<void> {
    const updates: Promise<void>[] = [];
    for (const [id, item] of this.items) {
      const next = this.describe(id, state); // label + availabilityOf() from doc 02
      const prev = this.last.get(id);
      if (prev?.enabled !== next.enabled) updates.push(item.setEnabled(next.enabled));
      if (prev?.text !== next.text) updates.push(item.setText(next.text));
      this.last.set(id, next);
    }
    await Promise.all(updates);
  }
}
```

Hook `useAppMenu()` in `App.tsx`: installa una volta (non in modalità `--screenshot`: il menu nativo
non compare nello screenshot e allungherebbe l'avvio), poi chiama `sync` quando cambiano schermata,
progetto aperto, overview, selezione. Le etichette dinamiche ("Merge into _main_…") si aggiornano con
`setText`; "Open Recent" si ricostruisce solo quando cambia la lista progetti.

Le azioni del menu passano dallo stesso `ActionContext` del doc 02; se nessun repository è aperto,
`facts` è `null` e le azioni di repository risultano disabilitate con il motivo "Open a repository first".

### Titolo della finestra

`Balzar — <progetto> (<branch>)`, o `(<sha> detached)`, o `— Rebasing 3/7`. Serve
`getCurrentWindow().setTitle(...)` e il permesso **`core:window:allow-set-title`** in
`capabilities/default.json` (non è in `core:window:default`, che è in sola lettura).

### Scorciatoie non presenti nel menu

Gli acceleratori della barra menu funzionano anche con il focus nella webview. Per i tasti senza
modificatori (non registrabili come acceleratori senza rubarli ai campi di testo) un hook locale:

```ts
/** Pane-scoped keys; ignored while typing so Space or J never leave a text field. */
export function useHotkeys(bindings: Record<string, (event: KeyboardEvent) => void>, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as Element | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const handler = bindings[keyOf(event)];
      if (!handler) return;
      event.preventDefault();
      handler(event);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bindings, active]);
}
```

| Contesto     | Tasto             | Azione                                    |
| ------------ | ----------------- | ----------------------------------------- |
| Liste        | ↑ / ↓, Home / End | sposta selezione                          |
| Liste        | Shift+↑/↓         | estende selezione (history, file)         |
| Working copy | Space             | stage/unstage del file selezionato        |
| Working copy | Backspace/Delete  | discard (con conferma)                    |
| History      | Enter             | apre il diff del commit / focus sul diff  |
| Diff         | `n` / `p`         | hunk successivo / precedente              |
| Ovunque      | Esc               | chiude dialog/menu, annulla drag (doc 04) |

La schermata **Keyboard Shortcuts** (`CmdOrCtrl+/`) si genera dal registro + questa tabella: nessuna
lista scritta a mano che possa divergere.

### Command palette (P2)

Modale `CmdOrCtrl+P` con input e lista filtrata (fuzzy subsequence, punteggio su inizio parola), che
mostra **tutte** le azioni del registro risolvibili sul contesto corrente, più tre provider di
risultati: branch (→ checkout), progetti (→ apri), commit per SHA/subject (→ seleziona in History).
Le voci disabilitate restano visibili in grigio con il motivo (`availabilityOf`), così la palette
spiega anche perché un'azione non è disponibile. Implementazione: `web/ui/palette/CommandPalette.tsx`,
`fuzzy.ts` (puro, testato), risultati virtualizzati oltre 200 righe.

## Casi limite e trappole

- **Collisioni:** `CmdOrCtrl+H` su macOS è Hide; `CmdOrCtrl+M` Minimize; `CmdOrCtrl+Q` Quit — non
  riassegnarli. Test che verifica l'unicità degli acceleratori (doc 02) e l'assenza di quelli riservati.
- **`CmdOrCtrl+W`:** su macOS chiude la finestra se c'è `[Close Window]` predefinito. Balzar ha una sola
  finestra: ⌘W chiude il repository (torna alla lista) e non si usa la voce predefinita.
- **`CmdOrCtrl+R`:** in sviluppo ricaricherebbe la webview; l'acceleratore del menu ha precedenza, ma
  verificarlo su WebView2.
- **Linux:** con alcuni window manager il menu nativo GTK occupa spazio verticale: lasciare
  `inner_size` invariato e verificare che `min_inner_size` (600 px) basti ancora.
- **Menu e dialog:** mentre è aperto un `Modal`, le azioni del menu che aprono altri dialog vanno
  disabilitate (`AppMenuState.modalOpen`), altrimenti si impilano dialog indipendenti.
- **Risorse:** gli item sono `Resource` lato Rust; tenere i riferimenti nella `Map` per tutta la vita
  dell'app ed evitare di ricreare il menu a ogni sync.

## Test

- `tests/ui/actions/appMenu.test.ts`: il modello per macOS contiene il menu app e l'Edit predefinito
  completo; per Windows/Linux Settings ed Exit stanno in File; nessun id d'azione inesistente nel
  registro.
- `fuzzy.test.ts`: ordinamento dei risultati ("mic" → "Merge into current" prima di "Commit").
- Manuale per OS: ⌘C/⌘V nella textarea del commit; ogni acceleratore della tabella; titolo finestra
  durante un rebase.

## Checklist di completezza

- [ ] Ogni voce del menu è un'azione del registro o una predefinita; nessun handler scritto inline.
- [ ] Le voci si abilitano/disabilitano come i menu contestuali (stessa funzione `availabilityOf`).
- [ ] Copia/incolla funzionano nei campi di testo su macOS dopo l'installazione del menu.
- [ ] Open Recent riflette aggiunta/rimozione progetti senza riavvio.
- [ ] La finestra Keyboard Shortcuts elenca tutte e sole le scorciatoie attive.
- [ ] Nessuna regressione nella modalità `--screenshot`.
