# 21 — Pull/merge request e link al provider

> **Priorità:** P2 (fase A: link web, 0,5 giorni) · P3 (fase B: API, 4 giorni) · **Dipende da:** 02, 20

Balzar ha già il punto di forza giusto: account per GitHub, GitLab, Bitbucket, Azure DevOps e Gitea,
cloud e self-hosted, con token nel portachiavi (`web/core/providers.ts`). Tower, GitKraken e Fork usano
gli account per creare e vedere le pull request. Oggi in Balzar gli account servono solo a clonare e
autenticare.

## Fase A — link web (consigliata per prima)

Senza chiamare API: costruire l'URL del provider e aprirlo nel browser (`openExternal` esiste già).
Copre l'80% del valore con quasi zero rischio.

```ts
/** Web URLs for a remote, from its URL and the matching account's provider family. Null when the host is unknown. */
export interface ProviderLinks {
  repository: string;
  commit(sha: string): string;
  branch(name: string): string;
  compare(base: string, head: string): string; // "create pull request" page
  file(ref: string, path: string, line?: number): string;
}

export function providerLinks(remoteUrl: string, account: Account | undefined): ProviderLinks | null;
```

| Famiglia        | Repository web da remote                                                                           | Nuova PR (compare)                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| GitHub/GHE      | `https://<host>/<owner>/<repo>`                                                                    | `…/compare/<base>...<head>?expand=1`                                                             |
| GitLab          | `https://<host>/<group…>/<repo>` (gruppi annidati)                                                 | `…/-/merge_requests/new?merge_request[source_branch]=<head>&merge_request[target_branch]=<base>` |
| Bitbucket Cloud | `https://bitbucket.org/<ws>/<repo>`                                                                | `…/pull-requests/new?source=<head>&dest=<base>`                                                  |
| Bitbucket DC    | `https://<host>/projects/<P>/repos/<repo>` (da `/scm/<p>/<repo>.git` o ssh `:7999/<p>/<repo>.git`) | `…/pull-requests?create&sourceBranch=refs/heads/<head>&targetBranch=refs/heads/<base>`           |
| Azure DevOps    | `https://dev.azure.com/<org>/<project>/_git/<repo>` (da ssh `v3/<org>/<project>/<repo>`)           | `…/pullrequestcreate?sourceRef=<head>&targetRef=<base>`                                          |
| Gitea/Forgejo   | `https://<host>/<owner>/<repo>`                                                                    | `…/compare/<base>...<head>`                                                                      |

- La conversione SSH → web va scritta per famiglia (host SSH alternativi già noti in
  `sshHostsFor`: `ssh.github.com`, `altssh.bitbucket.org`, `ssh.dev.azure.com`) e **testata** su un
  elenco di URL reali per provider; i segmenti vanno codificati con `encodeURIComponent`, i nomi di
  branch con `/` restano leggibili (codificare per segmento).
- Usare l'URL **memorizzato** (`storedUrl`) e non quello riscritto da `insteadOf` (che può essere un
  alias SSH locale, vedi MECHANICS.md).
- `base` di default: il branch di default del remote (`git symbolic-ref refs/remotes/<remote>/HEAD`,
  con fallback `main`/`master` esistenti).

Voci: menu branch "Create pull request…" (se il branch non è pushato: "Push and create pull request"
= push con upstream, doc 20, poi apertura); menu commit "Open on _GitHub_"; menu file "Open on
_GitHub_" (file al commit, riga se dal blame); barra menu Repository → "Open on _provider_".
DnD branch → remote: intento secondario "Push and create pull request" (doc 04).

## Fase B — API (lista, creazione, checkout)

### Rust: richieste HTTP oltre la GET

`http_get` gestisce solo GET. Va generalizzato **mantenendo la politica certificati per account**:

```rust
#[tauri::command]
async fn http_request(
    method: String,              // "GET" | "POST" | "PATCH" — validated against an allowlist
    url: String,                 // must be https:// unless the account allows http (custom servers)
    headers: HashMap<String, String>,
    body: Option<String>,        // JSON
    accept_invalid_certs: bool,
) -> CommandResult<HttpResult>;
```

`http_get` resta come alias per compatibilità. Nessun redirect cross-origin con l'header
`Authorization` (reqwest lo rimuove già sui cambi di host: verificarlo con un test).

### Core (`web/core/pullRequests.ts`)

```ts
export interface PullRequest {
  id: string;
  number: number;
  title: string;
  author: string;
  state: 'open' | 'merged' | 'closed' | 'draft';
  source: string;
  target: string;
  url: string;
  updatedAt: string;
  checks?: 'pending' | 'success' | 'failure';
}

export interface PullRequestProvider {
  list(repo: RepoCoordinates, filter: { state: 'open' | 'all'; mine?: boolean }): Promise<PullRequest[]>;
  create(
    repo: RepoCoordinates,
    input: { source: string; target: string; title: string; body: string; draft: boolean },
  ): Promise<PullRequest>;
  /** Refspec that fetches the PR head, for checkout: e.g. `pull/42/head` on GitHub, `merge-requests/42/head` on GitLab. */
  headRef(number: number): string | null;
}
```

Un'implementazione per famiglia, accanto alle funzioni esistenti in `providers.ts` (che già
conoscono `apiBase` e l'autenticazione per famiglia):

| Famiglia        | Lista / crea                                                                       | Ref per il checkout                     |
| --------------- | ---------------------------------------------------------------------------------- | --------------------------------------- |
| GitHub          | `GET/POST /repos/{o}/{r}/pulls`                                                    | `refs/pull/<n>/head`                    |
| GitLab          | `GET/POST /projects/{id}/merge_requests` (id = path URL-encoded)                   | `refs/merge-requests/<n>/head`          |
| Bitbucket Cloud | `GET/POST /repositories/{ws}/{repo}/pullrequests`                                  | nessuno (fetch del branch sorgente)     |
| Bitbucket DC    | `GET/POST /projects/{P}/repos/{r}/pull-requests`                                   | `refs/pull-requests/<n>/from`           |
| Azure           | `GET/POST {org}/{project}/_apis/git/repositories/{r}/pullrequests?api-version=7.1` | `refs/pull/<n>/merge` (merge, non head) |
| Gitea           | `GET/POST /repos/{o}/{r}/pulls`                                                    | `refs/pull/<n>/head`                    |

Checkout di una PR: `git fetch -- <remote> <headRef>:refs/heads/pr/<n>` + `switchTo` (doc 05). Le PR
da fork su provider senza ref dedicato (Bitbucket Cloud) richiederebbero un remote verso il fork:
fuori scope v1, si mostra il link web.

### UI

- Sezione **Pull Requests** in sidebar (solo se il remote ha un account): aperte, con stato dei check;
  click → dettaglio (descrizione, commit con `compareCommits` del doc 12, file) + "Checkout", "Open
  in browser".
- `CreatePullRequestDialog`: target (RefPicker sui branch remoti), titolo precompilato dal primo
  commit, corpo dai messaggi dei commit (`git log --format=%s%n%n%b target..head`), draft; dopo la
  creazione: link e copia URL.
- Cache in memoria 60 s; refresh esplicito; nessun polling in background (rate limit).

## Casi limite e trappole

- **Token senza permessi** (scope mancante): errore 403 classificato con istruzioni per famiglia.
- **Rate limit GitHub** (`X-RateLimit-Remaining`): mostrarlo e sospendere fino al reset.
- **GitLab con gruppi annidati** e **Azure** con progetto ≠ repo: test di parsing dedicati.
- **Server self-hosted con certificato interno:** riusare `trustServer` dell'account (già esistente).
- **PR da fork:** lista ok; checkout via ref dedicato dove esiste, altrimenti disabilitato con motivo.

## Test

- `providerLinks`: tabella di URL reali (https, ssh `git@`, `ssh://` con porta, host alternativi,
  gruppi annidati, Bitbucket DC `/scm/`, Azure ssh v3) → URL web attesi.
- Provider API: fixture JSON per famiglia → `PullRequest` normalizzato.
- Rust: `http_request` rifiuta metodi fuori allowlist e `http://` senza opt-in.

## Checklist di completezza

- [ ] Fase A: "Open on …" e "Create pull request…" funzionanti per tutte le famiglie supportate.
- [ ] Nessuna chiamata API senza account abbinato al remote corretto (doc 20).
- [ ] Token mai loggati né mostrati negli errori.
- [ ] Fase B: lista, creazione e checkout delle PR almeno per GitHub e GitLab.
