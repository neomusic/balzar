# Balzar — behaviour sheet

Balzar is an original Git client. The reference program (a .NET 8 / WPF Git client) was studied
statically. **observed** values come from its decompiled code, its metadata or the settings file it
wrote; **estimated** values come from the public documentation of Git, OpenSSH, 1Password and each
hosting API.

## What decompiling showed

- `Tower.exe` (the target) is the Clowd.Squirrel launcher stub, not the client
  (`StubExecutable.pdb` string at 0x425638).
  - `FUN_004040a8` (0x4040a8): enumerates `<install>\app-*`, skips any folder holding a
    `\.not-finished` marker, keeps the highest version starting from `"0.0.0"` (comparison in
    `FUN_004014ca`, 0x4014ca) and hands the winner to `FUN_00405940` (0x405940), which builds
    `<install>\app-<version>\…` and starts it.
  - Balzar needs no launcher: Tauri installers update in place. Nothing from it is reused.
- The client itself lives in `Tower.dll`, `Tower.Core.dll`, `Tower.GitLib.dll` and `AskPass.dll`.
  All four carry a method-body protector: every inspected body is a stub (`ldnull; ret` or
  `nop; ret`, for example `GitHubEnterpriseApi.get_ApiURL` token 0x0600047b and the
  `UserProfile` accessors 0x06001a4c–0x06001a59), and the module initializer
  `hIDAYxH6DWLHIthQgC::UsGqDsZitN` (0x0600610b / 0x06001729) restores the real IL only at run time.
  No constant, URL or rule can be read from the code without running it, so the type metadata and
  the settings file below are the only first-hand sources.

## Settings written by the reference client

From `%LOCALAPPDATA%\fournova\Tower\Settings\main.settings` and `bookmarks.settings`
(evidence ev_a3365dda…, ev_676eb930…). Balzar uses the same defaults:

| Setting in the original                                                                           | Value                 | Balzar                                                                                              |
| ------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------- |
| `FetchFetchAllRemotes` / `FetchPruneBranches` / `FetchFetchAllTags`                               | false / false / false | `git fetch --progress` with `--all`, `--prune`, `--tags` only when enabled                          |
| `PullUseRebase`                                                                                   | false                 | `git pull --no-rebase` (merge), `--rebase` when enabled                                             |
| `PushAllTags`                                                                                     | false                 | branch push only; a second `git push --tags` when enabled                                           |
| `SaveStashIncludeUntrackedFiles`                                                                  | false                 | `git stash push` without `--include-untracked` unless enabled                                       |
| `ApplyStashDeleteStash`                                                                           | false                 | `git stash apply`; `pop` when enabled                                                               |
| `CreateBranchCheckoutBranch`                                                                      | false                 | new branch dialog starts with "Check out" unticked                                                  |
| `DiscardDiffContentWithoutAsking`                                                                 | false                 | discarding asks for confirmation                                                                    |
| `DontAskToConfirmEmptyCommits`                                                                    | false                 | committing with nothing staged asks, then uses `--allow-empty`                                      |
| `EditorSettings.SubjectLineCharacterLimit`                                                        | 50                    | subject counter turns amber above 50                                                                |
| `EditorSettings.EditorLineCharacterLimit`                                                         | 72                    | body lines longer than 72 are flagged                                                               |
| `EditorSettings.ShowSubjectLimitCounter`                                                          | false                 | counter shown only when over the limit                                                              |
| `EditorSettings.ShowGuide`                                                                        | true                  | long-line warning on                                                                                |
| `GitSettings.UserProfiles[]` `{Title, UserName, UserEmail, GPGKey, SigningKeyFormat, IsSelected}` | —                     | `Identity` (plus SSH key source)                                                                    |
| `GitSettings.GlobalUserProfileInitialized`                                                        | true                  | first start imports `git config --global user.name/email` as an identity (`globalIdentityImported`) |
| `GitSettings.SSHAuthenticationType`                                                               | 0 = Embedded          | default identity key source is the system agent                                                     |
| `GitSettings.UseGitCredentialManager`                                                             | true                  | Balzar injects account tokens itself and leaves the user's credential helper untouched              |
| `bookmarks.settings` `LastOpenedBookmark`                                                         | ""                    | `lastOpenedProjectId`: reopened on start, cleared when going back to the list                       |
| every `*.settings` has a `*.settings.bck` twin                                                    | —                     | `balzar.json.bck` written before each save and read if the main file is unreadable                  |

## Hosting providers

| Value                                                                                                                                                                                                     | Source                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Service kinds: GitHub, GitHub Enterprise, GitLab, GitLab Enterprise (self-managed), Bitbucket, Bitbucket Server, Azure DevOps, Azure DevOps Server, Gitea, Gitea self-hosted, Custom, Beanstalk, GitSwarm | observed — `Tower.Core.dll` enum `ServiceType` (0x02000085)        |
| Account authentication: Basic, Token, OAuth, Http, Ssh, Alternate, NTLM, PersonalAccessToken                                                                                                              | observed — `Tower.Core.dll` enum `AuthenticationType` (0x02000084) |
| Clone protocol per account: Https, Ssh, Http                                                                                                                                                              | observed — `Tower.dll` enum `CloneProtocol` (0x020005bf)           |
| Account fields: Url, UserName, Email, AvatarUrl, ServiceType, CloneProtocol, TrustsServer, KeyFilePath                                                                                                    | observed — `Tower.dll` class `ServiceAccount` (ev_aa354e78…)       |
| Enterprise servers may use untrusted certificates (`TrustsServer`, `ServerTrustError`)                                                                                                                    | observed — type/member names                                       |

Balzar implements every live service kind except Beanstalk and GitSwarm (both discontinued
platforms), using personal access tokens stored in the OS keychain. Each account remembers its
clone protocol and whether to trust the server's certificate.

API bases (estimated, public API docs):

- GitHub `https://api.github.com`, GitHub Enterprise `{url}/api/v3` — `Authorization: Bearer`
- GitLab / self-managed `{url}/api/v4` — `PRIVATE-TOKEN`
- Bitbucket Cloud `https://api.bitbucket.org/2.0` — Basic `username:app-password`
- Bitbucket Data Center `{url}/rest/api/1.0` — `Authorization: Bearer`
- Azure DevOps (organization URL) / Azure DevOps Server (collection URL) `{url}/_apis/...` — Basic `:PAT`
- Gitea / Forgejo `{url}/api/v1` — `Authorization: token`

Git over HTTPS receives the token as an `http.<origin>/.extraHeader` Basic header injected through
`GIT_CONFIG_COUNT/KEY/VALUE` environment variables, scoped to the account's origin (never written to
disk). Git user names per family (estimated): GitHub `x-access-token`, GitLab `oauth2`, Azure empty,
others the account user name.

A remote is matched to an account by host; Azure DevOps also matches `ssh.dev.azure.com` and
`vs-ssh.visualstudio.com`, GitHub `ssh.github.com`, Bitbucket `altssh.bitbucket.org` (estimated).

Remotes can be added, renamed, re-pointed and removed from the project configuration, through
`git remote add` / `rename` / `set-url` / `remove` so refspecs and remote-tracking branches follow a
rename. Two URLs are kept per remote: the one `git remote -v` prints, which is what Git dials, and
the one `.git/config` stores. They differ whenever a `url.<base>.insteadOf` rule maps a canonical
address onto a per-account host alias, and the editor always carries the stored form — saving the
rewritten one would turn a local ssh alias into the repository's permanent URL.

## Identities (user profiles)

| Value                                                                                                     | Source                                                               |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Profile fields: Title, UserName, UserEmail, GPGKey, SigningKeyFormat, IsSelected, Reference               | observed — `Tower.dll` class `GitTower.Generic.Settings.UserProfile` |
| Signing key formats: OpenPgp, Ssh, X509                                                                   | observed — `Tower.Core.dll` enum `KeyFormat` (0x02000067)            |
| Per-repository profile switching (`EnableUserProfileSwitching`, `AddRepoUserIfNotIncludedInUserProfiles`) | observed — member names                                              |
| SSH key types: RSA, DSA, ECDSA, ED25519                                                                   | observed — `Tower.Core.dll` enum `GTSSHKeyType` (0x0200006d)         |

Balzar adds the SSH key to the identity, so one choice per project sets name, email, key and signing.
Applying an identity writes to the repository's local config: `user.name`, `user.email`,
`core.sshCommand`, `gpg.format`, `user.signingkey`, `gpg.ssh.program`, `commit.gpgsign`, `tag.gpgsign`.

A project with no identity of its own is not a project without an identity. Git may already have one
for that folder, from `~/.gitconfig` or from a file an `includeIf "gitdir:…"` block pulls in — a
common way to keep work and personal commits apart. Balzar therefore reads what Git itself resolves,
with one `git config -z --show-scope --show-origin --get-regexp` per repository (needs Git 2.26 for
`--show-scope`), and shows that author with the file behind it instead of reporting "No identity".
Nothing is written until "Apply to repository" is pressed, and when the current values are inherited
rather than local that button asks first: `.git/config` wins over every per-folder rule the user set
up, so overriding one is their decision, not a side effect of opening the repository.

## SSH and 1Password

| Value                                                                                                                                                                  | Source                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| SSH backends: Embedded, OpenSSH, Custom, OnePassword                                                                                                                   | observed — `Tower.dll` enum `GitTower.Generic.Settings.SSHAuthenticationType` |
| Per-account SSH auth: Password, KeyFile                                                                                                                                | observed — `Tower.dll` enum `GitTower.ViewModels.SshAuthenticationType`       |
| Key file states: NotInstalled, NoPassword, WrongPassword, BadPermissions, RightPassword, WrongKeyfile                                                                  | observed — `Tower.Core.dll` enum `SshKeyPasswordProtectionType`               |
| 1Password agent: `~/Library/Group Containers/2BUA8C4S2C.com.1password/t/agent.sock` (macOS), `~/.1password/agent.sock` (Linux), `\\.\pipe\openssh-ssh-agent` (Windows) | estimated — 1Password developer docs                                          |
| 1Password signer `op-ssh-sign`: `/Applications/1Password.app/Contents/MacOS/`, `/opt/1Password/`, `%LOCALAPPDATA%\1Password\app\8\`                                    | estimated — 1Password docs                                                    |

Key source per identity:

- **System agent** — no `core.sshCommand`.
- **Key file** — `ssh -i '<key>' -o IdentitiesOnly=yes`.
- **1Password** — the chosen public key is saved under the app data `keys/` folder and pinned with
  `-i '<key>.pub' -o IdentitiesOnly=yes`; on macOS/Linux `-o 'IdentityAgent="<socket>"'` points at
  the 1Password agent, on Windows the native `C:/Windows/System32/OpenSSH/ssh.exe` is used because
  only it talks to the 1Password named pipe. Keys are listed with `ssh-add -L` against the agent,
  falling back to `op item list --categories "SSH Key"` when the `op` CLI is installed.
- SSH signing with 1Password uses `user.signingkey = key::<public key>` and `gpg.ssh.program = op-ssh-sign`.

## Git operations

Status `git status --porcelain=v2 --branch -z --untracked-files=all`; history
`git log --date-order -n300`; pull is fast-forward only; the first push sets the upstream on
`origin`; network commands time out after 10 minutes; host keys of new servers are accepted on
first use (`StrictHostKeyChecking=accept-new`) for commands Balzar runs itself.
