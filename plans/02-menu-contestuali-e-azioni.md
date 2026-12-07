# 02 — Registro delle azioni e menu contestuali (tasto destro)

> **Priorità:** P0 · **Stima:** 3 giorni (infrastruttura + catalogo con le azioni già esistenti) ·
> **Dipende da:** 01 (RepoProvider, DialogHost) · **Abilita:** 03, 04 e l'esposizione di ogni feature

Oggi il tasto destro non fa nulla di utile: nessun `onContextMenu` nel codice, e su Windows (WebView2)
e Linux (WebKitGTK) compare il menu del browser ("Reload", "Back", talvolta "Inspect"). Tutte le
azioni sono raggiungibili solo da doppio click o toolbar. Tower, Fork, GitKraken e Sourcetree espongono
**ogni** operazione dal menu contestuale dell'oggetto su cui agisce: commit, branch, tag, stash, file.

## Decisione: un registro unico di azioni, menu nativi

Un'azione si definisce **una volta** e alimenta tre superfici: menu contestuale (questo doc), barra dei
menu della finestra (doc 03), scorciatoie e command palette (doc 03). Il drag & drop (doc 04) usa lo
stesso registro per eseguire l'intento scelto.

**Menu nativi** via `@tauri-apps/api/menu` (`Menu.new(...).popup()`) invece di un componente React:

- aspetto e comportamento del sistema operativo (navigazione da tastiera, type-ahead, accessibilità,
  sottomenu, posizionamento ai bordi dello schermo) senza scriverli;
- coerenza con la barra dei menu nativa del doc 03;
- costo: niente icone colorate o badge nel menu, e un round-trip IPC per apertura (pochi ms se il menu è
  costruito con **una** chiamata `Menu.new({ items: [...options] })` e non item per item).

Il permesso `core:menu:default` è incluso in `core:default` (già in `capabilities/default.json`):
verificarlo nello schema generato in `gen/schemas` dopo la prima build.

## Design

### Struttura

```
web/ui/actions/
  types.ts        Action, Target, MenuSpec
  build.ts        buildMenu(): MenuSpec[]          (puro, testato)
  native.ts       showContextMenu(spec, at?)        (adattatore Tauri, unico file che importa @tauri-apps/api/menu)
  commit.ts       azioni su commit (singolo e multipli)
  branch.ts       branch locali e remoti
  tag.ts
  stash.ts
  file.ts         file del working copy, file in un commit
  remote.ts
  repo.ts         azioni globali del repository (fetch, pull, push, …)
  index.ts        registry esportato per superficie
web/ui/actions/useContextMenu.ts
```

### Tipi — `types.ts`

```ts
import type { BalzarApi } from '../../shared/api';
import type { Branch, Commit, FileChange, OperationInProgress, Project, RepoOverview, Stash } from '../../shared/model';
import type { RepoController } from '../repo/RepoProvider';

/** What was right-clicked. Discriminated so each action declares exactly what it accepts. */
export type Target =
  | { kind: 'commits'; commits: Commit[] } // newest first, as shown; length ≥ 1
  | { kind: 'branch'; branch: Branch }
  | { kind: 'tag'; name: string }
  | { kind: 'stash'; stash: Stash }
  | { kind: 'remote'; name: string }
  | { kind: 'wc-file'; change: FileChange; staged: boolean }
  | { kind: 'commit-file'; commit: Commit; path: string; origPath?: string }
  | { kind: 'repo' };

export type TargetOf<K extends Target['kind']> = Extract<Target, { kind: K }>;

/** Read-only facts actions decide on; derived once per menu open, never fetched inside an action's guards. */
export interface RepoFacts {
  project: Project;
  overview: RepoOverview;
  currentBranch: string | null; // null when detached
  operation: OperationInProgress | null;
  dirty: boolean;
  os: 'windows' | 'macos' | 'linux';
}

export interface ActionContext {
  api: BalzarApi;
  repo: RepoController;
  facts: RepoFacts;
  notify(kind: 'info' | 'success' | 'error', text: string): void;
}

/** `true` = enabled; a string = disabled, and why (shown in the palette and as a tooltip where possible). */
export type Availability = true | string;

export interface Action<K extends Target['kind']> {
  id: string; // 'commit.cherry-pick' — stable: used by the menu bar, shortcuts and telemetry-free logs
  target: K;
  group: string; // consecutive groups are separated in menus
  label(target: TargetOf<K>, facts: RepoFacts): string;
  /** Hidden entirely when false (e.g. "Delete" on the current branch is hidden, not greyed out). */
  visible?(target: TargetOf<K>, facts: RepoFacts): boolean;
  available?(target: TargetOf<K>, facts: RepoFacts): Availability;
  accelerator?: string; // display + menu bar binding, e.g. 'CmdOrCtrl+Shift+M'
  destructive?: boolean;
  /** Sub-entries rendered as a submenu (e.g. Reset ▸ Soft / Mixed / Hard). */
  children?: readonly Action<K>[];
  run?(target: TargetOf<K>, ctx: ActionContext): Promise<void> | void;
}

export type MenuSpec =
  | { kind: 'item'; id: string; label: string; enabled: boolean; accelerator?: string; run(): void }
  | { kind: 'separator' }
  | { kind: 'submenu'; label: string; items: MenuSpec[] };
```

### Costruzione pura — `build.ts`

```ts
export function buildMenu<K extends Target['kind']>(actions: readonly Action<K>[], target: TargetOf<K>, ctx: ActionContext): MenuSpec[] {
  const out: MenuSpec[] = [];
  let lastGroup: string | null = null;
  for (const action of actions) {
    if (action.visible && !action.visible(target, ctx.facts)) continue;
    if (lastGroup !== null && action.group !== lastGroup) out.push({ kind: 'separator' });
    lastGroup = action.group;
    const label = action.label(target, ctx.facts);
    if (action.children) {
      const items = buildMenu(action.children, target, ctx);
      if (items.length) out.push({ kind: 'submenu', label, items });
      continue;
    }
    out.push({
      kind: 'item',
      id: action.id,
      label: action.opensDialog ? `${label}…` : label,
      enabled: availabilityOf(action, target, ctx.facts) === true,
      ...(action.accelerator ? { accelerator: action.accelerator } : {}),
      run: () => void action.run?.(target, ctx),
    });
  }
  return out;
}

/** Shared by menus, the menu bar and the palette, so an action is never enabled in one place and not in another. */
export function availabilityOf<K extends Target['kind']>(action: Action<K>, target: TargetOf<K>, facts: RepoFacts): Availability {
  if (action.startsOperation && facts.operation && facts.operation.kind !== 'squash') {
    return `Finish or abort the ${facts.operation.kind} in progress first`;
  }
  return action.available?.(target, facts) ?? true;
}
```

`Action` riceve due flag dichiarativi (aggiungerli a `types.ts`):

- `startsOperation?: boolean` — merge, rebase, cherry-pick, revert, reset, checkout, stash apply:
  disabilitate mentre c'è un'operazione in corso (doc 01), con il motivo.
- `opensDialog?: boolean` — aggiunge `…` all'etichetta. Convenzione macOS/Windows: i puntini indicano
  che l'azione chiede altro input prima di agire, non che è distruttiva.

### Adattatore nativo — `native.ts`

```ts
import { Menu, type MenuItemOptions, type PredefinedMenuItemOptions, type SubmenuOptions } from '@tauri-apps/api/menu';
import { LogicalPosition } from '@tauri-apps/api/dpi';
import type { MenuSpec } from './types';

type NativeItem = MenuItemOptions | SubmenuOptions | PredefinedMenuItemOptions;

function toNative(spec: MenuSpec): NativeItem {
  switch (spec.kind) {
    case 'separator':
      return { item: 'Separator' };
    case 'submenu':
      return { text: spec.label, items: spec.items.map(toNative) };
    case 'item':
      return { id: spec.id, text: spec.label, enabled: spec.enabled, accelerator: spec.accelerator, action: spec.run };
  }
}

let open: Menu | null = null;

/** One IPC round-trip to build, one to show. The previous menu resource is released here, not on close, so its handlers stay alive until chosen. */
export async function showContextMenu(spec: MenuSpec[], at?: { x: number; y: number }): Promise<void> {
  if (spec.length === 0) return;
  const menu = await Menu.new({ items: spec.map(toNative) });
  await open?.close();
  open = menu;
  await menu.popup(at ? new LogicalPosition(at.x, at.y) : undefined);
}
```

Verificare in implementazione che `Menu.new` accetti sottomenu annidati come opzioni (Tauri ≥ 2.1);
altrimenti creare i `Submenu` con `Submenu.new` (stesso adattatore, nessun impatto sul resto).

### Hook — `useContextMenu.ts`

```ts
export function useContextMenu() {
  const actionCtx = useActionContext(); // api, repo controller, facts (memoised), notify

  return useCallback(
    <K extends Target['kind']>(target: TargetOf<K>) =>
      (event: React.MouseEvent | React.KeyboardEvent) => {
        event.preventDefault();
        event.stopPropagation();
        const spec = buildMenu(registry[target.kind] as readonly Action<K>[], target, actionCtx);
        const at = 'clientX' in event ? undefined : centerOf(event.currentTarget as HTMLElement);
        void showContextMenu(spec, at);
      },
    [actionCtx],
  );
}
```

Tastiera: `onKeyDown` su righe focalizzabili (`tabIndex={0}`) → `ContextMenu` o `Shift+F10` aprono lo
stesso menu posizionato sull'elemento. Le righe della history e dei file diventano focalizzabili
(roving tabindex, frecce su/giù) — prerequisito anche per le scorciatoie del doc 03.

### Soppressione del menu del browser

`web/main.tsx`, prima del render:

```ts
/** WebView2 and WebKitGTK show "Reload"/"Back" on right-click. Keep the native edit menu only where text can be edited or selected. */
window.addEventListener('contextmenu', (event) => {
  if (process.env.NODE_ENV !== 'production') return; // keep "Inspect" while developing
  const target = event.target as Element | null;
  if (target?.closest('input, textarea, [contenteditable="true"], .select-text')) return;
  event.preventDefault();
});
```

I componenti con un proprio menu chiamano `preventDefault()` e `stopPropagation()`, quindi non
dipendono da questo listener.

## Catalogo dei menu

Riferimento: ogni voce rimanda al documento che implementa l'operazione. "Ora" = implementabile subito
con l'API esistente. L'ordine nelle tabelle è l'ordine nel menu; le righe orizzontali sono separatori.

### Commit (riga della history, header dell'inspector)

| Voce                                                                                          | Condizione                                                      | Doc |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | --- |
| Checkout this commit…                                                                         | non è HEAD                                                      | 05  |
| Create branch here…                                                                           | sempre                                                          | 14  |
| Create tag here…                                                                              | sempre                                                          | 14  |
| ———                                                                                           |                                                                 |     |
| Cherry-pick onto _current_                                                                    | non detached; commit non già antenato di HEAD (verifica al run) | 08  |
| Revert commit                                                                                 | sempre                                                          | 13  |
| Reset _current_ to here ▸ Soft / Mixed / Hard…                                                | commit antenato di HEAD (dai dati della history)                | 13  |
| ———                                                                                           |                                                                 |     |
| Edit history ▸ Reword… / Squash into parent / Fixup into parent / Drop… / Move up / Move down | commit sulla catena first-parent di HEAD, non merge             | 10  |
| Interactive rebase from here…                                                                 | commit antenato di HEAD                                         | 10  |
| Rebase _current_ onto this commit                                                             | non antenato di HEAD                                            | 09  |
| Merge into _current_…                                                                         | il commit ha almeno un ref branch                               | 06  |
| ———                                                                                           |                                                                 |     |
| Compare with working tree / with HEAD                                                         | sempre                                                          | 12  |
| Save as patch… / Copy as patch                                                                | sempre                                                          | 11  |
| ———                                                                                           |                                                                 |     |
| Copy ▸ SHA / Short SHA / Subject / Message / "SHA subject"                                    | sempre                                                          | ora |
| Open on _provider_                                                                            | remote con account noto                                         | 21  |

**Selezione multipla** (doc 18 introduce la multi-selezione): Cherry-pick _N_ commits onto _current_,
Revert _N_ commits, Save _N_ patches…, Squash _N_ commits… (solo se contigui sulla catena di HEAD),
Compare _oldest_…_newest_ (doc 12), Copy SHAs.

### Branch locale (sidebar)

| Voce                                     | Condizione                          | Doc                                                    |
| ---------------------------------------- | ----------------------------------- | ------------------------------------------------------ |
| Checkout                                 | non corrente                        | ora (+05 per working copy sporco)                      |
| ———                                      |                                     |                                                        |
| Merge _b_ into _current_…                | non corrente, non detached          | 06                                                     |
| Rebase _current_ onto _b_…               | non corrente, non detached          | 09                                                     |
| Pull / Fast-forward _b_ to _upstream_    | ha upstream e `behind > 0`          | 20                                                     |
| Push _b_… / Push _b_ to…                 | sempre                              | 20                                                     |
| ———                                      |                                     |                                                        |
| Create branch from _b_… / Create tag…    | sempre                              | 14                                                     |
| Rename… / Set upstream… / Unset upstream | sempre / sempre / ha upstream       | 14                                                     |
| Delete…                                  | **nascosta** se corrente            | 14 (l'API `deleteBranch` esiste già, manca solo la UI) |
| ———                                      |                                     |                                                        |
| Compare with _current_ / Show history    | non corrente / sempre               | 12 / ora                                               |
| Create pull request…                     | ha upstream su provider con account | 21                                                     |
| Copy branch name                         | sempre                              | ora                                                    |

### Branch remoto

Checkout as local branch (ora: `api.checkout` crea il tracking) · Checkout detached (05) · Merge into
_current_… (06) · Rebase _current_ onto… (09) · Create branch from… (14) · Compare with _current_ (12) ·
Delete from _remote_… (20) · Create pull request… (21) · Copy name.

### Tag

Checkout (detached, 05) · Create branch from tag… (14) · Push tag to ▸ _remote_ (20) · Delete… /
Delete from _remote_… (14/20) · Copy name.

### Stash

Apply · Pop · Drop… · Create branch from stash… · Show changes · Rename… — tutte nel doc 15.

### Remote (gruppo "Remotes" della sidebar; oggi la sidebar elenca solo i branch remoti)

Fetch _remote_ · Prune stale branches · Edit… (apre il `RemoteDialog` esistente) · Remove… (esistente) ·
Copy URL · Open in browser.

La sidebar va raggruppata per remote (`origin ▸ main, feature/x`), con l'header del gruppo come target
di questo menu.

### File nel Working copy

| Voce                                                                                        | Condizione               | Doc                 |
| ------------------------------------------------------------------------------------------- | ------------------------ | ------------------- |
| Stage / Unstage                                                                             | lato non staged / staged | ora                 |
| Discard changes…                                                                            | non staged               | ora (+19 per undo)  |
| Stash this file…                                                                            | sempre                   | 15                  |
| ———                                                                                         |                          |                     |
| Resolve ▸ Use mine (_label_) / Use theirs (_label_) / Open in merge tool / Mark as resolved | `change.conflict`        | 07                  |
| ———                                                                                         |                          |                     |
| Ignore ▸ This file / All `*.ext` / Folder `dir/` / Exclude locally only                     | non tracciato            | questo doc (sotto)  |
| ———                                                                                         |                          |                     |
| Compare with branch…                                                                        | sempre                   | 12                  |
| File history / Blame                                                                        | tracciato                | 17                  |
| ———                                                                                         |                          |                     |
| Open / Open with default app / Reveal in _Finder/Explorer/File manager_                     | sempre                   | ora (opener plugin) |
| Copy path / Copy relative path                                                              | sempre                   | ora                 |

### File dentro un commit (lista file del `CommitDiff`)

Open this version (estrae `git show <sha>:<path>` in un file temporaneo e lo apre) · Save this version
as… · Restore this version to working copy… (`git restore --source=<sha> -- <path>`, con conferma se il
file è modificato) · Compare with working tree / with branch… (12) · File history (17) · Blame at this
commit (17) · Copy path.

### Hunk e righe nel diff

Stage hunk / Unstage hunk / Discard hunk / Stage selected lines … — doc 16.

## Azioni "ora" che richiedono piccoli pezzi nuovi

- **Copy …**: `navigator.clipboard.writeText` (già usato in `CopyButton`). Estrarre `copyText(value, label)`
  in `components.tsx` che notifica "Copied SHA".
- **Open / Reveal**: `revealItemInDir` esiste; aggiungere `openPath` dal plugin opener a `BalzarApi`
  (`openFile(projectId, relativePath)` che costruisce il path assoluto lato core — la UI non concatena path).
- **Ignore**: nessun comando git scrive `.gitignore`. Comando Rust con allowlist:

```rust
/// Appends one line to the repository's .gitignore or .git/info/exclude; nothing else can be written.
#[tauri::command]
fn append_ignore_rule(repo_root: String, local_only: bool, rule: String) -> CommandResult<()> {
    if rule.trim().is_empty() || rule.contains('\n') || rule.contains('\r') {
        return Err("Invalid ignore rule".into());
    }
    let root = std::fs::canonicalize(&repo_root).map_err(err)?;
    if !root.join(".git").exists() {
        return Err("Not a repository root".into());
    }
    let file = if local_only { root.join(".git/info/exclude") } else { root.join(".gitignore") };
    if let Some(parent) = file.parent() { std::fs::create_dir_all(parent).map_err(err)?; }
    let existing = std::fs::read_to_string(&file).unwrap_or_default();
    if existing.lines().any(|line| line.trim() == rule.trim()) { return Ok(()); } // idempotent
    let separator = if existing.is_empty() || existing.ends_with('\n') { "" } else { "\n" };
    use std::io::Write;
    let mut handle = std::fs::OpenOptions::new().create(true).append(true).open(&file).map_err(err)?;
    write!(handle, "{separator}{}\n", rule.trim()).map_err(err)
}
```

Per un worktree collegato `.git` è un file: usare `git rev-parse --git-path info/exclude` lato TS e
passare il path risolto (con una seconda verifica Rust che stia sotto il git dir).

## Casi limite e trappole

- **Selezione vs. click destro:** il click destro su una riga non selezionata la seleziona prima di
  aprire il menu (comportamento Finder/Explorer); su una riga già nella multi-selezione mantiene la
  selezione.
- **Facts stantii:** `RepoFacts` si calcola all'apertura del menu; `run` riverifica sul repo reale
  (es. il branch è stato cancellato da terminale nel frattempo) e mostra l'errore classificato.
- **Nomi lunghi:** troncare l'etichetta a ~48 caratteri con `…` al centro (`feature/…/very-long-name`).
- **macOS:** le voci "Reveal in Finder", Windows "Show in Explorer", Linux "Open containing folder":
  derivare da `facts.os`.
- **Accesso concorrente al menu:** due right-click rapidi → `showContextMenu` chiude il menu precedente.

## Test

- `tests/ui/actions/build.test.ts`: per ogni target, gli id visibili/abilitati in scenari chiave —
  branch corrente (niente Delete), detached HEAD (niente Merge into current), operazione in corso
  (Merge/Rebase/Cherry-pick disabilitati), file in conflitto (Resolve presente), separatori mai
  doppi né in testa/coda.
- `tests/ui/actions/registry.test.ts`: id univoci in tutto il registro; ogni `accelerator` univoco.
- Manuale (per OS): il menu del browser non compare in produzione; compare nei campi di testo.

## Checklist di completezza

- [ ] Ogni target elencato ha un menu, anche se all'inizio con le sole voci "ora".
- [ ] Nessuna azione esiste solo nel menu contestuale: ognuna è raggiungibile anche dalla barra dei menu o dalla palette (doc 03).
- [ ] Il doppio click esistente (checkout branch, apply stash) resta e corrisponde alla prima voce del menu.
- [ ] Le azioni distruttive chiedono conferma con testo che dice cosa si perde.
- [ ] Menu apribile da tastiera (`Shift+F10`/tasto Menu) su history, sidebar e liste file.
- [ ] Unico import di `@tauri-apps/api/menu` in `web/ui/actions/native.ts` e nel file della barra menu del doc 03.
