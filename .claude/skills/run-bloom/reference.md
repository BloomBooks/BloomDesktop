# run-bloom reference: mechanisms, rules, and field-verified gotchas

`SKILL.md` is the quick path. This file is the authoritative detail behind it: how the launcher
and helpers work, the rules that keep several agents and the developer from tripping over each
other's Blooms, and the traps hit in real runs. Every command is repo-root-relative bash.

## Facts the helpers rely on

- Bloom project: `src/BloomExe/BloomExe.csproj`. Source-aware launcher: `./go.sh`, which runs
  `src/BloomBrowserUI/scripts/go.mjs` and starts the front-end dev server and the exe together
  through `scripts/watchBloomExe.mjs`.
- In automation mode Bloom prints a machine-readable `BLOOM_AUTOMATION_READY {...}` line with
  its HTTP port, CDP port and process id, and answers `GET /bloom/api/common/instanceInfo` with
  the same facts plus `executablePath`.
- The launcher runs a loopback-only HTTP control server, advertised in
  `<repoRoot>/output/bloom-launcher.json` and by a `BLOOM_LAUNCHER_READY {...}` line.
  `launcherControl.mjs` wraps it. Raw API, for tools: `GET /status`, `POST /restart`,
  `POST /start`, `POST /quit-bloom`, `POST /shutdown` on the `controlUrl` from that file.
- In dev builds the top-level page's `body.className` is `developer`; page URLs look like
  `http://localhost:<port>/bloom/C%3A/...Temp/bloomXXXX.htm`. On the Edit tab the editable page
  is the iframe named `page`; the top document is shell UI plus the root dialog container.

## Launcher control

```bash
node .claude/skills/run-bloom/launcherControl.mjs --status --json
node .claude/skills/run-bloom/launcherControl.mjs --ensure-running --wait-ready --json  # start the stack if nobody's home
node .claude/skills/run-bloom/launcherControl.mjs --restart --wait-ready --json         # rebuild + relaunch, any state
node .claude/skills/run-bloom/launcherControl.mjs --start --wait-ready --json           # relaunch only when parked (awaiting-restart)
node .claude/skills/run-bloom/launcherControl.mjs --quit-bloom --json                   # graceful quit; stops the watch child too
node .claude/skills/run-bloom/launcherControl.mjs --shutdown --json                     # Bloom + dotnet watch + launcher + Vite
```

- **Liveness is HTTP truth, never the file.** A discovery file whose `controlUrl` does not answer
  means nobody is home (a hard-killed launcher); the helper reports
  `launcherFound:false, staleFile:true` and exits 2. A fresh launcher overwrites the stale file.
- **A launch in progress is advertised too.** go.mjs writes an early record (`state:"starting"`,
  a `phase` of `starting`/`init`/`dev-server`/`starting-bloom`, its `goPid`) before the control
  server exists. The helper reports `launcherFound:false, starting:true, phase:...` (exit 2) and
  `--ensure-running` waits for it instead of starting a second stack. `init` means the worktree
  was uninitialized and go.mjs is running `./init.sh` for you (it detects missing node_modules,
  `lib/dotnet` deps and `output/browser` bundles); agents never run init.sh themselves. A CS0246
  such as `PodcastUtilities` on some other build path still means init has not run.
- `--status` states: `building`, `bloom-running`, `awaiting-restart` (only via `--quit-bloom`),
  `restarting`, `launch-failed`. A dotnet-watch hot rebuild passes through `building`
  transiently; poll for `bloom-running` (`--wait-ready` does) rather than sampling once.
- **The human closing Bloom tears the whole stack down**: launcher, dotnet watch and Vite exit so
  an idle stack stops holding memory. The launcher tells that apart from a dotnet-watch rebuild
  by the watcher's file-changed output, so C# edits do not kill the stack. Only `--quit-bloom`
  leaves the launcher parked in `awaiting-restart`. Bloom relaunching itself counts as closing:
  renaming a collection in Settings starts a new `Bloom.exe --rename ...` and exits (`Program.cs`),
  so the rename completes but the stack goes down; `--ensure-running` again afterwards.
- **Which collection opens.** The launcher cannot name a collection; Bloom opens the first entry
  of the `MruProjects` list in `%LOCALAPPDATA%\SIL\Bloom\<version>\user.config` (`6.6.0.0` on
  master), which every dev build on the machine shares. Before a test that saves settings,
  restarts or renames, copy a small collection to your scratchpad, back that `user.config` up,
  put the copy's `.bloomCollection` path first in the list, and restore the backup after the
  stack is down (Bloom rewrites the list when it exits). Editing that shared file needs the
  developer's say-so.
- **The workspace page's URL changes.** Each launch and each collection reopen serves the shell
  from a new `Temp/bloomXXXX.htm`, so find the page by its title, `ReactControl (Vite
  appBundle)`, not by a remembered URL.
- **Never reload the workspace page** (`page.reload()` over CDP, `location.reload()`). Its URL
  names that temporary `bloomXXXX.htm`, which Bloom writes only once. When
  the file is gone, a reload gets "File not found" and leaves the window blank, and
  `switchWorkspaceTab.mjs` then finds no tabs. The file can go while Bloom still shows it:
  a Bloom that holds the single-instance token (a developer's Bloom started without
  `--automation`) deletes every `bloom*` file in `%TEMP%` when it exits
  (`TempFile.CleanupTempFolder` in `Program.cs`). To reset the UI, switch tabs; when the window
  is already blank, `launcherControl.mjs --restart` is the way back.
- `/status` reports `sourceChangedSinceReady`: whether dotnet watch has seen C# changes since the
  current Bloom became ready, so whether `--restart` would incorporate anything. Bloom polls the
  same field (when launched via `--launcher-port`, see `DevLauncher.cs`) for its dev-only restart
  toast.
- `--wait-ready` waits for a **new** launch (`launchNumber` increased) to reach `bloom-running`
  and prints the fresh ports.
- `--ensure-running` starts the stack decoupled from your session: in an Orca terminal tab titled
  "go.sh" when Orca is reachable, else detached with `output/bloom-launcher.log` (reported as
  `logPath`). Orca types the go.mjs command into the tab's interactive shell, so a shell profile
  that stops at a prompt (an `ssh-add` passphrase, a password) takes the command as its answer and
  go.mjs never starts; `--ensure-running` reads the tab while it waits and fails within seconds
  with the prompt's text and the go.mjs command (launchTabPrompt.mjs). The developer answers the
  prompt in that tab and runs that command there; a second `--ensure-running` would open a new tab,
  where a profile that asks in every new shell asks again. Once go.mjs runs, `--ensure-running`
  finds it. When the wait times out for any other reason, the error quotes
  the tab's last lines. `output/bloom-launcher.starting.lock` stops two agents double-launching. It always
  passes `--dont-disturb` to go.mjs, which passes it on to Bloom: under it no Bloom window
  activates itself or comes to the front (Shell, splash, Choose Collection, every `ReactDialog`,
  and Bloom's other WinForms dialogs), so an agent's Bloom never takes the
  developer's keyboard. Native Windows dialogs (a file picker, a raw `MessageBox`) are the
  exception: Windows activates them regardless, so avoid opening them while someone is working.
  `--automation`, which go.mjs passes to every Bloom, does not imply any of this; a developer's
  own `./go.sh` Bloom behaves normally.
- `--ensure-running --nowatch` passes `--nowatch` through to go.mjs, so Bloom runs under a plain
  `dotnet run` instead of `dotnet watch`: much faster to a running Bloom, but a C# edit then needs
  an explicit `--restart`. The front end is unaffected (Vite serves it either way). It is rejected
  on the other actions, which do not start go.mjs; an existing launcher keeps the mode it started
  in.
- `--ensure-running --vite-port 5173` starts the dev server on 5173. Use it when a check needs the
  Edit tab's page list or toolbox: they import from `localhost:5173`, so on any other port they
  load nothing (an empty page list, not an error). Like `--nowatch`, it only applies when this call
  starts the stack.
- Every action prints a `[control] ... requested` line in the launcher's terminal so the human
  can see why Bloom moved.

## Helpers for a Bloom without a live launcher

```bash
node .claude/skills/run-bloom/bloomProcessStatus.mjs --json                        # processes, repo roots, dotnet watch parents
node .claude/skills/run-bloom/bloomProcessStatus.mjs --running-bloom --json        # HTTP-based: whatever Bloom is serving
node .claude/skills/run-bloom/bloomProcessStatus.mjs --http-port <httpPort> --json # the exact instance on that port
node .claude/skills/run-bloom/killBloomProcess.mjs --http-port <httpPort>          # that instance and its dotnet parent
node .claude/skills/run-bloom/killBloomProcess.mjs --only-mismatched               # only a Bloom from another worktree
node .claude/skills/run-bloom/killBloomProcess.mjs                                 # every detected Bloom-related process
node .claude/skills/run-bloom/killBloomProcess.mjs --pid <n> --watch-pid <n>       # exact PIDs you already know
node .claude/skills/run-bloom/webview2Targets.mjs --http-port <httpPort> --json --wait
node .claude/skills/run-bloom/webview2Targets.mjs --running-bloom --json --wait    # whatever Bloom is serving
node .claude/skills/run-bloom/switchWorkspaceTab.mjs --http-port <httpPort> --tab publish --json
node .claude/skills/run-bloom/screenshotBloom.mjs --http-port <httpPort> --out output/screenshots/bloom.png --json
```

- Use the checked-in helpers, never ad hoc `wmic` or `taskkill` from a bash terminal (the
  shell mangles both; see gotchas). The Node scripts call `wmic`, `taskkill` and `dotnet`
  directly.
- `--running-bloom` scans Bloom's standard port range and asks each instance for
  `instanceInfo`; use it when the user wants the already-running Bloom whatever worktree it is
  from. `--http-port` is the precise form once you know the port, and the only reliable one when
  several Blooms run from one worktree.
- If Bloom was started by `dotnet watch run`, killing only `Bloom.exe` is not enough: the watcher
  restarts it. `killBloomProcess.mjs` stops the chain; the launcher's `--quit-bloom`/`--shutdown`
  avoid the problem entirely when a launcher is live. Exact-target cleanup is strict: with
  `--http-port` it kills only the instance that reports that port, and fails without killing
  anything if it cannot resolve the target.
- `webview2Targets.mjs --wait` blocks until the embedded browser target exists.
  `switchWorkspaceTab.mjs` clicks the real top-bar tab and waits for `workspace/tabs` to report
  it active; it loads Playwright from `src/BloomBrowserUI/react_components/component-tester`.

## Rules

- **Never probe a live Bloom to discover whether something exists.** Bloom's server treats an
  unregistered endpoint as a program error, not a 404: it raises a modal "Bloom had a problem"
  dialog over whatever the developer is doing (`ReportMissingApiEndpoint`; the same for a missing
  file). To learn whether an endpoint exists, grep `src/BloomExe/web` for the string; to identify
  an instance use `common/instanceInfo`, the launcher `/status`, or the helpers, and nothing else.
  A worktree on another branch may not have the endpoint you are looking at.
- **Reuse the current worktree's instance.** Attach over CDP and drive the UI. Restart only when
  the user wants a fresh run or you need new .NET code, and then with
  `launcherControl.mjs --restart`.
- **Do not accumulate instances.** Before any fresh launch, check whether this worktree's Bloom is
  already running; reuse it or stop that exact instance first. Several Blooms from one worktree
  only when the user asked for that.
- **A wrong-worktree Bloom is a blocker.** It produces baffling results. Report the repo root
  `bloomProcessStatus.mjs` shows, stop it with `--only-mismatched`, then start this worktree's.
  That detection is authoritative only when a real `Bloom.exe` child exists or `dotnet watch`
  was started with an absolute `--project` path; otherwise confirm with `instanceInfo`'s
  `executablePath`.
  The exception is when the user says to reuse the running Bloom: then use `--running-bloom`,
  work only against the ports it reports about itself, and never kill or restart it.
- **Drive the UI by clicking and typing.** Do not simulate the user's action through an API call.
  The API is for scripted batch setup (below).
- **Do not launch `Bloom.exe` directly or call `scripts/watchBloomExe.mjs` yourself**, unless
  you are debugging the launcher.
- **Multi-instance work goes by port.** Repo-root matching is not enough when one worktree runs
  two Blooms; take each port from its launch and pass `--http-port` everywhere.
- When reporting, name the helper commands you used so a reviewer can see the run stayed on the
  supported path: whether Bloom was already running and from which repo root, what you stopped
  or started, the ports and PIDs, and what browser-native evidence you collected.

## Driving WinForms and OS dialogs (UI Automation, no pointer)

CDP reaches only the web content inside Bloom's WebView2s. Everything around it — the buttons,
radio buttons and tab strips of any WinForms `Form` (e.g. `JpegWarningDialog`), and
the **native OS dialogs** Bloom opens (the file picker, a raw `MessageBox`) — is driven over
Windows UI Automation instead, with `.claude/skills/run-bloom/winformsUia.ps1` (stock
PowerShell 5.1, nothing to install). It uses `InvokePattern`, `SelectionItemPattern`,
`ValuePattern` and `WindowPattern`, so it never moves the pointer, sends a keystroke or takes
focus; it works on an off-screen (`headless`) window and while the developer is typing in
another app. Never fall back to synthesizing mouse or keyboard input for these.

```bash
P=.claude/skills/run-bloom/winformsUia.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File $P windows  -ProcessId <bloomPid>
powershell -NoProfile -ExecutionPolicy Bypass -File $P tree     -ProcessId <bloomPid> -Window JpegWarningDialog -Depth 2
powershell -NoProfile -ExecutionPolicy Bypass -File $P select   -ProcessId <bloomPid> -Window JpegWarningDialog -Control _photographRadioButton
powershell -NoProfile -ExecutionPolicy Bypass -File $P invoke   -ProcessId <bloomPid> -Window JpegWarningDialog -Control _okButton
powershell -NoProfile -ExecutionPolicy Bypass -File $P setvalue -ProcessId <bloomPid> -Window Open -Control "File name:" -Value "C:\full\path\image.png"
powershell -NoProfile -ExecutionPolicy Bypass -File $P invoke   -ProcessId <bloomPid> -Window Open -Control Open
```

Each of these was proven against a real `./go.sh` Bloom:

- **A WinForms dialog.** On the old WinForms collection Settings dialog (since removed), `select`
  switched tabs and `invoke` on `_cancelButton` closed it. The `JpegWarningDialog` lines above
  are the same commands on a dialog that still exists; they have not been run against it.
- **Bloom's own OS file picker.** The image gallery's picker (`ImageGalleryApi`, a
  `BloomOpenFileDialog`) came up as `[Window] name='Open'`; `setvalue` on "File name:" plus
  `invoke` on "Open" closed it, and Bloom's API returned the chosen path.
- **A message box inside a real process.** Given a relative path, that picker raised its own
  "file not found" box, owned by the picker; `tree` read its text and `invoke ... -Control OK`
  dismissed it.

What to know:

- **Addressing.** A WinForms control's UIA `AutomationId` is its designer `Name`, so the
  dialog is `JpegWarningDialog`, its button `_okButton`, its radio buttons
  `_photographRadioButton`/`_cancelRadioButton`; the items of a tab strip have the visible
  caption as their `Name`. OS dialogs have no useful ids; use the visible names ("Open", "File name:",
  "Cancel", "OK"). `-Window` and `-Control` accept either. `tree` shows both, so dump first
  when unsure. When several controls share a name (the picker's "File name:" is a label, a
  ComboBox and an Edit), the script takes the outermost one that supports the command.
- **A modal dialog is not a top-level window in UIA.** A WinForms dialog sits under its owner
  (the `Shell` window) as a descendant, and a message box raised by a dialog sits under that
  dialog; an OS file picker is top-level. `list` shows only top-level windows, `windows` shows
  all of them, and every command searches both places.
- **Win32 controls need the client-side proxies, and PowerShell does not load them.** Without
  them every control in a file picker or message box is an inert `[Pane]` with no patterns.
  The script registers them itself, through a compiled C# shim, because doing it from
  PowerShell throws. If a `tree` of an OS dialog shows only panes, that registration failed
  (the script says so on stderr). The proxies can also attach a beat late: the first dump
  right after a dialog appears once showed its "Open" button as a pane, and the next query
  showed it as a `[Button]`; re-query before concluding a control is not drivable.
- **Give the file picker an absolute path.** A relative one makes the dialog raise a
  "file not found" box and stay open; dismiss that with `invoke -Window <dialog> -Control OK`
  and set the value again.
- **In an e2e test, still prefer arming the answer.** `e2e/nextFileToChoose` makes
  `BloomOpenFileDialog`/`BloomFolderChooser` answer without showing anything, which is
  faster and cannot be upset by whatever else is on the screen. UIA is for the cases that
  hook does not cover and for interactive/diagnostic driving.
- **Not reachable this way:** WinForms `LinkLabel`s (the old Settings dialog's "Change..."
  language links were the case found) expose no pattern at all, and web content a WinForms
  dialog hosts is a WebView2 — drive that over CDP. `tree` prunes WebView2 subtrees on purpose.
- **Reading a raw `MessageBox`.** It appears as a `[Window]` named by its caption (`Error` for
  the one `WebView2Browser` shows when a WebView2 fails to initialize), class `#32770`, owned
  by the Shell; `tree -Window Error -Depth 3` prints its `[Text]` children, which is the whole
  message, and `invoke -Window Error -Control OK` dismisses it. Read before dismissing: that
  particular one exits Bloom on close. A raw `MessageBox` ignores `BLOOM_AUTOMATION_MONITOR`,
  so it lands on the developer's screen even in a headless run.
- **`close` really closes.** `close -Window Shell` shuts Bloom down exactly like the title-bar
  X (and with the launcher, takes the whole stack with it). Use it only on the window you mean.
- **The dialog's own WebView2 and CDP.** Outside `--e2e`, every ReactControl gets its own
  WebView2 environment and browser process, and each is given the same
  `--remote-debugging-port`. It happened that while the old WinForms Settings dialog was open,
  the CDP endpoint listed *only* the dialog's page, and the shell page came back when the dialog
  closed. So the endpoint can flip between browser processes; re-list targets after a WinForms
  dialog opens or closes rather than holding on to a page handle. Equally, the dialog's page
  may never show up: on another of that dialog's tabs, repeated listings showed only the shell
  page. When that happens, drive the dialog's page with the mouse (next bullet).
- **When `select` lands on the wrong tab, click instead, DPI-aware.** On a machine with display
  scaling, `select -Control "Project Information"` in the old Settings dialog reported success
  while the dialog showed the Bloom Subscription page, so the Project Information text boxes
  were not in the tree; a real mouse click on the same tab item worked every time. Windows
  PowerShell 5.1 is DPI-unaware, so the `BoundingRectangle` it gets from UIA and the
  coordinates `SetCursorPos`/`CopyFromScreen` take are scaled differently (a window capture
  comes out shifted and cropped). Call `SetProcessDpiAwarenessContext(-4)` (per-monitor v2,
  from `user32.dll` via `Add-Type`) before touching UIA; after that the rectangle, the cursor
  and screen capture all agree in physical pixels, a click at the rectangle's center hits, and
  capturing the rectangle gives a true picture of the dialog. Only click with the pointer when
  the developer has allowed it, and put the cursor back where it was afterwards.
- **A tab strip lists only the tabs scrolled into view.** When a WinForms tab strip
  is scrolled (its `Spin` control is present), UIA shows only the visible `TabItem`s, and
  `select` on an off-screen one says "No control". Reopen the dialog, or scroll with
  `invoke -Control Forward`/`Backward`.
- **Under `--e2e`, a legacy-DPI dialog that hosts a browser kills Bloom.** That is
  `ConfigurationDialog` and `LicenseDialog`; see "WinForms surfaces are invisible to CDP" in
  `src/BloomE2E/AUTOMATION-DEBT.md` for the cause (a WebView2 DPI awareness mismatch against the
  shared e2e environment) before writing a test that opens one. The Collection Settings dialog
  is React in the shell document, so drive it over CDP.

## Driving Bloom HTTP APIs over CDP (host-header and IPv6 gotchas)

Sometimes you need the HTTP API (`editView/topBar/layoutChoiceChange`, `editView/jumpToPage`)
rather than clicks, for example to cycle every page size for screenshots. Two gotchas pull in
opposite directions:

1. **CDP wants IPv4.** On Windows, Node resolves `localhost` to `::1` first, but the WebView2 CDP
   port answers on `127.0.0.1`. `http://localhost:<cdpPort>/json` from Node can return an empty
   or wrong target list (often a lone `about:blank`). Use `http://127.0.0.1:<cdpPort>/json` and
   rewrite the returned `webSocketDebuggerUrl` from `localhost` to `127.0.0.1`. However, a web
   view that Bloom makes when it reopens its workspace in the same process (after a UI language
   change, for one) may listen only on `[::1]`: when `127.0.0.1` refuses the connection, try
   `http://[::1]:<cdpPort>`. `cdpOrigins()` in `bloomProcessCommon.mjs` lists both, and
   `connectToBloom` tries each.
2. **Bloom's server rejects `Host: 127.0.0.1`** with a 400, because it accepts only `localhost`,
   and `fetch` cannot override the `Host` header.

The fix for both: issue the API call **from inside the page** via `Runtime.evaluate` with a
relative URL, so the page's own `localhost` origin supplies the Host header while your CDP
connection stays on IPv4.

```js
const ts = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
const target = ts.find(t => /appBundle/.test(t.title||"")) || ts.find(t => t.type==="page");
const ws = new WebSocket(target.webSocketDebuggerUrl.replace("localhost","127.0.0.1"));
// ... Runtime.enable, then:
const evalJs = expr => send("Runtime.evaluate",{expression:expr,returnByValue:true,awaitPromise:true})
                         .then(r => r?.result?.value);
await evalJs(`fetch('/bloom/api/editView/topBar/layoutChoiceChange',
  {method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({layoutChoiceId:'LetterPortrait'})}).then(r=>r.status)`);
await evalJs(`fetch('/bloom/api/editView/jumpToPage',{method:'POST',body:'${pageId}'}).then(r=>r.status)`);
```

Poll `document.getElementById('page').contentDocument.querySelector('.bloom-page').className`
to confirm the layout class and page id before you screenshot.

## "Bloom had a problem" dialogs

Bloom surfaces errors, including non-fatal ones in Debug builds, as a modal "Bloom had a problem"
dialog. It lives in its own WinForms window with its own WebView2, so it is a **separate CDP page
target** (in dev, served from the Vite port, not Bloom's), detectable by the `.problem-dialog`
root in any target. Never leave one on screen and never move past it silently.

- `node .claude/skills/run-bloom/dismissProblemDialog.mjs --http-port <httpPort> [--wait] [--json]`
  finds the dialog by DOM (so it never closes a legitimate modal), clicks its own "Learn More" to
  gather the exception and stack, prints them, and closes it with the same action as its Close
  button (`POST /bloom/api/common/closeReactDialog`), which does not submit. It drains a backlog,
  up to a cap.
- **Never click Submit or POST `problemReport/submit`** in automation: that sends a report, with
  a screenshot and the book, to Bloom's servers.
- A problem that reappears after being closed is a real recurring error in the code under test;
  read the gathered detail and fix the cause, do not loop-dismiss. The log at
  `%TEMP%\SIL\Bloom\Log-*.txt` has the same detail but can lag; the dialog's own "Learn More" is
  the live source.
- **When the dialog's web view is missing from CDP's target list**, the script reports `present:
  false` although the developer sees the dialog (seen while the main page's target was briefly
  gone too). UI Automation still finds its window, `autoId='ReactDialog'`: read it from a capture
  of that window's screen area (`AutomationElement.BoundingRectangle` and
  `Graphics.CopyFromScreen`, no pointer), and close it with `winformsUia.ps1 close -Window
  ReactDialog`, which does not submit. Repeat while `windows` still lists one: several can queue.

## The exe-backed Playwright suite

From `src/BloomBrowserUI/react_components/component-tester`:
`BLOOM_HTTP_PORT=<httpPort> pnpm exec playwright test --config playwright.bloom-exe.config.ts`
(append a file path for one file). These attach to the real Bloom.exe over CDP and verify tab
switching plus console and network observation. The `playwright` Node library over
`http://127.0.0.1:<cdpPort>` is the confirmed attach path; MCP browser wrappers that own their own
browser cannot attach to an existing CDP endpoint.

## Driving the editable page over CDP (DOM interaction)

Verified driving the real Bloom.exe WebView2 with Playwright's `chromium.connectOverCDP`.

- **The page frame reloads.** After a tab switch or page change, re-find the `page` frame and poll
  until your target selector exists (e.g. `.bloom-page`) before acting. Never reload the
  workspace page itself (see "Never reload the workspace page" under "Launcher control").
- **Click editables with `{force:true}`.** Bloom overlays a format gear (`#formatButton`,
  `.bloom-ui`) on a focused editable, and it intercepts normal clicks ("subtree intercepts pointer
  events"). Re-query the editables between cells; the DOM can re-render.
- **Saving a page.** There is no save button; navigating away persists the page. Switching
  workspace tabs (Collections → Edit) forces a save+reload, which suits a round-trip test. The
  saved book HTML is the book folder's main `<BookName>.htm`; ignore the `*-memsim-*` and
  `*Pagelist*` temp files. Find the book folder from a page-frame iframe `src` (e.g.
  `…/Bloom/<collection>/Book-xxxx/`).
- **Undo is a C# accelerator; synthetic Ctrl+Z over CDP does NOT reach it.** Call the entry points
  C# uses, from the *top* frame: `window.workspaceBundle.handleUndo()` and
  `window.workspaceBundle.canUndo()` (returns `"yes"`/`"fail"`). Page-frame functions are likewise
  on `window.editablePageBundle.*` inside the page frame, handy for asserting state without
  scraping the DOM.
- **Toolbox tools.** Optional/experimental tools must first be enabled via the "More…" settings
  checkbox (e.g. `#<toolname>Check`, which calls `toolboxBundle.showOrHideTool_click(this)`) before
  their accordion section appears. Tool buttons expose `title`/`aria-label` (e.g.
  `button[title="Insert Row Below"]`), not `alt`.
- **Capture console errors** while exercising React UI:
  `page.on('console', m => { if (m.type()==='error') errors.push(m.text()); })`, the cheapest
  check for "multiple React"/hook/MUI problems.
- **After changing a front-end dependency** (relinking it, or bumping a GitHub dependency's hash),
  restart the whole stack rather than relying on hot reload; otherwise the page runs the stale
  copy. `launcherControl.mjs --restart` is *not* enough: it restarts Bloom.exe, but the Vite dev
  server keeps serving the module it transformed at startup
  (`curl http://localhost:<vitePort>/@id/<dep>` and grep for your change to confirm). Do not kill
  the Vite process on its own either, because that takes the launcher down with it. Use `--shutdown` then
  `--ensure-running`; the new stack picks new Vite and control ports, so re-read the status.

## Change Layout (adding a section to a custom page)

The Change Layout toggle turns on origami layout mode, which is the only place the
section chooser ("Image, Video, Table, or Text") appears. So to give yourself a
table, an image or a video to work with: turn the toggle on, click the section you
want, then turn the toggle off.

The toggle is **inside the page iframe**, not the shell: `AbovePageControls.tsx`
renders a visually hidden checkbox `#changeLayoutToggle` with a visible
`<label class="onoffswitch-label" for="changeLayoutToggle">`. Click the label; the
checkbox itself is not clickable.

```js
const f = appPage.frames().find((fr) => fr.name() === "page");
const state = () =>
    f.evaluate(() => ({
        checked: document.getElementById("changeLayoutToggle")?.checked,
        marginBox: document.querySelector(".marginBox")?.className,
    }));
await f.locator('label.onoffswitch-label[for="changeLayoutToggle"]').click();
// Layout mode adds a class, so the marginBox reads
// "marginBox origami-layout-mode" while the toggle is on.
```

Two gotchas:

- Allow about two seconds after the click. The page rebuilds its controls, and
  `state()` right after the click still reports the old value.
- **The chooser links exist twice.** A hidden `.origami-template-container` holds a
  prototype copy of every link, and a plain locator matches that one first. Ask for
  the visible one:
  `f.locator('a[data-i18n="EditTab.CustomPage.Table"]:visible').first().click()`.

The link's `data-i18n` values are `EditTab.CustomPage.Image`, `.Video`, `.Table`
and `.Text`. A link only appears when its feature is on, so a missing Table link
usually means the feature is not visible (see its entry in FeatureRegistry.cs), not that the
click failed.

## Building an app (Publish > Apps)

The Apps screen drives Reading App Builder (RAB). Select a book first, because the Publish tab
only appears once one is selected; then click `Apps` in the Publish sidebar. The RAB project lives
in `<collection>/Bloom App Data`, so build test apps in a scratch collection, not one of the
developer's own.

1. **Prepare** installs RAB if needed, creates the signing key and the project, and turns the
   other buttons on.
2. **Build stays disabled while the screen shows "Required or invalid settings: …"** under
   Customize. A new project has no Copyright, so Build is off until you open **Customize...**,
   fill it in, and click OK. Also give a test app its own **Package Name** (e.g.
   `org.sil.en.bl17007test`): the default `org.sil.<lang>.stories` is shared by every test app
   in that language, so installing one replaces another on the phone. The dialog's fields are
   inputs inside the row whose label text is the setting name.
3. **Build** runs RAB. Watch progress with `GET /bloom/api/publish/rab/status` (`ProjectExists`,
   `ActiveAction`, `ApkExists`, `ApkPath`) instead of sleeping; the APK is done when `ApkExists`
   is true and `ActiveAction` is empty.
4. **Try on phone** installs the APK on the developer's connected phone; leave that step to them.

## Field-verified gotchas (all hit in real agent runs)

- **The "Test" branding hides page numbers.** Its `branding.less` sets `.bloom-page::after {
  content: "" }`, so a collection with the Test subscription (as English Books has) draws no page
  number in the Edit tab. Clear the subscription in a scratch collection before checking numbers.
- **Bloom's interface language reaches the web view only at startup**, as `--accept-lang`
  (WebView2Browser.cs). It sets `navigator.language`, not the default locale: `(1.5).toLocaleString()`
  stays `1.5` in a French Bloom, while `toLocaleString(navigator.language)` gives `1,5`. After
  switching the interface language, restart Bloom before judging anything locale-dependent.
- **Reading a file under `%LOCALAPPDATA%\SIL\Bloom` in Windows PowerShell 5.1**, use
  `[Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes(...))`, and write it back as UTF-8 with
  its BOM. `Get-Content -Raw` decodes it in the ANSI code page, and writing that back garbles every
  non-ASCII collection path in `user.config`'s recent list.

- **A background (`--dont-disturb`) Bloom leaves a closed MUI menu on screen.** Because its
  window stays in the background (see `--ensure-running` above), the web view's animations
  stall, and a menu that you chose from stays drawn mid fade-out. A screenshot taken after
  choosing a menu item therefore still shows the menu, although the choice took effect: check
  the choice in the DOM, not in the picture.
- **Port 8089 is first-come, not per-worktree.** Bloom starts at 8089 and falls forward when it
  is taken, so a second worktree's Bloom lands on 8092/8094 without complaint. Anything that
  hard-codes 8089 drives whichever Bloom got there first.
- **`data-toolid` means two things in the toolbox.** A section header's icon carries the tool's
  canonical id (`canvas`); the panel body carries the persisted "Tool"-suffixed name
  (`canvasTool`). A selector matching both finds the 16px icon first, which reads as "the panel
  renders empty"; scope panel queries to `div[data-toolid="...Tool"]`.
- **Reader/audio highlight state lives in `CSS.highlights`, not the DOM.** Since BL-16558 there
  are no marker spans to count; assert via `CSS.highlights.entries()`, counting ranges where
  `!range.collapsed` and `range.getClientRects().length` for "actually painted". No highlights
  is not proof the markup is broken: the Leveled Reader panel's switch gates painting; flip it on.
- **Coordinates differ between frames.** Each iframe has its own coordinate system and page
  scaling (`transform: scale(...)`) changes `getBoundingClientRect()`. Compare a drop point and
  a created element in one coordinate space, and test at more than one zoom level.
- **Ad-hoc driver scripts cannot `import "playwright"` from a scratch directory**: Node resolves
  from the script's own path. Do what the shipped drivers do:
  `createRequire("<repo>/src/BloomBrowserUI/react_components/component-tester/package.json")`
  then `require("playwright")`.
- **WMI can go blind mid-session.** `bloomProcessStatus.mjs` (plain mode) and
  `killBloomProcess.mjs` enumerate processes via `wmic`, which has stopped answering partway
  through a session (zero Bloom processes reported while one served HTTP; `Get-CimInstance`
  hung for minutes). Trust the HTTP-based `--running-bloom` and `instanceInfo` over process
  enumeration.
- **`killBloomProcess.mjs` can under-kill**: `killedProcessIds: []` for a valid target, or the
  `dotnet watch` parents dead and Bloom.exe alive. Verify the port went dark and the PID is gone;
  `Stop-Process -Id <pid> -Force` any survivor. The launcher's `--quit-bloom`/`--shutdown` avoid
  this class of problem.
- **Orphaned `dotnet watch` chains relaunch Bloom.** If Bloom.exe dies but its watcher survives
  (a Task Manager kill), the watcher sits at "Waiting for a file to change" and respawns Bloom on
  the next C# edit. `bloomProcessStatus.mjs --json` lists them under `watchProcesses`.
- **Never type `taskkill /PID ...` in Git Bash**: MSYS rewrites `/PID` to
  `C:/Program Files/Git/PID`. Use the helpers or PowerShell.
- **If you must read a launch log, grep `Bloom ready\. HTTP`, not `Bloom ready\.`**: early in
  the log the launcher prints an instruction that quotes the shorter phrase. Better, poll
  `launcherControl.mjs --status` and never read logs.
- **`dotnet watch` noise**: `⚠ msbuild: [Failure] Package 'X' was restored using .NETFramework...`
  lines are warnings; launch still succeeds. Do not grep the log for bare `Failure` or `error`;
  the launch signals are `Bloom ready. HTTP ...` and, for a failed launch, `Bloom PID ... exited
  shortly after reporting ready` (do not target that port), or better, `--status`.
- **`bloomProcessStatus.mjs` may print `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)`**
  (libuv, on exit, after the JSON). Ignore it; the JSON on stdout is valid.
- **Agent shells may auto-background long commands.** Read the task's output file; do not assume
  the inline result is the output.
