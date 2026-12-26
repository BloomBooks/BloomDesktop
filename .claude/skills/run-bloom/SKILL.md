---
name: run-bloom
description: Run, restart, stop, or drive the Bloom desktop app (Bloom.exe with its embedded WebView2) from this worktree — open a collection or a user's problem book in a Bloom that stays open and run short commands against it with the e2e helpers (the fast way to investigate or reproduce something), start it through the dev launcher, attach over CDP to inspect DOM/console/network or take a screenshot, switch workspace tabs, drive its HTTP API, dismiss a "Bloom had a problem" dialog, find or stop a Bloom another worktree started. Use whenever a task needs a running Bloom or needs to look at what Bloom is showing.
argument-hint: "what you need: status, start, restart after a C# change, screenshot, attach, stop; and which worktree"
---

# Run Bloom (desktop app)

Bloom is a C#/WinForms shell hosting a React UI in WebView2. You drive it through the dev
launcher's control API and CDP. This file is the quick path; `reference.md` beside it has every
mechanism, rule, and field-verified gotcha, and the driver scripts live in this folder. Paths
are repo-root-relative; commands are bash.

## Which way to use

- **To find something out or reproduce a problem:** "Explore in an open Bloom", next. Use it before
  writing a spec.
- **To work in the developer's own Bloom and collection, or to show them something:** the launcher,
  sections 1 to 5.
- **For a final proof, or many attempts that each need a fresh launch:** a spec in the e2e test
  runner (`src/BloomE2E/README.md`).

## Explore in an open Bloom

```bash
B=.claude/skills/run-bloom
node $B/openBloom.mjs BL-12345        # or a collection folder; about 7 seconds
node $B/doInBloom.mjs --file - <<'EOF'
await editBook(page, books[0]);
await goToPage(page, (await getPages(page))[4].id);
await expandToolByHeader(page, "talkingBook");
return getTalkingBookState(page);
EOF
node $B/doInBloom.mjs 'recordWithSpeak(page)'   # each command costs under a second, plus what it does
node $B/openBloom.mjs --stop BL-12345
```

Bloom opens a copy of the collection, with settings of its own, off-screen, and stays open between
commands. `doInBloom.mjs` has every helper of `src/BloomE2E/helpers` in scope: `--helpers` lists the
ones to know first, and `--helpers <text>` searches them all, which is quicker than reading the
files. `--help` on either script has the rest.

- **The helpers wait for Bloom**, so do not sleep between steps. When you need a wait of your own,
  use `expect.poll`.
- **Never press a real Ctrl+C, Ctrl+X or Ctrl+V.** They replace what the developer has on the
  Windows clipboard. `pressCopyKeys` and `pressPasteKeys`, or `copyFromSelection` and
  `pasteFromClipboard`, use a clipboard of Bloom's own. To cut, copy and then press Delete.
- **For a fresh book**, `openBloom.mjs <same source> --fresh` starts again on a new copy in about 7
  seconds. Duplicating the book takes about 4, if you do it before you change the book:
  `chooseFromSelectedBookMenuByTestId(page, "CollectionTab.BookMenu.DuplicateBook")` on the
  Collections tab, then wait for `listEditableBooks` to show it.
- **It shows the built front end**, `output/browser`, and refuses one older than the source. To see
  edits to `.ts` or `.tsx` files, start this worktree's dev server on 5173 and open with
  `--vite-port 5173`. Only one worktree can have that port at a time.
- **It needs a build**: `./init.sh`, `dotnet build src/BloomExe/BloomExe.csproj`, and
  `pnpm -C src/BloomE2E install --frozen-lockfile` (restore `package.json` if that changes it).
- For a user's problem book, read `problem-book.md` in this folder too.

## 1. Make sure Bloom is running

```bash
node .claude/skills/run-bloom/launcherControl.mjs --status --json
# exit 0 → launcher live; status has state, httpPort, cdpPort, vitePort, bloomProcessId
# exit 2 → nobody home (or starting:true = a launch is underway; never start another)
node .claude/skills/run-bloom/launcherControl.mjs --ensure-running --wait-ready --json
```

`--ensure-running` handles everything: stale discovery files, a launcher mid-startup (waits
instead of double-launching), an uninitialized worktree (go.mjs runs `./init.sh` itself,
`phase:"init"`), and starting the stack decoupled from your session (an Orca terminal tab when
available, else detached to `output/bloom-launcher.log`). It starts Bloom with `--dont-disturb`, so
none of Bloom's windows takes the foreground or the keyboard from the person at the machine (a
Bloom already running keeps whatever it was started with). Never launch `./go.sh` tied to your own
shell except when debugging the launcher itself, and never run an already-built `Bloom.exe`
directly (it is stale), except for a command-line verb such as `upload` right after a build.

A cold first build outlasts `--wait-ready`'s default patience: the wait can give up while
`--status` still says `state:"building"`, and that is not a failure. Pass `--timeout-ms 600000`,
run the command as a background task and act on its completion; never sleep-poll `--status`, and
never re-invoke `--ensure-running` after a timeout without checking `--status` first.

## 2. Get a .NET change into Bloom

```bash
node .claude/skills/run-bloom/launcherControl.mjs --restart --wait-ready --json
```

The only way: never ask the human to quit and restart, never kill and relaunch by hand. It
returns the fresh ports. Front-end (`.ts`/`.tsx`/`.less`) edits need no restart; the Vite dev
server pushes them into the running Bloom. If a Vite full reload leaves the window blank ("File
not found"), use `--restart`, and never reload the page yourself (`reference.md`, "Never reload
the workspace page").

## 3. Drive it

```bash
node .claude/skills/run-bloom/switchWorkspaceTab.mjs --http-port <httpPort> --tab edit --json   # collection | edit | publish
node .claude/skills/run-bloom/screenshotBloom.mjs --http-port <httpPort> --out output/screenshots/bloom.png --json
node .claude/skills/run-bloom/webview2Targets.mjs --http-port <httpPort> --json --wait          # the live CDP target
```

For arbitrary DOM/console/network work, attach Playwright (loaded from
`src/BloomBrowserUI/react_components/component-tester`) to `http://127.0.0.1:<cdpPort>` (or
`http://[::1]:<cdpPort>` when that refuses, as it can after Bloom reopens its workspace) with
`chromium.connectOverCDP`; the scripts above are templates. On the Edit tab the page content is
inside the iframe named `page`. Drive the UI by clicking and typing; use Bloom's HTTP API only for
scripted batch setup, from inside the page (`reference.md`, "Driving Bloom HTTP APIs over CDP").
To build an Android app on Publish > Apps (Build stays disabled until Customize's required
settings are filled in), follow `reference.md`, "Building an app (Publish > Apps)".
To upload a book to Bloom Library, use the team skill `upload-bloom-book` (`Bloom.exe upload`),
which needs no window.
`driveCollectionSettings.mjs` has helpers for driving the Collection Settings dialog (its pages,
More pages, lists, checkboxes, the language chooser, OK/Restart), the Edit tab's page list and the
reader tools; its header shows how to import them.
**Never guess an endpoint name**, not even a plausible one like `book/info`, and never send a
request just to see whether an endpoint exists: an unknown endpoint raises a modal "Cannot Find API
Endpoint" dialog on the developer's screen. Before calling any endpoint, find where it is
registered (grep `src/BloomExe`, not just `web/`, for `Register\w*EndpointHandler`) and copy the
name from there, including any prefix constant it is built from (e.g. `kApiUrlPart + "books"`).
While Bloom reopens a collection (after the Collection Settings dialog's Restart, for one), it has
taken every collection endpoint off, so asking one then (`collection/settings`, for one) raises
the same box, and the box keeps Bloom from reopening until someone closes it. Wait for the new main
window over CDP instead (`connectToBloom`, or `saveCollectionSettings`, which does), or ask only
`common/instanceInfo` or the launcher's `--status`, which stay.

If a **"Bloom had a problem"** dialog appears, never leave it or click past it:
`node .claude/skills/run-bloom/dismissProblemDialog.mjs --http-port <httpPort> --json` gathers the
underlying exception and closes it without submitting a report. A problem that reappears after
being closed is a real bug in the code under test.

## 4. Show it to the developer

```bash
node .claude/skills/run-bloom/launcherControl.mjs --show [--monitor <n>] --json
```

When the developer asks to see the Bloom that you started, run this. With
`BLOOM_AUTOMATION_MONITOR=0` (or `headless`), Bloom's window sits below the primary monitor, off
every screen and out of the task bar, and SetForegroundWindow alone returns true and leaves it
there. `--show` moves the window onto a monitor, maximizes it and brings it to the front
(`showBloomWindow.ps1`). `--monitor 0`, the default, is the primary monitor; 1, 2, ... count left
to right, as `BLOOM_AUTOMATION_MONITOR` does. The window stays out of the task bar and Alt-Tab, so
once the developer clicks away, run `--show` again to bring it back. Bloom opens a new window, off-screen again, when it
reopens the collection in the same process (turning on an experimental feature marked
`[RequiresRestart]`, for one): run `--show` again then.

## 5. Stop it

```bash
node .claude/skills/run-bloom/launcherControl.mjs --quit-bloom   # Bloom off (graceful); launcher parked for --start/--restart
node .claude/skills/run-bloom/launcherControl.mjs --shutdown     # everything down: Bloom, dotnet watch, launcher, Vite
```

## Behavior notes

- **Several Blooms run at once, one per worktree.** Each takes the next free block of ports from
  8089 up, so a Bloom another worktree started never stops yours from starting. When
  `--status` says nobody is home in your worktree, start your own with `--ensure-running`, even
  while other Blooms are running; don't wait for them or stop them.
- **The human closing Bloom (window X), or closing the Orca tab its `go.sh` runs in, shuts the
  whole stack down** (by design, to free memory). A launcher that was there and is gone usually
  means exactly that; `--ensure-running` again when needed. dotnet-watch rebuilds after C# edits
  do not tear the stack down.
- `/status`'s `sourceChangedSinceReady` says whether a restart would pick up .NET changes; it also
  drives the dev-only restart toast Bloom shows itself.
- **Port 8089 is first-come, not per-worktree.** Always take `httpPort`/`cdpPort` from your own
  launcher's status, including in scratch scripts; a hard-coded 8089 or 8091 drives whichever
  Bloom got there first, which may be another worktree's.
- Human path: `./go.sh` in a terminal; Ctrl+C tears everything down. That Bloom behaves normally,
  taking the foreground as it would for a user. An agent that has to run `./go.sh` itself passes
  `--dont-disturb` (`./go.sh --dont-disturb`), which is what `--ensure-running` does for you.

## No launcher? (Bloom started some other way)

Discover instances with `node .claude/skills/run-bloom/bloomProcessStatus.mjs --running-bloom --json`
(HTTP-based; each entry has httpPort/cdpPort/processId/detectedRepoRoot) and stop with
`killBloomProcess.mjs`. That path has sharp edges (WMI going blind, under-kills, orphaned
watchers): read "Field-verified gotchas" in `reference.md` first, and never kill another
worktree's Bloom without asking. Never drive a Bloom whose `detectedRepoRoot` is another
worktree: it runs that worktree's code, not yours. Start your own with `--ensure-running` instead;
it runs alongside.

## Beyond the web content

The "Edit with AI…" image editor spans a third frame and has a free dummy model for zero-cost
runs: `ai-image-editor-driving.md` in this folder and `driveAiImageEditor.mjs`.

WinForms dialogs (e.g. `JpegWarningDialog`'s buttons and radio buttons) and native OS dialogs (the
file picker, a raw `MessageBox`) are outside CDP's reach; `winformsUia.ps1` in this folder drives
them over Windows UI Automation with no pointer or keyboard input (`reference.md`, "Driving
WinForms and OS dialogs").
