# Babele

Desktop Git client for Linux, Windows and macOS where every project carries its own identity:
user name, email, SSH key (key file or 1Password) and commit signing. Works with GitHub, GitLab,
Bitbucket, Azure DevOps and Gitea, both in the cloud and self-hosted (GitHub Enterprise Server,
GitLab Self-Managed, Bitbucket Data Center, Azure DevOps Server, Gitea/Forgejo).

## Stack

- **UI** — React 19 + TypeScript, styled with Tailwind CSS v4, bundled by esbuild.
- **Core** — TypeScript (`web/core`): drives the system `git`, talks to hosting APIs, applies identities.
- **Shell** — Tauri 2 (`src/`): native window, process spawning, HTTP with per-account certificate
  policy, OS keychain for tokens.
- Tooling: bun (packages and scripts), Prettier, `bun test`.

## Requirements

- Git on `PATH` (or set its path in Settings), OpenSSH.
- [bun](https://bun.sh) and the Rust toolchain.
- Platform prerequisites for Tauri: WebView2 + MSVC build tools on Windows, Xcode command line tools on
  macOS, `webkit2gtk-4.1`, `libdbus-1-dev` and friends on Linux (see the Tauri docs).

## Scripts

```sh
bun install
bun run build      # typecheck, bundle the UI, cargo build --release
bun run package    # installers for the current OS (msi/nsis, dmg/app, deb/rpm/AppImage)
bun run test
bun run format
```

The binary lands in `target/release/babele`. `babele <folder>` opens a repository directly,
`babele --screenshot shot.png` renders the main window to a PNG and exits, and `BABELE_DATA_DIR`
points the app at a separate data folder (portable installs, testing).

## Identities and 1Password

Applying an identity writes `user.name`, `user.email`, `core.sshCommand` and the signing settings
into the repository's `.git/config`, so terminals and IDEs pick it up too. With 1Password the chosen
public key is pinned through `IdentitiesOnly` while the private key never leaves the 1Password agent;
enable **Settings → Developer → Use the SSH agent** in 1Password first.
