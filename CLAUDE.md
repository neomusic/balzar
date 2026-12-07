# balzar

## Memoria di progetto (megamemory)

Server MCP `megamemory` (stdio, scope utente). Grafo in `.megamemory/knowledge.db`,
locale alla macchina e fuori da git.

### Il loop: understand → work → update

- **A inizio sessione**: `list_roots` per orientarsi su cosa è già noto.
- **Prima di un task**: `understand "<domanda in linguaggio naturale>"`.
  Per un ID esatto usa `get_concept`.
- **Dopo un task**: `create_concept` per qualcosa di nuovo, `update_concept` se
  un concetto esistente non è più accurato. `link` per le relazioni,
  `remove_concept` (soft-delete con motivo) per ciò che non vale più.

### Cosa ci va dentro, e cosa no

Il grafo tiene **concetti**: `feature` `module` `pattern` `config` `decision`
`component`, collegati da `connects_to` `depends_on` `implements` `calls`
`configured_by`.

Registra il **perché**: decisioni architetturali e il loro motivo, pattern da
seguire, trade-off accettati, trappole scoperte a mani nude. Niente che sia già
leggibile dal codice.

**Non è un indice del codice.** Lo scrive l'agente a parole sue, non un parser:
nessun AST, nessuna analisi statica. Quindi un arco `calls` è un'opinione
registrata, non una misura. Per struttura, chiamanti e impatto di una modifica
vale il codice, non il grafo — in questo setup la ricerca passa da `mgrep`.
Se il grafo contraddice il codice, ha ragione il codice: correggi il concetto
con `update_concept`.

### Conflitti

Se due branch hanno aggiornato il DB in modo divergente, `list_conflicts` li
elenca e `resolve_conflict` li chiude con contenuto verificato sul codice
corrente.
