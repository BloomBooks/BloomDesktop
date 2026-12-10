# Automation debt

Bloom automation is a product. When something in Bloom (or in the automation layer
itself) is hard to drive, we spend developer time making it easy to automate — stable
test ids, `E2eTestingApi` hooks, web-UI surfaces instead of WinForms — rather than
piling up workarounds in tests. This file is the visible, schedulable backlog of that
work.

House rules:

- One `##` entry per gap. State the gap, the cost, and the known fix direction.
- When a test hits a listed gap, add a dated `seen again:` line rather than a duplicate.
- When the gap is fixed, delete the entry — this file lists only open debt.
- Ordinary dev/tooling friction goes to `PAPERCUTS.md` at the repo root instead; several
  entries below were promoted from there.

---

## WinForms surfaces are invisible to CDP

Some `WireUpForWinforms` modals open in their own WebView2 that is not exposed on the main CDP
endpoint, so tests can neither drive nor screenshot them. Not all: under `--e2e` the Choose
Collection dialog is among the CDP targets, and `findChooserPage` in `fixtures/bloomTest.ts`
finds it. Today's workarounds: edit the `.bloomCollection` file before launch, or OS-level
capture with a force-foreground trick. Fix direction: move these surfaces to the web UI (the team direction
anyway), or expose each dialog's WebView2 on a discoverable CDP port.
(Promoted from PAPERCUTS 2026-07-11.)

investigated 2026-09-16: the WinForms controls around these dialogs are drivable now. Windows UI Automation reaches every
WinForms control by its designer name with no pointer, keystroke or focus change:
`.claude/skills/run-bloom/winformsUia.ps1` (see "Driving WinForms and OS dialogs" in that skill's
reference.md). Verified on the old WinForms Settings dialog (since removed): `select` on its "Book
Making" tab item and `invoke` on `_cancelButton` both worked, headless. The `WireUpForWinforms`
dialogs' OK/Cancel buttons and WinForms tab strips are therefore no longer a reason a step stays
manual. Still out of reach: WinForms `LinkLabel`s (the case found was that dialog's "Change..."
language links), which expose no UIA pattern.

## An `--e2e` Bloom crashes when it opens a legacy-DPI dialog that hosts a browser

Twice on 2026-09-16 an `--e2e` Bloom died the moment the old Settings dialog opened, with the
"Bloom was unable to initialize the WebView2 browser" `MessageBox` from
`WebView2Browser.SetupEventHandling`, which then calls `Environment.Exit(1)`. Cause, measured
in a parallel session on the same day: `WorkspaceView.OpenLegacySettingsDialog` created the
dialog inside `LegacyDpiDialogLauncher.EnterLegacyDpiScope()` (thread set to
System-DPI-aware), and a WebView2 browser process takes the DPI awareness of its *host
window*, not of the process, so the dialog's WebView2 came up System-aware while the shell's
is PerMonitorV2. WebView2 refuses a
controller whose awareness differs from the browser process already using the same user data
folder (`ERROR_INVALID_STATE`, 0x8007139F, "mismatch in DPI awareness"). Outside `--e2e` each
ReactControl gets its own environment and process, so there is nothing to conflict with; under
`--e2e` the shared environment from 64e91dc8c6 (2026-09-03) *is* the conflict. Four call
sites enter that DPI scope now (the Settings dialog and `ScriptSettingsDialog` were two more,
until they were removed), and only the two whose dialog hosts a browser can hit this:
`ConfigurationDialog` (Configurator) and `LicenseDialog` (Program). The other two open a plain
WinForms dialog or a file picker (`JpegWarningDialog`, `BloomOpenFileDialog`). Fix direction:
give a WebView2 created under the legacy DPI scope its own environment even in `--e2e`, or stop
entering that scope for dialogs that host a ReactControl. **Do not** fix it by making dialogs
share the main window's environment outside `--e2e`: that reproduces the crash for every user.
Until it is fixed, an e2e test must not open those two dialogs. The exact exception text has not
been captured yet; the `winformsUia.ps1` `tree -Window Error` command is how to read it before
the box is dismissed.

## The New Collection wizard's language page is out of CDP's reach

The New Collection wizard is WinForms. Its buttons and its name page are driven over UI Automation
(`helpers/newCollectionWizard.ts`), but its language page is a language chooser in a WebView2 that
CDP does not reach, so the helper gives the language through `newCollection/selectLanguage`, the
call that chooser makes, and no test picks a language in the wizard. Fix direction: move the
wizard to the web UI.
(Found 2026-11-28 while automating Test Case ID 654, `collection-duplicate-name.spec.ts`.)

## UI Automation's tree leaves out windows and controls on a busy machine

Under CPU load, walking UI Automation's tree misses things that are showing: the root element's
children (`RootElement.FindAll(Children, $byPid)`) left out the open New Collection wizard, and a
`FindAll`/`FindFirst` over the wizard's descendants left out its name box and Next button, each for
a minute and more, while `AutomationElement.FromHandle` on the same windows found them at once.
`helpers/newCollectionWizard.ts` therefore finds the wizard and its controls by window handle
(`EnumWindows`, `EnumChildWindows`, then `FromHandle`). These helpers still find their windows by
walking the tree, so each can time out the same way on a busy runner: `messageBox.ts`,
`nativeDialogs.ts`, `pdfPrint.ts`, `winformsConfirmRecycle.ts`, `winformsJpegWarning.ts` and
`winformsProblemBox.ts`. Fix direction: one shared PowerShell snippet that lists a process's
visible top-level windows by handle, used by all of them; inside a pure WinForms dialog, its
controls by handle too. A common file dialog and a WebView2 have parts with no window of their own,
which only the tree reaches.
(Found 2026-12-09 while fixing BL-17421, `collection-duplicate-name.spec.ts`.)

## The New Collection wizard has no folder of its own under `--e2e`

The wizard makes and checks collections in the real Documents\Bloom, so a test of it puts a
collection there and deletes it. Fix direction: let `--e2e` give it a parent folder.
(Found 2026-11-28 while automating Test Case ID 654, `collection-duplicate-name.spec.ts`.)

## Native OS dialogs hang automation

File pickers and video capture open native windows that Playwright cannot see or dismiss; a
test that triggers one unprepared hangs the run. (The WinForms Image Toolbox this entry used
to name is gone: choosing an image is a web dialog now, and only its "Open File..." button
under "This Computer", and changing a GIF, reach a native file picker.) Since 2026-09-16 the
picker itself is no longer undrivable: `.claude/skills/run-bloom/winformsUia.ps1`
fills its "File name:" box and presses Open over UI Automation, proven against Bloom's own
image picker. A test should still prefer `e2e/nextFileToChoose` (below), which never shows
the dialog; UIA is the fallback for whatever that hook does not cover, and for reading a
message box a test did not expect. Tests must avoid them (the
`add-e2e-test` skill forbids it). Fix direction: `--e2e`-mode alternatives via
`E2eTestingApi` for the common cases (choose image file, choose video), so journeys
that need them become automatable.

The save dialog and recording from a microphone have entries of their own: "Save commands ask
for the file in a plain SaveFileDialog that `nextFileToChoose` does not answer" and "Recording
audio needs a real microphone".

seen again 2026-09-01 (Test Case ID 349, `duplicate-page.spec.ts`): the manual test puts a
picture, a recording, and a video on a page. The picture has a route: the image chooser is a
web dialog now, and once a file is chosen it posts `imageGallery/imageGalleryResult` and then
applies the answer with the page bundle's `changeImageByElement`, so `helpers/images.ts` does
those two steps for a file the test supplies and never opens the picker. The video has one too,
since 2026-09-04: `e2e/nextFileToChoose` arms the answer the Sign Language tool's file picker
would have given, and `helpers/videos.ts` drives the rest of the import through the real UI.

fixed for file and folder CHOOSERS 2026-09-04 (Test Case ID 170, `import-recording.spec.ts`,
and `helpers/videos.ts`): a test can now pre-answer the next native "choose a file" or "choose a
folder" dialog, so a UI path that opens one is drivable instead of hanging. POST
`e2e/nextFileToChoose` with the path as the body arms a single answer; `BloomOpenFileDialog` and
`BloomFolderChooser`, which every chooser in Bloom goes through, answer with it in place of
showing the dialog, and Bloom goes back to showing the real one afterwards.
`helpers/talkingBook.ts` (`armFileChooser`) is the wrapper. `FileIOApi.SelectFileUsingDialog`
deliberately does NOT remember the chosen folder in `FilePathMemory` under `--e2e`, which is
machine-wide settings shared with the developer's own Bloom. (See "The file chooser does not
remember its folder under `--e2e`" for whether that reason holds.)

## Recording audio needs a real microphone

The Talking Book tool records through `AudioRecording` in C#, from a real microphone, so a test
cannot record audio at all. That is why `helpers/talkingBook.ts` has `addNarration` (put the mp3
where a recording would have gone) alongside the Import Recording path. Video capture is not part
of this gap: the Sign Language tool records in the browser, and a Bloom launched with
`test.use({ fakeCamera: true })` gets a camera that Chromium makes up, which
`helpers/videos.ts` (`recordVideo`) records from. Fix direction: none known for the recording
itself; a test puts a prepared mp3 where the recording would have gone, as `addNarration` does.

seen again 2026-09-01 (Test Case ID 349, `duplicate-page.spec.ts`): the manual test puts a
recording on a page, and the recording has no route: the Talking Book tool records from a real
microphone, so that section of the manual test stays manual.

## Save commands ask for the file in a plain SaveFileDialog that `nextFileToChoose` does not answer

Publish > ePUB's Save... asks for the file in a plain `SaveFileDialog`
(`MiscUtils.GetOutputFilePathOutsideCollectionFolder`, which the PDF, BloomPUB and other save
commands use too), and `e2e/nextFileToChoose` does not answer it. `helpers/epub.ts` (`saveEpub`)
answers it over UI Automation instead, by the common dialog's control ids (1001 for the file
name, 1 for Save), which needs the Win32 client-side proxies registered first. Windows activates
the dialog whatever `--dont-disturb` says, so `publish-sign-language-epub.spec.ts` skips on a
developer's machine and runs on CI or with `BLOOM_E2E_DONT_DISTURB=0`. Fix direction: let `nextFileToChoose` (or a twin) answer
`GetOutputFilePathOutsideCollectionFolder`, so every save command is drivable with no native
window.
(Found 2026-11-25 while automating Test Case ID 595, `publish-sign-language-epub.spec.ts`.)

## A Playwright worker occasionally dies at startup, before any test runs

Seen three times on 2026-09-04, while building `publish-talking-book-languages.spec.ts`: a run
ends with `Error: worker process exited unexpectedly (code=3221226505, signal=null)` and one
test is reported as failing after 0ms, with the rest of its file's tests "did not run".
3221226505 is Windows' STATUS_STACK_BUFFER_OVERRUN, and it arrives before any test code
executes, so nothing is scraped and no screenshot is written.

**In these three cases it was not specific to a test, nor to whoever was writing one.** The three
occurrences were on three different files: a throwaway probe, `import-recording.spec.ts`, and
`xmatter-packs.spec.ts` -- the last of which was written weeks earlier and shares no helper with
the branch that was in flight. Each file then passed repeatedly on its own (`import-recording`
six runs in a row). Roughly one run in fifteen, and a whole-suite run is more likely to hit it
simply because it starts more workers.

Fix direction: unknown -- it is in the Playwright worker process, not in Bloom, so start by
capturing the worker's own crash (`DEBUG=pw:*`, or a Windows dump) the next time it appears.

Until then, how to react: **re-run before investigating**, because in every case so far a re-run
was green and the crash moved elsewhere. But do not read that as "this exit code is never the
branch's fault" -- a worker dies at startup while it is LOADING the test module, so a new or
changed top-level import genuinely can kill it, and that would look identical. So the question to
ask is whether it reproduces: a crash that follows a particular file across runs, or that appears
right after that file gained an import, is a real problem in that file. One that lands on a
different file each time, on files the branch never touched, is this entry.

One cause that gives this same exit code is known, and it is not intermittent: under Node 24 on
Windows, `fs.cpSync` of a folder whose path has any character outside ASCII kills the worker every
time, with no message (BL-17401). The suite copies with `copyFolder` (`helpers/folders.ts`)
instead, and `pnpm typecheck` refuses a new `fs.cpSync`. To find where a worker dies, set `PW_RUNNER_DEBUG=1`, which sends the worker's stderr
straight to the console, and trace each step with `fs.appendFileSync` to a file, which keeps what
was written before the crash.

seen again 2026-10-06 (`collection-settings-advanced.spec.ts`, BL-16737): once in about twenty runs
of that file, and this time *after* its first test had passed, so a worker can also die between
tests, not only at startup. The next five runs of the same file were green.

seen again 2026-10-20 (`collection-settings-subscription.spec.ts`, BL-16734), and this time it
followed one test: its first test, which makes a book from Basic Book and right-clicks it on the
Collections tab, crashed its worker in about one run in ten (four times in some thirty runs, alone
or with the rest of the file), always reported at 0ms. Run on its own eight times each, the same
file's cancel test (no book, never leaves the Collections tab) and
`collection-settings-bloom-library.spec.ts` never crashed. With `DEBUG=pw:*` the book test passed
eight runs in a row, so the extra logging hides it, and `NODE_OPTIONS=--report-on-fatalerror`
wrote no report: the worker dies by a fail-fast that skips Node's own reporting. Later the same
day it struck `collection-settings-bloom-library.spec.ts`'s first test, which makes no book and
had passed eight times alone, so making a book is not the trigger. The next thing to try is a
Windows crash dump of the worker (WER LocalDumps for node.exe needs an administrator).

seen again 2026-10-30 (`xmatter-packs.spec.ts`, BL-17042): at 0ms on its fourth pack, partway
through a 33-test run of the collection-settings, font-chooser and xmatter-packs files, while a
full BloomTests run was going on the same machine; the remaining three tests did not run. The file
then passed 7 of 7 on its own.

seen again 2026-11-16 (BL-17042), in three of six runs of `font-chooser.spec.ts` and
`xmatter-packs.spec.ts` on one developer machine, each time just after the fixture launched Bloom:
twice at the start of xmatter-packs' "Story Producer" test, once at another of its packs, and once
at font-chooser's first test. The last three runs that day were clean, and two runs of master's
code in between were too, so it follows neither one test nor that branch. Windows logged no crash
event for it. The next step is still a crash dump of the worker.

seen again 2026-12-07 (`reupload-sign-language-collision.spec.ts`, BL-17309): the file's first
two runs both crashed, about two minutes in, near where a passing run ends, though still reported
at 0ms. A run with `DEBUG=pw:api` and two plain runs after it passed, and so did a run of
`upload-sign-language-feature.spec.ts` in between. Later the same day it struck
`reupload-permission-levels.spec.ts` once in three runs, about two and a half minutes in, around
its first "same book?" dialog. So across the two new files it was three crashes in about ten runs,
each two to three minutes in, while the older upload tests run alongside never crashed. Both new
files open that dialog and read it, which no older test does as much; that is the first thing to
suspect. No dump was taken: procdump is not installed and WER LocalDumps needs an administrator.

## The Sign in button's trip through the system browser cannot be driven

A test can now sign a Bloom in to dev.bloomlibrary.org for real (`signBloomIntoLibraryForReal`,
`helpers/bloomLibraryAccount.ts`): it signs the test account in the way the website does and posts
the result to `external/login`, the endpoint the website posts a browser login back to, and Bloom
keeps it in the run's own settings folder. What stays out of reach is the button itself: Sign in
opens the system browser on bloomlibrary.org's login page, and Playwright drives only Bloom's
WebView2, so the click, the browser round trip, and the hand-back to Bloom are never exercised.
Sign out is a plain button and could be, but no test does yet. Cost: the manual cases about the
sign-in and sign-out buttons stay manual; every case that merely needs to be signed in (the upload
cases) can run. Fix direction: none cheap. A Bloom-hosted login page under `--e2e` would test a
different flow from the one users have.
(Found 2026-09-04 automating Test Case ID 211, `bulk-upload-quick-test.spec.ts`.)

## Download for Editing cannot be driven

Bloom Library's "Download for Editing" button hands the book to Bloom through a `bloom://` link
that the system browser passes to a newly started Bloom, which makes a collection from the book's
uploaded settings and opens it. No test drives the website or that hand-off. A test that needs a
book as Bloom Library has it copies the book's files from the sandbox into its own collection
instead (`downloadBookFromBloomLibrary`, `helpers/bloomLibraryDownload.ts`), which gives Bloom the
same book with the same id, but not the collection Bloom would make for it, nor the note Bloom
writes that the book was downloaded for editing. Cost: whatever Bloom does differently with such a
collection or book goes untested. Fix direction: an `E2eTestingApi` hook that runs the same
download-and-open code on a book id, without the browser.
(Found 2026-12-07 automating Test Case ID 204, `reupload-permission-levels.spec.ts`.)

## Which front end the e2e suite tests depends on what else is running

A launched Bloom serves its React front end either from the built `output/browser` or from a Vite
dev server, and until the fixture is told which, the answer depends on the machine. Three facts,
established 2026-09-01:

- **There is no way to point Bloom at another folder.** `BloomFileLocator.BrowserRoot` computes
  `output/browser` (or `browser`) from where the app sits, with no environment variable and no
  command-line option, so the isolated bundle that `build/agent-vite.ps1` writes under
  `output/agent/<key>/browser` cannot be used by a launched Bloom.
- **A dev server is the supported route, and the fixture now takes it.** Set
  `BLOOM_E2E_VITE_PORT=<n>` and `fixtures/launchBloom.ts` passes `--vite-port <n>`, so the suite
  tests the working tree with no build at all. Start the server with `PORT` set as well as
  `--port`: the port in `vite.config.mts` comes from `process.env.PORT`, so `--port` alone moves
  the server but leaves its HMR and React-Refresh URLs pointing at 5173, and the page then fails
  to load its entry module.
- **Leaving the variable unset means "no dev server", under `--e2e`.** A dev build normally
  probes port 5173 by itself (`ReactControl.TryGetActiveViteDevPort`), so whatever held that port
  decided what the suite tested; on 2026-09-04 it was another repository's Vite server, and every
  launched Bloom sat on its loading spinner because the front end it asked for did not exist
  there. Since then `ReactControl.ShouldUseViteDev` and `TryGetActiveViteDevPort` skip the probe
  when `Program.RunningE2eTests` is set, so an e2e run uses a dev server only when it named one
  with `--vite-port`. A Bloom started without `--e2e` still probes, as before.

Since 2026-09-05 the fixture refuses to run against an `output/browser` older than any file under
`src/BloomBrowserUI`, or a `Bloom.dll` older than any file under `src/BloomExe`, naming the newer
file (`assertBuildIsNotStale` in `fixtures/launchBloom.ts`); a whole-suite run had just failed one
of master's own tests against a day-old bundle, looking exactly like a regression. What remains:
the fixture does not start a dev server of its own, so a developer still chooses between a rebuild
and `BLOOM_E2E_VITE_PORT`.
(Found 2026-09-01 while fixing the top-bar test ids.)

## AI-image-editor selectors are an untested cross-repo contract

`driveAiImageEditor.mjs` drives the `bloom-ai-image-tools` overlay by role/text
selectors copied from that repo's e2e spec; two drifted silently (tool-button text now
includes the description; an Enhance button became ambiguous), each costing a
30-second timeout with no hint the UI changed. The elements that had `data-testid`s
did NOT drift. Fix direction: stable `data-testid`s on tool tiles and category headers
in the editor repo, or have it publish its host-harness selectors for import.
(Promoted from PAPERCUTS 2026-07-30, BL-16603.)

## The Edit tab silently drops a jump to a page while it is loading

`editView/jumpToPage` is the only way to move a test to a particular page, and it is
also how a test saves what it typed, because Bloom writes a page only when the book
leaves it. Coming back from the Publish tab, the Edit tab accepts the POST, replies
success, and shows nothing: the page iframe stays empty until the test asks again. So
`helpers/bookMaking.ts` asks up to three times. Two costs: a test that jumps at the
wrong moment waits 20 seconds per attempt, and a real "this page will not load" bug
would look like the same flake. Fix direction: have `jumpToPage` queue the request
until the Edit tab is ready, or report that it refused it.
(Found 2026-09-01 automating Test Case ID 169.)

Answered for tests, 2026-09-02: `editView/jumpToPage` no longer replies success to a jump
it drops. It refuses the jump and says why, and every helper that changes the page waits for
`waitForEditTabSettled` first. The Bloom defect behind it, a page change arriving between two
announcements of one page load and leaving the tab stuck waiting for a save the browser never
answered, went with that waiting state (BL-13502): a save now uses the page the browser has
already sent, so nothing is left in flight for a late announcement to strand.

seen again 2026-09-02 (Test Case ID 72, `derivative-keeps-template-pages.spec.ts`): the
same drop hits `addPage`. Every action that saves the page first goes through
`EditingModel.SaveThen`, whose "not in the right state" branch does nothing and still
replies success, and the state machine is not yet in `Editing` when the page iframe already
shows a `.bloom-page`. Two page adds in a row therefore lost the second one.
`waitForEditablePage` now polls the `e2e/isEditingPage` hook as well as the DOM, so the
helpers no longer act early; the production endpoints still reply success to a request they
dropped.

seen again 2026-09-11 (Test Case ID 348, `copy-page.spec.ts`): the same drop hits
`selectPage`, which the 2026-09-02 mitigation does not cover. `helpers/pageThumbnails.ts`
waits only for the thumbnail to *exist* and then clicks it; its `waitForEditablePage` comes
after the click, not before, so the click can land while the Edit tab is still settling. The
kept Bloom log says the click went nowhere at all: the last line is `Entered Edit Tab` for
the destination book, and for the next 60 seconds there is no `Select Page` and no `changing
page via workspaceBundle.switchContentPage` — every selection that works logs both. The
thumbnail therefore never gets `gridSelected` and the test fails on that assertion.

What makes this one worth chasing rather than filing as flake: it fails **every** time on one
developer machine (twice in full-suite runs and again running the spec alone) and **passed**
on the 2026-09-11 nightly, so the runner and that machine differ in something that decides
it. Nobody has found what. Until they do, the cheap fix is the same as the entry's: have
`selectPage` wait for the Edit tab to be ready *before* it clicks, the way the other
page-changing helpers now do.
(Seen while preflighting #8351, which cannot reach any of this — its whole diff is one
font-chooser helper.)
seen again 2026-09-23 on the same developer machine, in a full-suite run and again alone, failing
at two different `selectPage` calls (spec lines 118 and 185), while the same morning's nightly
passed it. (Preflight of #8275, which does not touch page selection.)

## Filling a text box directly leaves part of the old text behind

A `.bloom-editable` is a CKEditor surface, and Playwright's `fill()` on one leaves a
tail of what was there ("Deux" became "eux"), so `typeInGroup` clicks in, selects all,
deletes, and then puts the new text in.

Partly fixed 2026-09-01: the typing half is no longer a key press per character.
`typeInGroup` now inserts the whole string in one call (`keyboard.insertText`), which
CKEditor and Bloom's markup code both handle through the input event it raises, so the
cost of typing no longer grows with the length of the text. What remains is clearing a
box: that still needs a click, Control+A and Delete, because neither `fill()` nor
setting the value leaves CKEditor in a state Bloom then saves correctly. Fix direction:
an `e2e/` hook, or a supported CKEditor path, that sets the text of one box outright.
(Found 2026-09-01 automating Test Case ID 169.)

## Undo and overflow checks in a table cell need real key presses

Undoing typing in a cell needs real key presses, because CKEditor builds its undo stack from
them, so `keyboard.insertText` leaves nothing to undo and the undo test passed vacuously until
the typing was done key by key. `typeInCellKeyByKey` in `helpers/tables.ts` does that, for cells
only. Bloom also marks a box as overflowing from a `keyup` or a `paste`
(`OverflowChecker.AddOverflowHandlers`), so no test that fills a box the quick way can see an
overflow mark at all, and one that appears to is riding on the keyup from the select-all and
Delete that cleared the box first.
(Found 2026-09-04, writing the table suites.)

## Copying a page between two Bloom instances cannot be tested at all

The manual case "Copy Page Preserves Everything" (Test Case ID 348) ends by copying a page from
one running Bloom into a second one. Bloom's page clipboard is a pair of fields on the one
`EditingModel` instance (`_pageDivFromCopyPage`, `_bookPathFromCopyPage`), not the Windows
clipboard, so nothing crosses a process boundary; the feature is known not to work in 6.5. The
e2e fixture is also built around one Bloom per worker, so a test could not stage it today even
if the feature worked. The automated test therefore covers the within-book and between-books
cases only, so the Notion card splits: the cross-instance step belongs on a manual portion
row, per the card-splitting rule in `add-e2e-test`. Fix direction: decide whether cross-instance
copy is a feature we want; if it is, put the page on the real clipboard, and give the launch
fixture a way to run a second instance.
(Found 2026-09-01 while automating Test Case ID 348.)

## No way to run the suite at a chosen monitor resolution and scale factor

Every run takes the resolution and the scale factor of whatever monitor it lands on, so a
suite proves the layout only at the DPI of the machine that ran it. That is exactly where a
class of Bloom bugs lives: a control that fits at 100% and overlaps at 150%, a dialog that
opens off the edge on a short screen, a size computed in one coordinate space and used in
another. A developer at 150% and a CI runner at 100% each pass while the other's bug goes
unseen, and neither can reproduce what a user reports.

Found 2026-09-03, twice in one change (BL-16804), which is what makes this worth scheduling:

- The off-screen window asked for the primary monitor's working-area size, and Windows
  interpreted that size at the scale factor of the nearest monitor. On a machine with a 150%
  primary and a 100% monitor beside it, a window meant to be 3840x2100 came out 3840x2100 real
  pixels, taller than any monitor on the machine. `format-gear-positioning.spec.ts` failed
  because the page viewport was 1990 CSS pixels high, a size no user has. The same mismatch,
  in its first guise, had eaten all but 27 pixels of a 1000-pixel off-screen cushion.
- Both bugs passed every unit test, because a unit test compares numbers inside one process's
  own coordinate space. Only a real window at a real scale factor shows them.

Fix direction, cheapest first, none of it tried yet:

- **An RDP session to the machine.** An `.rdp` file takes `desktopwidth`, `desktopheight` and
  `desktopscalefactor` (100, 125, 150, 175, 200), so one connection per combination gives a
  real desktop at a chosen scale with no driver to install. This looks like the least work and
  the most likely to run in CI, but nobody has tried driving the suite inside one.
- **A virtual display driver.** Windows has an indirect-display driver model (IddCx), and
  several drivers built on it create a monitor with no hardware behind it, at a resolution the
  driver is told to offer. Setting that monitor's *scale factor* is the harder half: Windows
  exposes per-monitor scale only through display-config calls Microsoft does not document.
  Worth an afternoon of investigation before committing to it.
- **A virtual machine or Windows Sandbox** at a chosen resolution and scale. Heaviest, and the
  only one that would also isolate everything else on the machine a run could inherit.

Whatever the mechanism, the suite needs the same thing from it: a way to say "run these tests
at 1920x1080 at 150%" and have the run either honour it or refuse, rather than silently using
the desktop it found.

One piece of this is a known limit in the code already, and it is what the fix direction above
would settle. `AutomationWindowPlacement.GetBoundsOffEveryMonitor` puts an off-screen window
directly below the primary monitor, because the nearest monitor is the one whose scale factor
Windows applies, and on the layouts we have that keeps the primary nearest. It stops being true
when a monitor sits *below* the primary in the same band of x: that lower monitor is then nearest,
and if its scale factor differs the window comes out the wrong size, which is the same bug in a
new layout. Fixing it properly means asking Windows for the nearest monitor's scale factor and
scaling the requested size by the ratio, which needs the per-monitor DPI calls this entry is
about. Nobody on the team has such a layout today, which is why it is written down rather than
fixed. (Devin raised it on PR 8285, 2026-09-03.)

## Every run takes the developer's window size, so small-screen bugs go unseen

A run makes its window as big as the monitor it lands on, so the suite proves the layout only at
the size of a developer's screen. Many Bloom users are on inexpensive machines with small screens,
and that is where a class of bugs lives that nobody on the team meets: a control that overlaps
another, a dialog that opens past an edge, a toolbar that quietly drops an item. This is the
window-size half of the DPI entry above, and it is much cheaper to fix, because it needs no
virtual monitor.

The plan: give every automation run a window of **1024x586**, the working area of a 1024x768
screen once a task bar of the usual height is taken off, wherever the window goes.
`BLOOM_AUTOMATION_WINDOW_SIZE=1600x900` asks for a different size, for chasing a bug that only
shows on a big screen. The floor is 400x300, which is `Shell.MinimumSize`; anything Bloom cannot
use, a typo included, gives the default rather than a broken run. The size must be the same for
all three values of `BLOOM_AUTOMATION_MONITOR`, so that variable decides only *where* a window
goes: a suite whose size changed with its placement would let one test pass in one mode and fail
in another, a trap that caught this code twice on BL-16804.

The work is not the window size, which is about thirty lines in `AutomationWindowPlacement.cs` and
`Shell.cs`. The work is the suite going red, which is the point of the change. One full run of the
35 tests at 1024x586 on 2026-09-03 gave **16 passed, 6 failed, 13 did not run**, against 23
passed and 2 failed at the size of a developer's monitor. Two of the six fail at either size, so
they are not the window's doing: Test Case ID 349 (BL-16807) and Test Case ID 606, which times out
after 60 seconds waiting for the publish-to-web steps. The small window is what added these four:

- `copy-page.spec.ts:85` (Test Case ID 348), failed in 8 seconds.
- `derivative-keeps-template-pages.spec.ts:106` (Test Case ID 72), failed after 48 seconds.
- `format-gear-positioning.spec.ts:130` (Test Case ID 356), failed in 335 ms: the Format dialog no
  longer opened close to its gear, while the test above it in the same file passed. So the small
  window moved the dialog.
- `publish-text-languages.spec.ts:416` (Test Case ID 169), failed after 37 seconds. Read this one
  with care: it is BL-16806, which is machine-dependent, and it passed in the full-size run of the
  same build. So the window may have caused it or may not.

Because the suite is serial per file, those 6 failures also stop 13 more tests from running, so
the small window costs 7 passes and hides 13 results until the fixes land.

Each failure then needs triage into one of two piles, and the second pile is the reason to do any
of this: either the test assumed a large window and has to be rewritten, or **Bloom itself
misbehaves at 1024x586**, which is a real user-facing bug and wants its own card. Timeouts rather
than quick failures are the common failure mode, so the suite is also much slower while the fixes
are outstanding. Whoever picks this up has to decide what the nightly workflow does in the
meantime: run small and stay red, or stay large until the tests are fixed.

(Written and measured on 2026-09-03 during BL-16804, then deliberately taken back out: the
developer chose to record the plan here rather than carry a red suite. The code is not in the
history, so rebuilding it from this entry is part of the job.)

## A Vite dev server only reaches the whole UI on port 5173

`--vite-port` tells Bloom's shell which dev server to load the front end from, but two of the
Edit tab's frames ignore it. `bookEdit/pageThumbnailList/pageThumbnailList.vite-dev.pug` and
`bookEdit/toolbox/toolbox.vite-dev.pug` write `http://localhost:5173/...` into every import
they emit, so on any other port the page list and the toolbox load nothing and come up empty.

That failure looks like the feature being missing, not like a port problem. A run on port 5199
failed `duplicate-page.spec.ts` on 2026-09-02 with "waiting for
getByTestId('duplicate-page-button') to be visible", 30 seconds, because `#PageControls` had
never been filled. Nothing in the message points at the dev server.

The same run showed a second half, since fixed: `BLOOM_E2E_VITE_PORT` was unset, so Bloom fell
back to probing 5173 by itself, found nothing there, and served the built `output/browser`
instead. That bundle was a day old, so the suite silently tested yesterday's front end and
reported the new test id as absent. Under `--e2e` Bloom no longer probes (see "Which front end
the e2e suite tests depends on what else is running"), so an unset variable now means the built
bundle, every time.

So: **to test the working tree, serve the dev server on 5173 and set
`BLOOM_E2E_VITE_PORT=5173`.** Fix direction: emit the port into those two pug files the way the
shell gets it, so `--vite-port` means what it says. (Found 2026-09-02.)

## Dragging a palette item with the real mouse hangs the run

A Canvas tool palette item is an HTML5 draggable. Pressing the real mouse on one hands the
drag to Windows, which runs it in a modal loop of its own: the renderer stops answering, and
the automation's next call never returns. It cost five minutes of a run when it happened, about
one run in ten, and Playwright's own `dragTo` wedges the same way because it too begins with a
real press. So `helpers/canvasElements.ts dispatchPaletteDrag` dispatches the drag events
itself (dragstart, dragover, drop, dragend, one shared `DataTransfer`) from Bloom's shell
document, which runs every line of Bloom's drag handling and skips only the operating system's
part. That is the one place in this suite where a gesture is synthesized rather than performed.
Fix direction: a click-to-add route on the palette (click the item, then click the canvas) that
a test can drive with real presses, which would also help anyone who cannot drag. (Found
2026-09-04.)

## A test can attach to a shell document Bloom does not drive

More than one document in a run carries the workspace root's markup, and therefore the
top bar's `data-testid`, so `fixtures/bloomTest.ts findShellPage` returns whichever the
debugging protocol lists first. When that is not the document Bloom drives, the test is
silently broken rather than failing: its own clicking and typing work, `expect` on what
it typed passes, and every page Bloom loads goes into the document it cannot see. The
symptom is a 60-second wait in `goToPage` for a page Bloom's own log says it showed.
This is why `publish-text-languages.spec.ts` fails perhaps one run in three.

Fixed for tests, 2026-09-01. `e2e/shellUrl` reports the URL of the document Bloom drives,
and `findShellPage` now takes the page whose URL has the same file name (Bloom and the
debugging protocol escape the rest of the URL differently), re-resolving after
`bloomApp.restart`. It falls back to the first page carrying the marker only when the
endpoint never answers, which is what an old `Bloom.exe` in `output/Debug` does, and says
so. `goToPage`'s failure message names both URLs. Also, under `--e2e` every browser built
on the UI thread shares one CoreWebView2Environment, so those documents live in one
browser process with one debugging listener; before that, each environment was given the
same port number and only the first process to start could listen on it. That sharing is
deliberately limited to the UI thread: an environment belongs to the thread that created
it, and handing it to a browser built on the thread serving an API call hangs that thread.
Publishing a BloomPUB does exactly that, and its preview never appeared.

What remains: nobody knows why a run has a second workspace root document at all. Bloom
creates one `_workspaceReactControl`. Worth finding, because the duplicate is what makes
the test-side check necessary.
(Found 2026-09-01 while making `jumpToPage` queue a jump.)

## A table's own menus can only be found by their English words

The bloom-table library labels its pills and its commands in English and does not localize
them, so `helpers/tables.ts` opens a menu by `button[data-btable-menu-pill="row|column|table"]`
(stable, because the library sets it) but picks a command out of that menu by matching the
English `aria-label`: "Add Row Below", "Delete Column", and so on. Every table test therefore
depends on wording the library owns, in a repository of its own, and a reworded command breaks
the tests rather than the product.

Fix direction: have the library put a command id on each item, the way Bloom's own menus are
being given `data-testid`s, and match on that. Until then a table test cannot check what a
person actually reads, because the words are not Bloom's to translate.
(Found 2026-09-04, writing the table suites.)

## Nothing in the markup marks the boundary between two rows or columns

A person resizes a row or a column by dragging the line between them, and that line is not an
element: the library listens for a pointer down near a cell's edge. So `dragBoundary` in
`helpers/tables.ts` aims two pixels inside the cell's own edge and hopes that is within the grab
area, which is a guess at a number the library owns and does not publish. A change to that
distance breaks the tests silently, by making the drag do nothing.

Fix direction: give each boundary a small element of its own carrying a `data-btable-resize`
attribute that names what it resizes. A test can then aim at the middle of the thing it means to
drag, and a person gets a target that can be seen.
(Found 2026-09-04, writing the table suites.)

## Leaving Change Layout mode is finished later than the mode says

Turning origami's Change Layout switch off takes the mode off straight away, then saves the
page and asks Bloom to rebuild it 450 ms later (`saveChangesAndRethinkPageEvent`). Until that
rebuild lands, the page on screen is the one layout mode left behind: its text boxes have had
`contentEditable` taken off them, so anything typed goes nowhere and anything measured is about
to be replaced. `helpers/origami.ts` waits for an editable text box to come back, which is a
guess at the product's own signal.

Fix direction: have the rebuild announce itself, so a test can wait for the event rather than
for a symptom of it.
(Found 2026-09-04, writing the table suites.)

## What Copy Page put on the clipboard does not survive making a book

Copy Page and Paste Page are the only route to the page clipboard, and a test that copies a
page, makes a second book, adds a page to it, and then goes there to paste finds Paste Page
still greyed out. Nothing says the clipboard was emptied: the command is simply never enabled,
which reads as a Copy Page that did nothing, and the test fails 30 seconds later in the paste
rather than at the copy. It is intermittent, which makes it worse -- the same order of steps
passed twice and failed on the third run, so it looks like a race in the copy.

Working around it is easy once known: build the destination book and its page first, then copy,
then switch and paste, so nothing happens between the two halves. `tables-extended.spec.ts`
does that, with a comment saying why the order matters.

Worth finding out whether the page clipboard is meant to survive this, since a person doing the
same thing by hand would lose their copy the same way. If it is meant to, this is a product bug
rather than automation debt.
(Found 2026-09-04 automating the table specs.)

## A second e2e Bloom on the machine pushes a cold start past two minutes

Two suites running at once, in two worktrees, make each other slow to start: a Bloom that
normally serves its collection in twenty seconds took a little over two minutes twice in five
runs of `tables-gating.spec.ts` while another worktree's suite was launching its own. The
failure names nothing of the kind. It says `Bloom did not open the collection within 120s`,
lists the instances it can see, and the wanted collection is right there among them on port
8089, because the diagnostic look happens a second after the last poll gave up. So it reads as
a discovery bug in the fixture, and the fixture is fine.

`startBloomOn` now allows four minutes rather than two. Nothing waits that long in a healthy
run, since the poll stops the moment Bloom answers; the number only decides how patient a slow
start is allowed to make us.

Fix direction: the suite has no idea another one is running. A machine-wide lock, or a check
that refuses to start while a foreign e2e Bloom is up, would turn a slow flake into a clear
message. Worth doing if agents keep running two worktrees at once.
(Found 2026-09-05, gating the table specs.)

## A launched Bloom sometimes exposes no debugging target at all

Once in a nine-file run on 2026-09-07, `inline-images-zoom.spec.ts` failed before any test code
ran: `Bloom's WebView2 never exposed the shell document it is driving within 90s`, with
`Targets seen: none` -- so it is not the wrong-document case above (that one lists the documents
it found), and not the worker crash either (the worker was alive and reported the failure). The
spec passed on its own immediately afterwards, and the other eight files in the same run were
green.

`Targets seen: none` says that Playwright's connection had no page on it, which points at
Bloom still starting rather than at anything the test did. Whether the 90 seconds is simply too
short on a loaded machine is not known, because it has not happened again since.

When it does happen again, the error goes on to say what Bloom's process was doing when the wait
gave up (`describeBloomProcess` in `fixtures/launchBloom.ts`): whether it was alive, busy,
responding and showing a window, how many WebView2 processes it had, whether its HTTP server
answered, and every target that the CDP endpoint itself listed. A Bloom that is alive, busy and
has WebView2 targets that are not yet the shell was starting slowly; one that has exited, sits
idle, is not responding, shows a dialog or has no WebView2 never got there. A target that the
endpoint lists and that is missing from `Targets seen` is one that Playwright's connection never
learned about. Add what that says to this entry, and judge the fix from it.

How to react, until it is understood: **re-run the file**, and treat a failure that follows one
file across runs as a real problem in that file rather than this entry.

## A component test lost its connection to the dev server, and we cannot say why

On 2026-09-21 the nightly failed on one component test — `registration-validation.uitest.ts:279`
("Handles mixed tabs and spaces in multiline field") — with
`page.goto: net::ERR_CONNECTION_FAILED at http://127.0.0.1:5183/`, raised from
`setTestComponent.ts:56` on the very first navigation of the test.

**The dev server did not go down.** Five more tests navigated to the same URL in the twenty
seconds after the failure and all passed, and Vite logged no restart, reload or dependency
re-optimisation anywhere in the run. A single TCP connect to localhost failed and nothing else
did. 144 of 145 tests passed. It is the first occurrence in ten nightlies.

The cost is a whole red nightly for one test, and — until now — nothing to look at afterwards.
The config asked for `trace: "on-first-retry"` while setting no `retries`, so Playwright's
default of 0 applied and no trace was ever written; the nightly also uploaded only that suite's
JUnit XML. PR #8383 changed the trace to `retain-on-failure` and added an "Upload
component-tester traces" step, so the next occurrence leaves a trace to download.

Fix direction: unknown, and deliberately not "add a retry" — `playwright.config.ts` in
`src/BloomE2E` keeps `retries: 0` on purpose, because a retry hides exactly the flakiness worth
seeing. Start from the trace the next occurrence leaves. Worth checking there whether the
failure is a refused connect or a reset, and what else the runner was doing at that instant.

How to react meanwhile: **do not re-run and move on without first looking for the trace
artifact** (`component-tester-traces` on the nightly run). A second occurrence with no trace
collected is a wasted one.

The second occurrence (2026-10-27, `bookgridsetup-extended.uitest.ts:365`) left a trace. It
failed about 15 ms into the navigation, which is too fast to be a refused connect on Windows.
Chromium uses ERR_CONNECTION_FAILED for a socket error it has no specific name for, and the trace
doesn't record which. Ten local runs of the suite (1,460 tests) did not reproduce it. The
2026-11-28 nightly lost the connection on a module (`/component-harness.tsx`) after the page
itself had loaded, so nothing threw: the test only timed out ten seconds later.

What the next occurrence leaves:

- **In the nightly log, beside the test, and as `dev-server-request-failures.txt` in the test's
  folder of the `component-tester-traces` artifact:** every request to the dev server that failed
  with a `net::ERR_` other than `ERR_ABORTED` (URL, resource type, time, Chromium's timing), and
  what `describeConnectionFailure.ts` found at the first one: a raw TCP connect and an HTTP GET to
  the dev server from Node, and netstat's count of TCP connections by state. Every component test
  gets this from the `test` of `component-tester/playwrightTest.ts`
  (`watchDevServerRequestFailures.ts`).
- **In the `component-tester-net-logs` artifact:** each worker's Chromium net log, which the
  nightly turns on with `BLOOM_COMPONENT_TESTER_NET_LOG_DIR` (about 440 MB for a full suite, 23 MB
  compressed). Open the file that the report names (the net log of the worker that ran the
  test) in https://netlog-viewer.appspot.com and find the failed URL's socket events: they name the OS
  error that Chromium reports as ERR_CONNECTION_FAILED.

Both artifacts are uploaded when the suite fails and kept 14 days. If Node got through and the net
log names the error, that error is the place to start. If Node failed too, or TIME_WAIT is huge,
look at the runner: trace Windows' TCPIP provider into a ring buffer.
(Found 2026-09-21.)

## The suites test Bloom run from the source tree, not the app a user installs

BloomE2E and the visual-regression suite launch a Release build from the repo
(`output\Release\x64\Bloom.exe`, with the web UI in `output\browser`), never an installed Bloom.
Roughly 15 places in `BloomExe` behave differently depending on where Bloom is running from:
finding shipped files (`BloomFileLocator`), deciding which collections are Bloom's own
(`IsInstalledFileOrDirectory`), PDF making and Ghostscript, Reading App Builder, and a few
copyright and image checks. A mistake in any of those shows up only in the layout it affects.

The cost cuts both ways. A mistake that affects only the source-tree layout fails the suites
while no user ever sees it. A mistake that affects only the *installed* layout is the mirror
image: every nightly green, only users hit it. Nothing covers install-only behaviour at all: the
installed app's own layout and Velopack updates, what the installer actually ships, or
channel-dependent behaviour (for example the release channel's 25% threshold for listing a UI
language, which `ui-language.spec.ts` notes it cannot see).

So read a green nightly as "Bloom run from source works", not "the installed app works".

Idea: a periodic run of the suites against an installed Bloom.
(Found 2026-09-25.)

## The browser's own copy and paste use the Windows clipboard

Under `--e2e`, Bloom keeps an in-memory clipboard instead of the Windows one: its C# goes through
`BloomClipboard`, its pages through `utils/bloomClipboard.ts`, and a test fills and reads it with
`copyToClipboard`, `getClipboard`, `copyFromSelection` and `pasteFromClipboard`
(`helpers/clipboard.ts`, over the `e2e/clipboard` hook). `copyFromSelection` and
`pasteFromClipboard` send the page the copy or paste event that Ctrl+C or Ctrl+V would produce, and
`pressCopyKeys` and `pressPasteKeys` press the keys as well, with the browser's own copy or paste
cancelled. That keeps a test off the developer's clipboard and off any other e2e run's. Bloom's
in-memory clipboard holds only text, HTML, a picture and files, so `helpers/clipboard.ts` keeps
the custom types of a page's own copy (CKEditor's `cke/id`) beside it and adds them to the next
paste; a copy that Bloom's own code makes through `bloomClipboard.ts` carries none.

Some things still reach the Windows clipboard, because no Bloom code stands between them and it:

- **What the browser itself puts on the clipboard for a selection.** `copyFromSelection` builds
  the HTML of a copy from the selection's DOM when no handler of the page supplies it, which is not
  the markup Chromium writes (Chromium adds inline styles, for one). `copy-formatted-word.spec.ts`
  and the copy-and-paste step of `word-breaks-without-spaces.spec.ts` measure what of a copy's
  formatting survives Chromium's own copy, so they still press the real Ctrl+C and Ctrl+V.
- **A paste into a plain input box**, where nothing but the browser handles the paste event, so a
  sent event pastes nothing. `collection-rename-book-paste.spec.ts` puts text on the Windows
  clipboard with `copyTextInAnotherProgram` and presses the real Ctrl+V.
- **A real Ctrl+X.** Nothing stands in for a cut yet.
- **Copying or pasting in a WinForms text box**, such as the Settings dialog's.

Each such test replaces whatever the developer had copied, and a second e2e run that copies at the
same moment can paste the first one's text.
(Found 2026-11-02 while automating BL-17014.)

## The browser's print dialog is reachable only over UI Automation

The PDF & Print screen's Print button opens the browser's own print preview over the whole
WebView2. CDP does not see it: it is not a page target, a CDP screenshot shows the screen beneath
it, and keys sent over CDP do not reach it. While it is open, the shell document beneath it takes no
clicks either (a workspace tab click never lands). So `helpers/pdfPrint.ts` finds the dialog, and
presses its Cancel button, over Windows UI Automation, as the button with the class name `cancel`
inside Bloom's window.

Pressing that button over UI Automation lets Bloom take the foreground as the dialog closes, even
under `--dont-disturb`. Whatever the developer then types goes to Bloom's page, where focus is on
the Print button, so a space opens a second print dialog that swallows the next test's clicks. So
`cancelPrintDialog` hands the foreground back to whoever had it until the dialog is gone.

Two things a test cannot check at all:

- **When the print dialog closes.** In WebView2, `print()` on the PDF iframe returns at once, and
  neither `beforeprint` nor `afterprint` fires, on the iframe or on the page. Bloom cannot tell when
  the dialog closes, so neither can a test that asks Bloom.
- **What the dialog covers.** Whether the print instructions window sits clear of the dialog's
  settings and buttons is checked by eye, from an OS screen capture.

Fix direction: none from Bloom's side short of printing through `CoreWebView2.PrintAsync` with its
settings chosen in code, which would replace the dialog. (Found 2026-11-09 while automating
BL-16179.)


## Collection menu commands open Notepad and File Explorer

Three commands of the collection's own menu on the Collections tab end by opening a window of
another program, under `--e2e` and `--dont-disturb` too: Troubleshooting > Do Checks of All Books,
when it finds a problem, and Rescue Missing Images, always, open their log in the program the
machine opens `.txt` files with (`ProcessExtra.SafeStartInFront`, in `CollectionModel`), and Make
Bloom Pack of Shell Books and Make Reader Template Bloom Pack show the new Bloom Pack in File
Explorer (`ProcessExtra.ShowFileInExplorerInFront`, in `CollectionModel.MakeBloomPackWithUI`). The
Bloom Packs are also named in Windows' own Save As dialog, which `helpers/nativeDialogs.ts` answers
over UI Automation, and which Windows brings to the front whatever `--dont-disturb` says. So the
test of those commands in `collection-menu.spec.ts` (Test Case ID 660) skips itself under
`--dont-disturb` and runs only where Bloom may take the foreground: on CI, or with
`BLOOM_E2E_DONT_DISTURB=0`. It reads the Bloom Packs and the book folder from disk, so nothing it
checks depends on those windows. Cost: no unattended local run, and windows left open on the
machine it ran on. Fix direction: for the logs and the folder, the `--e2e` recorder in
`ProcessExtra` that "Help menu commands and links open the system browser, and nothing records it"
proposes; and let `e2e/nextFileToChoose` (or a twin) answer
`MiscUtils.GetOutputFilePathOutsideCollectionFolder`, so every save command is drivable with no
native window. (Found 2026-11-26 while automating Test Case ID 660.)

## The fake notices' Report and extra buttons are not pressed

`fake-error-reports.spec.ts` (Test Case ID 52) checks every fake problem's dialog and closes each
the way its Close button does. It does not press a notice's Report button or its extra buttons
(Retry, the legacy interface's own Report label), so nothing checks that Report brings up the
problem report dialog, that Retry runs its action, or that the legacy interface learns its button
was pressed. Early attempts hung: a click on a notice's button, or a `common/closeReactDialog` sent
from a page, sometimes never reached Bloom, most likely because every page of Bloom's browser
shares one small pool of connections to Bloom's server and requests waiting on the UI thread,
which the modal dialog holds, fill it. Sending the close from Node (`helpers/problemDialogs.ts`)
ended that for Close. Pressing the other buttons the same way (with `closedByReportButton` or
`closedByAlternateButton` as the body) is untried, and needs one more change: after those buttons
Bloom keeps the notice's page until what follows has ended, so "the notice has gone" has to be
read from its window rather than its page. (Found 2026-11-27 while automating Test Case ID 52.)

## The Apps screen installs Reading App Builder before it checks anything

Publish > Apps runs Prepare, and Prepare's first steps make sure Reading App Builder is installed at
the version Bloom wants, with its JDK and Android SDK, downloading and running installers when they
are not (`RabProjectService.EnsureRabInstalledForPrepare`, `EnsureRabBuildPrerequisites`). Only
after that does it export the books and refuse one whose language is not licensed
(`EnsureBooksAreLicensedForPublishing`). A test must not run an installer, so a test of anything
Prepare does reads `publish/rab/status` first and skips, saying why, on a machine where Prepare
would have to install something. Cost: on such a machine (any CI agent without Reading App
Builder) the Apps step of "Block Unlicensed Language Publish" does not run. Fix direction: under
`--e2e`, an `E2eTestingApi` hook that lets Prepare skip the install checks, so the checks that come
after them can run anywhere; or make the license check before the install, which is also what a
user with an unlicensed book would want, since they would not have to wait for an install to learn
that the book cannot go in the app. (Found 2026-11-25 automating Test Case ID 619,
`publish-unlicensed-language.spec.ts`.)

## A collection that fails to load quits an `--e2e` Bloom before its notice

When a collection cannot be opened, `Program.ReportErrorOpeningProjectWindow` normally shows a
WinForms notice, "Bloom had a problem loading the ... collection", with a Report button that
sends a problem report. Under `--e2e` it writes the cause to stderr and calls
`Environment.Exit(1)` instead, because no one is there to dismiss the notice. So a test can check
that a corrupt collection fails to load, but not what the user is told, and not what the Report
button sends. Cost: Test Case IDs 48 ("Handle Corrupt Collection File") and 757 ("Failed
Collection Load Report") stay manual. Fix direction: under `--e2e`, show the notice and let a test
close it the way `fake-error-reports.spec.ts` closes the fake problems' notices (see "The fake
notices' Report and extra buttons are not pressed"), and keep the stderr line for runs that do
not ask for the notice. A report that Report sends would also need somewhere other than the real
issue tracker to go (see the host override in "Bloom Library's book status always comes from the
real api.bloomlibrary.org"). This entry and "A first-install start cannot be tested" both want a
dialog that `--e2e` hides shown again; one startup option that names the hidden dialogs to show
would serve both, and every later gap of that kind.
(Found 2026-12-09 while evaluating Test Case IDs 48 and 757.)

## Bloom Library's book status always comes from the real api.bloomlibrary.org

The badges on the Collections tab's book thumbnails come from
`BloomLibraryBookApiClient.GetLibraryStatusForBooks`, which asks the host in the constant `kHost`,
`https://api.bloomlibrary.org`. `BookCollection.FetchBloomLibraryStatus` asks it for production's
statuses and, when Bloom uses the sandbox, the sandbox's (`env=dev`); both requests go to the real
server, and nothing under `--e2e` points them elsewhere. So a test sees only the statuses that
the real records happen to give its books, and cannot put a book in a chosen state
(harvested, harvest failed, draft, in circulation or not) to check the badge and icons Bloom
shows for it. Cost: Test Case IDs 106 ("Book Thumbnail Status Badges") and 812 ("Publish Icons
on Book Thumbnails") stay manual. Fix direction: move `kHost` into `UrlLookup`, and give an
`--e2e` Bloom a command-line option that overrides hosts there, so a test can serve the status
replies itself. Bloom fetches the statuses as it loads the collection, so a host set over
`E2eTestingApi` would come too late. The same override would give the problem reports of "A
collection that fails to load quits an `--e2e` Bloom before its notice" somewhere other than the
real issue tracker to go, since `YouTrackIssueSubmission` already takes its host from `UrlLookup`.
(Found 2026-12-09 while evaluating Test Case IDs 106 and 812.)

## Installed collections go in the machine's shared folder, not one of the run's own

Installing a BloomPack writes its collection under `ProjectContext.InstalledCollectionsPath`,
which is always `%LOCALAPPDATA%\SIL\Bloom\Collections`, and Bloom lists the source collections
it finds there. An `--e2e` Bloom has no folder of its own for them, so a test that installs a
pack changes the collections that the developer's own Bloom, and every other e2e run on the
machine, sees, and its result depends on what is already there. `helpers/readerToolsPacks.ts`
explains why it copies what a pack would give a collection instead of installing the pack. Cost:
Test Case IDs 166 ("ePUB Generation Performance"), 435 ("RTB Reader Settings Transfer"), 602
("Install Shell Book BloomPack"), 603 ("BloomPack Template Book"), 604 ("BloomPack Shells
Translate"), 674 ("SBC BloomPack Responsiveness") and 829 ("New Book Inherits Stage", its manual
portion) wait on it. Fix direction: under `--e2e`, give `ProjectContext.AppDataPath` itself a
folder of the run's own, beside the settings folder the run already gets. `InstalledCollectionsPath`
is built from it, and so are the xMatter packs' folder, the reader tools' word files and other
machine-wide state, so one change covers them all. `ServiceKeyStore`, which reads the developer's
service keys from that folder, has to keep reading the real one.
(Found 2026-12-09 while evaluating the BloomPack cases.)

## A test cannot switch the keyboard or input method

Bloom behaves differently when a Keyman keyboard or another input processor is active: it turns
long press off (`keyboarding/useLongpress`, which asks `InputProcessorDetector`), and the editing
code listens for the composition events that Keyman sends in place of key presses
(`pageEditingMarkup.ts`). A test can already send an input method's composition events
(`composeWithInputMethod` and `commitInputMethodText` in `helpers/keys.ts`), but nothing under
`--e2e` switches the Windows input method or Keyman: `E2eTestingApi` has no keyboard endpoint,
and a CI runner has no Keyman. So no test sees Bloom with an input processor active, and the
long-press switch goes unchecked. Cost: Test Case ID 292 ("Keyman Tests") stays manual. Fix
direction: an `E2eTestingApi` setting that makes `InputProcessorDetector` report an input
processor; typing through Keyman itself stays manual.
(Found 2026-12-09 while evaluating Test Case ID 292.)

## A first-install start cannot be tested

The first time Bloom starts on a machine it shows the license and then the prompt about automatic
updates. Under `--e2e` neither appears: `Program` marks the license accepted instead of showing
`LicenseDialog`, and `WorkspaceView.ShowAutoUpdateDialogIfNeeded` returns before the prompt, so
that a run is never stuck on a dialog that no one dismisses. (The New Collection wizard, the other
half of a first start, has entries of its own.) Cost:
Test Case ID 647 ("First-Install Wizard Language") stays manual. Fix direction: an `--e2e` option
that asks for the first-install dialogs, with their buttons reachable over UI Automation or
CDP. `LicenseDialog` hosts a browser and is opened in the legacy DPI scope, so it first needs the
fix in "An `--e2e` Bloom crashes when it opens a legacy-DPI dialog that hosts a browser".
(Found 2026-12-09 while evaluating Test Case ID 647.)

## Help menu commands and links open the system browser, and nothing records it

Most of the Help menu's commands (the ones that `HelpMenu.tsx` sends as `safeStartInFront`, and
the training videos), and links such as the one to a YouTrack issue, go through
`ProcessExtra.SafeStartInFront`, which starts the system browser (or another program) even under
`--e2e`. The menu's Help item is different: `HelpLauncher.Show` opens
Bloom.chm through WinForms `Help.ShowHelp`. A test cannot see where any of these went, and each
run opens windows on the machine. Cost: Test Case IDs 657 ("Help Menu Commands") and 741 ("YouTrack Link Opens
Browser") stay manual. Fix direction: under `--e2e`, have every method of `ProcessExtra` that
starts another program (`SafeStartInFront`, `ShowFileInExplorerInFront`, `StartInFront`) record
what it was asked to open, readable over an `E2eTestingApi` endpoint, instead of opening it, and
have `HelpLauncher.Show` record the help topic the same way. That one recorder also covers the
log files and File Explorer of "Collection menu commands open Notepad and File Explorer" (not its
Save As dialog), the many Show in Explorer commands, and the page that the Sign in button opens.
(Found 2026-12-09 while evaluating Test Case IDs 657 and 741.)

## The file chooser does not remember its folder under `--e2e`

`FileIOApi.SelectFileUsingDialog` remembers the folder that a file was chosen from
(`FilePathMemory.RememberFolderPath`), so that the next chooser of that kind opens there. Under
`--e2e` it skips that, because (says the comment there, and "Native OS dialogs hang automation")
`FilePathMemory` is machine-wide settings shared with the developer's own Bloom. However,
`FilePathMemory` keeps its folders only in static fields, in the running Bloom's memory, so that
reason does not seem to hold. Besides, a test that arms `e2e/nextFileToChoose` never sees the
folder that the chooser would have opened in. So no test can check that a chooser opens where the
last one left off. Cost: Test Case ID 745 ("Import Recording Remembers Location") stays manual.
Fix direction: check that nothing else stores the folders, then remember the folder under `--e2e`
too, and have the armed answer record the chooser's `InitialDirectory`, readable over
`E2eTestingApi`.
(Found 2026-12-09 while evaluating Test Case ID 745.)

## A test cannot give the Image Chooser an image collection of its own

The Image Chooser lists and searches the image collections installed on the machine, such as Art of
Reading, under "This Computer". It reads them only from `ImageGalleryApi.LocalCollectionsBaseFolder`,
which is always `%ProgramData%\SIL\ImageCollections`, and nothing under `--e2e` points it
elsewhere. A CI runner has no collection there, and on a developer's machine the results depend on
what is installed. Writing a fixture into that folder would change what every Bloom on the machine
sees. So no test can search a small known collection, pick a picture from it and check what lands
on the page. Cost: Test Case ID 801 ("Image Chooser") stays manual. Fix direction: under `--e2e`,
give the machine-wide `%ProgramData%\SIL` folder a stand-in of the run's own, so a test can put a
small collection (an `index.txt` and an `images` folder) in its `ImageCollections` before Bloom
starts. Bloom builds two paths from that folder, `LocalCollectionsBaseFolder` and
`ProjectContext.GetBloomCommonDataFolder()` (the machine's xMatter packs), so one override covers
both. The fix in "Installed collections go in the machine's shared folder, not one of the run's
own" redirects only the per-user `ProjectContext.AppDataPath`, which does not reach this folder.
(Found 2026-12-09 while evaluating Test Case ID 801.)
