# Changelog

## 0.4.0 - 2026-12-28

0.3.0 was never published, so this is also the first release with everything listed under it.

### Added

- Balzar can update itself. It asks on first launch whether to look for new versions, then checks at
  most once a day. Downloading and restarting are up to you, and a running Git operation is never
  interrupted.
- "Check for Updates…" in the menu and the command palette, and an Updates section in Settings.

### Fixed

- The macOS app is now signed as a whole. Its signature used to be invalid, which could make macOS
  report a downloaded copy as damaged. The app is still not notarized, so macOS asks for approval in
  System Settings the first time.

### Upgrading

Install this version by hand. Later ones can arrive from inside the app.

## 0.3.0 - 2026-12-28

### Added

- **History:** scroll through all of it, select several commits, and search by author, message, hash,
  date, file or content.
- **File history and blame**, followed back through renames, with a way to restore an old version.
- **Merge, rebase, cherry-pick, revert and reset**, each from its own dialog.
- **History editing:** reword, squash, drop and reorder commits.
- **Conflicts:** resolve them one by one with both sides next to each other, or in an external tool.
- **Undo** for commits, merges, rebases, checkouts, stashes and discarded files, plus a reflog view.
- **Partial staging:** stage, unstage and discard single lines or chunks.
- **Branches and tags:** create, rename, delete and push them, and compare any two.
- **Stashes** can be named, read, renamed, turned into a branch, or limited to a single file.
- **Patches:** save, copy and apply them.
- **Pull requests** from GitHub, GitLab and Gitea can be listed and checked out.
- **Provider links** open branches, commits and files in the browser.
- **Worktrees, submodules and Git LFS** are recognised and managed.
- **Command palette** on Cmd/Ctrl+P.
- Network commands show their progress and can be cancelled.

### Changed

- Switching branches asks before leaving uncommitted changes or unreachable commits behind.
- Pushing follows the upstream instead of assuming a remote called `origin`, and force-pushing always
  uses a lease.
- The commit graph has a configurable lane limit and no longer squeezes out commit text.

### Fixed

- Checking out a tag no longer fails.
- Discarding modified and new files together now handles both.
- Shortcuts of repository menu items now work.

## 0.2.0 - 2026-12-18

### Added

- Operations that stop on conflicts show a banner with Continue, Abort and Skip.
- Context menus for commits, branches, tags and files.
- A native menu bar, keyboard shortcuts and a window title that follows the open repository.
- Drag and drop for branches, tags, stashes, commits and files.

## 0.1.0 - 2026-12-07

First release: per-project identities, hosting accounts, history with a commit graph, diffs with word
and syntax highlighting, and remote editing.
