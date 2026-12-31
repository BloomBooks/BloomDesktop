# BloomE2E

Edge-to-edge tests that drive the real `Bloom.exe`.

Each test launches its own Bloom on a known collection, clicks through the embedded WebView2 the
way a person would, asserts, and tears the instance down. Nothing here talks to a mock, and nothing
here reuses the Bloom you happen to have open.

This is a product, not a pile of scripts. When Bloom is hard to drive, the fix is to make Bloom
easier to automate; see [AUTOMATION-DEBT.md](AUTOMATION-DEBT.md), which is the visible backlog of
that work. The procedure for adding a test lives in `.claude/skills/add-e2e-test/SKILL.md`.

## Writing a test

```ts
import { expect, test } from "../fixtures/bloomTest";
import { selectBook } from "../helpers/collection";
import { getTabs, switchTab } from "../helpers/workspace";

test.use({ collectionName: "basic" });

test("switching workspace tabs through the real top bar", async ({ page, bloomApp }) => {
    expect((await getTabs(page)).tabStates.collection).toBe("active");
    await selectBook(page, `${bloomApp.collectionDir}/A5 Portrait`);
    await switchTab(page, "publish");
    await switchTab(page, "edit");
});
```

A test says which collection it wants, in one of two ways, and never both:

- `test.use({ collectionSpec: { name: "text-languages", languages: ["en", "de", "fr"] } })`
  makes an empty collection with those languages. **This is the default choice.** The test then
  makes the book it needs, which is journey coverage of book creation as a side effect. A test
  that shares a prepared collection inherits somebody else's assumptions, and the next person to
  edit that collection changes what the test means without reading it.
- `test.use({ collectionName: "basic" })` names a folder under
  `output/testing-inputs/collections`. Use this only for a fixture too expensive to build at run
  time, such as a collection of 200 books.

Two more things are decided at launch, because Bloom reads them once and keeps the answer:

- **The subscription tier.** A `collectionSpec` may carry `subscriptionCode`, which is written
  into the `.bloomCollection` and decides the tier. Without it the collection is Basic, and every
  tier-gated control is hidden or replaced by an upgrade notice. For a test of such a feature use
  `kEnterpriseSubscriptionCode` from `helpers/collectionSettings.ts`, the code Bloom's own unit
  tests use. Its branding stamps a butterfly on every page, so keep screenshot comparisons on the
  Default branding. There is no API hook for the tier, on purpose: `FeatureStatusApi` and others
  keep the Subscription they were built with, so a tier set later would be invisible to them.
- **Experimental features.** `test.use({ experimentalFeatures: ["team-collections"] })` names
  the features this Bloom has on, by the tokens in `ExperimentalFeatures.cs`. The launcher passes
  them as `--experimental-features`, which Bloom accepts only beside `--e2e`.

Either way the fixture launches Bloom on a temp copy and attaches to the WebView2. One Bloom
serves every test in a worker, because launching takes several seconds. Each spec file starts on
the Collection tab, whichever file ran before it (`startOnCollectionTab` in `fixtures/bloomTest.ts`).

## The fixture API

`page` is Playwright's own `page` fixture, overridden to be Bloom's shell document: the top bar,
and whatever tab is showing. Most tests need nothing else.

`bloomApp` carries the rest of the launched instance:

| Field           | What it is                                                             |
| --------------- | ---------------------------------------------------------------------- |
| `page`          | The same page as the `page` fixture.                                    |
| `httpPort`      | The port Bloom's HTTP server opened on.                                 |
| `cdpPort`       | The port the embedded WebView2 answers CDP on.                          |
| `bloomPid`      | The process id of the Bloom serving this collection.                    |
| `collectionDir` | The temp copy of the collection. Build book paths from this, never from `output/testing-inputs`. |
| `userSettingsDir` | The folder this Bloom keeps its user settings in (its `user.config`), beside the collection in the temp folder. |
| `restart`       | Stop Bloom, run an optional callback, start it again on the same collection, and return the new page. |
| `reattachToShell` | Find the shell page again after Bloom rebuilt it in the same process (changing the UI language reopens the project), and return it. |

Every Bloom the fixture launches keeps its user settings, the contents of `user.config` (UI
language, page zoom, the Bloom Library login, and the rest of `Settings.Default`), in
`userSettingsDir`, passed to Bloom as `--user-settings-folder`. Every Bloom of one build otherwise
shares one `user.config` in `%LOCALAPPDATA%\SIL\Bloom\<version>`, so a run would start from
whatever the developer's Bloom, or the previous run, saved last, and leave its own changes behind
for them. Instead the folder starts empty, so Bloom starts from default settings, and it is deleted
with the rest of the run. A restart keeps it, so what one launch saved the next one reads, as on a
real machine. `helpers/userSettings.ts` reads what Bloom has saved there. The fixture checks that
the Bloom it started really is using the folder, so a stale `Bloom.exe` fails the launch rather
than quietly sharing settings.

The same folder holds the Bloom's registration, `Registration.json` (the name, email address and
organization that Help > Registration asks for). A Bloom that is given no folder keeps it in
`%LOCALAPPDATA%\SIL\Bloom`, shared by every Bloom of every version, so a test that registered would
replace the developer's own registration. In `userSettingsDir` it starts unregistered and nothing is
brought in from the developer's registration. `helpers/registration.ts` sets one for a test and puts
back what was there; `registerTestUser` (`helpers/teamCollection.ts`) registers a Team Collection
user, and the fixture puts that Bloom's file back after the test (`fixtures/registrationFile.ts`). A
Bloom that `startJoiningBloom` starts on a join file gets a folder of its own, registered to User B
unless the test names another user, or nobody.

No Bloom the fixture launches sends analytics. A run is not a person using Bloom, so the fixture
sets `FEEDBACK=off` for every Bloom it starts, whatever the variable is in your own shell; without
it a Release build, which the nightly runs, would report every launch and every event of a test.
Bloom still writes each event to its log, marked as not sent, and `helpers/analytics.ts` reads them
there, so a test of what Bloom reports checks the log. A test that had to see an event leave Bloom
would need a launch option that points Bloom at a test endpoint; there is none yet, and turning
`FEEDBACK` back on is not it, because that sends to the real service.

`restart(betweenStopAndStart)` is how a test changes something Bloom only reads at startup. The
collection's languages are the case that needed it: a test whose subject is not the Collection
Settings dialog changes a language by stopping Bloom, rewriting the `.bloomCollection` with
`makeCollectionXml`, and starting again (`helpers/collectionSettings.ts`,
`restartWithCollectionSettings`). The dialog itself is React and reachable; its own tests drive it
with the helpers in that same file. Bloom is killed rather than asked to quit, so leave the
page being edited before restarting or what was typed on it is lost. Use the page `restart`
returns; the old one is closed.

`reattachToShell()` is for the other way the shell page dies: Bloom replaces it without
restarting, as it does when the UI language changes. Wait for the old page's `close` event first,
or it can find the outgoing page. `helpers/uiLanguage.ts` does both for a language change.

A test of the Choose Collection dialog sets `test.use({ startAtChooser: true, collectionSpec })`.
Bloom then starts with no collection named and, with an empty settings folder, nothing to reopen,
so it shows the dialog. The test uses the `chooserApp` fixture instead of `bloomApp`: its `page` is
the dialog's document, `collectionToOpen` is the collection made from `collectionSpec` for the test
to open from the dialog, and `reattachToChooser()` and `reattachToShell()` find the dialog again
after it is rebuilt, or the workspace once a collection is open. Using the fixture that does not
match the launch mode fails at once and says which one to use.

Teardown kills the process tree, waits for the HTTP port to go dark, and deletes the temp copy.

`step` names one step of a test: `await step("Add a row from the row menu", async () => { ... })`.
It is Playwright's own `test.step`, so the HTML report keeps the nesting, and it also writes the
title onto the caption strip in the Bloom window, where the last three steps show with their times.
Someone watching a run can therefore read what the test is doing rather than guessing from the
mouse. Write titles the way a tester would say them out loud: a verb first, one line, no selectors
and no helper names. A step returns whatever its body returns, so a value measured in one step can
be checked in the next. Pass `{ fixme: true }` as a third argument to record a step that is
deliberately not run; its body is skipped and the caption shows it struck through. None of this
changes what a test does or whether it passes: a Bloom too old to have the caption, or a shell
mid-reload, simply gets nothing.

A background watcher polls for Bloom's "Bloom had a problem" dialog. When one appears it reads the
exception from behind the dialog's own "Learn More" link, closes the dialog the way its Close
button does, and fails the test with that text. It never clicks Submit, which would send a report,
a screenshot, and the book to Bloom's servers. If the same problem keeps coming back, that is a
real bug in the code under test; read the message and fix it rather than working around it.
A test that opens the dialog on purpose, with Help > Report a Problem, does it through
`withReportAProblemDialog` (`helpers/problemReport.ts`), which pauses the watcher meanwhile.

## The UI-vs-API policy

- Every UI path gets **one dedicated journey test** that drives every click from launch to result.
  If your test covers a path no journey test covers, write the journey test too.
- **Every other test takes the fastest reliable path to its start state.** Bloom's HTTP API and the
  `E2eTestingApi` hooks (`e2e/*`, registered only under `--e2e`) are fine for setup and navigation.
  `helpers/api.ts` and `helpers/collection.ts` are there for exactly this.
- **Assertions may read APIs.** `getTabs()` asks Bloom which tab is active rather than scraping the
  DOM, which is both more accurate and less brittle.
- **The action under test is never simulated through an API call.** A test of tab switching clicks
  the tab; it does not post `workspace/selectTab`.

## Helpers

- `helpers/workspace.ts` — `switchTab`, `getTabs`, `waitForActiveTab`, and the zoom control's
  `getZoom`, `setZoom`; for a test of the zoom itself, `clickZoomButton`, `turnWheelToZoom`
  (Ctrl+mouse wheel over the page) and what they change (`getZoomShownInTopBar`,
  `expectPageDrawnAtZoom`); `withZoom` for a step at another zoom, and
  `clickBesidePageZoomingOutIfNeeded` for a click outside the page when the page fills its frame
  (an A5 page at 100% at the nightly's window size). Note that Bloom hides the Edit and Publish tabs until a book is
  selected.
- `helpers/formatDialog.ts` — the format gear beside the text box being edited, and the Format
  dialog it opens: `openFormatDialog`, `clickOutsideFormatDialog`, `dragFormatDialog`,
  `getFormatDialogPlacement`, and the scrolling and zooming that put the gear at the edge of the
  screen; `readSpacingListShown` reads a list of numbers (line or paragraph spacing) as the
  dialog writes them for the UI language.
- `helpers/selectionToolbar.ts` — the toolbar that shows above a text box while text in it is
  selected: `selectLastWordIn`, `selectTextIn`, `toggleSelectionFormatting` (bold, italic, underline,
  superscript), `chooseSelectionTextColor`, and `getTextRunFormatting`, which reads how one run
  of a box's text is drawn.
- `helpers/gamePlay.ts` — play a game page in the Play tab, whether Bloom plays it in place or in Bloom
  Player (`gamePageShown`): `pressGameButton`, `expectGameState` (what
  the page says of the answer, and which buttons it offers), `dragInPlay`, `expectPiecesOnTarget`.
  `helpers/games.ts` has the game tabs, and `helpers/multipleChoice.ts` the choices.
- `helpers/gameAdvancedControls.ts` — the Advanced part of the Game tool: `setGamePageSettings` (tries,
  Try Again, Show Answer, the score, where Next goes), and the marks of a piece's target
  (`markTargetOfPiece`, `addPiecesForTarget`).
- `helpers/gameRecords.ts` — a game as the book's file records it, once for all its pages:
  `readSavedGameOfPage`, `changeSavedGameOfPage`.
- `helpers/scriptedGames.ts` — a game page that a script plays: `addPictureForScript`,
  `giveGamePageAScript` (as the Assistant does, in the book's file), `waitForScriptToStart`, and
  `readSavedPageForComparison`, which shows whether play left anything in the book. `helpers/moneyGame.ts` plays the Ethiopian Money Game.
- `helpers/colorPicker.ts` — Bloom's color picker dialog: `readColorPicker` reads every control
  (hex box, sample, saturation box, hue and alpha sliders) so a test can check they agree;
  `clickPaletteSwatch`, `clickHueSlider`, `clickSaturationBox`, `clickAlphaSliderMiddle`,
  `typeInHexBox`, `appendToHexBox`; and closing it with OK, Cancel, Escape or a click outside.
- `helpers/collection.ts` — `selectBook`, `clickBookTile`, `waitForCollectionReady`,
  `listEditableBooks`, and the selected book's menu, opened by a right-click or by the triangle
  on its tile (`openSelectedBookMenu`, `readSelectedBookMenu`, `chooseFromSelectedBookMenu`,
  `chooseFromSelectedBookMenuByTestId`, `chooseFromSelectedBookMoreMenuByTestId`, `closeBookMenu`,
  `getBooksShowingMenuTriangle`), `readBookId`/`findBookFolderById` to find a book again after
  Bloom renames its folder, and `readBookTileThumbnail` (the picture a book's tile shows, once it
  is the book's thumbnail.png), with `countDashes` and `countThumbnailPixelsDifferingInside` (a
  template's thumbnail has a dashed border).
- `helpers/spreadsheet.ts` — `exportSelectedBookToSpreadsheet` and
  `importSpreadsheetIntoSelectedBook`, the More submenu's spreadsheet commands, with their choosers
  answered through Bloom's e2e hook and what the progress box said.
- `helpers/commandLine.ts` — `runBloomCommand` runs one of Bloom.exe's command-line verbs and returns
  its output and exit code; `runLoginCommand` runs `login` and signs in as the website would.
- `helpers/bloomLibraryDownload.ts` — `downloadBookFromBloomLibrary`: copy a public book's files
  from bloomlibrary.org, or from its sandbox dev.bloomlibrary.org, as Bloom's own download does,
  for a test that needs a real book.
- `helpers/downloadedBooks.ts` — the "Books from BloomLibrary.org" collection, for a test that has a
  second Bloom download a real book: `makeDownloadProfile` keeps it out of the person's own,
  `listDownloadedBookIds` reads it, and `watchForDownloads` waits until the open Bloom has noticed
  a download.
- `helpers/appearanceMigration.ts` — `findAppearanceMigration` (the migration Bloom applies to a
  pre-6.0 book's custom CSS), `copyBookKeepingItsOldCss` (a copy Bloom leaves on the legacy theme,
  to compare with), and `readPageLayouts`/`waitForBookLaidOut` (where every page's margin box,
  pictures and text boxes sit in mm, and which text overflows or picture failed to load). With
  `collectionBookPreviewOf` (helpers/collection.ts), the preview of one given book.
- `helpers/sourceBubbles.ts` — a text box's source bubble: `getSourceBubble` (the languages it
  offers), `getSourceBubbleStates`/`expectSourceBubbleStates` (each group's bubble hidden, full,
  or passive and cut short), `getFocusedGroupIndex`, the clicks that move the focus:
  `clickIntoGroup` (two clicks for the text of a canvas element), `clickOnPicture` (clear of every
  box and of ComicalJS's drawing) with `expectPictureSelected`, `clickOutsidePage`, and
  `expectMouseMovesLeaveSourceBubbles`.
- `helpers/bookMaking.ts` — make a book, add pages, type into it, read its pages.
- `helpers/addPageDialog.ts` — open, read, scroll and close the real Add Page dialog, and add a
  page through it. Tests that only need a page in their book call `addPage` instead.
- `helpers/files.ts` — `fingerprintFolder`, `isInsideFolder`, for checks against the disk.
- `helpers/folders.ts` — `copyFolder` and `removeFolder`, to copy and delete a book, a collection
  or any folder whose path may not be ASCII, which `fs.cpSync` and `fs.rmSync` mishandle under
  Node 24 (the file says how). `pnpm typecheck` refuses `fs.cpSync` (`scripts/checkCpSync.mjs`).
- `helpers/userSettings.ts` — `getUserSettingsFolder`, `readSavedUserSetting`: where the Bloom
  under test keeps its user settings, and what it has saved there.
- `helpers/installedBloom.ts` — an installed Bloom that updates itself from the real feed
  (see "Testing an installed Bloom").
- `helpers/velopackDialogs.ts` — the installer's own dialogs, which Bloom's fork of Velopack
  shows in the language of Windows' culture: `readAndCancelSetupDialog` runs an installer with no
  `--silent`, reads its first dialog over UI Automation and closes it as Cancel does;
  `velopackStrings` reads a language's `DistFiles/localization/<language>/velopack.xlf`; and
  `dialogShows` checks a dialog for one of those strings.
- `helpers/updates.ts` — Bloom's update code: `fakeUpdateServer`, the environment for a restart
  that gives Bloom a fake update server answering as a test chooses; `updateToastStrings`, the
  words of the update toasts; and `setAutomaticUpdates`, which turns "Automatically Update Bloom"
  on or off in Collection Settings.
- `helpers/analytics.ts` — `getAnalyticsEvents`: the analytics events that the Bloom under test
  wrote to its log, and whether it tried to send each.
- `helpers/bloomLog.ts` — `readBloomLogLines`: what the test's Blooms wrote to their logs. Each
  Bloom the suite launches writes a log of its own, which `bloomApp.logPaths()` lists.
- `helpers/api.ts` — `apiGet`, `apiPost`, `apiGetJson`, the one way a test calls Bloom's API. They
  send each call from Node to `localhost` (Bloom's server rejects a `127.0.0.1` Host header), on
  the port of the page they are given, never from inside a page, whose connections a modal dialog
  can use up. The file explains it.
- `helpers/realClick.ts` — `realClick`, `realClickAt`, `realRightClick`. Book tiles, Settings, and PREVIEW ignore a
  synthetic `element.click()`. Never hand-roll `Input.dispatchMouseEvent` in a test; add the
  gesture here.
- `helpers/assistant.ts` — Bloom's Assistant, the panel in which a person talks with their own AI:
  `openAssistant`, `askAssistant`, `startAssistantAgain`, and its messages, title and Undo button. It needs the
  Node and Git that `init.sh` gets (`node build/get-assistant-programs.mjs` gets only those).
- `helpers/standInAi.ts` — the AI for a test of the Assistant, which the test itself plays, so no real AI
  runs and nothing costs money: `restartWithStandInAi` starts Bloom with it, `waitForRequest` returns what
  Bloom sent, and `say`, `lock`, `recordSnapshot` and `endTurn` do what an AI does. A Bloom
  started this way never starts an AI program that is installed on the computer.
- `helpers/aiImageEditor.ts` — open the AI image editor from a picture (`openAiImageEditorFromPicture`),
  its look-around notice, `showAllAiImageTools`, `selectAiImageTool` (returns the tool's Go
  button) and `cancelAiImageEditor`.
- `helpers/screenshot.ts` — `captureCurrentBookPage`, `captureElement`, `readPngSize`. Captures an
  element taller than the window. `Page.captureScreenshot` with `captureBeyondViewport` hangs in
  WebView2, so this enlarges the window, clips, clears the override, and times out every CDP
  request. Never open a CDP session in a test; add the capture here. `saveScreenshotIfAsked` saves a
  picture of some elements for a manual test card when `BLOOM_E2E_SCREENSHOT_DIR` names a folder,
  and does nothing otherwise.
- `helpers/textInk.ts` — `getTextInk`: where each line of a canvas element's text box is drawn,
  from the top of its tallest letter to the bottom of its lowest descender, with the words of
  each line, and the part of the page that the elements around the text let show. It reads a box
  in the Edit tab and in the BloomPUB preview alike, so a test can compare their line breaks.
- `helpers/collectionSettings.ts` — rewrite the collection's languages, xmatter pack or
  subscription code and restart Bloom on them; `setBranding`; `getFeatureStatus`, the same
  answer the front end asks for before it shows a tier-gated control;
  `kEnterpriseSubscriptionCode` and its `kTestBookshelves`; and the new (React) Settings dialog:
  open it, show a page or read which one is showing, read and change its checkboxes, text boxes
  and drop-down lists, read or click its subscription badge, read the Subscription page and type
  a code on it, read the Front & Back Matter page's badge preview, and save, cancel or restart;
  and read back a setting the saved `.bloomCollection` holds.
- `helpers/keys.ts` — `pressKey`, `pressKeyIn`, `typeWithKeys`: real key presses, for tests whose
  subject is the key. `typeInGroup` inserts text and raises no key events, so use it for
  everything else.
- `helpers/longPress.ts` — the panel of special characters that holding a letter down shows:
  `holdKeyUntilLongPressPanelShows`, then `chooseLongPressCharacterWithClick`,
  `chooseLongPressCharacterWithMouseWheel` or `chooseLongPressCharacterWithShortcut`, which
  release the key; and `putCaretInParagraph`, `getCaretPlace`, `getParagraphTexts` for a text box
  of several paragraphs.
- `helpers/toolbox.ts` — `showToolbox`, `hideToolbox`, `toolboxFrame`, `openTool`,
  `getShownTools`. Nothing here turns a tool on through the toolbox's own check boxes; the page
  does that when clicked (a Canvas page's canvas opens the Canvas tool, a video box the Sign
  Language tool), which is the route a person takes.
- `helpers/imageDescription.ts` — the Image Description tool: `openImageDescriptionTool`, and
  `kImageDescriptionGroup`, the translation group that holds a picture's descriptions.
- `helpers/canvasToolOptions.ts` — the Canvas tool's options for the selected text element
  (`setRoundedCorners`, `roundedCornersBox`, `chooseCanvasElementBackgroundColor`,
  `typeCanvasElementBackgroundColor` for a color the background palette lacks,
  `chooseCanvasElementType`/`getCanvasElementTypeShown` by ComicalJS style), `readSavedCanvasShapes`,
  which measures the shapes ComicalJS saved for a page (svg.comical-generated), such as whether each
  covers the corners of its box, and `readSavedBubbleSpecs`, each element's saved data-bubble.
- `helpers/canvasElements.ts` — `openCanvasTool`, `dragPaletteItemOntoCanvas`,
  `selectCanvasElement`, the selected element's toolbar and "..." menu by localization id,
  `duplicateCanvasElement`, `deleteCanvasElement`, `dragCanvasElementCorner`; the menu's groups
  and submenus (`getCanvasElementMenuGroups`, `canvasElementMenuPanels`,
  `getOpenCanvasElementMenuCount`, `openCanvasElementSubmenu`, `clickCanvasElementSubmenuItem`);
  the picture commands on the menu (`rotateSelectedImageRight90Degrees`,
  `flipSelectedImage`, `resetSelectedImage`); and the rotation knob
  and its results (`expectRotateHandleShown`, `dragRotateHandle`, `getCanvasElementRotation`,
  `getCanvasElementPlacement`). The palette drag is dispatched rather than pressed, for a reason the
  file and AUTOMATION-DEBT.md give.
- `helpers/speechBubbleTail.ts` — a speech bubble's tail as its data-bubble spec holds it
  (`readTail`), and the handles ComicalJS draws for it: `dragTailMidpoint`,
  `doubleClickTailMidpoint`, and `expectMidpointHandle`, which reads the drawing to tell a
  filled midpoint handle from an open one or a missing one.
- `helpers/imagePasting.ts` — the five ways of pasting a picture onto a page's picture area
  (`pastePicture` with a `PasteMethod`: Ctrl+V, the top bar's Paste button, and Paste image on the
  background image's right-click menu, "..." menu and toolbar), what the area holds afterwards
  (`readBackground`, `expectBackgroundShows`, `overlays`), and `clearSelectionBesidePage`, which
  leaves nothing selected even on a custom cover, whose canvas covers the whole page.
- `helpers/images.ts` — `chooseImageFile`, `pasteImageIntoEmptySlot`, `cropImage`, `getImagePlacement`; `getPictureRotation`,
  which says how a picture is rotated and mirrored on screen, box and picture together, with
  `kUprightPicture` and `mirroredAboutOwnAxis` to build the expected answer; `getPictureInlineLayout`,
  the inline styles that lay out a picture and its box.
- `helpers/geometry.ts` — compare rectangles to one another (`expectInside`, `expectNoOverlap`,
  `expectSameRect`) so a test never asserts a pixel value the machine decided.
- `helpers/messageBox.ts` — `readAndCloseMessageBox` reads a plain WinForms MessageBox (such as
  the PDF & Print screen's "Warning") over UI Automation and closes it with its OK button.
- `helpers/videos.ts` — `chooseVideoFile` puts a video into a video box through the Sign Language
  tool's own Import, with the native file picker alone answered by an `e2e/*` hook; ships
  `fixtures/videos/short.mp4`. `trimVideoStart` moves that tool's Trim slider, and
  `getVideoTrim` and `getVideoFileName` read what a box holds. `showVideoInFolder` presses the
  tool's Show in Folder, and `closeExplorerShowing` (`helpers/fileExplorer.ts`) reads and closes
  the File Explorer window that Bloom opens on the video.
- `helpers/origami.ts` — the Edit tab's Change Layout mode: `setChangeLayoutMode`,
  `sections`, `splitSection`, `getSectionTypesOffered`, `chooseSectionType`.
- `helpers/pageSize.ts` — `getPageSize`, `getPageSizeChoices`, `setPageSize`: read and change
  the book's page size and orientation through the Edit tab's layout-choice API.
- `helpers/epubPublish.ts` — the Publish tab's ePUB screen: `openEpubPublishScreen`, `getEpubMode`,
  `chooseEpubMode`, `setIncludeImageDescriptionsOnPage`, `getEpubPreviewImageDescriptions`,
  `showEpubPreview`, which also closes the "Creating ePUB" dialog that otherwise stays over the
  screen, and `showEpubPreviewPage`, which turns the preview's reader to one page of the book and
  returns the frame that page is in; `getEpubPreviewPageReadAloud` reads what a reader app reads
  aloud on that page, from its media overlay, `getEpubPreviewPictures` its pictures and their
  alternative text, and `getEpubPreviewLayout` the layout the package declares. The preview
  shows the files that Save... zips; Save... itself opens the operating system's save dialog.
- `helpers/pageLayout.ts` — `getPageLayout` reads where a page's canvases, pictures, text boxes and
  words are, relative to the page, from any document that draws the page; `expectSameLayout`
  compares two such readings, such as the Edit tab's and a publication's.
- `helpers/uiLanguage.ts` — the UI language menu, in the top bar and in the Choose Collection
  dialog: read what it offers (`getOfferedUiLanguages`, `getUiLanguageMenuEntries`,
  `getCurrentUiLanguageTag`), change the language through it (`chooseUiLanguage`,
  `chooseUiLanguageInChooser`), toggle unapproved translations (`setShowUnapprovedTranslations`),
  and check one string per localization pathway (`expectUiStrings`, `expectChooserStrings`).
- `helpers/problemReport.ts` — the Report a Problem dialog as Help > Report a Problem opens it:
  `withReportAProblemDialog`, `expectReporterEmail`, `showReportDiagnosticInfo`. Nothing there
  submits a report.
- `helpers/registration.ts` — `getRegistration`, and `withRegistration`, which registers Bloom
  for the length of a callback and puts the earlier registration back. The registration is not
  among the settings each launched Bloom gets a copy of: it is the machine's own.
- `helpers/newCollectionWizard.ts` — the WinForms New Collection wizard, over UI Automation:
  open it from the Choose Collection dialog (`startNewCollectionFromChooser`), get to its name
  page (`goToNewCollectionNamePage`, which gives the language through the call the wizard's own
  language chooser makes), type a name (`typeNewCollectionName`), read the name page
  (`readNewCollectionWizard`, `getNameCheckLine`) and cancel (`cancelNewCollectionWizard`). The
  wizard makes and checks collections only in the real Documents\Bloom
  (`newCollectionParentFolder`), so a test that puts a collection there deletes it.
- `helpers/winformsJpegWarning.ts` — the WinForms "JPEG Warning" box that Bloom shows for a JPEG
  that looks like line art, over UI Automation: `answerJpegWarning` waits for it, reads it, takes
  "Use the JPEG file" or "Cancel this import" and presses OK, or returns null when no box came.
- `helpers/winformsLanguageChooser.ts` — L10NSharp's WinForms "Choose a Language" box, which
  Bloom shows while it starts when it has no translation for the UI language that it wants, over
  UI Automation: `answerLanguageChooserOfNextBloom`, started before that Bloom starts, waits for
  the box, reads it, picks a language and presses OK, or returns null when no box came.

Two things a test must never do: trigger a native OS dialog (file pickers, the WinForms Image
Toolbox, video capture), because Playwright cannot dismiss one and the run hangs; and wait on a
fixed sleep instead of a state (`expect.poll` an API, or await a selector).

## The Notion test inventory

The team's test inventory is the Notion database "Test Case Runs", one row per test case per
release suite. A case's stable identity is its `Test Case ID` number. When an automated test covers
a case, put that id in the test title so the code and the inventory stay tied:

```ts
test("change UI language repeatedly [Test Case ID 69]", async ({ page }) => { ... });
```

Then set the card's `Automation` property to `Automated`. If the test covers only part of the card's
steps, split the card first into an `[Automated portion]` that keeps the id and a `[Manual portion]`
with a new id, so no human-run step hides behind an automated card. A new test with no manual card
gets a new inventory row, so the inventory stays the inventory of all tests rather than only the
human-run ones. `.claude/skills/add-e2e-test/SKILL.md` has the details.

## Running

```bash
pnpm install                         # once, in this folder
pnpm test                            # the whole suite
pnpm exec playwright test tests/workspace-tabs.spec.ts        # one file
pnpm exec playwright test -g "switching workspace tabs"       # one test by title
pnpm exec playwright test --debug    # step through it
```

A run opens a real Bloom window on your desktop. That is expected; do not click in it.

**Running a failed test again: keep the failure's evidence.** Each run empties `test-results/` as
it starts, which deletes the trace, screenshot and Bloom log of the run that failed. When the next
run passes, that was the only evidence of the race. So give each run of a test you are
investigating its own output folder, outside the repo, and keep the folders until the cause is
known:

```bash
pnpm exec playwright test tests/copy-page.spec.ts --output "$TEMP/e2e-runs/copy-page-1"
pnpm exec playwright test tests/copy-page.spec.ts --output "$TEMP/e2e-runs/copy-page-2"
```

**What Bloom's UI asked of its API.** A failed test's folder in the output folder holds
`api-timeline.txt` beside its `trace.zip`: every call that Bloom's UI made to `bloom/api/` while
the test ran, in the order the calls started, with the time, method, status, duration, the path
with its query, and each request's body. The suite's global teardown
(`fixtures/apiTimelineTeardown.ts`) writes it at the end of the run, so the nightly's
`e2e-report-shard-<n>` artifact carries it too. When a test and Bloom disagree, the order of those
calls is often what says which of them is wrong: an id that Bloom saved under, and that no page
query ever asked for, is a bug in Bloom, not in the test. For a trace that has no timeline beside
it, the same script prints one:

```bash
node scripts/apiTimeline.mjs "$TEMP/e2e-runs/copy-page-1/<the test's folder>"   # or its trace.zip
```

### Tests that need a person: `*.manual.ts`

A test that cannot pass unattended, because a person has to press real keys for instance, is named
`*.manual.ts`, not `*.spec.ts`. A normal run, and so the nightly, does not collect it at all, so it
is never reported as skipped; a skip in the nightly is then always one that needs work. Do not
make such a test skip itself instead. To run one, set `PLAYWRIGHT_INCLUDE_MANUAL` (the same switch
the component tester uses for its manual harnesses):

```bash
PLAYWRIGHT_INCLUDE_MANUAL=1 pnpm exec playwright test tests/undo-physical-keys.manual.ts
```

### Testing an installed Bloom: `BLOOM_E2E_INSTALLED_EXE` and `*.installed.ts`

A test of what only an installed Bloom does, such as updating itself, is named `*.installed.ts`.
Set `BLOOM_E2E_INSTALLED_EXE` to the full path of an installed Bloom's exe, and the run launches that
Bloom and collects these tests and no others; nothing has to be built. A run that names no
installed Bloom, such as a BloomE2E shard of the nightly, does not collect them.
`.github/workflows/installed-bloom.yml` runs these tests on a GitHub runner, and the nightly runs that
workflow as a job of its own, so a failure of one of them fails the night. Each file first installs
the published alpha that it needs, with `installPublishedAlpha` in a `beforeAll`. So they test
published alphas, not the commit that the workflow runs on. `helpers/installedBloom.ts` has that
and the rest of what they need: the update feed, the installed Bloom's packages, and the restart
that installs an update.

They refuse to run anywhere but on CI, because they replace the Bloom alpha on the machine, and the
Bloom that an update starts uses the person's own settings. To try a branch, dispatch the workflow
on it, which runs these tests alone:

```bash
gh workflow run installed-bloom.yml --ref <branch>
```

### Where the Bloom window goes: `BLOOM_AUTOMATION_MONITOR`

One environment variable decides where every window an e2e run opens goes, the main window and
the splash screen alike. Set it in your shell, or per run:

| Value | What happens |
| --- | --- |
| `headless`, or `0` | Every window opens far outside every monitor. You see nothing, so a run can go on while you work. |
| a 1-based monitor number, counted left to right | Every window opens on that monitor, so a run stays off the one you are working on. |
| unset, or anything else | Bloom places its windows as it always does, and you see the run. |

```bash
BLOOM_AUTOMATION_MONITOR=headless pnpm test    # see nothing
BLOOM_AUTOMATION_MONITOR=0 pnpm test           # the same thing: no monitor at all
BLOOM_AUTOMATION_MONITOR=2 pnpm test           # on the second monitor from the left
pnpm test                                      # wherever Bloom normally opens
```

A value Bloom cannot use, a typo or a monitor you do not have, counts as "anything else": you get
a visible window, which is exactly what tells you the variable did not take effect. A setting that
hid the window on a typo would leave you nothing to notice.

**The number counts left to right, which is not the number Windows Settings shows.** Monitor 1 is
your leftmost monitor, 2 the next one to the right, and so on, matching the arrangement picture in
Windows Settings but not the numbers printed on it. Windows does not document how the Settings app
makes those numbers, and no API reproduces them: on one three-monitor machine Windows Settings said
1 (primary, centre), 2 (right) and 3 (left), while left to right is 1 (left), 2 (primary, centre)
and 3 (right). So read the arrangement, not the numbers on it. Bloom also writes the whole mapping
to its log on every automation start (`%TEMP%\SIL\Bloom\Log.txt`, or, for a Bloom that the e2e
suite launched, the log of its own that `bloomApp.logPaths()` lists):

```
BLOOM_AUTOMATION_MONITOR='2': every window goes on the monitor at {X=0,Y=0,Width=2560,Height=1440}.
The monitors this process sees, numbered left to right as this variable numbers them (which is NOT
how Windows Settings numbers them): 1=(-1920,601) 1920x1200, 2=(0,0) 2560x1440 primary,
3=(3840,432) 1920x1200.
```

`headless` moves the window off-screen rather than minimizing or hiding it, because WebView2 stops
painting a minimized window, which would make every screenshot blank. Off-screen the window paints
exactly as it would in front of you, so rendering and keyboard input behave the same.

It goes **below** your primary monitor, not off to one side, and that matters on a machine whose
monitors run at different scale factors. Windows gives a window the scale factor of the monitor
nearest to it. A window out to the left would take the leftmost monitor's scale factor while
carrying a size measured in the primary's, and on a 150% primary beside a 100% monitor that made a
window 3840x2100 real pixels, taller than any monitor on the machine, with a page viewport no user
could have. Directly below the primary, the primary stays the nearest monitor and the size is
right. See `AutomationWindowPlacement.GetBoundsOffEveryMonitor`.

`--debug` clears a `headless` setting for you: stepping through a test whose window you cannot see
is pointless. A setting that names a monitor is left alone, because that window is visible anyway.

The variable applies only to a Bloom started with `--automation`, which every e2e run passes, and
so does `./go.sh`. A Bloom you start any other way is unaffected, however the variable is set.

### Running at the nightly's window size

On a developer's monitor Bloom is big. On the nightly CI runner its page area is about 1008x681,
so the lower part of an A5 page is below the fold and a long menu scrolls. A spec can pass every
time locally and fail every night. `BLOOM_E2E_VIEWPORT` makes a run see what the nightly sees:

```bash
BLOOM_E2E_VIEWPORT=nightly pnpm exec playwright test tests/my-feature.spec.ts
BLOOM_E2E_VIEWPORT=1024x586 pnpm test           # any other size, at least 400x300
```

The fixture emulates the size with a CDP device-metrics override (`fixtures/viewport.ts`), so the
page lays out as it would in a window of that size. A value it cannot read fails the run. Preflight
runs every spec a branch adds or changes this way once; see "Preflight checks" in the root
`AGENTS.md`.

### Running on a busy machine: `scripts/run-under-load.mjs`

The nightly runner is a busy machine, and a race that it loses every few nights may never be lost
on an idle developer box: a test that "passes 10 times locally" says little about such a failure.
To ask whether a spec fails when the machine is busy, run it under load:

```bash
node scripts/run-under-load.mjs tests/copy-page.spec.ts --runs 10
node scripts/run-under-load.mjs tests/copy-page.spec.ts --runs 10 --load 0   # the same, idle, as a control
```

The script first confines itself to a few logical cores (`--cores`, 4 by default, or all of a machine with fewer), through
Windows processor affinity, and keeps those cores busy with spinning threads (`--load` sets how
many; by default one per confined core) while it runs the spec `--runs` times, one after another,
each with its own `--output` folder under `%TEMP%\bloom-e2e-load` (or `--out`, which must be new
or empty, so a second invocation cannot overwrite the first one's evidence). It prints one line per run, with the log of each run that
failed, and exits 1 when any did. Arguments after `--` go to `playwright test` as they are, so
`-- -g "a title"` picks one test and `BLOOM_E2E_VIEWPORT=nightly` in front of the command combines
the runner's load with its window size.

A process that Windows starts takes the processor affinity of the process that started it, so
Playwright, Bloom and the WebView2 processes that Bloom starts all run on the confined cores,
sharing them with the spinning threads. That serves two ends. The rest of the machine stays free,
so a developer can keep working through `--runs 10`, which a load on every core would not allow.
And a few busy cores model the slow machines we look for races on better than a busy many-core
machine does: on many cores, Bloom and WebView2 can still run many threads of their own side by
side, which a machine with a few cores cannot. `--load 0` keeps the same cores, so the control run
differs from the loaded one only in the load. The run takes the first `--cores` logical cores, so
what they are (two hyperthreads of one physical core, performance or efficiency cores) depends
on the CPU, and the same `--cores` loads one machine harder than another.

It loads the CPU rather than throttling the renderer on purpose. CDP's
`Emulation.setCPUThrottlingRate` slows the controls a test drives as much as the work under test:
at 20x a radio button stayed disabled and a run died long before the step that raced, and six runs
with the renderer throttled 6x found nothing. Load leaves the renderer at full speed whenever it
gets the CPU and makes Bloom's own async work (a save, a thumbnail, a page load) wait its turn,
which is what the runner does to it.

Under load every step takes longer, so the script sets `BLOOM_E2E_SLOW=1`, which triples the
timeouts in `playwright.config.ts`: each test's, `expect`'s, each action's and each navigation's
(`fixtures/slowMode.ts`). A number instead of `1` multiplies them by that number; `--slow` passes
one through. Which to use depends on the failure:

- **A race in Bloom's own work** (a value that came out wrong, a step done in the wrong order):
  keep the default. Stretched deadlines let the UI stay drivable, so the run reaches the step
  that races.
- **A deadline that ran out on the runner** (a `TimeoutError`): pass `--slow 0`, so the deadlines
  are the runner's own. A stretched deadline would let exactly that failure pass.

`BLOOM_E2E_SLOW` also stretches every deadline written as `slowed(ms)`. The fixtures, helpers and
specs write all of theirs that way, and `pnpm typecheck` runs `scripts/checkTimeouts.mjs`, which
fails on a bare number given as a deadline there (`node scripts/checkTimeouts.mjs --fix` wraps
them). So a new wait takes its deadline through `slowed()`.

### Whether the Bloom window takes the keyboard: `BLOOM_E2E_DONT_DISTURB`

Where a window goes and whether it takes the foreground are separate. On a developer's machine
the fixture also passes `--dont-disturb`, under which none of Bloom's own windows (the main
window, the splash screen, the Choose Collection dialog, Collection Settings and the other Bloom
dialogs) activates itself or comes to the front, so a run never takes your keyboard; the tests
drive Bloom over CDP, which needs no focus. The exception is a native Windows dialog, a file
picker or a raw message box, which Windows activates whatever Bloom asks; a test must never open
one anyway (see "Writing a test"). On CI (when `CI` is set, as GitHub Actions sets it) the fixture leaves it off, so Bloom
behaves as it does for a user and focus-dependent behavior stays covered. The visual-regression
suite follows the same rule.

| `BLOOM_E2E_DONT_DISTURB` | What happens |
| --- | --- |
| unset | `--dont-disturb` on a developer's machine, off on CI. |
| `0` | Off: Bloom's windows take the foreground, exactly as on CI. |
| `1` | On, even on CI. |

The first launch of a run logs which it chose.

### Whether you hear the run: `BLOOM_E2E_MUTE_AUDIO`

Under `--e2e` Bloom mutes its browsers, so narration, music and videos play without reaching your
speakers. To hear a run, turn that off:

```bash
BLOOM_E2E_MUTE_AUDIO=0 pnpm exec playwright test tests/<file>.spec.ts
```

A Bloom that a test starts without `--e2e` is not muted.

The suite needs a built `Bloom.exe` under `output/{Debug,Release}/{x64,AnyCPU,}/` and the test
inputs at `output/testing-inputs`, fetched by `node build/get-testing-inputs.mjs` at the commit
`build/testing-inputs.pin` names.

To test against your own in-progress input collections instead of the pinned ones, point
`BLOOM_TESTING_INPUTS_DIR` at a checkout of
[bloom-testing-inputs](https://github.com/BloomBooks/bloom-testing-inputs) — the folder that
contains `collections/`:

```bash
BLOOM_TESTING_INPUTS_DIR=D:/bloom-testing-inputs pnpm test
```

Either way the fixture copies the collection before Bloom opens it, so a run never modifies your
inputs.

The same repository carries, under `fonts/`, fonts a test needs installed: `font-chooser.spec.ts`
wants one font of each verdict Bloom gives, and a clean Windows machine has none that Bloom
calls "unknown" and none outside Microsoft's that it calls "unsuitable". The nightly workflow
installs them for its user with `scripts/install-test-fonts.ps1`; if that test tells you your
machine lacks a kind of font, run the same script:

```powershell
powershell src/BloomE2E/scripts/install-test-fonts.ps1
```

## Testing a front-end change

The launched Bloom serves its React UI from the built `output/browser`, so an edit to a `.tsx`
file does not reach a run until somebody rebuilds that bundle. The fixture refuses to launch a
Bloom whose bundle is older than any file under `src/BloomBrowserUI`, or whose `Bloom.dll` is older
than any file under `src/BloomExe`, and its error names the newer file; a run against a stale
build would otherwise fail in exactly the way a real regression does. Rebuild, or, to test the
working tree instead, start a Vite dev server and name its port in `BLOOM_E2E_VITE_PORT`; the
fixture then passes `--vite-port` to Bloom, which loads every React control from the dev server,
and the Edit tab's page loads `bookEdit/editablePage.ts` and everything it imports from there
too, so the fixture skips its check of the bundle's age.

The dev server does not reach two things, and a run that needs either one tests what was last
built:

- **A script that Bloom's C# adds with a plain `AddJavascriptFile("<name>.js".ToLocalhost())`**,
  with no dev-server branch beside it. Bloom serves such a script from `output/browser` whatever
  `--vite-port` says, and with `BLOOM_E2E_VITE_PORT` set nothing checks its age. Today that is
  `bookPreviewBundle.js`, which `Book.AddPreviewJavascript` puts into the Collection tab's book
  preview, page thumbnails and printing, so a change to
  `collectionsTab/collectionsTabBookPane/bookPreview.ts` or what it imports needs a rebuilt bundle.
- **The C#.** The fixture still refuses a `Bloom.dll` that is older than `src/BloomExe`. Rebuild
  it with a plain `dotnet build src/BloomExe/BloomExe.csproj` from the repository root.
  `build/agent-dotnet.sh` will not do, because it builds into its own tree under `output/agent`,
  and the suite launches the `Bloom.exe` in `output/Debug` or `output/Release`. A plain build
  fails with MSB3027 while a Bloom is running from that folder, so stop that Bloom first, or ask
  the developer when it is theirs.

```bash
# In one terminal, in src/BloomBrowserUI. Set PORT as well as --port: the port in
# vite.config.mts comes from process.env.PORT, and --port alone leaves the HMR and
# React-Refresh URLs pointing at 5173, which makes the page fail to load its entry module.
PORT=5173 pnpm exec vite --port 5173 --strictPort

# In another, in src/BloomE2E
BLOOM_E2E_VITE_PORT=5173 pnpm exec playwright test
```

**Use 5173, and set the variable.** The port is not free to choose: the page list and the toolbox
write `http://localhost:5173` into their own imports, so on any other port those two frames load
nothing and come up empty, which reads as the feature being missing rather than as a port
problem. And leaving `BLOOM_E2E_VITE_PORT` unset means the built bundle, however old it is: under
`--e2e` Bloom does not probe 5173 by itself, so a dev server it was not told about is ignored.
Both halves are in AUTOMATION-DEBT.md under "A Vite dev server only reaches the whole UI on port
5173".

So stop a Bloom that is already using 5173 before a run, rather than moving the dev server.

## In CI

`.github/workflows/nightly.yml` runs the whole suite every night against the Release build it has
just made, and reports it as its own check run, "Nightly run: BloomE2E tests". It splits the
suite by spec file into shards (Playwright's `--shard`; the e2e job's matrix sets how many),
each on a runner of its own that makes its own build, because one runner could not fit the whole
suite into the night's job. A shard's tests stop shortly before its job's time limit
(`--global-timeout`, from a deadline set at the job's start), which leaves room for the uploads
after them, so even a shard that runs long uploads its results.
The nightly retries a failed test once (`--retries=1`), in a fresh Bloom, and a shard fails only
when a test fails both times. A run on your machine never retries (`retries: 0` in
`playwright.config.ts`). A test that passed only on its retry is still a failure to fix: the
nightly's Slack report lists it under "Passed only on a retry:", and the nightly-triage skill
records it on a "Nightly Failure" card. `scripts/retriedTests.mjs` finds those tests in the json
reporter's output, because the junit file writes such a test as a plain pass.
A shard with a failing test, or with a test that passed only on its retry, uploads Playwright's
HTML report and traces as the `e2e-report-shard-<n>` artifact; a failed try's evidence is in
`test-results/<test>/`, and its retry's in `test-results/<test>-retry1/`. A manual run of
that workflow can tick this suite alone, which is the quick way to see how a test behaves on the
runner rather than on your machine.

**A test that fails in CI but passes on your machine: check focus first.** On a developer's
machine the fixture launches Bloom with `--dont-disturb`, so its windows never take the foreground
or the keyboard (see "Where the Bloom window goes" above). CI launches it without, because nobody
is at that screen, so there Bloom's windows activate as they would for a user. Anything that
depends on which window is active (a dialog's first keystroke, Enter or Escape right after it
opens, `document.hasFocus()`, focus and blur handlers) can therefore behave differently in the two
places. To run exactly as CI does, turn the suppression off and put the windows where CI puts
them:

```bash
BLOOM_E2E_DONT_DISTURB=0 BLOOM_AUTOMATION_MONITOR=headless pnpm exec playwright test tests/<file>.spec.ts
```

Bloom's windows will then take your foreground while the run goes on. `BLOOM_E2E_DONT_DISTURB=1`
does the opposite, for a CI run that should behave like a developer's.
