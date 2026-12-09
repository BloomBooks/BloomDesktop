# Papercuts

Small dev/agent/tooling friction points and improvement ideas — captured in the moment,
fixed later. This file holds cuts about **this repo** (its docs, scripts, build, tests, and
skills); cuts about the environment, machine setup, or team workflow go in bloom-team-skills'
`PAPERCUTS.md`. The full procedure is the `papercut` skill.

House rules:

- Add new entries at the **top**, directly under this header block.
- Entry format: `## YYYY-MM-DD — Title`, then `- **Cut:**` / `- **Idea:**` / optional
  `- **Context:**` lines. 2–5 lines total.
- Hit the same cut again? Add a dated `seen again: ...` line to the existing entry instead of
  duplicating it.
- On a merge conflict here, keep both sides' entries.
- Product bugs/features go to YouTrack instead.
- To work through the backlog, run the `papercut` skill in trim mode ("trim the papercuts").
  Fixed, promoted, or stale entries get **deleted** — the log only contains open cuts.

---

## 2026-12-07 — run-bloom has no way to show an agent-started Bloom to the developer

- **Cut:** With `BLOOM_AUTOMATION_MONITOR=0` in the user environment, the Bloom that `--ensure-running` starts sits off every monitor (y≈6368) and shell-cloaked. When the developer asked to see it, raising it with SetForegroundWindow "succeeded" but left it invisible; it took a SetWindowPos onto the primary monitor's working area.
- **Idea:** a `launcherControl.mjs --show` (or a `showBloomWindow.ps1`) that moves this worktree's Bloom shell window onto a named monitor and activates it; mention it in the run-bloom SKILL.md.
- seen again 2026-12-07: turning on an experimental feature (Tables, `[RequiresRestart]`) reopened the Shell window in the same process, off-screen again, so the developer lost Bloom a second time mid-test.

## 2026-12-04 — vitest's browser project can't start where Windows reserves its port

- **Cut:** `vitest related` (and any run that starts the `browser` project) ends with `listen EACCES ::1:63315` and exit code 1 even when every test passes, because 63315 is in a TCP range Windows has reserved (63300–63399 here; `netsh int ipv4 show excludedportrange protocol=tcp`). `--browser.api.port` did not move it.
- **Idea:** Set the browser project's port in `vite.config.mts` to one outside the usual Hyper-V/WinNAT reservations, or let it pick a free port; until then, run `--project unit` and say the browser project did not start.
- **Context:** BL-17282 preflight, related tests. Claude Opus 5.5.

## 2026-12-03 — `--ensure-running` times out silently when the new Orca tab's shell prompts for an SSH passphrase

- **Cut:** `launcherControl.mjs --ensure-running` opens an Orca "go.sh" tab and types the go.mjs command into it. When the shell profile runs `ssh-add` and stops at `Enter passphrase for ~/.ssh/id_rsa`, the prompt swallows that command, so go.mjs never starts. The agent only sees "Timed out waiting for a launcher to appear", with no log file, and has to find the prompt in `orca terminal list`. Even after the developer answers it, nothing starts until `--ensure-running` is run again.
- **Idea:** On timeout, have the launcher read the go.sh tab's last line and report a waiting prompt (passphrase, password) as the reason. Or start go.mjs as the tab's command rather than typing it into an interactive shell.
- **Context:** BL-17288, live check of the fix. Claude Opus 5.5.

## 2026-12-01 — Reloading Bloom's main WebView2 page over CDP leaves it blank

- **Cut:** Bloom's main view is a temp `.htm` (`/bloom/C%3A/.../Temp/bloomXXXX.htm`) that is gone once loaded, so `page.reload()` over CDP gets a 404 and a blank window, and `switchWorkspaceTab.mjs` then can't find the tabs. Only `launcherControl.mjs --restart` recovers it.
- **Idea:** Say so in run-bloom's `reference.md`: to reset the UI, switch tabs or `--restart`, never reload. Also note that a background (`--dont-disturb`) Bloom freezes MUI menu fade-outs, so screenshots taken after choosing from a menu show the menu.
- **Context:** BL-16844 follow-up preflight, taking PR screenshots. Claude Opus 5.5.
- seen again 2026-12-01: a Vite full reload after a `.tsx` edit does the same ("File not found"), so the AGENTS.md promise that edits reach a running Bloom without a restart doesn't hold for edits that trigger a full reload.

## 2026-11-30 — Component tests in a fresh worktree get no thumbnail stylesheets

- **Cut:** The component tester serves `pageThumbnailList.css`, `basePage.css` and `previewMode.css` from `output/browser/`, which a worktree that has not been built lacks, so they come back 404 and the tests run without them. A layout bug that only those styles cause cannot happen there: BL-17101's test passed about 395 local runs while the nightly, which builds first, kept failing.
- **Idea:** Have the tester fail loudly (or build those stylesheets) when the files are missing, instead of serving 404s.
- **Context:** BL-17101, Greenhouse Worker for work item 534. Claude Opus 5.5.

## 2026-11-30 — Nightly BloomE2E shards are split by file count, not by time

- **Cut:** Playwright's `--shard` deals out spec files by count, so shards of the same size take very different times and the slowest one sets the night's length. In [run 46467746606](https://github.com/BloomBooks/BloomDesktop/actions/runs/46467746606) six shards of about 128 tests each took from 46 to over 90 minutes.
- **Idea:** Before the shards start, read the previous night's `e2e-junit-shard-*` artifacts, total each spec file's time, and deal the files out longest-first to the shard with the least time so far; each shard runs `playwright test <its files>`, falling back to `--shard` when no timings are available.
- **Context:** BL-17210 (PR #8889), which went to 12 shards with a 3-hour limit instead.

## 2026-11-23 — An e2e failure's "bloom-log" is often another Bloom's log

- **Cut:** the fixture attaches `%TEMP%\SIL\Bloom\Log.txt`, which every Bloom on the machine writes, so while another worktree's e2e run overlaps, the attached log is that Bloom's. Four failures in the BL-17089 worktree on 2026-11-23 came with logs from the overnight-failures and BL-17105 worktrees, leaving the state machine's transitions unreadable.
- **Idea:** have each `--e2e` Bloom log to a file of its own (in its temp collection or user-settings folder) and attach that file.
- **Context:** worked around by temporarily writing the state machine's log to a scratch file.

## 2026-11-05 — No supported way to run a worktree's Bloom on the production bundle

- **Cut:** `go.sh` (and so the run-bloom skill) always serves the front end from the Vite dev server, which loads about 600 separate modules for every page document. That makes page changes several times slower than a released Bloom's, so measuring or feeling performance needs the built bundle. The only way to get it was to run `output/Debug/AnyCPU/Bloom.exe` directly, which AGENTS.md forbids because it may be stale; the e2e fixture runs it that way, with a staleness check.
- **Idea:** A `go.sh --built` (or a run-bloom option) that builds the bundle, checks it and `Bloom.dll` are current as the e2e fixture does, and starts Bloom without `--vite-port`.
- **Context:** BL-16929, timing page changes and running a Bloom slowed 5× for the developer. Claude Opus 5.5 following a prompt from Hatton.

## 2026-11-05 — The C# formatting hook fails a merge commit on a passing index lock

- **Cut:** `build/run-csharpier.sh` runs csharpier and then `git add` once per staged `.cs` file. A merge of master stages every C# file master changed (about 100 here), so the hook takes minutes, and two of those `git add` calls hit an `index.lock` that another process held for a moment. The commit failed with "Unable to create … index.lock: File exists", and the formatter had changed nothing.
- **Idea:** Format all the files in one csharpier call and stage them with one `git add` of only the files it changed; or skip the files a merge brings in unchanged from the other parent.
- **Context:** BL-16929-side-by-side-editing, merging master with BL-13502. Claude Opus 5.5 during preflight.

## 2026-11-02 — `pnpm typecheck` passes when `node_modules` is missing
- **Cut:** `scripts/typecheck.js` runs `node_modules\.bin\tsgo.cmd` through a shell, so a missing binary is a "not recognized" message and a non-zero exit, not a spawn error. The script ignores the exit status, finds no diagnostics, and prints "Type check passed". In a worktree whose `node_modules` had been cleaned it reported a pass while lint and vitest could not even start.
- **Idea:** fail when `result.status` is non-zero and no diagnostic lines were parsed, printing the tool's own output.
- **Context:** BL-16775 preflight, after the worktree's dependencies had been deleted to free disk space.

## 2026-10-08 — `CI=true` to satisfy pnpm silently turns off `--dont-disturb`
- **Cut:** pnpm refuses to run a script when a worktree's deps are stale (`Aborted removal of modules directory due to no TTY`) and the way past it is `CI=true`. The e2e fixture reads that same variable: it then launched Bloom *without* `--dont-disturb` ("Bloom's windows take the foreground as they would for a user"), so a preflight e2e run seized the developer's screen for two minutes. Two unrelated tools, one overloaded variable.
- **Idea:** key the disturb decision off a `BLOOM_E2E_*` variable rather than bare `CI`, or keep `--dont-disturb` unless the run is really on a CI runner (`GITHUB_ACTIONS`/`TEAMCITY_VERSION` present). Failing that, name the trap in `src/BloomE2E/README.md` beside the existing `CI` note.
- **Context:** BL-16806-turn-off-icu preflight, running `publish-text-languages.spec.ts` after a rebase left `src/content` deps stale.

## 2026-10-08 — A master merge can need a file only the full front-end build makes
- **Cut:** Master's page-size work made C# read `output/browser/pageSizesLookup.json`, which only `pnpm build` writes. In a worktree whose `output/browser` predates that, 30 C# tests failed and every Bloom an agent started raised a "Could not locate the required file" Debug.Assert dialog on the developer's screen, and agents are told never to run `pnpm build`.
- **Idea:** Have `go.sh`, `build/agent-dotnet.sh` and the e2e fixture run `pnpm --dir src/content run build:pageSizes` (instant) when the file is missing or older than `DistFiles/pageSizes.json`, or name that command in `src/BloomBrowserUI/AGENTS.md`.
- **Context:** BL-16818-tables preflight, after merging master.
- **Seen again 2026-10-12:** a fresh worktree (BL-16741-rotate-fixes preflight) whose `output/browser` was never fully built. With `BLOOM_E2E_VITE_PORT` set, the fixture skips its bundle-age check, so the e2e Bloom launched anyway, stopped on this dialog, and the spec failed as "The Edit tab never showed a page", which looks like a product bug.

## 2026-10-07 — The pre-commit hook commits files that were left unstaged
- **Cut:** Committing a merge with only the conflict files staged also committed four modified files that were never `git add`ed. The hook runs lint-staged with `--no-stash` and then a C# formatter; which step added them is not yet known. Nothing in the output says the commit grew.
- **Idea:** Find the step and make it re-stage only the paths that were staged when the hook started, or document that a partial commit must be checked with `git show --stat HEAD` afterwards.
- **Context:** BL-16818-tables, merging master; caught before pushing and the merge commit was rebuilt.

## 2026-09-17 — agent-vite.ps1 reports exit code 1 for a successful build
- **Cut:** Under Windows PowerShell 5.1, `build/agent-vite.ps1` sets `$ErrorActionPreference = 'Stop'`,
  so the first stderr line from `pnpm exec vite build` (Vite's "[plugin commonjs] The namedExports
  option ... is deprecated" warning) becomes a NativeCommandError and the script exits 1, although the
  bundle and post-build step complete. Running the same `vite build` directly with `BLOOM_UI_OUTDIR`
  set exits 0, so an agent trusting the wrapper's verdict wrongly concludes the bundle is broken.
- **Idea:** Drop the `Stop` preference around the native call (or run it via `cmd /c` / check only
  `$LASTEXITCODE`), and/or silence the deprecated `namedExports` option in vite.config.mts.
- **Context:** BL-15992 branch, Canvas-element-z-order worktree.

## 2026-09-16 — The React component tests log 249 errors in a fully green run
- **Cut:** A passing nightly (35076535729) carries 249 `[WebServer] Error reported from component:
  {"message":"Unexpected promise failure ..."}` lines, all inside the React component-test step —
  150 bare `404`s and 99 on `/bloom/api/editView/setModalState`. Nothing fails on them, and they
  are not new. The cost is that a *real* error of that shape is now invisible: nobody can pick one
  new "Unexpected promise failure" out of 249 expected ones, so the one place those errors would be
  noticed is the one place they cannot be.
- **Idea:** Either stub those endpoints in the component-test harness, or have the components skip
  the calls when no Bloom server is behind them — then a line of that shape in the log means
  something again. Failing that, assert the count so a jump is visible.
- **Context:** Found while reading a *passing* nightly for what it could teach; the same lines are
  in the previous night's failing run, so this is long-standing, not a regression.

## 2026-09-15 — A unit test can pass while exercising nothing, and nobody notices
- **Cut:** `audioRecordingSpec.ts`'s `importRecording() encodes special characters` passed for years
  without testing anything. It mocked `fileIO/chooseFile` on `axios.get`, but `importRecordingAsync`
  asks with `postJson` (a POST), so the import gave up on its first line and none of the path ran —
  and because *every* assertion in the test is commented out (with a note that tracking the request
  details "doesn't seem worth it"), it still went green. A test named for an assertion it does not
  make is worse than no test: it tells you the case is covered. This one would have caught BL-16873.
- **Idea:** Sweep the front-end specs for `it(...)` blocks with no live `expect`, and either restore
  an assertion or delete them. A lint rule (`vitest/expect-expect`) would make it permanent.
- **Context:** Found while fixing BL-16873; I repaired the shared mock but left that test's
  commented-out assertions alone, so the cut is still open.

## 2026-09-11 — The Bloom log an e2e failure keeps is only reachable by unzipping the trace

- **Cut:** #8343's `keepEvidenceOnFailure` attaches Bloom's `Log.txt` with `testInfo.attach({body})`.
  The collection copy lands as real files under `test-results/<test>/collection/`, but the log does
  not land anywhere you can open: it is not in `test-results/<test>/`, not in
  `playwright-report/data/`, and the run's console prints only its truncated first line. Reading it
  from the nightly's `e2e-report` artifact meant unzipping `trace.zip` and guessing which
  `resources/<40-hex>` blob it was.
- **Idea:** write it with `testInfo.outputPath("bloom-log.txt")` and attach by `path`, so it sits
  beside `collection/` as a plain file in the artifact.
- **Context:** hit while reading the 2026-09-11 nightly for the cover-title failure
  (`src/BloomE2E/AUTOMATION-DEBT.md`); cost about ten minutes of hunting.

## 2026-09-11 — switchWorkspaceTab.mjs drives whichever Bloom page it happens to find first

- **Cut:** `switchWorkspaceTab.mjs --tab publish` failed with "Could not find a workspace tab
  control" twice in a row while Bloom was running normally. `getBloomPage` takes the *first* CDP
  page whose URL contains `/bloom/`, and that was the open Settings dialog, which has no workspace
  tabs. Separately, on a fresh launch with no book selected only `workspace-tab-collection` exists
  in the DOM, so the script cannot reach edit/publish until something selects a book — the error
  message is the same in both cases and names neither.
- **Idea:** Pick the page that actually has `[data-testid="workspace-top-bar"]` rather than the
  first URL match, and when the requested tab is absent say which tabs *are* present (and that a
  book may need selecting) instead of the generic not-found message.
- **Context:** BloomDesktop PR #8283 preflight; worked around by driving Playwright directly.

## 2026-09-06 — The e2e suite can hijack and then kill the developer's own Bloom

- **Cut:** Running `pnpm exec playwright test` while a Bloom from the same worktree is running
  ended that Bloom, its `dotnet watch`, the go.sh launcher and the Vite dev server. Bloom hands a
  collection off to an already-running instance of itself (the case `launchBloom.ts:666` allows
  for), so the developer's Bloom became the one serving the test collection, discovery matched it,
  and `stopBloom` killed its whole process tree. Nothing warns about this: `launchBloom.ts` says
  it "ALWAYS launches its own Bloom", and the README's only note about a running Bloom is about
  port 5173.
- **Idea:** Refuse to start when a Bloom from this repo root is already running (the
  `bloom-automation` skill's `bloomProcessStatus.mjs` already detects it), or make discovery
  refuse a serving pid that is not a descendant of the pid we spawned. At the least, say it in
  README.md and in `launchBloom.ts`.
- **Context:** branch inline-images, while running the whole suite for the inline-image toolbar
  tests.

## 2026-09-04 — Launcher times out waiting for BLOOM_AUTOMATION_READY while a direct dotnet watch works
- **Cut:** `go.mjs` / `launcherControl.mjs --ensure-running` built Bloom in ~6s, printed `dotnet watch ⌚ Loaded 2 project(s)`, then never saw the ready marker and tore the whole stack down after the 120s `launchTimeoutMs` in `scripts/watchBloomExe.mjs` — three times in a row. Running `dotnet watch run --project src/BloomExe/BloomExe.csproj --non-interactive -- --automation` by hand from the same shell started Bloom and printed `BLOOM_AUTOMATION_READY` within seconds (alongside a running BetaInternal, so it was not the single-instance token).
- **Idea:** Find what differs when `watchBloomExe.mjs` spawns dotnet watch (`--vite-port`/`--label` args, control-port env, stdout piping) and make the launcher print dotnet watch's later output or the Bloom PID's window titles when it gives up, so the failure is diagnosable. Consider making the timeout configurable.
- **Context:** worktree Format-Gear-Positioning-356 at the Version6.5 tip, while fixing BL-16809; hit by Claude.
- seen again 2026-09-22: main worktree `C:\github\BloomDesktop` on Version6.5, three launches in a row, this time with `--nowatch`, so the `dotnet watch` layer is not the culprit. The log stops after `dotnet PID: <n>`. Running `node ./src/BloomBrowserUI/scripts/dev.mjs --port 51990` and then `dotnet run --project src/BloomExe/BloomExe.csproj -- --automation --vite-port 51990` by hand reached the marker in about 20s and drove fine for an hour. Worth ruling out stdout piping from a plain `dotnet run` child before anything else. Hit by Claude while doing BL-16893.

## 2026-09-04 — An e2e test cannot use a data-testid you just added to the front end
- **Cut:** `src/BloomE2E` launches a real `Bloom.exe`, and that Bloom loads its UI from the
  shared `output\browser`, not from a Vite dev server. So a `data-testid` added to a `.tsx`
  file is invisible to the test until someone repopulates `output\browser` with a full
  `pnpm build`, which AGENTS.md tells agents not to run, because it wrecks the dev server and
  the Bloom the developer has running against it. The add-e2e-test skill says to prefer a
  testid over matching an English label, and the environment says the testid cannot take
  effect. The failure does not look like a build problem: the locator finds nothing, in a
  Bloom whose markup is correct in the source you are reading, so it reads as a wrong selector
  and you go looking for a different one. Cost, roughly an hour, twice.
- **Workaround:** start a Vite dev server on port 5173 and set `BLOOM_E2E_VITE_PORT=5173` for
  the run (README, "Testing a front-end change"). That needs 5173 free, which it was not here:
  another project's dev server held it. Failing that, match an English `aria-label` the front
  end already writes, or ask the developer to run the full build once no Bloom is running from
  that worktree.
- **Idea:** have the e2e fixture build the front end into its own tree (the way
  `build/agent-vite.sh` already does) and point the Bloom it launches at that, so a test runs
  against the source in the worktree rather than against whatever was last built, on whatever
  port is free.
- **Context:** the Add-Tables branch's e2e tests, 2026-09-04; ported to the e2e-infrastructure
  branch with the tests' helpers.
- **Update 2026-09-05:** the fixture now refuses to launch a Bloom whose bundle, or whose
  `Bloom.dll`, is older than its source, and names the newer file (`assertBuildIsNotStale` in
  `src/BloomE2E/fixtures/launchBloom.ts`). The stale build still has to be rebuilt by hand, or
  bypassed with `BLOOM_E2E_VITE_PORT`, but it can no longer fail a test in silence.
- **Seen again 2026-09-07:** the `BLOOM_E2E_VITE_PORT` escape covers only the front end. A C#
  edit makes `Bloom.dll` stale, and `build/agent-dotnet.sh` cannot clear it: it builds into a
  private per-terminal tree by design, while `assertBuildIsNotStale` reads
  `output\Debug\AnyCPU\Bloom.dll`. So the only way through is a plain
  `dotnet build src/BloomExe/BloomExe.csproj`, which needs the developer's Bloom stopped first
  (MSB3027) -- the one thing AGENTS.md otherwise arranges for agents never to have to do. Cost
  here: 16 failed tests and a full suite run. Worth saying in the fixture's error text, which
  names the file but not how to rebuild it.
- **Seen again 2026-12-07:** the escape does not cover the editable page's own code either. Bloom
  adds `editablePageBundle.js` to the page from its own server (`Book.cs`), which serves the built
  `output/browser`, so a change to page code such as `CanvasElementPointerInteractions.ts` is not
  in a `BLOOM_E2E_VITE_PORT` run. Because that variable also turns off the stale-bundle check, the
  run silently tests the old page code. Two runs (with and without a fix) both failed the same way
  before this showed. The README's "loads every React control from the dev server" should say
  that page code still needs `pnpm build`. Hit by Claude on BL-17269.

## 2026-09-02 — Two BloomE2E sessions on one machine compete for the same port block

- **Cut:** BloomE2E runs from two worktrees at once (e.g. a developer session plus
  improve-test-automation-coverage workers) probe the same candidate port block, so a launch
  can time out while another session's Blooms hold the ports. It looks like a real regression.
  (Their user settings no longer collide: each launched Bloom has its own --user-settings-folder.)
- **Idea:** A cross-session lock file that launchBloom waits on, or a per-session port range.
- **Context:** preflight of PR #8275.

## 2026-09-02 — notion_automation.py needs Python, which not every dev machine has

- **Cut:** `.github/skills/improve-test-automation-coverage/notion_automation.py` is the only way the
  add-e2e-test flow reads or updates a Notion test card, and both it and the skill text assume `py`.
  On a machine with no Python (only the Windows Store stub) every `show`/`set` fails, and an agent
  ends up hand-porting the script to Node before it can read the card.
- **Idea:** Rewrite it as `notion_automation.mjs`: the repo already requires Node and the script is
  stdlib-only (`urllib` → `fetch`), so nothing else changes; update the skill text and worker brief.
- **Context:** Hit while automating Test Case ID 356 on a machine with no Python.
- seen again 2026-09-03 (Test Case ID 358): ported to Node once more, this time with the card
  split (`[Automated portion]` / `[Manual portion]`, related both ways) that `add-e2e-test` asks
  for and the Python script has no command for either.

## 2026-09-01 — VR suite: a slow first preview load fails its case via Playwright's default 30s goto timeout

- **Cut:** The first case after Bloom starts pays for the first book-preview load (~33s observed
  on a dev machine vs 6–10s for later cases). `loadPreviewAndWaitUntilReady`
  (`src/BloomVisualRegressionTests/index.spec.ts:360`) lets a `page.goto` TimeoutError escape its
  retry loop, and the 30s limit is Playwright's default navigation timeout, not the suite's own
  120s test timeout — so one slow first load fails the whole case.
- **Idea:** Give the first `goto` (or all of them) an explicit longer timeout, or catch the
  TimeoutError inside the retry loop.
- **Context:** Seen once in three otherwise-identical local runs while verifying the
  bloom-testing-inputs rewire; not the BL-16612 hang (Bloom kept serving all later cases).

## 2026-08-24 — A changed bloom-table.css never reaches basePage.css

- **Cut:** `basePage.less` pulls the library's structural styles in with
  `@import (inline) ".../node_modules/bloom-table/dist/bloom-table.css"`, but `build:less-inner`
  (watchLessManager.js) decides whether to recompile by comparing the mtimes of the imports LESS
  reports, and that inline CSS is not among them. So after the library changes its CSS the built
  `output/browser/bookLayout/basePage.css` stays stale and the running Bloom lays tables out by
  the old rules, with nothing saying so.
- **Idea:** Have the manager count an inline-imported file among an entry's dependencies (the
  regex in `scanLessImports` already matches `@import (inline) "..."`; it is `resolveLessImport`
  plus the post-compile `result.imports` list that drop it). Meanwhile: delete
  `output/browser/bookLayout/basePage.css` and run `pnpm --dir src/content run build:less-inner`,
  which rebuilds when the output is missing.
- **Context:** `Add-Tables`, updating Bloom to the current bloom-table. The one stale property was
  `overflow: hidden` where the library now needs `overflow: clip` for nested tables.

## 2026-08-28 — An xmatter LESS edit does not reach a running Bloom on its own

The dev server pushes `.less` changes into the running Bloom, but an xmatter stylesheet does not
travel that route. Bloom serves `output/browser/templates/xMatter/.../<pack>.css`, and it also
*stamps a copy into each book folder*, re-stamping when the book is reopened. So after editing
`ABC-Reader-XMatter.less` you have to compile it yourself and copy the result over both:

```bash
node src/BloomBrowserUI/node_modules/less/bin/lessc \
  src/content/templates/xMatter/project-specific/ABC-Reader-XMatter/ABC-Reader-XMatter.less \
  output/browser/templates/xMatter/project-specific/ABC-Reader-XMatter/ABC-Reader-XMatter.css
cp output/browser/.../ABC-Reader-XMatter.css <collection>/<book>/ABC-Reader-XMatter.css
```

Nothing warns you. The book keeps showing the old rules, which reads as "my fix does not work"
rather than "my fix is not there yet". A previous session in this repo drew exactly that wrong
conclusion.

**Idea:** have `go.sh` watch `src/content/**/*.less` and recompile the xmatter packs, the way the
dev server already handles the rest of the front end.

**Context:** BL-16775, the ABC-Reader grade circle.

## 2026-08-27 — No way to make Bloom open a specific collection from an agent

To verify branding/xmatter behaviour you usually need a *particular* collection (here, one with
an ABC-BARMM subscription so the ABC-Reader xmatter is in play). `launcherControl.mjs` has
`--start`, `--restart`, `--ensure-running`, but no way to say *which* collection to open, and
`bloom-automation` documents no other route. Bloom just reopens whatever it had last.

The workaround was to quit Bloom, hand-edit the `MruProjects` list at the top of
`%LOCALAPPDATA%\SIL\Bloom\<version>\user.config`, then `--start`. That works, but it mutates
the developer's own recent-collections list, and it only works while Bloom is stopped (Bloom
rewrites the file on exit). Two smaller traps inside it: the file wants Windows paths, and a
`\a` in the path (`D:\abc-grade-test`) turns into a BEL character in both `sed` and a Python
heredoc — forward slashes (`D:/abc-grade-test/…`) sidestep it and Bloom accepts them.

**Idea:** give `launcherControl.mjs` a `--collection <path>` option that passes the path
through to `Bloom.exe` (it already takes a collection path on its command line), so an agent
can open a throwaway test collection without touching the developer's settings.

**Context:** BL-16775, verifying how the ABC-Reader grade circle picks its number.

## 2026-08-26 — A Bloom launched by ./go.sh cannot be watched by the Freeze Doctor

- **Cut:** `go.sh` runs Bloom with `--automation`, and the Doctor deliberately refuses to watch any
  run whose command line carries that flag (such runs legitimately have no window, so watching them
  would manufacture zombie reports). So the repo’s sanctioned dev launcher produces the one kind of
  Bloom the Doctor ignores, and an agent following AGENTS.md cannot test the Doctor at all. Launching
  the built exe directly instead dies at Velopack init when given no arguments ("Bloom Problem"
  immediately), though the same binary starts fine with go.sh’s own arguments. F5 works, which is why
  every successful manual test of this feature so far has been F5.
- **Idea:** either have go.sh omit `--automation` (or offer a flag to), or say in AGENTS.md that testing
  the Freeze Doctor needs F5 rather than go.sh, and why. Also worth noting that go.sh builds to
  `output/Debug/AnyCPU` while launch.json runs `output/Debug/x64`.
- **Context:** BL-16719, trying to run a crash test unattended. A related false start:
  `build/agent-dotnet.sh` builds into `output/agent/<key>/`, so `output/Debug/x64` was eleven commits
  stale and the first attempt silently exercised old code.
- seen again 2026-09-18: from the other direction. A dev Bloom crashed (FailFast from a `Debug.Assert`
  during BloomPUB publish) and the Doctor could not have caught it even without `--automation`:
  `RunFreezeDoctor` is False in the dev user.config, and the Debug build puts only
  `BloomFreezeDoctor.Protocol.dll` beside `Bloom.exe` (no `BloomFreezeDoctor.exe`), so
  `DoctorLauncher.FindTheDoctor` finds nothing and `RequestDumpBeforeDying` returns before it logs.
  Only the orphaned session json (no `Exit` block) recorded that the run ended badly. If the Doctor
  is meant to be usable in dev, go.mjs/init.sh need to build and place it and the setting needs a dev default.

## 2026-07-29 — Running C# tests in a fresh worktree needs borrowed artifacts

Diagnosing the ExportEpubTests `visual` accessMode failures needed one epub test run in a
brand-new worktree (`Version6.4-2`). Two things blocked that, neither documented:

- **`lib/dotnet`, `lib/ffmpeg`, `lib/gm`, `lib/lame` are gitignored** and absent, so
  `dotnet build src/BloomTests/BloomTests.csproj` dies with `CS0246 PodcastUtilities` and
  then `MSB3030 ... lib\ffmpeg\x64\ffmpeg.exe`. I copied them from the sibling checkout;
  the supported route is presumably `./init.sh` / the getDependencies script, but nothing
  in AGENTS.md says a fresh worktree needs it before a C# build.
- **The tests need `output/browser`**, which only a front-end build produces — and AGENTS.md
  (rightly) says not to run `yarn build`. I borrowed `output/browser` from the other
  checkout and re-synced `src/content/branding` over it, which worked but is a trap: a
  borrowed `output/browser` from a *different branch* silently mismatches (master's copy has
  no `bookEdit/toolbox/readers/decodableReader`, so 13 epub tests failed on
  `GetDirectoryDistributedWithApplication` until I created the empty folder), and if someone
  then launches Bloom from this worktree they get the other branch's front-end.

Worth writing down somewhere: the minimum steps to make a new worktree test-capable, and
whether an agent may run a one-time front-end build for that purpose.

**seen again 2026-08-31 (BL-15958):** same cut, this time as `Could not find the directory
output\browser\appearanceMigrations` in `AppearanceSettingsTests`. The sequence that finally
made a fresh worktree testable: `build/getDependencies-windows.sh` (its CS0246 error names
`PodcastUtilities.PortableDevices`, which reads as a missing NuGet package, not a fetch step),
then `pnpm install` in `src/BloomBrowserUI` **and separately** in `src/content` (without the
second one the build stops at `checkForNodeModules.js`), then a full
`pnpm -C src/BloomBrowserUI build`. `build/agent-vite.sh` is not enough: it skips the
content-copy steps the tests need.

## 2026-07-28 — One talkingBookSpec test fails only under full-suite worker load
- **Cut:** `talkingBookSpec.ts > showTool(checksum=missing, audio=missing, scenario=PreTextBox) => UPDATE`
  fails intermittently in `pnpm test`, but passes when its file is run alone, passes on a
  re-run of the identical tree, and passes if you exclude *any* one unrelated spec file
  (`--exclude "**/textHighlightManagerSpec.ts"` works just as well as excluding a related
  one). So it's sensitive to how many files the pool is juggling, not to any code change —
  but it reads as a real regression and costs 15+ minutes to clear each time it appears.
- **Idea:** Make the test wait for the audio player's `src` deterministically instead of
  relying on timing, or mark it as needing serial execution. Failing that, note it in the
  spec so the next person doesn't re-triage it from scratch.
- **Context:** BL-16558 preflight. Full suite 611 passing; this test failed on two
  consecutive runs then passed on the third with no code change in between.

## 2026-07-24 — agent-dotnet.sh collides with itself when a build and a test run overlap
- **Cut:** The wrapper isolates per *terminal*, not per *command*, so a `build` started while
  that same terminal's `test` is still running fails with MSB3027 — "Bloom.dll ... locked by:
  testhost". Agents that kick a full suite into the background and keep working hit this and
  can mistake it for a real build break.
- **Idea:** Either serialize (a lock file in `output/agent/<key>/`) or give a concurrent
  invocation its own subtree, and make the error message say "another agent-dotnet command is
  using this tree" instead of a raw MSBuild copy failure.
- **Context:** BloomDesktop, `/preflight` of PR #8107 (dev launcher control API).
- **seen again 2026-08-26:** `/preflight` of PR #8239 (BL-16763). The failed copy was read as a
  build break for a comment-only commit, which had already been pushed.
- **seen again 2026-09-11:** a new mechanism for the same lock — stopping the backgrounded
  `agent-dotnet.sh test` task (TaskStop) does **not** kill its `testhost.exe` child, which keeps
  holding `Bloom.dll`, so every later build in that terminal fails MSB3027 until you
  `taskkill //PID <testhost> //F` by hand. Killing the task is not enough; the wrapper should reap
  its own test host, or say that an orphan is still holding the tree.

## 2026-12-08 — run-bloom: driveCollectionSettings.mjs misses a Bloom that restarted

- **Cut:** After a collection restart, WebView2 listened for CDP only on `[::1]:8094`, but
  `driveCollectionSettings.mjs` connects to `127.0.0.1`, so it reported "No Bloom main window".
  And while the collection reopens, its `saveCollectionSettings` wait (and any script) asking
  `api/collection/settings` raises a native "Cannot Find API Endpoint" message box that keeps
  Bloom from reopening until someone closes it.
- **Idea:** Connect to `localhost` (as the other run-bloom scripts can), and wait on the
  launcher's status or `common/instanceInfo` rather than a collection endpoint during a restart.
- **Context:** BL-17193, checking what a user sees when tables are unavailable.
