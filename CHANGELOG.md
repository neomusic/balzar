
## [0.4.0](https://github.com/neomusic/balzar/compare/v0.3.0...v0.4.0) (2026-12-28)

### Features

* ask before checking for updates, then at most once a day ([070a56a](https://github.com/neomusic/balzar/commit/070a56a5b37c63570da21162eccc7b7d8f61d1da))
* check for updates from the menu and the palette ([3ee8d0a](https://github.com/neomusic/balzar/commit/3ee8d0a231f1d00cd51f26bc096287e290b6428c))
* check, download and install updates from the native shell ([15a5f81](https://github.com/neomusic/balzar/commit/15a5f81408e3d91090ecb7830f50967f7fe652fe))
* count running processes behind a gate an update can close ([a7ffc1c](https://github.com/neomusic/balzar/commit/a7ffc1c24b47f2eecdfe5038a0a04c0c4c3f6577))
* remember whether to check for updates ([e144ba1](https://github.com/neomusic/balzar/commit/e144ba1c674516074f761f0a810c575d5f0c9c5f))
* show updates and the choice to check for them ([d4aa4fd](https://github.com/neomusic/balzar/commit/d4aa4fd1f6c2f8d4199d5b574306be059294b074))
* start update checks with the app ([e159815](https://github.com/neomusic/balzar/commit/e1598155dee1e3b0b934fab3e80dc5518ce03924))
* write the update manifest from a complete, signed release ([73e1d48](https://github.com/neomusic/balzar/commit/73e1d48fbe5391f3104b799b44af5976c9e6c863))

## [0.3.0](https://github.com/neomusic/balzar/compare/v0.2.0...v0.3.0) (2026-12-28)

### Features

* add a command palette ([432c8fe](https://github.com/neomusic/balzar/commit/432c8fef6f6808d66946b1fd0afbecacb30b597c))
* add commit search bar, advanced filter panel, and search-mode list ([2f0536f](https://github.com/neomusic/balzar/commit/2f0536fe5fd5766bddb51d70a3d1a4933c4f409d))
* add commit search criteria/result types ([4fabb0f](https://github.com/neomusic/balzar/commit/4fabb0f044e7743a7e00c4047132ec2278464975))
* add commit search state and data flow to History ([502c2b5](https://github.com/neomusic/balzar/commit/502c2b5c9a8a001a9cf0927b192027a8c0b932e7))
* cap the commit-graph gutter at a configurable lane limit ([4e91911](https://github.com/neomusic/balzar/commit/4e91911f9de2f232f877bdc1c271594ef4566e19))
* check out commits and tags, and switch branches safely ([94bd4ad](https://github.com/neomusic/balzar/commit/94bd4ad106ad1f96b0a1bbfb75977a3e82ec49a4))
* cherry-pick and revert commits ([58c5735](https://github.com/neomusic/balzar/commit/58c5735da95b9ce2a7ab446a17d28507b514e5b0))
* compare branches, commits and the working copy ([2bf21cd](https://github.com/neomusic/balzar/commit/2bf21cd429e13e330f94d369c28e4b2a11f40635))
* create, rename and delete branches and tags ([29befeb](https://github.com/neomusic/balzar/commit/29befeba1f0221d773b613511644ab6eb2787b41))
* declare searchHistory on BalzarApi ([da6e5c2](https://github.com/neomusic/balzar/commit/da6e5c2a75c7fce4452b6337a67703a225d26823))
* edit the history of a branch ([68a0cdf](https://github.com/neomusic/balzar/commit/68a0cdfbc24240de69f9a30c213348eee436fea5))
* implement native+client hybrid commit search in the git layer ([1142292](https://github.com/neomusic/balzar/commit/1142292726882a8b85823155360f1eabe09fdf2a))
* let CommitInspector render without a graph row ([d0bc209](https://github.com/neomusic/balzar/commit/d0bc209e2e125ce8569158422e2a1326ae07b056))
* list open pull requests and check them out ([a0c77db](https://github.com/neomusic/balzar/commit/a0c77db5846c1920161a848666a891cc45cf0d72))
* manage stashes ([502a547](https://github.com/neomusic/balzar/commit/502a547b0e68948ed9975046f8e573c55078bda3))
* merge branches, tags and commits ([62fff08](https://github.com/neomusic/balzar/commit/62fff08305f5ed69a6de042f11aebc75d2db99ff))
* move commit search into a slide-in sidebar ([703eb4f](https://github.com/neomusic/balzar/commit/703eb4fb61de1fbdd15557d32ea12653de2263b6))
* open branches, commits and files on their provider ([2187934](https://github.com/neomusic/balzar/commit/2187934fc1fb6c88d42f212f89652ad6a4a7d144))
* page through the whole history and select several commits ([2dfce43](https://github.com/neomusic/balzar/commit/2dfce4315e1e5d102943f30cd78f8941ebaf95f8))
* push to the right remote and force-push safely ([2c59b7a](https://github.com/neomusic/balzar/commit/2c59b7ab43c63e6b46d6d65f51ee956a2b6b6276))
* rebase the current branch ([7f2d640](https://github.com/neomusic/balzar/commit/7f2d6408029a7481ce52b68a150b47c61cf117ac))
* recognise repositories that use Git LFS ([9e4de1a](https://github.com/neomusic/balzar/commit/9e4de1a5a339cf3cf7f064be50d52257905747fe))
* reset a branch to another commit ([f9d1178](https://github.com/neomusic/balzar/commit/f9d1178b65a029bfb4decfc0258c70267960b7f2))
* resolve conflicts from the working copy ([adfe23b](https://github.com/neomusic/balzar/commit/adfe23b07844b943ea64d442f731e5c88d5e7918))
* resolve conflicts one by one ([9c22b7c](https://github.com/neomusic/balzar/commit/9c22b7c0a1f72825ca0776f20c171c9f1ceebae4))
* save, copy and apply patches ([e9a5e8f](https://github.com/neomusic/balzar/commit/e9a5e8f24148cf73108a79ba621ecf8df12a3599))
* search the history by file and by content ([7728fb1](https://github.com/neomusic/balzar/commit/7728fb1553752b76792cc56c85fff8e3054e4946))
* show submodules and bring them up to date ([a4b92e8](https://github.com/neomusic/balzar/commit/a4b92e85a00924e540500a822d14efb6a1b06b75))
* show the history of a file and who wrote each line ([823a2ae](https://github.com/neomusic/balzar/commit/823a2ae7e3c0c4533a4042ea3c28558578e29ec6))
* show the progress of network commands and cancel them ([a9ce45d](https://github.com/neomusic/balzar/commit/a9ce45d60ff3b9c07161a79a229e56f023d4db13))
* stage, unstage and discard single lines ([79e49f9](https://github.com/neomusic/balzar/commit/79e49f9997a055b10bfe8186230460dbc0fc3d02))
* undo Git actions and browse the reflog ([7d03868](https://github.com/neomusic/balzar/commit/7d038686ce0059ad383a7db83526f0cf21d4027c))
* wire searchHistory into the service layer ([906c7eb](https://github.com/neomusic/balzar/commit/906c7ebf2b47ec3548e4902ec0752120cf02f9cc))
* work on several branches at once with worktrees ([97f3321](https://github.com/neomusic/balzar/commit/97f3321eb369170c6c52dd3f5b3591167a631227))

### Bug Fixes

* keep pull request branches current and nested submodules safe ([4dae41f](https://github.com/neomusic/balzar/commit/4dae41f8d046cd3b6251f927cb12072bffc844f3))
* match house ref pattern, correct a comment, add a boundary test ([279d9c7](https://github.com/neomusic/balzar/commit/279d9c7e749f61dc96698b13ad4eb48af81d69c1))
* register the shortcuts of repository menu items ([8e7dc22](https://github.com/neomusic/balzar/commit/8e7dc22cef3718cf3c5e14da1e5b4c66f919d666))
* render the commit inspector even without a lane-graph row ([1cf3efb](https://github.com/neomusic/balzar/commit/1cf3efbf803f8dd450e34843724d4b5ab4768545))
* search full history for hash/date-only queries, fix selection and date-validation UX during search ([e73e6b6](https://github.com/neomusic/balzar/commit/e73e6b6b35d4cfa4f341bac1680e628ed03cc63b))
* stop the commit graph from squeezing out commit text ([0433649](https://github.com/neomusic/balzar/commit/0433649dcc8c839e7306d2168f29cf7f0a15a1d3))

## [0.2.0](https://github.com/neomusic/balzar/compare/v0.1.0...v0.2.0) (2026-12-18)

### Features

* add pointer-events-based drag and drop ([367e17f](https://github.com/neomusic/balzar/commit/367e17f5756ae2624d8a8d3c9d182123160a0b5e))
* add the stateful-operations engine and context-menu action registry ([53031d4](https://github.com/neomusic/balzar/commit/53031d4898067eea5747e5f21f949aac5c0ee742))
* add the window menu bar, window title sync and pane hotkeys ([9e029d2](https://github.com/neomusic/balzar/commit/9e029d277b26f673201386155d2bdeaa6db0d126))

### Bug Fixes

* update GIT_DEFAULTS and EDITOR_DEFAULTS import paths ([2fa4555](https://github.com/neomusic/balzar/commit/2fa45559831dc331e1526ce87591919b1697fcad))

## [0.1.0](https://github.com/neomusic/balzar/compare/913d96e6adaf3ff878b4a9684fa1cb3c79a50625...v0.1.0) (2026-12-07)

### Features

* add GitHub Actions workflow for automated release process ([9758e87](https://github.com/neomusic/balzar/commit/9758e872303b1be45a53afe4609817f7842eb8bd))
* edit remotes from the project configuration ([0433cc4](https://github.com/neomusic/balzar/commit/0433cc4a76591b9cb9dfbee60050bc040673c056))
* implement commit graph layout and inspector components ([2ae9c38](https://github.com/neomusic/balzar/commit/2ae9c38e9933c4e30def12766d0c2500bbef353d))
* Tower-style diff view with gutter, word-diff and syntax highlight ([5f4e061](https://github.com/neomusic/balzar/commit/5f4e06187edf0149ad295248108bdb00460b24d1))
* wire up new logo and color palette ([2a061a4](https://github.com/neomusic/balzar/commit/2a061a483f67cb9489c37c88f538a813cf37c726))

### Bug Fixes

* git identity retrive ([913d96e](https://github.com/neomusic/balzar/commit/913d96e6adaf3ff878b4a9684fa1cb3c79a50625))
