<div align="center">

<img src="logo.svg" alt="" width="110" />

# Balzar

**A desktop Git client — history, diffs, stash, stateful operations and all — where every
project can carry its own identity.**

Commits, pushes and pulls against GitHub, GitLab, Bitbucket, Azure DevOps and Gitea, cloud or
self-hosted, each project free to use a different name, email, key and host than the next.

</div>

---

## Why

A Git GUI that isn't careful becomes a second source of truth that quietly disagrees with the
first:

- a merge, rebase, cherry-pick, revert or `am` that stops for conflicts exits non-zero —
  reporting that as "command failed" instead of recognising it as the normal pause it is sends
  the user looking for an error that was never there
- Git's own refusal text for a rejected push (`non-fast-forward`, `stale info`) is operator
  prose, not UI copy — shown as-is, "stale info" means nothing to someone who just wanted to push
- a GUI that leaves Git free to prompt on a terminal hangs on a password or host-key dialog that
  has nowhere to render, with no visible cause
- a project with no identity set in the app is not a project without an identity — Git may
  already have one for that folder from `~/.gitconfig` or an `includeIf "gitdir:…"` rule, and a
  tool that doesn't check will offer to overwrite a decision the user already made elsewhere
- an enterprise server behind a self-signed certificate fails every request until something
  knows to trust it for that one account, not globally

Balzar is built around not doing any of that.

## The model

**A folder decides who commits.** An identity is a name, an email, an SSH key and a signing
choice; a project points at one. Applying it writes `user.name`, `user.email`, `core.sshCommand`,
`gpg.format`, `user.signingkey` and the signing flags straight into that repository's
`.git/config`, so a terminal or an IDE opened in the same folder sees the same author — nothing
lives only inside Balzar.

If the folder already resolves an identity some other way — the global config, or an `includeIf`
rule — Balzar reads exactly what Git itself would use, with the file it came from, instead of
reporting "no identity". Writing only happens on "Apply to repository", and if that would
override something inherited rather than local, it asks first: `.git/config` always wins over a
per-folder rule the user set up elsewhere, so replacing it is their call.

With 1Password, the chosen public key is pinned with `IdentitiesOnly=yes` while the private half
never leaves the 1Password SSH agent — enable **Settings → Developer → Use the SSH agent** in
1Password first.

## Hosting providers

GitHub, GitLab, Bitbucket and Azure DevOps, cloud or self-hosted (GitHub Enterprise Server, GitLab
Self-Managed, Bitbucket Data Center, Azure DevOps Server), plus Gitea and Forgejo. Personal access
tokens live in the OS keychain; over HTTPS they're injected per-origin through Git's own
`GIT_CONFIG_COUNT/KEY/VALUE` mechanism, never written to disk, so a token never ends up sitting in
a config file. A remote is matched to its account by host — including the SSH aliases a provider
uses for its own git-over-ssh endpoint — and an account can mark its server's certificate as
trusted without that trust becoming global.

## Stateful operations

A merge, rebase, cherry-pick, revert or `am` that stops for conflicts is not a failure — it's a
repository waiting for a decision, and treating it like an error hides that decision from the
user. Balzar checks what state the repository is actually in after every such command and turns a
non-zero exit into a banner naming the operation and the conflicted files, not a toast saying
something went wrong. Every other error is classified from Git's own stderr — a rejected push
becomes "non-fast-forward" or "stale lease", not the raw sentence Git printed — so the UI can say
what happened instead of relaying it.

While an operation is open, every action that would start another one — wherever it can be
triggered from, context menu, hotkey or drag and drop — is disabled from that same source of
truth, with the reason shown instead of just greyed out.

## Actions, menus and drag and drop

Every command — checkout, stage, discard, push, delete a branch — is one `Action` with its own
`visible`, `available` and `run`, registered once per kind of target and reused for the context
menu, the native window menu and drag and drop alike. Dragging a branch onto the working copy or
a file from unstaged into staged runs the same registry entry a right-click would, filtered
through the same availability rule — a drop can't do anything a menu item in the same state
couldn't.

Drag and drop itself is built on pointer events rather than HTML5's `draggable`, for a ghost
that isn't a browser-rendered snapshot, reliable modifier-key reads, and auto-scroll that doesn't
depend on how a particular WebView implements native drag.

## Security

The UI is React 19 and TypeScript; the native shell — the only part that touches the filesystem,
the keychain or a child process — is Tauri 2, in Rust. It exposes a fixed set of commands: process
execution, an HTTP client, state and secret storage, a handful of filesystem calls scoped to what
the app needs, its own updates, and nothing else. `run_process` and
`run_cancellable` spawn their argument vector directly — no shell is ever involved, so there's no
string for anything to escape out of. Tokens and SSH secrets go
through the OS keychain, never through a file Balzar writes itself. The capability file grants
only the default window permissions plus the dialog and opener plugins — no filesystem, shell or
updater permission is given to the interface, so there's no blanket access sitting unused in the
manifest.

Balzar can update itself from GitHub Releases. It asks on first launch, and until you agree it only
looks for a new version when you choose "Check for Updates…". Every download is checked against a
signing key built into the app before it is installed, and the interface can only ask the native
shell for an update, never tell it what to install.

## Build

```sh
bun install
bun run dev        # watching UI build on :1420 + tauri dev
bun run build      # typecheck, bundle the UI, cargo build --release
bun run package    # installers for the current OS (msi/nsis, dmg/app, deb/rpm/AppImage)
```

Requires [bun](https://bun.sh) and the Rust toolchain, plus Tauri's own platform prerequisites:
WebView2 and the MSVC build tools on Windows, Xcode command line tools on macOS, `webkit2gtk-4.1`
and `libdbus-1-dev` on Linux. Git and OpenSSH need to be on `PATH`, or pointed at from Settings.

The binary lands in `target/release/balzar`. `balzar <folder>` opens a repository directly,
`balzar --screenshot shot.png` renders the main window to a PNG and exits, and `BALZAR_DATA_DIR`
points the app at a separate data folder for a portable install or a test run.

## Tests

```sh
bun run test
bun run typecheck
cargo clippy -- -D warnings
```

## Design notes

Five colours, each with one job. Canvas `#06110c`, raised `#0c1912` and sunken `#040d09` are a
near-black green ramp — chrome sits on raised, content sits on canvas, the thin title and status
strips sit on sunken. Panel `#171717` deliberately breaks from that ramp into a neutral grey: it's
the hover and selection layer, so a lit-up row reads as lit up rather than one more shade of the
same hue. Rose `#bd6671` carries primary actions, selection and focus. Blue `#3c728c` is reserved
for position, never action — the current-branch dot, the HEAD badge, the first commit-graph lane,
a keyword in a diff — so it never competes with rose for attention. Success, warning and danger
each get one semantic colour of their own, spent only on status, never on decoration.
