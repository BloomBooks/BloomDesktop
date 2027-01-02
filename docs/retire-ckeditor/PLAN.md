# Retiring CKEditor from Bloom's edit mode (BL-6681)

**Status:** Stages 0 and 1 are on `master`. The plan was brought up to date on 2026-12-18 (§0 says
what changed and what comes next; §12 holds the experiments that check it). John answered its
questions on 2026-12-25 and on 2027-01-01, and the answers are decisions 11 to 18 in §10. Two
questions are left, and neither holds up the start of Stage 3: §4.6 says what slice 3.1 asks him
if it finds no case that needs islands, and §10, "Still genuinely open", leaves the lifetime of
the legacy cleanups until Stage 5 lands. Experiments 12.1 to 12.4 are done, and their
results are in the sections that they concern; experiment 12.5 needs a person. Live state is in
[PROGRESS.md](PROGRESS.md).

**How this plan cites code.** It names files and functions, not line numbers: `master` takes about
30 commits a day and a line number is wrong within a week. A few older sections still carry line
numbers from August to October 2026; read those as "near here, at the time".

## 0. Where the project stands (2027-01-01)

### What is done, and on `master`

| What | Where |
| --- | --- |
| **Stage 0**: the behaviour inventory, tests that pin the selection functions, and the seam for keeping the caret through a markup pass (`toolbox/markupSelectionPreservation.ts`) | PR 8153, card BL-16878, merged 2026-09-21 |
| **Stage 1**: one undo stack in the page frame (`bookEdit/undo/`), with the four older undo mechanisms wrapped as legacy providers, and Bloom Tables' structural operations as entries on it | PR 8387, card BL-16900, merged 2026-10-13 |
| Inline (Word-style) image operations are entries on the stack, with redo | BL-16822, merged 2026-10 and 2026-11 |
| Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z go to the stack ahead of CKEditor whenever the next undo or redo is the stack's (`undo/undoKeys.ts`), and typing is undone in time order across text boxes (`undo/ckeditorChanges.ts`) | PR 8629, card BL-16900, merged 2026-11-30 |
| A page is saved from a snapshot that the browser volunteers, without reloading it (`js/pageSnapshot.ts`) | PR 8209, card BL-13502, merged 2026-11-04 |

So the stack that Stage 1 built has now carried real entries (tables, inline images) for two
months, which is what Stage 2 was meant to prove. What the stack still does not hold is typing and
formatting: those are still undone by CKEditor's own history, one history per text box, and the
stack only arbitrates between that history and its own entries (§3).

### What changed around the project since October

- **The e2e suite grew from a handful of specs to about 620 spec files** (`src/BloomE2E/tests`), about 50
  of them about typing, formatting, paste, undo, the reader tools' marks and Talking Book markup.
  In October the plan had to budget for hand-run checks over CDP. Now the suite is the acceptance
  test for the replacement: a Bloom started with the new editor on must pass the same specs (§7).
  The fixture can already start Bloom with an experimental feature on (`--experimental-features`).
- **More code now leans on CKEditor than in October**, each piece a workaround for something that
  CKEditor does to the page: §2.1 lists them. Tables in text (BL-17178, draft PR 8932) is the
  sharpest: CKEditor rebuilds a table when it loads a box, so that work has to hide each table from
  CKEditor behind a placeholder.
- **A second undo engine exists on branches and is not merged**: BL-17020, the "page history"
  (§4.15). It records every change to the page with a `MutationObserver` and replaces the stack
  outright. Its four draft PRs were last touched on 2026-10-31 and conflict with `master` in 39
  files. The comment on BL-6681 of 2026-11-05 expected that work to land first; it has not, and
  `master` has kept building on the stack instead. On 2026-12-25 John decided that the new editor
  records typing on the stack (§10 decision 11).
- **Collection Settings is all React now.** The experimental features have a page of their own
  (`collection/settingsPages/ExperimentalPage.tsx`), so §4.12's instructions for the flag changed.

### What is in progress

| Branch | What | State |
| --- | --- | --- |
| `BL-17003-undo-delete-canvas-element` (John) | Stage 2b: undo deleting a canvas element. Draft PR 8451 | Parked from 2026-10-13 to 2026-12-25. Rebased onto `master` as one commit, pushed on 2026-12-25, and PR 8451 now targets `master`; it waits for John's review (§10 decision 15) |
| `BL-17020-*` (Hatton) | The page history: draft PRs 8520, 8525, 8526, 8527, and the preparation PR 8521 | Not touched since 2026-10-31; not ours to rebase (§4.15). This project redoes the changes of PR 8521 on `master` (§10 decision 13) |
| `BL-17305-undo-pasted-picture` (Greenhouse) | Undo of a pasted picture, through `ImageUndoManager`. PR 9045 | Open, in review; independent of this plan |
| `BL-6681-spike-no-ckeditor` | The experiment branch of §12: a flag that starts the Edit tab without CKEditor, and the throwaway slice of §12.3 | Not for merging, and no PR. Local only: its copy on GitHub was deleted on 2026-12-25, after the CI run of §12.4. It is kept for the hour at the keyboard of §12.5 |

### What comes next

**Stage 3, the replacement itself**, cut into seven slices (§6), each of which merges to `master`
by itself, switched off, after John's review (§10 decision 12). The first slice, 3.0, is the flag
and a measured list of what breaks when CKEditor is not loaded.

**The experiments that check the design are done, except the one that needs a person** (§12).
On 2026-12-25 the throwaway slice of typing and undo (§12.3) showed that selection offsets keep the
caret through the markup pass and that box snapshots on the stack undo typing correctly, and it
found that the new editor must split the text node at the caret before a Backspace or Delete,
as CKEditor does, because an edit inside a Devanagari conjunct goes wrong without the split. On
the same day the whole e2e suite ran on CI with CKEditor not loaded (§12.4): 138 of 624 spec
files failed only without CKEditor, 101 of them behind the guards of slice 3.0. Two failures
that the CI run did not explain were then traced on a developer's machine to one thing that
CKEditor does without being asked: it keeps a filler `<br>` in every empty paragraph (§4.14
item 27). One of the two has a second cause, the attributes that CKEditor sets on every box
(§4.14 item 25). The hour at the keyboard of §12.5 waits for John.

**No slice is started until John says so.** His answers of 2026-12-25 allowed the experiments of
§12.3 and §12.4, and his answers of 2027-01-01 settled the three questions that those
experiments left (§10 decisions 16 to 18). Neither set of answers allowed anything of Stage 3
itself. The next step is his review of the plan as those two experiments changed it (PR 9325);
slice 3.0 follows that review.

## 1. Goals

1. **Remove CKEditor 4** (a 2015-era, hand-patched, 1.5 MB vendored copy) from Bloom's edit
   mode, replacing it with our own code. No replacement library.
2. **Give Bloom one consistent Undo stack.** In August 2026 there were five poorly-coordinated
   undo mechanisms. Stage 1 put one stack in front of them (§3); typing and formatting are the
   part that is still CKEditor's. We want a single, ordered stack covering changes to the current page, **as it is
   currently loaded**: a page change or a same-page reload starts it empty (§4.2, §10 decision 7).
   Priority is on operations that are *hard to reverse by hand* (delete a canvas element) over
   ones that are easy (add a canvas element — just delete it).
3. **Simplify page loading and toolbox init**, most of whose complexity exists only to work
   around CKEditor mutating the DOM asynchronously during startup.
4. Do it in a way that survives **many rebases** over a long calendar period.

Non-goals (out of scope, but the design must not obstruct them): widening undo beyond the current
page, including undoing a page deletion; undo that survives a reload of the same page (§4.2 says
what it would take); undo across a Bloom restart; a rich-text editor usable outside Bloom's edit mode; the C#
multi-format clipboard write that would close BL-16459 (§10 decision 3). **Redo is in scope** — Ctrl+Y only,
no toolbar button (§10 decision 1).

### Target environment

Edit mode runs only in WebView2 (currently minimum 112, `WebView2Browser.kMinimumWebView2Version`).
Raising that minimum is permitted but should stay on **standard** platform APIs, because Bloom
is expected to be ported to a Mac browser component later. Everything this plan needs
(`beforeinput` / `InputEvent.getTargetRanges`, `Range`, `Selection`,
`ClipboardEvent.clipboardData`, `MutationObserver`) is Chrome 60-era or older, so **no version
bump is required**. Recorded here so nobody spends the budget.

## 2. What CKEditor is doing for us today

Bloom does not use CKEditor as a document editor. The `.bloom-editable` divs arrive from C#
already `contenteditable="true"`; the browser does the typing. `CKEDITOR.inline(element)` is
attached (`bloomEditing.ts` `attachToCkEditor`, `BloomField.WireToCKEditor`) for these
services:

| # | Service | Where it's consumed |
| --- | --- | --- |
| 1 | Floating selection toolbar: bold / italic / underline / superscript / text colour / remove-format / hyperlink | `attachToCkEditor` `selectionCheck`, `localizeCkeditorTooltips`, `editMode.less` `.cke_float`, `hideAllCKEditors` (BL-12448) |
| 2 | A text-edit **undo stack** we drive from our own Undo button | `editablePage.ts` `ckeditorCanUndo`/`ckeditorUndo`, `workspaceRoot.handleUndo` |
| 3 | **Paste/drop content filtering** — a strict **allow-list** (`config.pasteFilter`) that keeps users from introducing HTML Bloom's own UI could never create. See §4.8; this is a safety guarantee, not a nicety. | `config.js:119-120`; CKEditor's clipboard plugin also routes **drop** through it |
| 3b | **Paste transforms** — the `paste`/`afterPaste` events themselves | `BloomField.WireToCKEditor` (SFM verse markers, audio-span id regeneration, small-caps preservation, first-`<p>` unwrapping), `bloomEditing.pasteImpl` |
| 4 | `getData()` — "clean" HTML, notably without the ZWSP *filling char* | `EditableDivUtils.doCkEditorCleanup`, `audioRecording.cleanUpCkEditorHtml` |
| 5 | **Bookmarks** (`createBookmarks(true)`) for selection save/restore across DOM rewrites | `toolbox.ts` keystroke pipeline, `readerToolsModel.doMarkup`, `EditableDivUtils.restoreSelectionFromCkEditorBookmarks` |
| 6 | `key` event, to intercept Shift+Enter | `BloomField.WireToCKEditor` → `InsertLineBreak` |
| 7 | `insertText`; `undoManager.lock/save` for atomic multi-step edits | `bloomEditing.cutSelectionImpl`, `pasteImpl` |
| 8 | `change` event, used for the BL-13779 `data-user-deleted` tracking on `bloom-copyFromOtherLanguageIfNecessary` fields | `BloomField.ts:244-252` |
| 9 | `focus`/`blur`, used to juggle qtip z-order between hint tooltips and Source Bubbles (BL-11745) | `BloomField.ts:345-366` |
| 10 | `selectionChange` → `EnsureCaretNotInsideLineBreakSpan` | `BloomField.ts:259-261` |
| 11 | `addCommand`/`ui.addButton` for the **SetupLink** hyperlink button | `BloomField.ts:368-415` |
| 12 | Odds and ends: `autolink` plugin (BL-6845); `disableNativeSpellChecker` → `spellcheck="false"` (BL-12205); `CKEDITOR.dtd.$removeEmpty.span = 0` so empty `span.bloom-linebreak` survives (BL-3009); `removeFormat` with a filter protecting structural spans; colour-palette caching | `config.js`, `attachToCkEditor` |

And one thing it does **to** us rather than for us, which belongs in the same table because the
new editor must decide what to do instead:

| # | Interference | Evidence |
| --- | --- | --- |
| 13 | CKEditor `preventDefault()`s `copy` and `cut` inside a `.bloom-editable` and swallows `paste`, so Bloom's document-level `paste` listener never fires there. Bloom compensates with a **duplicate Ctrl+V `keydown` handler** whose comment says so outright. | `bloomEditing.ts:1752-1770` ("*The pasteHandler does not get invoked … probably because some CkEditor code intercepts it and prevents default*"); recorded again on BL-6681 from the BL-16459 investigation |

### What it costs us

**Startup-race workarounds** — all of these exist *only* because CKEditor mutates the DOM
asynchronously after `CKEDITOR.inline()` returns:
- `toolbox.ts` `doWhenCkEditorReady` / `doWhenCkEditorReadyCore` (~65 lines, with its own
  listener-remover bookkeeping, BL-12381).
- `StyleEditor.AttachToBox`'s `instanceReady` dance (~35 lines) — the format-gear icon must
  wait because CKEditor replaces an empty div's content with `<p><br></p>` and eats the icon.
- `PlaceholderProvider.ts` re-applies placeholder text on `instanceReady`.
- `GamePromptDialog.tsx:422-427` must finish setting content *before*
  `refreshCanvasElementEditing`, "because by the end of the process, the text gets set back to
  what it was".
- `bloomEditing.bootstrap` re-runs `activateLongPressFor` after wiring editors because
  "CKEditor initialization can replace editable nodes".
- `CommonApi.cs:110` — a GET fires during page init "probably hooking up CkEditor, an
  unwanted...".

**Artifact scrubbing**
- ZWSP filling char: `EditableDivUtils.removeTrackedCkEditorFillingChar` (BL-12391, BL-16490),
  called from `showInvisibles.ts` and `toolbox/pageEditingMarkup.ts`; `PublishHelper.cs`.
- `cke_bm_*` bookmark spans: `EditableDivUtils.isNodeCkEditorBookmark` /
  `fixUpEmptyishParagraphs` / `safelyReplaceContentWithCkEditorData`,
  `setCkeditorBookmarkContent` and `cleanUpNbsps` in `toolbox/pageEditingMarkup.ts`,
  `removeCkEditorMarkup` in `jquery.text-markup.ts` and the skip in `readerHighlights.ts`,
  `BookData.IsCkEditorBookmarkSpan` + `NormalizeEditableInnerXml` (BL-16065).
- `cke_*` classes in saved HTML: stripped in the browser by `js/editorChromeCleanup.ts`.
- `data-cke-saved-href`: `HtmlDom.CleanupAnchorElements`.
- `<br>` before `</p>`: `XmlHtmlConverter.cs` regex (BL-2557).
- HTML comments injected on paste: `removeCommentsFromEditableHtml` in
  `toolbox/pageEditingMarkup.ts` (BL-4775).
- Caret normalization suspected in TBT fragment splitting (`Book.cs:1334`).
- `BookProcessor.cs:179-182` strips the `<script>` tag so off-screen page processing works.
- `BloomServer.cs:1041` special-cases `ckeditor/skins/flat/icons`; `ProjectContext.cs:597`
  registers the skin folder.

### 2.1 What has been built on top of CKEditor since October 2026

Surveyed on 2026-12-18. Each of these is code that Stage 3 must give a path without CKEditor, or
that Stage 5 deletes. None of them was in the plan before, and the list will keep growing until
CKEditor is gone, so check `git log -- src/BloomBrowserUI/lib/ckeditor` and a search for
`CKEDITOR` again at the start of each slice.

| Where | What it does | What happens to it |
| --- | --- | --- |
| `js/pageSnapshot.ts`, `EditableDivUtils.copyCkEditorDataToClone`, `js/editorChromeCleanup.ts` (BL-13502) | The save clones the page and copies each live editor's `getData()` into the clone; the `cke_` classes are stripped in the browser now, and `HtmlDom.RemoveCkEditorMarkup` is gone from C#. `onlyPutTextBack` in `pageSnapshot.ts` ignores the text changes that `getData()` makes around the filling character (BL-17292). | With no editors the clone's own HTML is already clean (§4.7). Check that `copyCkEditorDataToClone` does nothing when no box has an editor; delete it and `onlyPutTextBack` in Stage 5. |
| `js/keepTypingWhenCkEditorLoads.ts`, the page-content delay in `attachToCkEditor` (BL-17022, BL-17139) | Keeps text typed while CKEditor is still loading, by marking the caret around CKEditor's rewrite of the box. | Nothing to keep: the new editor attaches synchronously and rewrites nothing. Delete in Stage 5 with its e2e spec `typing-before-ckeditor-is-ready`. |
| `OverflowChecker.ckEditorsStillLoading` (BL-17164) | Waits for every editor's `instanceReady` before checking overflow. It is the fourth copy of the readiness wait, after `doWhenCkEditorReady`, `StyleEditor.AttachToBox` and `PlaceholderProvider`. | Already answers "none loading" when CKEditor is absent. Delete in Stage 5. |
| `js/translationGroupLanguages.ts` `setUpBoxesBuiltAfterLoad` (BL-17105) | One setup for a text box added after page load; it calls `attachToCkEditor`. That makes four call sites: `bootstrap`, `CanvasElementManager.addEventsToFocusableElements`, this, and `imageDescription.tsx`. | No edit: the dispatch goes inside `attachToCkEditor` (§5.7). |
| `js/inlineImages.ts`, `js/inlineImageInteractions.ts`, `js/inlineImagePaste.ts` (BL-16822, BL-17014) | Pictures inside the text. They strip `data-cke-*` attributes, keep the picture's selection class out of CKEditor's undo snapshots, reset CKEditor's undo history after each picture change (`restartTypingHistories`), read `CKEDITOR.plugins` unguarded, and take a picture paste in the capture phase ahead of CKEditor. | A picture in the text is an *island* for the new editor (§4.6): typing undo must put the same node back, formatting and paste must go round it. `restartTypingHistories` has nothing to reset once typing is on the stack. That changes what a user sees: on `master`, typing that was done before a picture change cannot be undone, and with typing on the stack Ctrl+Z will walk back through typing and picture changes in the order in which they were made (§12.3). The specs that assert the old limit get new expectations in slice 3.2 (§6). |
| `js/tableEditing.ts` (BL-16818, BL-17337) | Attaches CKEditor to each cell of a Bloom Table and orders the attach against undo recording. | Cells attach through `attachToCkEditor` like any box. |
| `tablesOutOfCkeditor.ts` (BL-17178, **not merged**: draft PR 8932) | Hides each table in a text box from CKEditor behind a placeholder, because CKEditor rebuilds a table when it loads the box and the cells' text is lost. | With the new editor a table in the text is an island like a picture, and needs no placeholder. If BL-17178 merges first, its placeholder code is a Stage 5 deletion. |
| `EditableDivUtils`, about 135 lines (BL-17288) | Keeps the split that CKEditor makes in the text node at the caret, which editing a Devanagari conjunct needs. CKEditor makes that split in two places: in its bookmark, and in its key handler, which splits the text node at the caret before every Backspace and Delete. | **Port.** Selection offsets (§4.3) make no split, and the experiment of §12.3 showed that the edit of BL-17288 goes wrong without one. So `mergeAdjacentTextNodes` and `caretSplitToKeep` stay after Stage 5, apart from their handling of CKEditor's filling character, and the new editor makes the split itself (§4.3). The comment on `caretSplitToKeep` says that backspacing inside a word leaves the split; it is CKEditor's key handler that leaves it, and slice 3.2 corrects the comment. `devanagariConjunctTyping.browser.spec.ts` is the test on `master`; the spike branch's `spike-devanagari-caret.spec.ts` and `devanagariOffsetAnchors.browser.spec.ts` are the models for slice 3.2's tests. |
| `decodableReaderTool.tsx`, `LeveledReaderToolControls.tsx` (BL-16916) | Work around CKEditor locking the selection when the box loses focus, which made the caret jump. | Moot without CKEditor; `reader-tool-keeps-caret.spec.ts` says whether anything is left. |
| `bloomEditing.ts` `afterCommandExec` list, and a patch to `lib/ckeditor/plugins/colorbutton/plugin.js` that fires `bloomTextColorApplied` (BL-17304) | Repaint the reader tools' marks after each formatting command. This is the only change under `lib/ckeditor/` since 2026-08-01. | `inlineFormat.ts` commands call `updateMarkupAfterEditorAction` themselves. |
| `js/ckeditorToolbarPlacement.ts` (BL-17442), `CanvasElementClickOutside.ts` (BL-17205), `markupSelectionPreservation.ts` (BL-17244) | Place the selection toolbar, count a click on it as inside the canvas element, and keep the canvas element selected through the bookmark pass. | `FormatToolbar.tsx` needs the same three behaviours; their e2e specs are `canvas-bubble-toolbar-at-page-top`, `canvas-bubble-text-formatting` and `canvas-selection-survives-markup-pass`. |
| `undo/ckeditorChanges.ts`, `undo/changeOrder.ts`, `undo/undoKeys.ts`, the CKEditor and reader-tools providers in `undo/legacyUndoProviders.ts` (BL-16900) | Order CKEditor's per-box typing history against the stack's entries, and route the undo keys between them (§3). | All of it exists only because typing is not on the stack. Stage 3.2 bypasses it with the flag on; Stage 4 keeps it for the `old-text-editor` path only, and Stage 5 deletes it. |
| `lib/errorHandler.ts` (BL-16587) | Swallows an error from CKEditor's `resourceManager.load`. | Stage 5 deletion. |
| `src/BloomE2E/helpers/selectionToolbar.ts`, `undo.ts`, `canvasElements.ts`, `ckeditorStartup.ts`, `inlineImages.ts` (`blockCkeditorCanUndo`) | The e2e helpers read `CKEDITOR.instances` or a box's `bloomCkEditor`, wait for editors, and find the toolbar by its `cke_` classes. One spec, `reader-tool-keeps-caret`, reads `bloomCkEditor._.savedSelection` itself. | Each helper gets a path for the new editor in the slice that replaces what it drives (§7), and that spec's read moves into a helper. The helpers are then the one place where the suite knows which editor is in use. |

## 3. Undo as it is on `master` today

One stack, `theOneUndoStack` (`undo/UndoStack.ts`), lives in the page frame and is set up on each
page load (`undo/pageUndo.ts`). Everything that asks for an undo goes through it. It holds entries
of its own, and it consults four older mechanisms, wrapped as *legacy providers*
(`undo/legacyUndoProviders.ts`), for the changes that are not entries yet.

| What is undone | How | Redo |
| --- | --- | --- |
| A Bloom Table's structural operations | Entries on the stack (`undo/tableUndo.ts`), each asking the bloom-table library to undo it | No (§10 decision 8) |
| Inline image operations (insert, delete, dock, move, resize, change picture) | Entries on the stack (`js/inlineImages.ts`), holding the pictures' markup in every language's box before and after | Yes |
| Anything wrapped in `runUndoable` | One compound entry of everything pushed inside it (§4.13) | If every part can |
| **Typing, formatting, cut and paste in a text box** | **CKEditor's own history, one per box**, through the `ckeditor` provider. `undo/ckeditorChanges.ts` listens to each editor's `change` event to know which box was typed in last and when, on a counter shared with the stack's entries (`undo/changeOrder.ts`), so "add a table row, then type" undoes the typing first. | CKEditor's own, per box |
| Typing while a reader tool's markup is on | The reader tools' own history of `{html, text, caretOffset}` per box (`readerToolsModel`), through the `toolbox` provider. It comes before CKEditor's on purpose. | Its own |
| A picture's file, copyright or crop | `ImageUndoManager`, through the `image` provider | No |
| Change Layout mode | Origami's stack of jQuery `clone(true)` copies of `.marginBox`, through the `origami` provider | Its own |

**Who gets the keys.** The Undo button reaches the stack from C# (`topBarButtonClick("undo")` in
the page frame), and C# polls `canUndo()` for its enabled state. There is no Redo button. Ctrl+Z,
Ctrl+Y and Ctrl+Shift+Z are taken by `undo/undoKeys.ts`, a capture-phase listener on the page's
document that runs before CKEditor's. It takes Ctrl+Z when the next undo is one of the stack's own
entries, or is typing in a box other than the focused one; it takes the redo keys when the stack
can redo and the focused box's CKEditor cannot. Otherwise it leaves the key alone, and then
CKEditor undoes typing in the focused box. It always leaves the keys to origami in Change Layout
mode, to the reader tools in a text box while one of their markup tools is on, and to a form field.

So the user now sees one order of undo across tables, pictures and typing. But it is held together
by arbitration between histories that know nothing of each other, and each new feature that
changes a text box from outside has had to add its own repair: a picture change resets the typing
history of every box in its group (`restartTypingHistories`), a table undo that rebuilds a cell
leaves that cell's editor out. That arbitration is what Stage 3.2 removes, by making typing an
entry like any other.

**Still not undoable:** deleting a canvas element (Stage 2b, parked), moving or resizing one,
Format dialog changes, Talking Book's splitting, most toolbox operations.

**The browser's own undo is still there underneath.** Chromium keeps a history for every
`contenteditable`, fed by plain typing and by every `document.execCommand` call in Bloom. CKEditor's
undo plugin is what keeps Ctrl+Z from reaching it inside a box. The experiment of 2026-12-18 (§12)
showed it plainly: with CKEditor not loaded, Ctrl+Z after a cut or an underline is carried out by
Chromium, and the e2e test of exactly that (Test Case 380) passes. That history knows nothing of
the stack, so the new editor has to fence it off (§4.4).

**Two defects of the reader tools' history, found on 2026-09-07 and not re-checked since:** its
snapshots can hold one of CKEditor's bookmark spans, which an undo then puts into the book; and
with a reader tool on, Ctrl+Z ran both its undo and CKEditor's. Stage 3.2 removes that history, so
neither was filed.

## 4. Design decisions

### 4.1 Undo entries: snapshots by default, checked before they undo

Two architectures were considered: a command/inverse-op stack (precise, memory-light, but every
operation must be taught to undo itself) and a snapshot stack (uniform, covers operations
nobody enumerated). **Use snapshots as the default entry type, with inverse-op entries where a
snapshot is too blunt.**

```ts
export interface IUndoEntry {
    label: string;                  // "Delete canvas element" — tooltips, logging
    kind: "pageSnapshot" | "subtreeSnapshot" | "custom";
    undo(): void | Promise<void>;
    redo?(): void | Promise<void>;
    prepareRedo?(): void;           // capture the "after" state just before undo (below)
}
```

Two rules for writing an entry (also in `undoTypes.ts`, where entries are defined):

- **Check before undoing.** Many changes to a page will stay unrecorded for a long time: moving
  and resizing canvas elements, Format dialog changes, Talking Book's sentence splitting, game
  tool settings, and until Stage 3 all typing. Any of them can leave the page in a state an older
  entry does not expect. So before reversing its change, an entry checks that what it changed is
  still the way it left it, for instance by comparing the affected element's HTML with what the
  change produced. On a mismatch it throws rather than applies; the stack then discards itself
  (§4.13), so the user loses undo rather than having the page damaged. Keep entries narrow (one
  text box, one canvas element) so that unrecorded changes elsewhere cannot invalidate them, and
  so the check only has to cover that spot.
- **Prefer data that would survive a reload, but do not insist.** The stack dies with the page
  frame (§4.2), so an entry may hold references to the page's elements, ranges, or closures over
  page objects. But where it costs little, capture state as data (HTML strings, structural
  positions) and find the target again inside `undo()`. Then letting undo survive a same-page
  reload later (§4.2) would not mean rewriting the entry. Where holding a reference is clearly
  simpler, hold it, and say so in a comment where the entry is built, so the cost of changing
  course stays visible.

Bound the stack by **entry count** (~50). Skip byte accounting until something proves it
necessary; 50 page-HTML strings is single-digit MB worst case.

**The limit stays 50 once typing is on the stack, for entries of every kind** (§10 decision 16,
John's on 2027-01-01). The limit was sized for page snapshots. On `master` the stack keeps
50 entries (`kMaxUndoEntries`) and typing is not among them. From slice 3.2, each typing step
will be an entry, and a typing step ends at every pause of a second, every arrow key and every
click that moves the caret (§4.6). Fifty typing steps can therefore be a minute or two of careful typing, after which
the oldest typing can no longer be undone, and John accepted that. The other choices were to
raise the limit, or to count typing entries apart from the other entries; neither is planned.
A typing entry is small: in the experiment of
§12.3, the snapshot of a box of 1,450 characters was 1,500 to 4,800 characters of HTML. The
concern came from reasoning and not from a run: no run of §12.3 reached the limit, and item 11
of the checklist of §12.5 lets a person see the limit at work.

**Redo is in scope (§10 decision 1), so the stack is index-based, not pop-based.** Keep `entries[]` plus a
`currentIndex`: undo steps the index back, redo steps it forward, and any new push truncates
everything above the index (so typing after an undo discards the redo branch — standard, expected
behaviour). Two things keep the cost genuinely small:

- **Capture the "after" state lazily, at undo time**, not at commit time: when undoing a snapshot
  entry, first capture the *current* state as that entry's redo state, then restore the before
  state. So nothing extra is paid on the common path — every typing transaction — and the cost
  falls only where the user actually undoes. Not a new idea: `origamiUndo` already does exactly
  this (`origami.ts:288-292` stashes a fresh clone before decrementing).
- **`redo?()` stays optional, so Redo can arrive per entry kind.** An entry without it acts as a
  floor — `canRedo()` is false when the next entry can't redo.

`canUndo()` must stay **synchronous and cheap** — C# polls it on a timer
(`WebView2Browser.cs:963-996`, with a reentrancy guard that returns `true` on overlap). A
`canUndo` that walks entries or touches layout will make the Undo button flicker.

### 4.2 The stack lives in the page frame, and dies with it

`theOneUndoStack` lives in the **page** frame and is set up when each page loads
(`bookEdit/undo/pageUndo.ts`, called from `editablePage.ts`). So undo covers the page **as it is
currently loaded**: changing page, or anything that reloads the same page, starts with an empty
stack. The page frame is also where the Undo button lands (C# calls `topBarButtonClick("undo")`
there), where Ctrl+Z and Ctrl+Y arrive, and where every mechanism the stack arbitrates lives. The
workspace frame's `canUndo()`, which C# polls, and `handleUndo()` just ask the page frame.

This is what the old Undo already did: every pre-existing mechanism dies with the page frame. It
rules out undoing a page deletion, which would have to outlive the page (§10 decision 7).

**Things that reload the current page**, and so empty the stack, without changing page (traced
2026-10-06, before BL-13502 stopped a save from reloading the page, so trace again before relying
on any one of them): leaving Change Layout mode; choosing
a different layout for the page, or switching it to or from a custom layout; importing a video;
turning a canvas text box into a read-only data field; the image copyright and credits dialog,
including "copy to all images"; the book's copyright and license dialog; opening the AI Image
Editor; the topic chooser; Book Settings; changing the content languages; page size or
orientation; moving a page in the page list; the book's files changing outside Bloom; Report a
Problem. Changing the UI language, and some theme changes, reload the whole Edit tab. None of
these is undoable, and each discards the undo history of the page before it, as it always has.

**What undo across a same-page reload would take**, if it is ever wanted (most likely first for
leaving Change Layout mode): the history must survive the reload (the stack back in the workspace
frame, or its entries saved and restored); its entries must find their targets on the rebuilt
page (the data preference in §4.1); and the history must stay continuous, so every reload that
changes the page must itself become an entry, backed by C# keeping the page's HTML from before the
change, whose undo restores that HTML and reloads. That last part is the hard one, and costs the
same wherever the stack lives.
### 4.3 Selection offsets, not DOM bookmarks

Avoiding CKEditor-style bookmark spans is realistic, but be honest about what exists: Bloom has
the **consume** side (`EditableDivUtils.makeSelectionIn`, which already takes a `divBrCount` for
disambiguating around `<br>`s) and a partial **capture** side
(`getElementSelectionIndex`, `editableDivUtils.ts:30-46`, which returns only a character offset
and resolves the editable via `$(anchorNode).closest("div")`). Nothing on `master` computes, on
capture, the counts that the record below holds: in-tree callers pass `-1` for `divBrCount`
(`readerToolsModel.ts:587-592`). **The capture function is new code and needs hard testing.**

```ts
/** One end of a selection, as counts of what comes before it in the text box. */
export interface IPointOffsets {
    textOffset: number;         // characters of text content before the point
    atomCount: number;          // "atoms" before the point: paragraph starts, <br>,
                                // span.bloom-linebreak, and elements that are not editable
    atStartOfTextNode: boolean; // tie-break at a node boundary
}

/** A selection in one text box. A caret has the same anchor and focus. */
export interface ISelectionOffsets {
    editable: IEditableLocator; // structural: page-relative index, or translationGroup index + lang
    anchor: IPointOffsets;      // the end where the selection began, as in the DOM's Selection
    focus: IPointOffsets;       // the end that moves when the user extends the selection
}
```

**The names.** This plan calls the saved record of a selection its *selection offsets*, and one
end of it a *point*. "Anchor" and "focus" keep the meaning that they have in the DOM's
`Selection`: the anchor is the end where the selection began, and the focus is the end that
moves. The record holds its two points under those names, and not as a start and an end, so that
a selection that was made backwards is put back backwards, and Shift+arrow goes on moving the
same end. The throwaway slice of §12.3 used these names (`ISelectionOffsets`, `IPointOffsets`,
`captureSelectionOffsets` and `restoreSelectionOffsets` in `selectionOffsets.ts`), and it put a
selection back from its anchor to its focus (`setBaseAndExtent`). The results in §12.3 name no
test of a selection that was made backwards, so `selectionApi.ts`'s specs include one (slice
3.1).

Locate the editable **structurally**, not by `id`: ordinary `.bloom-editable` divs have no
`id` (only the talking-book tool assigns them, `audioRecording.ts:1380, 3681`), and after a
restore or reload the element object is new anyway.

**A point counts characters and "atoms", because characters and line breaks alone do not place
every caret.** With a count of characters and a count of `<br>` elements, the end of one
paragraph and an empty paragraph after it have the same counts, and so have the two sides of a
picture in the text. The throwaway slice of §12.3 therefore recorded, for each end of the
selection, the characters of text before it and the atoms before it, where an atom is a
paragraph start, a `<br>`, a `span.bloom-linebreak` or an element that is not editable, with a
flag for the start of a text node. That form passed the e2e tests of paragraphs and of pictures
in the text. The form with characters and `<br>` counts alone was not tried, so the case against
it is reasoning and not a measurement, and `selectionApi.ts`'s specs include the two cases
(slice 3.1). The slice wrote its capture and its restore as new code, about 200 lines
(`selectionOffsets.ts` on the spike branch), which is the size to expect for `selectionApi.ts`.
It did not try `makeSelectionIn` and `getElementSelectionIndex`, which record a caret as one
character count, so whether those two functions could have done the work is not known.

Why this beats bookmarks — and the case got **stronger** while this plan was being written.
Originally: the bookmark approach's own documented bug is that inserting a marker mid-word makes
the markup routine see `"hous"`-marker-`"e"`, so reader markup is temporarily wrong while you fix
a letter. Selection offsets don't perturb the DOM, so dropping bookmarks fixes that, and it
deletes the whole `fixUpEmptyishParagraphs` / `safelyReplaceContentWithCkEditorData` /
`setCkeditorBookmarkContent` / `cleanUpNbsps`-bookmark-emptying family plus the `cke_bm_`
scrubbing on the C# side.

**Then BL-16558 landed on master (2026-08), and it raises the stakes.** The decodable and leveled
reader tools no longer rewrite the DOM to show violations at all: they paint with the CSS Custom
Highlight API — `::highlight()` pseudo-elements over **live `Range` objects**
(`bookEdit/js/textHighlightManager.ts`, `readerHighlights.ts`, styles at `editMode.less:1074-1100`).
Talking Book's current-sentence highlight works the same way (`editMode.less:1145`). The
consequence, which BL-16558 had to fix for `cleanUpNbsps`, is general:

> **Any code that rebuilds an editable's text nodes silently collapses every live Range pointing
> into them, and the highlights vanish.**

That makes DOM-mutating bookmarks actively hostile to the current architecture, not merely
inelegant — inserting and removing marker spans around the caret is exactly the kind of node
churn those Ranges cannot survive. It also imposes a new obligation on *our* work; see §4.11.

**One thing that the bookmark did must be kept: the text node is split at the caret.** Chromium
does not leave a caret inside a grapheme cluster, except at the end of a text node, so an edit
inside a Devanagari conjunct needs a text node to end at the caret (BL-17288). On `master`
CKEditor makes that split in two places: in its bookmark, and in its key handler, which splits
the text node at the caret before every Backspace and Delete. Selection offsets add no element
to the box, but they make no split either. In the experiment of §12.3 the edit of BL-17288 went
wrong with selection offsets alone, and came out right, with the same text nodes as CKEditor
leaves, once the slice made the split itself. So the new editor splits the text node at the
caret in two places:

- **before a Backspace or Delete lands.** This split is what made the edit of BL-17288 pass in
  the running Bloom;
- **after it puts the caret back from selection offsets in a box that was rewritten**, where
  `EditableDivUtils.caretSplitToKeep` says that typing needs the split. This split was shown to
  work only in plain Chromium (`devanagariOffsetAnchors.browser.spec.ts` on the spike branch).
  No tool rewrote the box during the edit in the running Bloom, so the split after a restore is
  not yet tested there, and slice 3.2 tests it.

`mergeAdjacentTextNodes` and `caretSplitToKeep` are therefore kept after Stage 5, apart from
their handling of CKEditor's filling character (§2.1).

**When nothing can rewrite the box, the markup pass records no selection offsets.** `master` already skips
the bookmark when no tool is running and the box needs no cleanup (`boxMightBeRewritten` in
`saveSelectionForMarkup`), and the new editor keeps that rule. With a reader tool open, the
caret is saved and restored after every key; with selection offsets that costs one walk of the box
for each key and changes nothing in the box. The first change of PR 8521 (§6, "Preparation from
PR 8521") will remove even that walk for the reader tools. The experiment of §12.3 ran without
that change and every test of the caret that ran passed, so slice 3.2 does not depend on it.

**Selection offsets must cover a selected range, not just a caret.** Three consumers need a range: undo,
which restores the selection each step had, so undoing bold re-selects the text (§4.14 item 20);
the colour dialog, which runs in the workspace frame and must apply to the selection the user made
before it opened; and the SetupLink hyperlink dialog, which relies on the range surviving a dialog
(`BloomField.ts` `setupHyperlink`). So the record holds two points, the anchor and the focus,
each in the form above. For
the *snapshot* case there's a simpler trick: inject start and end markers into the captured HTML
**string** (not the live DOM, so none of the bookmark downsides apply) and strip them on restore.
Offsets then only have to serve the toolbox-markup case and the dialogs.

### 4.4 Build on `beforeinput`, and fence off native undo

For the new editor the modern primitive is `beforeinput`/`input` (with
`InputEvent.getTargetRanges()`), not `keydown`/`keypress`. It fires uniformly for typing, paste,
drop, IME commit, autocorrect **and the browser's own undo**, and `inputType` says which. That
gives one place to open typing transactions, one place to substitute our own DOM op, and
correct behaviour under composition (suspend DOM meddling between `compositionstart` and
`compositionend`) — important for the languages Bloom serves, and an area where the current
`keydown` code has had trouble (BL-3900, BL-5215 with longpress).

**`beforeinput` opens a typing transaction, but it cannot close one alone.** In the throwaway
slice of §12.3, closing a transaction by the rules of §4.6 took these listeners as well:

- `keydown` on the box: for the caret keys, for keys with Ctrl or Alt, and for Shift+Enter, where
  Bloom's own handler inserts the line break and the browser sends no `beforeinput` (§12.2);
- `input` on the box: to learn whether a Backspace or Delete changed anything, because one that
  changes nothing must not end the step;
- `mousedown` and `mouseup` on the document: because a click that moves the caret ends the step,
  and a click that does not move the caret keeps the step open;
- `focusout` on the box, and `blur` on the window;
- `compositionstart` and `compositionend` on the box.

Each of these listeners serves a rule that a test of `undo-typing.spec.ts` asserts, and those
tests passed with all of the listeners in place (§12.3). The listeners were not removed one at a
time to see each test fail, so that every one of them is needed is not yet tested.
`typingTransactions.ts` (slice 3.2) starts from this list.

**Native undo does not go away when CKEditor does.** Plain typing in a contenteditable feeds
Chromium's own undo stack, and today CKEditor's undo plugin is what intercepts Ctrl+Z inside a
box. If native undo ever fires, the DOM changes outside our stack and the two histories
diverge. So the new editor **must** intercept `beforeinput` with `inputType`
`historyUndo`/`historyRedo`, `preventDefault()`, and route to the shared stack; that includes
Ctrl+Shift+Z, which is Redo today alongside Ctrl+Y (§4.14 item 23). This is
correctness, not polish, and it is the replacement for `BloomField.PreventRemovalOfSomeElements`'s
`document.execCommand("undo")` too: block any `delete*` whose `getTargetRanges()` covers a
`.bloom-preventRemoval` element, rather than letting the deletion happen and undoing it.

### 4.5 Own the inline-formatting engine; stop using `execCommand`

Bold/italic/underline/superscript/colour/remove-format become a pure DOM function over a
`Range` (`inlineFormat.ts`) rather than `document.execCommand`. Reasons: `execCommand` is
deprecated; it is inconsistent between engines (`BloomField.InsertLineBreak`'s comment
documents exactly this biting Bloom during the WebView2 migration); and it silently writes to a
browser undo stack we can't inspect — one of the five mechanisms we're eliminating. A pure
function is also the most testable piece of this project.

For colour, use Bloom's **existing** `colorPickerDialog` (already exposed cross-frame as
`workspaceBundle.showColorPickerDialog`) instead of CKEditor's `colorbutton` panel. That is a
UX improvement, and it deletes the palette-caching hack and the `labelForDefaultColor`
plumbing in `attachToCkEditor`.

### 4.6 Typing transactions: one entry per burst of typing, a snapshot of one box

One undo entry per keystroke is useless, so typing is grouped into *transactions*. A transaction
opens at the first `beforeinput` that will change a text box. It closes at a pause of about a
second, at a Backspace or Delete that follows typing (typing that follows a delete joins the
delete's step), at the key that types after an Enter at
the end of a line, at a key or a click that moves the caret, at a key with Ctrl or Alt, when the
focus leaves, at the end of a composition, and at any command that is not typing. A word
boundary does not close a transaction: a run of typing is one step however many words it has,
and an Enter at the end of a line belongs to the step before it. A transaction that leaves the
box as it found it records nothing (§4.14 item 22; item 21 says where these rules differ from
CKEditor's).

**Take the grouping rules from BL-17020 rather than deriving them again.** That branch measured in
Edge how Chromium groups its own typing undo and wrote the rules down
(`docs/undo/TYPING-STEPS.md` on `origin/BL-17020-replace-undo`), and its `TypingRun`
(`pageHistory/pageHistoryInput.ts`) implements them from `keydown` and `beforeinput`, with the
input method cases (keyCode 229, `compositionend`). Users' sense of what one Ctrl+Z takes back
comes from Chromium, so those rules plus the one-second pause are the target, whichever undo
engine ends up holding the entries (§4.15). The rules of the paragraph above are those rules.
The throwaway slice of §12.3 followed them, and 11 of the 12 tests of BL-17020's
`undo-typing.spec.ts` passed against it; the twelfth asserts an API of BL-17020's engine. Two of
those tests, "60 characters are one step" and the one that makes each line with its Enter a
step, would fail by their own assertions if a transaction closed at each word. That second
statement is reasoning: no run closed a transaction at a word boundary. §4.4 lists the listeners
that closing a transaction by these rules took.

**What an entry holds: a snapshot of the one `.bloom-editable`, with islands.** When a transaction
opens it captures the box's content as an HTML string, with the selection written into the string
as two markers (§4.3). Undo first captures the box as it is now, for redo (§4.1), then puts the
earlier content and selection back. Nothing outside the box is touched, so no page setup has to
run again (§4.11 Tier 1).

A plain `innerHTML` snapshot would be wrong for the things that now live inside the text and are
more than text: a picture in the text (BL-16822) and, when BL-17178 lands, a table in the text,
whose cells are text boxes with editors, handlers and observers of their own. Restoring those from
a string is expected to give dead copies; for pictures no test has yet shown it ("Before islands
are built", below). So the snapshot treats every `contenteditable="false"` element
directly inside the box's text as an **island**: the string holds a placeholder in its place, and
the entry keeps the live element itself. A restore parses the string and puts a live element back
at each placeholder, so whatever is attached to it survives, and an island that the typing
deleted comes back as the object it was. This is the place where an entry holds references and
not data (§4.1's second rule), and the code that builds the entry says so.

**Which element goes back at a placeholder: the one in the box now, and the kept one only when the
box has none.** An island's own undo may replace its element. The pictures' does: on `master`,
`restoreInlineImageGroupState` (`js/inlineImages.ts`) removes every wrapper and builds new ones
from the recorded markup. So after "type beside a picture, resize the picture, undo the resize",
the element that the typing entry kept is detached and still has the resized size, and putting it
back would undo the picture's undo. The placeholder therefore records the island's id as well (a
picture in the text has one, `getInlineImageId`; a table in the text gets one under the same
rule), and a restore looks in the box first: an island with that id that is in the box now is the
one that moves to the placeholder, in whatever state its own history left it. The kept element is
used only for an id that the box no longer holds, which is the island that this entry's own edit
deleted. Undo runs newest first, so by the time this entry is undone every later change to that
island has been undone, and the kept element is in the state the entry left it in. An island kind
whose element has no id may not go inside a text box. `boxSnapshot`'s tests include this sequence
in both directions (undo the resize then undo the typing; redo the typing then redo the resize),
and the typing that deletes a picture which an earlier entry resized.

**Before islands are built, find the case that fails without them.** The throwaway slice of
§12.3 had no islands: it restored a box from a plain HTML string, pictures included. The seven
tests of `inline-images-undo-keyboard` that passed against it select a picture, resize it and
undo the resize after such a restore. So nothing in today's e2e suite shows that a picture which
was restored from a string is a dead copy: either the pictures' handlers are not on the
pictures' own elements, or the suite does not cover what such a restore kills. That result is an
absence of failure and not a proof. So the first work on `boxSnapshot.ts` (slice 3.1) is to find
a case that fails when a box that holds a picture is restored from a string, and to make that
case a test. Tables in the text (BL-17178) are not on `master` and were not tested. If no failing
case can be found for pictures, whether islands wait for tables in the text is a question for
John, because §10 decision 9 says that typing entries have islands.

**These entries do not compare the box with what they left before undoing** (§4.1's first rule).
Replacing the whole content of one box is valid whatever the box holds now, and several things
change a box after a transaction closes without being recorded: Talking Book's sentence markup,
which arrives asynchronously, the non-breaking-space cleanup, Show Invisibles. A strict comparison
would throw the whole history away after nearly every sentence typed with the Talking Book tool
open. The entry checks only what a restore depends on: the box is still in the page, and every
island that its placeholders name is either in this box or is the kept element of an island that
the entry's edit deleted, and is in no other box. If either fails it throws, and the stack
discards itself (§4.13).

**After a restore**, the entry does what the keystroke pipeline does after typing: it asks the
toolbox to repaint the reader tools' and Talking Book's highlights
(`updateMarkupAfterEditorAction`; the Ranges they are painted over died with the old text nodes,
§4.11), runs the overflow check and a canvas element's auto-height, and reports the change to
whatever `BloomTextEditor.ts` tells of changes (BL-13779). The save needs no call: the page's
`MutationObserver` (`js/pageSnapshot.ts`) sees the restore as it sees typing.

**Other commands use the same entry.** A format command, a paste, a cut, a drop within a box and a
key command that edits (Enter, a block join) each close the open transaction and record one
snapshot entry of their own for the box, so there is one kind of entry for everything that changes
a text box, and one restore path to get right.

### 4.7 `getData()` replacement

Once CKEditor is gone there is no filling char, no bookmark span and no injected comment, so an
editable's "clean HTML" is `div.innerHTML` plus a small normalizer (`getCleanHtml`). That one
fact deletes services 4 and 5 above and most of the artifact-scrubbing list.

The normalizer has one job that the follow-up to §12.4 measured: it takes out the filler `<br>`
that the editor keeps in each empty paragraph, and it writes a box that holds one empty
paragraph as an empty box (§4.14 item 27). Without that, a page that nobody edited is saved
differently from how `master` saves it. So the save path uses `getCleanHtml` from slice 3.2 on,
when the flag is on.

### 4.8 Paste and drop sanitizing is a safety guarantee — default-deny

**This is the requirement most likely to be lost by accident**, because CKEditor provides it in
one config line and its absence is invisible until a user pastes a table into a book. State it
plainly:

> The user must not be able to introduce HTML structures that Bloom's own UI could not have
> created. Tables, `div`s, `iframe`s, images, ids, classes and arbitrary span styles pasted from
> a web page are hard or impossible to edit or delete through Bloom's UI, and may not survive
> Bloom's own processing.

There is a second rationale already written into `config.js:107-112`, worth preserving because
Stage 5 deletes that file:

> *"…by letting people paste things that cannot be duplicated by a user doing a translation, are
> we leading people to expect formatting in Bloom that translators will not actually be able to
> replicate? Therefore for now we're limiting pasting to things that a translator could also
> do."*

Four things the new `pasteSanitizer.ts` must get right:

1. **Allow-list, not deny-list.** Today's whole permitted vocabulary is
   `p br em i strong sup u; b{font-weight}; a[!href]; span{font-variant,color}` — everything
   else is dropped, attributes included. Reproduce that shape: enumerate what's allowed and
   discard the rest, so a tag nobody thought of fails closed. Note the two annotations carry
   real history and are in tension: BL-4775 removed `span` entirely ("so that you can't paste
   spans"), then BL-12357 had to allow `span{font-variant,color}` back for small caps and text
   colour. The sanitizer is where that tension lives; don't loosen either without reading both
   tickets.
2. **Sanitize on the boundary only, never as a DOM invariant.** CKEditor sets
   `config.allowedContent = true` *and* a restrictive `pasteFilter`, and the split is
   deliberate: the first attempt at BL-3899 (duplicate ids from pasted divs) filtered *all*
   content and broke BL-3976. Bloom's own code legitimately writes markup the sanitizer would
   reject — `audio-sentence` spans with ids, `bloom-linebreak`, canvas elements. So the filter
   applies to incoming clipboard/drop payloads and nothing else.
3. **Cover `drop`, not just `paste`.** Verified: CKEditor's clipboard plugin attaches its own
   `drop` listener and routes drops through the *same* filter as pastes
   (`ckeditor.js:622`, `attachListener(…"drop"…)` → `{dataTransfer, method:"drop"}`). Bloom's
   only drop handling of its own is for internal canvas-element drags via a custom
   `text/x-bloom-canvas-element` type (`CanvasElementManager.ts:2069-2088`), which does nothing
   for externally-dropped HTML. **So this protection is currently invisible and would disappear
   silently.** The new editor must handle `drop` (or `beforeinput` with
   `inputType: "insertFromDrop"`) through the same sanitizer as paste.
4. **Rich formats other than `text/html`.** Chromium normalizes Word/RTF clipboard content to
   `text/html` before it reaches the page, so one HTML sanitizer should cover those flavours —
   but *verify* rather than assume, and decide explicitly what to do when only `text/rtf` or an
   unknown flavour is on offer (recommended: fall back to `text/plain`, never attempt to parse
   an unknown format).

§4.14 items 13–19 add the details of what CKEditor's filter and paste pipeline actually do, which
the sanitizer and the paste handler must reproduce: content copied within the same page session is
not filtered, disallowed blocks become paragraphs rather than vanishing, pasted HTML is
normalized, and pasted blocks merge into the current paragraph.

Because its absence is silent, this needs **adversarial tests**, not just happy-path ones: paste
a table, a nested `div`, an `iframe`, a `<script>`, an `<img>`, a styled `<span>` soup from a real
web page, and a block copied from another Bloom book (the BL-3899 duplicate-id case) — and drop
each of those too. Every one of these belongs in the Stage 0 inventory with an expected outcome.

### 4.9 Clipboard ownership — the requirement BL-6681 actually records

BL-6681's most load-bearing content today is a 2026 comment from the BL-16459 investigation,
which names the question a replacement must answer:

> Can Bloom supply the clipboard payload (rich *and* plain) and be told whether the write
> succeeded?

The problem it comes from: when another program briefly holds the Windows clipboard, Ctrl+X
deletes the selected text **and** the clipboard write silently fails, so the text is gone from
both places. The obvious fix — copy first, delete only if the copy succeeded — was built
(PR #8140) and withdrawn, because Bloom's own cut can put only **plain text** on the clipboard,
so every cut of a phrase containing bold, a link or an inline picture lost the formatting. So
Bloom still leaves Ctrl+X to the browser and cannot protect the text.

Hard-won measurements recorded there, which constrain any design:
- **Chromium never reports a clipboard failure to Javascript at all** — `writeText` resolves,
  `execCommand` returns `true`, `readText` returns `""`. So a JS-only cut can never be safe.
- A .NET clipboard *read* also doesn't fail while another program holds the clipboard (OLE
  serves a cached copy); only **writes** fail honestly. So the success signal has to come from
  a C# write.
- Windows' "HTML Format" needs a byte-offset header that .NET does **not** write for you. That
  header is the substance of the multi-format work, not the plumbing.
- The withdrawn branch is deliberately preserved: `origin/BL-16459-clipboard-failure-reporting`,
  with findings in PR #8140's comments. Read it before re-deriving any of this.

What this plan therefore commits to: the new editor **owns `cut` and `copy`** on
`.bloom-editable` (it must anyway, to replace service 13 above), and structures them so the
payload is produced as *both* `text/html` and `text/plain` and handed to whoever writes it —
rather than calling `navigator.clipboard.writeText` and hoping. That makes a safe cut
*possible*; whether we also build the C# multi-format write is a scope question — now decided as seam-only (§10 decision 3).
Getting this seam right costs nothing now and is expensive to retrofit, so it goes in the
`clipboard.ts` design from the start even if BL-16459 stays a separate ticket.

### 4.10 Page-scoped handler lifetime — the prerequisite for snapshot restore

Snapshot restore replaces DOM elements, so anything attached to them dies with them. This is the
substance of risk 2, and it needs a design rather than a per-case scramble.

#### What's actually attached

Counted across the page frame: **~40 `addEventListener` sites and ~50 jQuery `.on()` sites** in
about 25 files, plus jQuery-UI `draggable`/`resizable`, `qtip`, `nicescroll`, `longPress`,
Comical, and **17 observer sites** (`MutationObserver`, `ResizeObserver`). So no single function
knows them all, and no single function ever should.

Three of those groups behave quite differently, which is the key to the design:

| Kind | Re-attachment behaviour |
| --- | --- |
| `addEventListener` with a **stable module-level function reference** | **Already idempotent.** The DOM spec makes a second `add` with the same (type, listener, capture) a no-op. Bloom exploits this deliberately — `CanvasElementManager.addEventsToFocusableElements` carries the comment "*Don't use an arrow function as an event handler here. These can never be identified as duplicate event listeners, so we'll end up with tons of duplicates*". |
| Property assignment (`el.onclick = …`, `container.ondrop = …`) | Idempotent by construction — assignment replaces. |
| jQuery `.on()`, and any arrow function / bound method / fresh closure | **Duplicates on every call.** Needs explicit `.off()` or namespaced events. |
| Observers, jQuery-UI plugins, qtip, Comical | Neither: they need explicit `disconnect()` / `destroy()`, and a *new* observer per call is a leak. |

#### An existing bug this uncovered — worth its own ticket

`SetupElements` takes a *container* and is already called re-entrantly on subtrees
(`CanvasElementManager.ts:1007` in `refreshCanvasElementEditing`, `imageDescription.tsx:336`).
But it calls `AddEditKeyHandlers(container)` (`bloomEditing.ts:727`), and two of that function's
handlers are attached to **`document`**, not to the container: the Ctrl+Space clear-formatting
handler (`:291`) and the Ctrl+R/L/E justify block (`:301`). It also attaches per-editable
`keydown` handlers via jQuery `.on()` (F6/F7/F8, Ctrl+Alt+0/1/2, show-invisibles), which
duplicate for any editable inside a re-set-up container.

So **handlers already accumulate on every canvas-element refresh**, before this project adds any
restore path. Most of the duplicated commands are near-idempotent (`justifyright` twice looks
like once), which is presumably why nobody has noticed; F6's
`insertHTML("<sup>" + selection + "</sup>")` is the one that looks likely to misbehave visibly.
It was reproduced on 2026-09-07 (one, then two, then three handlers fire after each extra
`SetupElements`; the script is `handlerAccumulation.mjs` on branch `BL-6681-bug-repros`) and has
not been filed. It is a real bug independent of CKEditor, and it is the best possible evidence
that this area needs the design below rather than more discipline.

#### The design: distributed registration, centralized invocation, teardown by signal

The tension in "one function that knows all the handlers" versus "each client contributes its
own" dissolves if you centralize the **invocation** and distribute the **knowledge**:

```ts
// new file, e.g. bookEdit/pageSetup/pageScope.ts
export interface PageScope {
    readonly page: HTMLElement;
    readonly signal: AbortSignal;      // aborted when this page instance goes away
    addCleanup(fn: () => void): void;  // observers, qtip, jQuery-UI, Comical
}
type PageContributor = (scope: PageScope) => void;
export function registerPageContributor(name: string, fn: PageContributor): void;
export function setUpPage(page: HTMLElement): PageScope;  // runs every contributor
export function tearDownPage(scope: PageScope): void;     // abort, then run cleanups LIFO
```

- **Distributed knowledge.** Each module calls `registerPageContributor("canvasElements", …)` at
  import time, in its own file. `setUpPage` knows nobody. Adding a feature means one registration
  in the file that owns it — no central list to edit, and therefore no central list to forget.
- **Teardown by signal, not by idempotency.** `addEventListener(type, fn, { signal })` means one
  `controller.abort()` removes *every* listener in the scope at once. Restore becomes
  `tearDownPage(old)` → mutate DOM → `setUpPage(new)`.

That second point is why this beats the "idempotent re-run" framing in the original question.
Idempotency requires every handler to *be* dedupable, which forbids arrow functions and closures
and relies forever on the discipline the comment in `CanvasElementManager` is pleading for. A
signal-scoped teardown makes closures and arrow functions **safe**, so the easy way to write a
handler becomes the correct way. That is the only durable answer to "error-prone if someone
forgets": don't ask people to remember — make the default right.

Observers hang off the same scope via `addCleanup(() => obs.disconnect())`, so they get the same
one-call teardown without `pageScope.ts` knowing what they observe.

#### On the delegation alternative

Delegation (listen on the root, inspect `event.target`) has one real virtue the objections
don't cancel: a handler on a node that is never replaced is *inherently* immune to DOM
replacement. But it cannot be the whole answer, for a reason beyond the stated objections:
**many relevant events don't bubble** — `focus`/`blur` (Bloom already uses `focusin`/`focusout`
for this reason), `load`, `error`, `mouseenter`/`mouseleave` — and observers can't be delegated
at all. So the rule is:

- **Delegate on the page root** (not `document`) for handlers that are about a *class* of
  element, need no capture phase and no per-element state. Naturally restore-proof.
- **Direct listeners with `{ signal }`** for everything else.

Delegating on `document` rather than the page root is what produced the accumulation bug above,
so the distinction is not pedantic.

#### Enforcement, since convention alone won't hold

1. **An ESLint rule** for page-frame files: `addEventListener` must pass a `signal`, and jQuery
   `.on()` is banned. A custom rule is a few dozen lines and converts a discipline into a build
   failure. This is the main answer to "someone forgets".
2. **A leak test in the live-Bloom harness.** JS can't enumerate listeners, but CDP can
   (`DOMDebugger.getEventListeners`). Assert that after N setup/teardown cycles the page's
   listener count is unchanged. That is a direct regression test for this whole bug class — and
   it would fail today.
3. **A dev-mode warning** when `setUpPage` runs while a previous scope has not been torn down.

#### The cross-frame half, which a page-frame registry cannot reach

Several observers live in the **toolbox** frame watching page-frame elements: `motionTool`,
`GameTool`, `audioRecording` (`highlightIntegrityObserver`, `visibilityObserver`),
`PlaceholderProvider`, `StyleEditor`, `BloomSourceBubbles`. No page-frame registry can own those.
They already have `disconnect()` logic driven by page-change hooks, so the answer is to reuse the
hook that already exists for exactly this purpose: `applyToolboxStateToPage()`, which
`switchContentPage` calls after a page load (`workspaceRoot.ts:164-170`). **Snapshot restore must
call it too.** Treat "the page DOM was replaced under you" as indistinguishable from "a new page
loaded", because for every one of these clients it is.

#### Consequence for sequencing — and a stronger case for the reload fallback

Migrating ~90 attachment sites is not a prerequisite we want to put in front of undo. So:

- `pageScope.ts` is a **new file that can land early** and be adopted module by module, each
  adoption a small independent commit. Ideal for the rebase strategy.
- **Tier 1 restore needs no contributors at all** (§4.11) — handlers live on the `.bloom-editable`
  div, which survives an `innerHTML` replacement. Typing undo is unaffected by any of this.
- **Tier 2 narrow-subtree restore** needs only the contributors touching that subtree — a handful.
- **Tier 3 turns out to be empty** (§4.11): origami keeps its own working in-place clone restore,
  delete-page undo is out of scope, style undo is deferred. So no generic full-page restore gets
  built, and **`pageScope` is not a prerequisite for undo at all.**

That is the happy outcome: `pageScope` is worth doing for its own reasons — the accumulation bug,
and a clean lifetime for the new editor's handlers — but it no longer gates anything, so it can be
adopted at whatever pace suits, module by module.

### 4.11 Restore cost tiers — typing undo must never reload the page

Reloading a page is currently slow enough that using it for *every* undo would be a visible
regression on the most frequent undo of all: typing. So restore cost must be tiered by **how much
of the page the operation actually touched**, with the expensive path reserved for the rare
structural case. The `kind` field on `IUndoEntry` (§4.1) exists for this.

| Tier | Scope | How restore works | Cost |
| --- | --- | --- | --- |
| **1 — editable** | Typing, inline formatting, paste or cut within one `.bloom-editable` | Restore `editable.innerHTML` + `ISelectionOffsets`. Nothing else. | Instant, no C# round-trip |
| **2 — subtree** | Delete / duplicate / modify a canvas element, image swap | Restore the `.bloom-canvas` subtree's HTML, then `refreshCanvasElementEditing` — the existing path used when adding a canvas element | Fast, no reload |
| **3 — page** | Anything touching page structure | Install the snapshot into the live DOM, then re-run normal page init (§4.10). **In place — no navigation.** | Moderate; and see below: this tier may be empty |

> **⚠ New obligation from BL-16558 (§4.3): every tier must repaint live-Range highlights.**
> Because the reader tools and Talking Book now draw their highlights as `::highlight()`
> pseudo-elements over live `Range`s, restoring `editable.innerHTML` — Tier 1's whole mechanism —
> rebuilds the text nodes and collapses those Ranges, so the highlights disappear with no error.
> So a Tier 1/2 restore must, after writing the HTML, ask the highlight owners to repaint:
> `textHighlightManager` for the reader violations and `audioTextHighlightManager` for the current
> audio sentence. Add this to `reinitializePageAfterRestore()`'s contract, and note the same trap
> applies to the toolbox-markup path that puts the selection back — which is precisely why BL-16558 had to move
> `updateMarkup()` to *after* `cleanUpNbsps`. **The symptom is silent**: undo appears to work and the
> highlights are simply gone until something else repaints them.

**Tier 1 is verified safe and already has a working precedent in-tree.** No event handlers are
attached to nodes *inside* editables — they attach to the `.bloom-editable` div itself, which
survives an `innerHTML` replacement (checked: no `addEventListener` / `.on()` on `audio-sentence`,
`bloom-highlightSegment` or `bloom-linebreak`). And `readerToolsModel.undo()`
(`readerToolsModel.ts:574-591`) *already* restores `activeElement.innerHTML` and reselects at a
caret offset. So the cheapest tier is not new machinery — it is the existing reader-tools undo,
generalized and given a proper record of the caret (§4.3).

**The cost of Tier 1 was measured on 2026-12-25, in the throwaway slice of §12.3.** On a box of
1,450 characters of text, which is 4,789 characters of HTML once Talking Book has put each
sentence in a span, a snapshot took 0.1 ms and a restore with layout forced took 2.1 ms, both at
the 95th percentile of 200 calls. On a box ten times as long, a snapshot took 0.2 ms and a
restore 9 ms. The targets were 5 ms and 50 ms. Those numbers leave out the toolbox's re-marking
of the box, which runs in a later task after a restore and was not timed. The obligation to
repaint the live-Range highlights was met in the same slice: each entry called
`updateMarkupAfterEditorAction` after its restore, and the Leveled Reader's mark on a sentence
that is too long went and came back with Ctrl+Z and Ctrl+Y (a test of
`undo-reader-tools.spec.ts`).

That is the substantive reason not to reach for page snapshots by default: **typing and formatting
undo, the overwhelming majority of undos, never leave the page frame.**

#### Tier 3 restores in place. Navigation is rejected, for the reason you'd expect

An earlier draft of this plan offered "reload the page without saving" as Tier 3's first
implementation. That was wrong, and the reason is worth recording so nobody proposes it again.

**If we navigate, the document the iframe loads is generated by C# from the book DOM — so the book
DOM must already hold the undone state.** The only route into the book DOM is the save's merge
phase: `UpdateBookDomFromBrowserPageContent` → `Book.UpdateDomFromEditedPage`
(`EditingModel.cs:1760-1766`), which strips the editing UI, propagates the data-div through
`BookData`, recomputes feature requirements, and decides full-versus-partial save. We could skip
asking the browser for content (we already hold the HTML) and skip the disk write
(`SaveThen(skipSaveToDisk: true)` already exists, `EditingModel.cs:220, 451`) — but **not the
merge.** So "reload without saving" is really "a save minus two of its three phases", and the merge
it keeps is plausibly the expensive part, not the disk write it drops. It buys much less than it
appeared to, while adding a whole-book data-div propagation to every undo.

So **Tier 3 does what you described: make the live document what we want from the snapshot, then run
the normal init as if we had navigated.** No C#, no navigation, no save.

#### Tier 3 may be empty — don't build it until something needs it

Enumerate what would actually land there:

- **Origami layout changes** — origami already restores in place, with no reinit at all, and it
  works today: `origamiRoot.replaceWith(clone)` where the clone is a jQuery `clone(true)`. Two
  properties make that sound, and both should be recorded because a well-meaning refactor could
  break them: layout mode strips `contentEditable` (`origami.ts:132`), so there is no editing UI to
  resurrect; and origami attaches its own UI handlers exclusively through jQuery (`.click()` at
  `origami.ts:404-457`), which is exactly what `clone(true)` preserves. **Keep this mechanism**,
  adapted as a custom `IUndoEntry` so it joins the shared stack's ordering. Note that migrating
  origami to `addEventListener` would silently break its undo, since `clone(true)` does not copy
  raw listeners.
- **Delete page** — out of scope: the stack dies with the page (§4.2, §10 decision 7).
- **Style changes** — deferred (§6 Stage 2c).

That leaves nothing requiring a *generic* full-page restore. So: **do not build one.** If something
later needs it, the mechanism is the in-place one above, and it will need `pageScope` (§4.10)
adoption for the contributors it touches.

Consequence: `pageScope` stops being a prerequisite for undo. It remains worth doing on its own
merits — the handler-accumulation bug, and giving the new editor's own handlers a clean lifetime —
but the undo work no longer waits on a ~90-site migration, and neither does it need the
reload path.

#### Undo and the save: nothing to coordinate

The save does not ask the browser for the page and wait (BL-13502). The page's
`MutationObserver` (`js/pageSnapshot.ts`) sends Bloom a cleaned copy of the page shortly after
each change, and C# saves from the last copy it was sent. An undo is just another change to the
page, so the observer sends the restored content like any other, and there is no in-flight save
to discard or defer.

One thing to keep true: a restore must leave the page in a state the cleaned copy can be made
from. The copy is made by `cleanCloneOfPageForSave`, which today calls
`EditableDivUtils.copyCkEditorDataToClone` to take each box's content from its CKEditor. With the
new editor a box's own HTML is already clean (§4.7), so that call must do nothing for a box with no
editor; slice 3.0 checks that it does.

### 4.12 The feature flag: an experimental feature, latched by a body class

Testers need to turn the new editor on and off without devtools, and every Bloom that the e2e suite
starts needs to be told which editor to use. Bloom's experimental features do both.

**The switch.** `ExperimentalFeatures.cs` keeps a list of tokens in
`Settings.Default.EnabledExperimentalFeatures`, per user. Slice 3.0 adds the token,
`kNewTextEditor = "new-text-editor"`, beside `kTables`, and one way for a developer to turn it on
without a checkbox: the environment variable `BLOOM_NEW_TEXT_EDITOR=1`, read where the token is
read. Slice 3.5, when the editor is worth a tester's time, adds the checkbox: a property in
`ExperimentalValues` (`web/controllers/CollectionSettingsTypes.cs`) and a line on the Experimental
page of Collection Settings (`collection/settingsPages/ExperimentalPage.tsx`), the place where
Bloom already puts this kind of thing. The checkbox comes late on purpose, because a beta branch
that is made while the checkbox exists has to be patched to take it out (below).

**For the e2e suite.** Under `--e2e` Bloom takes its experimental features only from the command
line (`--experimental-features`), and the fixture already passes them for a spec that asks:
`test.use({ experimentalFeatures: ["new-text-editor"] })`. What is missing is a way to turn a
feature on for a whole run without editing 620 files. Add one environment variable that the
fixture reads, `BLOOM_E2E_EXPERIMENTAL_FEATURES`, whose tokens are added to every launch
(`fixtures/launchBloom.ts`, about ten lines; the spike of §12 has them). Then
`BLOOM_E2E_EXPERIMENTAL_FEATURES=new-text-editor pnpm test` is the whole suite on the new editor,
and the nightly can run it as a second pass.

**How the page reads it: synchronously, fixed for the life of the page.** C# decides when it
builds the page for editing, in `Book.AddJavaScriptForEditing`, the method that adds the
CKEditor script tag:

- with the feature on, it does **not add `lib/ckeditor/ckeditor.js`**, and it adds the class
  `bloom-newTextEditor` to the page's body (`AddClassToBody`);
- `useNewTextEditor()`, in the one new file `textEditor/useNewTextEditor.ts`, is then
  `document.body.classList.contains("bloom-newTextEditor")`.

Two properties follow. The flag cannot change while a page is loaded, so a page never has some
boxes on CKEditor and some on the new editor; a change of the setting takes effect at the next
page load. And with the flag on CKEditor is **not loaded at all**, so the new path cannot lean on
it for something that nobody replaced. The spike of 2026-12-18 made exactly these two edits and
confirmed that the Edit tab loads, takes typing and saves without CKEditor (§12).

**Where the code already copes with CKEditor being absent**, because `BookProcessor` strips the
script tag when it processes pages off screen: `toolbox.doWhenCkEditorReadyCore` (it runs its
action at once, which is why whole-page markup still works), `OverflowChecker.ckEditorsStillLoading`,
`undo/ckeditorChanges.ts` (`window.CKEDITOR?.currentInstance`) and
`audioRecording.cleanUpCkEditorHtml`. Three more do not throw but cope by doing nothing, which is
right off screen and wrong in the Edit tab: `bloomEditing.bootstrap`, `StyleEditor.AttachToBox` and
`markupSelectionPreservation.ts`. They are in the next list.

**Where it does not.** The run of 2026-12-18 (§12.1) found each of these by the spec that it
broke. Slice 3.0 gives each a guard or a dispatch, so that what fails with the flag on fails
because a behaviour is missing and not because of a `ReferenceError` or an early return:

- **`attachToCkEditor` throws when it is called after page load.** `bootstrap` checks
  `typeof CKEDITOR` before it attaches the page's boxes, but the later callers do not:
  `CanvasElementManager.addEventsToFocusableElements` (a new canvas element),
  `setUpBoxesBuiltAfterLoad` (new table cells, and the canvas text menu) and `imageDescription.tsx`.
  The throw also cuts off whatever the caller did next: a new bubble does not take typing, and a
  table's add-row never reaches the undo stack.
- **`bootstrap`'s guard returns early**, and so also skips the second `activateLongPressFor`,
  `addScrollbarsToPage`, `trackScrollOffsets` and `setupWheelZooming`. The dispatch has to keep
  those.
- **`boxParticipatesInMarkup`** (`markupSelectionPreservation.ts`) answers "does this box have a
  CKEditor", so with no CKEditor the toolbox's markup pass after typing does nothing, silently:
  the reader tools do not re-mark and Talking Book does not re-split. Page-load markup still runs.
- **`StyleEditor.AttachToBox`** returns before it adds the format gear.
- **`cutSelectionImpl`, `pasteImpl` and the Ctrl+Space handler in `AddEditKeyHandlers`**
  (`bloomEditing.ts`) read `CKEDITOR.currentInstance` directly, so the Cut and Paste buttons and
  Ctrl+Space throw. `inlineImageInteractions.ts` reads `CKEDITOR.plugins`. No spec of §12.1
  reached these; they were found by reading.

**What the throwaway slice of §12.3 says about this list.** The slice gave a crude guard to
each place in the list that its runs reached, which is every place except
`inlineImageInteractions.ts`'s read of `CKEDITOR.plugins`, and it needed no guard that the
list does not name. So the list is complete
as far as those runs went, which is the 49 text-editing spec files and not the whole suite. The
slice leaves two notes for slice 3.0:

- **The format gear and the Format dialog do not depend on CKEditor.** With a crude guard in
  `StyleEditor.AttachToBox`, `all-format-controls` (11 tests), `text-color-picker` (7 tests) and
  `reader-quick-test-stage-5-formatting` passed with the flag on.
- **The e2e helpers need a real signal from the page that the new editor is ready.** On
  `master` the helpers wait for CKEditor's editors. The slice's stand-in answers "ready" as soon
  as some box is marked as a box of the new editor, which is too crude to keep. Slice 3.0's
  page-side function (§6) gives the helpers the real signal.

CKEditor also does one thing without being asked that the page's focus depends on: it gives
every text box `tabindex="0"`, and the focus that a page gets when it loads depends on that
attribute (§4.14 item 26, found in the experiment of §12.3). `attachBloomTextEditor` sets the attribute, in slice
3.2. Whether slice 3.0's dispatch in `attachToCkEditor` sets it earlier, so that the baseline
does not count specs that fail only because no box has the focus when a page loads, is for slice
3.0 to settle.

**The string, and a beta.** The checkbox label of slice 3.5 is a localizable string
(`CollectionSettingsDialog.AdvancedTab.Experimental.NewTextEditor`), added by the `xlf-strings`
skill with `translate="no"`, so no translator spends time on it and removing it costs nothing. That
holds only while the release that carries the checkbox has not gone to beta: once its strings are
sent for translation, the entry can no longer be removed or changed. **The checkbox is not meant
to be in any beta** (§10 decision 17, John's on 2027-01-01). Stage 5 removes it. If `master`
branches for a beta after slice 3.5 has merged and before Stage 5 has, the beta branch is
patched to take the checkbox out, and the checkbox stays on `master`. So Stage 5 has no calendar
deadline, and slices 3.0 to 3.4 add no string at all. Two things about that patch are this
plan's reading and not John's words, which name only the checkbox. The patch takes out the
checkbox's XLF entry too, before the branch's strings go to translators. And the patch makes the
token do nothing in the beta, because `ExperimentalFeatures` reads its tokens from the user's
saved settings (`Settings.Default.EnabledExperimentalFeatures`): if a beta reads the settings
that a build of `master` saved (not checked), a tester who had ticked the checkbox would get the
new editor in the beta, with no checkbox to turn it off. When Stage 5 removes the flag from
`master`, the obsolete token is deliberately not cleared from testers' saved settings; by then
nothing reads it.

### 4.13 `runUndoable` must nest from day one

`deleteCanvasElement`'s background-image branch already records its own image undo
(`CanvasElementManager.ts:2755-2770`: `prepareUndoForImageOperation` … 
`commitPendingImageOperationUndo`). Naïvely wrapping `deleteCurrentCanvasElement` in
`runUndoable` would then produce **two** entries for one gesture, so the first Ctrl+Z
half-undoes. Nested wrapping will keep happening as call sites accrete, so the semantics are fixed
up front (`UndoStack.endUndoableScope`, `compoundUndoEntry.ts`):

- **The outermost scope defines the one entry.** Everything pushed while it runs, by it or by
  anything nested inside it, becomes a part of that entry, which carries the outermost label. A
  nested `runUndoable` only deepens the scope; closing it records nothing.
- **Undo reverses every part, last first; redo replays them in the original order.** The entry is
  redoable only if every part is. Each part captures its redo state just before its own undo. A
  single push is recorded as it is.
- **A failed undo or redo discards the whole stack**, compound or not, and the error still
  propagates to Bloom's error reporting. A retry would rarely help (a failure is almost always a
  bug, which fails the same way again), and the failure leaves the document in a state no entry
  recorded, so the older entries could no longer be trusted to undo correctly. The legacy
  mechanisms are unaffected. An entry whose check before undoing (§4.1) finds the page changed
  fails the same way. A gesture still being recorded when the stack is cleared records nothing.

### 4.14 What CKEditor does without being asked

§2 lists the services Bloom calls CKEditor for. A read of the CKEditor 4.5.1 code we ship
(`lib/ckeditor/ckeditor.js` and its `plugins/`), done 2026-10-02, found more that it does
implicitly, in Chromium, with Bloom's config. None of it is a service Bloom asked for, so none of it
would be noticed missing until a user hit it. Each item below names the Stage 3 file that owns it.
Items 1 to 7 and item 23 were measured in WebView2 on 2026-12-18 (§12.2), and each now says what
was found. Item 26 was found by the experiment of §12.3 on 2026-12-25. For the other items, what
Chromium does instead is still an expectation: **verify each in WebView2** before building
against it.

**Enter and Backspace** (owner: `keyCommands.ts`, through `beforeinput` `insertParagraph` and
`delete*`). Measured: inside a `<p>`, Enter can be left to the browser and corrected afterwards;
joining blocks cannot be left to it.
1. **Enter always makes a `<p>`**, also at the end of a heading, and wraps bare text in a `<p>`
   first (`enterkey` plugin, `enterBlock`). *Measured:* inside a `<p>` Chromium makes a `<p>` too.
   In text that has no `<p>` it makes a `<div>`, because its paragraph separator defaults to
   `div`: set `defaultParagraphSeparator` to `p` for every page. A space just before the caret
   becomes `&nbsp;` at the end of the first paragraph, where CKEditor leaves a space and a `<br>`;
   turn it back after the event.
2. **Splitting an element at the caret drops its `id` from the second half** (`range.splitBlock` /
   `node.clone` without ids). *Measured:* Chromium does the same. Enter inside a recorded
   `span.audio-sentence` leaves the id on the first half and gives the second half the class and
   no id. So no code is needed, only a test that keeps it so.
3. **The new paragraph inherits the inline formatting at the caret as `strong`/`em`/`u`/`sup`**
   (the elements in `CKEDITOR.dtd.$removeEmpty`; `span` excluded by Bloom's config). *Measured:*
   Chromium splits a `<strong>` in two and keeps the new paragraph's text in `<strong>`; it made
   no `<b>` or `<font>`. No code is needed for existing formatting. (A format that Chromium
   applies itself is `<b>`: item 7.)
4. **BL-16649 "Do Not Indent This Paragraph"** removes `bloom-noIndent` from paragraphs that Enter
   creates. It hooks CKEditor's `key` event and its `enter` command (`BloomField.WireToCKEditor`).
   *Measured:* without them the new paragraph keeps the class, so it needs an `insertParagraph`
   hook of its own.
5. **Backspace or Delete across a block boundary is done by CKEditor**, not the browser
   (`mergeBlocksCollapsedSelection`, `mergeBlocksNonCollapsedSelection`, "Prevent Webkit/Blink from
   going rogue when joining blocks"). *Measured:* Chromium wraps the text that moves up in
   `<span style="text-wrap-mode: initial;">`, and puts the same style on a moved `<strong>`. When
   the moved text is a `span.audio-sentence`, **the span loses its id and its class**, which would
   detach a recording without a word. Join blocks by moving the nodes ourselves. The same happens
   when the user types over a selection that crosses two blocks, and there CKEditor does not step
   in either: that span is left behind on `master` today. So the join code must cover Backspace,
   Delete, and an insertion over a selection that crosses blocks.

**Inline formatting** (owner: `inlineFormat.ts`, `keyCommands.ts`, `FormatToolbar.tsx`).
6. **A format applied to a collapsed caret applies to what is typed next.** Ctrl+B with nothing
   selected, then typing, gives bold text; clear-formatting at a caret inside bold splits the bold
   there. CKEditor inserts an empty element with a ZWSP filling char to hold the caret. Since §4.7
   removes the filling char, the new engine needs a **pending format** applied to the next
   `insertText` in `beforeinput`, cleared by a caret move. *Measured:* Chromium keeps a pending
   format by itself after Ctrl+B at a caret, but writes `<b>`; so the pending format stays ours.
7. **Which tags count as the same format, and the toggle rule.** CKEditor writes `strong`/`em`/`u`/
   `sup`, but treats legacy `b`/`i` as bold/italic when checking and removing, and removes a nested
   `b` when applying bold. Whether a click applies or removes depends on the format at the
   selection's *start* (`style.checkActive` on the start path). Adjacent identical elements are
   merged (`mergeSiblings`). Without this, Bold over old `<b>` text nests `<strong>` inside it, and
   markup fragments into `<strong>a</strong><strong>b</strong>`. *Measured:* left alone, Chromium
   writes `<b>`, `<i>` and `<u>` for Ctrl+B, Ctrl+I and Ctrl+U. Each arrives first as a cancelable
   `beforeinput` (`formatBold`, `formatItalic`, `formatUnderline`), which is where `keyCommands.ts`
   takes it over. Ctrl+Space does nothing without CKEditor.
8. **Toolbar buttons show their state.** Bold, italic, underline and superscript appear pressed
   (`cke_button_on`, `aria-pressed`) when the selection has that format, updated on every selection
   change. `FormatToolbar.tsx` needs the same, from the rule in item 7.
9. **Colour.** Applying a colour first removes or splits every existing colour span in the range,
   so colours never nest; "default" just removes the colour; inside a link the colour span goes
   *inside* the `<a>`, or the link's own colour wins (`colorbutton` plugin). Using
   `colorPickerDialog` (§4.5) adds its own requirements: it reports colours live while the user
   drags, so each report must replace the last and the whole drag must be one undo step; Cancel
   must restore the original, possibly mixed, colours rather than re-applying one colour; and it can
   return transparent or gradient values, which text colour must refuse.
10. **Clear formatting** (`removeformat` plugin) enlarges the range to whole formatting elements,
    splits partly selected ones at both ends, stops at the block, skips non-editable subtrees,
    unwraps rather than deletes, and re-selects the original range afterwards.
11. **The toolbar keeps the selection and follows the box.** Pressing a toolbar control must not
    move focus or the selection (`preventDefault` on `mousedown`, as CKEditor's floating space
    does), or Bloom's blur handlers (qtip, `hideInvisibles`, change detection) run. The toolbar
    repositions on scroll, resize and content change while the box has focus, and hides on blur.
12. Probably low value, recorded so it is a choice: Alt+F10 moves focus to the toolbar, arrow keys
    move between buttons and Esc returns to the text, with `role`/`aria` attributes throughout. And
    Ctrl+B/I/U and Ctrl+Space still work in `bloom-userCannotModifyStyles` fields, where only the
    toolbar is hidden today (A4); keep that unless decided otherwise.

**Paste, drop and copy** (owner: `pasteSanitizer.ts`, `pasteHandler.ts`, `clipboard.ts`; adds to
§4.8 and §4.9).
13. **Copies made within the same page session are not filtered.** CKEditor marks its own copies
    (`cke/id`) and applies `pasteFilter` only to external pastes and drops
    (`DATA_TRANSFER_EXTERNAL`). That is why pasted `bloom-linebreak` spans (D4) and audio-sentence
    spans (D5) survive today. `clipboard.ts` therefore needs its own "copied from this page" marker,
    and the sanitizer must treat marked content the way CKEditor does. A copy from another page or
    book stays external, which is what keeps BL-3899's duplicate ids out.
14. **What a disallowed element becomes** (`filter.js` `removeElement`): a block or table row becomes
    a `<p>` (`stripBlock`), `script`/`style` disappear with their content, void elements disappear,
    other inline elements are unwrapped keeping their text, and empty inline elements are removed
    (`span` excepted). "Discard the rest" in §4.8 must mean this, or table cells and list items run
    together on one line.
15. **Normalizing pasted HTML.** Keep only what lies between `<!--StartFragment-->` and
    `<!--EndFragment-->`; turn a trailing `<br class="Apple-interchange-newline">` into a paragraph
    end rather than a stray line break; collapse whitespace runs to one space and wrap top-level
    inline text in paragraphs; give an empty paragraph a `<br>` so the caret can enter it.
16. **Pasted blocks merge into the current paragraph** (`editable.insertHtml`): it splits the
    paragraph, joins leading inline text to it, inserts following blocks as siblings, and never nests
    `<p>`. The existing first-`<p>` unwrapping (D7) assumes this has already happened, so it does not
    "move unchanged" on its own. Neither `Range.insertNode` nor Chromium's `insertHTML` behaves this
    way.
17. **Plain text is converted, not inserted.** The toolbar Paste path (`pasteImpl` → `insertText`)
    HTML-encodes the text, turns a blank line into a new paragraph and a single newline into `<br>`,
    and tabs into spaces. Today that path skips every BloomField transform, so Ctrl+V and the Paste
    button give different results; the new handler should give both the same treatment.
    `reconstituteParagraphsOnPlainTextPaste` (BL-9961) must HTML-encode each line before wrapping it;
    today it does not (see "Found while reading", below).
18. **Copy and cut write CKEditor's own HTML** (`preventDefault`, then `getSelectedHtml` and
    `getSelectedText`). Chromium's own serializer bakes computed colours and fonts into spans, which
    would pass the `span{color}` allowance and freeze theme colours into every paste within Bloom.
    `clipboard.ts` must serialize the selection itself.
19. **Drops.** CKEditor cancels every drop, files included, so an Explorer file dropped on a box does
    nothing; the new code must decide that deliberately (check it cannot navigate the frame;
    `WebView2Browser.cs` `NavigationStarting`). It computes the insertion point from the drop
    position, and a drag within one box is a *move* recorded as one undo step (`internalDrop`); a drag
    between boxes deletes from the source box. If the sanitizer takes over drops, it must do the move
    itself, or a drag-move becomes a copy.

**Undo** (owner: `typingTransactions.ts`; adds to §4.6).
20. **Undo restores the selection, ranges included.** Each CKEditor snapshot stores the selection
    (`createBookmarks2`), and one is taken around every command, so undoing bold re-selects the text
    that was bold. See §4.3.
21. **CKEditor closes a step at every switch between inserting and deleting** (its PRINTABLE and
    FUNCTIONAL key groups): after typing "abc", Backspace twice, then "xy", Ctrl+Z removes only
    "xy". The new rules keep half of that (§4.6). A Backspace or Delete that follows typing
    closes the step, but typing that follows a delete joins the delete's step, as in Chromium's
    own undo and in BL-17020's rules. So after the same keys, one Ctrl+Z will take back "xy" and
    the two Backspaces together. The throwaway slice of §12.3 worked that way.
22. **A step that changes nothing is not recorded** (`equalsContent`), so Ctrl+Z never appears to do
    nothing and the Undo button is never enabled with nothing to undo.
23. **Ctrl+Shift+Z is Redo today**, as well as Ctrl+Y. It stays (§10 decision 1): the `historyRedo`
    fence (§4.4) routes it to the stack, and `undo/undoKeys.ts` already takes it as Redo.
    *Measured:* Ctrl+Z arrives as `beforeinput` `historyUndo`, and Ctrl+Y and Ctrl+Shift+Z both as
    `historyRedo`, all cancelable, so the fence works. Left alone, Chromium's own undo takes a
    whole uninterrupted run of typing, several words long, as one step.
24. CKEditor groups typing differently from §4.6: it closes a step every 25 input events, or on a
    navigation key or click. §4.6 follows BL-17020's rules, which are Chromium's own plus a pause of a
    second that is Bloom's addition, and which never close a step at a word boundary. So the
    steps will not be the ones that users have today.
    That is intended, but it is a change testers may notice. CKEditor ignores IME keydowns
    (keyCode 229) and does not count paste or drop as typing; copy that.

**Accessibility attributes** (owner: `BloomTextEditor.ts`).
25. CKEditor sets `role="textbox"`, `aria-label` (the literal `"false"`, because Bloom sets
    `config.title = false`) and `tabindex` on every inline editable, and they get saved into books.
    `EditableDivUtils.pasteImageCredits` relies on `role=="textbox"` and `aria-label=="false"` to
    take its Source Bubble path. CKEditor also sets `spellcheck="false"` (BL-12205).
    **Leaving any of these attributes out changes what Bloom saves for a page that nobody
    edited.** Bloom builds a book's front and back matter pages again from their template when it
    brings the book up to date (`Book.BringXmatterHtmlUpToDate`), and the save keeps whatever
    attributes the box has. So on `master` it is CKEditor's attach that puts them back each
    time, and the saved page comes out the same (read in the code). *Measured* in the
    follow-up to §12.4: with CKEditor not loaded, every front and back matter page that was shown
    and left was saved without `role`, `aria-label` and `spellcheck`.
    `attachBloomTextEditor` therefore sets `spellcheck="false"` and `tabindex="0"` (item 26),
    and it sets `role="textbox"` and `aria-label="false"` as CKEditor does, through Stage 5
    (§10 decision 18, John's on 2027-01-01). So a page that nobody edited is saved as it was,
    and `pasteImageCredits` keeps its test. Taking `role` and `aria-label` out is a change of
    its own after Stage 5 (§9).
26. **`tabindex="0"` on every text box is what gives a page its focus.** CKEditor's inline editor
    sets the attribute. When a page loads, Bloom gives the focus to the first box that jQuery
    UI's `:focusable` matches (`bloomEditing.ts`), and for a `div` that selector wants a
    `tabindex`. Without the attribute no box has the focus when a page opens, and the first press
    in a table cell of a canvas element does nothing, because the canvas element manager
    swallows the first press in a canvas element whose text is not being edited. The table
    library's `clickIsOnFocusableContent` reads `tabindex` too. Whether the order that the Tab
    key follows depends on the attribute was not checked.
    `attachBloomTextEditor` sets `tabindex="0"` on each box. *Found and measured* in the
    experiment of §12.3: with the attribute set, `tables-extended` passed 28 of 28 with the flag
    on, where it had failed one test without it.

**The filler in an empty paragraph** (owner: `BloomTextEditor.ts`, and `getCleanHtml` for the
save).
27. **CKEditor keeps a `<br>` in every empty paragraph, and takes it out of what is saved.** An
    empty box in a page being edited holds `<p><br></p>` on `master`. With CKEditor not loaded,
    `BloomField.EnsureParagraphsPresent` gives an empty box `<p></p>` with nothing in it. Three
    things were *measured* to go wrong with the bare paragraph, in the follow-up to §12.4:
    - **A box whose paragraph is laid out as a table takes no caret and no typing.** In the
      Choose Word activities, `simple-dom-choice-activities.less` shows a button's text box as
      `display: flex` and its paragraph as `display: table`. With the bare `<p></p>`, a click
      gave the box the focus but the selection had no range, and neither real key presses nor
      `insertText` raised a `beforeinput`. A `<br>` put into the paragraph made the text arrive.
    - **An empty paragraph is shorter.** In a canvas element's box an empty `<p>` was 32px high
      where the paragraph with CKEditor's `<br>` was 48px, so a canvas element whose visible
      box is empty was saved 2 to 4px shorter after a visit to its page.
    - **The bare paragraph is saved.** Each empty box that was shown gained `<p></p>` in the
      book's file. On `master`, `copyCkEditorDataToClone` saves CKEditor's `getData()`, and
      CKEditor is configured to return nothing for a lone empty paragraph
      (`ignoreEmptyParagraph`); that it does so was read in `ckeditor.js` and not seen in a run.

    So `attachBloomTextEditor` puts a `<br>` into each empty paragraph of its box, the editor
    puts one back whenever an edit leaves a paragraph empty, and `getCleanHtml` (§4.7) takes the
    fillers out and writes a box that holds one empty paragraph as an empty box. A filler is
    recognized by its place: it is a `<br>` that is the only child of its paragraph. This design
    is reasoning from the three measurements; no code for it has run.

**Not a loss:** CKEditor 4.5.1 does nothing for IME composition, so §4.4 is an improvement there.
Tab, tables and lists are not used by Bloom. Wrapping a caret left directly in the editable into a
`<p>` (`fixDom`) is mostly covered by `BloomField.EnsureParagraphsPresent` and
`ManageWhatHappensIfTheyDeleteEverything`; those keyup fix-ups must not open undo steps of their
own. They do not cover the filler of item 27: the paragraph that `EnsureParagraphsPresent` adds
is empty.

**Found while reading, independent of this project:** `BloomField.reconstituteParagraphsOnPlainTextPaste`
(BL-9961) wraps each line of a plain-text paste in `<p>` without HTML-encoding it, *after*
CKEditor's paste filter has run. So a multi-line paste of "a < b" is mangled, and a line such as
`<img src=x onerror=…>` would run script in the page.

### 4.15 The other undo engine: BL-17020's page history

In October 2026 Hatton built a different answer to "one Undo for the Edit tab", on card BL-17020.
It is not on `master`. This section records what it is, because the comment on BL-6681 of
2026-11-05 said that this project should wait for it and then be rethought, and because parts of it
are worth taking whatever is decided. Surveyed on 2026-12-18 from the branches and PRs.

**What it is.** A `MutationObserver` records every change to the page inside *transactions*; when
the outermost transaction ends, its net change (attributes, text, child lists, before and after)
becomes one named step. Undo and redo put the same node objects back, so nothing has to be set up
again after an undo, and each step restores the selection it had. It takes no snapshots. If the
page no longer matches a step, the undo is refused and the history is cleared. The code is all new,
in `bookEdit/pageHistory/` (about 2000 lines in `pageHistory.ts` alone), with a filter
(`editTimeMarkup.ts`) that keeps markup which a save strips out of the history. It **replaces**
the stack: its last PR deletes all of `bookEdit/undo/`, `ImageUndoManager`, the reader tools'
history and the inline images' entries. CKEditor stays loaded, with its undo plugin removed.

**Where it stands.** Four draft PRs in a stack (8520 engine, 8525 markup filter, 8526 input and
keys, 8527 the switch-over) and a preparation PR (8521), all Hatton's, last touched on 2026-10-30
and 2026-10-31. The first three add code that nothing calls. Its own documents list where it is
worse than today (many toolbox and dialog changes, and every API request not on a list, end the
history; Ctrl+Z undoes the latest change on the page and not in the focused box) and about 40 open
issues. Against today's `master`, the switch-over branch conflicts in 39 files and the preparation
branch in 6, largely because `master` has since gained the undo work of §0, which the page history
deletes. Card BL-17020 is in Ready For Work, unassigned.

**How the two differ where it matters for a text editor.** The stack orders entries that each
know how to undo one thing; anything that nobody wrote an entry for is simply not undoable, and
the rest of the history stays valid. The page history records everything by default; anything
that changes the page outside a transaction ends the history. For typing, the stack needs the
snapshot entry of §4.6, with its islands; the page history needs nothing, because it records
typing like any other change and restores the same nodes.

**What this plan does about it.**

- **The new editor does not know which engine records it.** Everything in `textEditor/` that
  changes a box does it through one small seam, `recordTextEdit(box, label, change)` and
  the typing-transaction open and close of §4.6, in one new file (`textEditor/textEditHistory.ts`).
  That file pushes snapshot entries onto the stack, which is the engine that John chose on
  2026-12-25 (§10 decision 11). The seam stays although the choice is made: if the page history is
  ever revived, the same file calls its `doTransaction` instead, and nothing else in the editor
  changes.
- **Take what is independent of the engine**, with credit in the commit messages: the measured
  typing-step rules and `TypingRun` (§4.6); the cancelling of `beforeinput`
  `historyUndo`/`historyRedo` (§4.4); the `beforeinput` guard in `BloomField` that blocks deleting
  a `bloom-preventRemoval` element (§4.4 planned the same thing); and the e2e specs
  `undo-typing.spec.ts` and `undo-reader-tools.spec.ts`, most of whose tests test what a user
  sees and so apply to either engine. The experiment of §12.3 ran both files against the stack,
  as they are on `origin/BL-17020-replace-undo`, and showed which parts come over:
  - **As they are:** 11 of the 12 tests of `undo-typing.spec.ts` and 4 of the 5 tests of
    `undo-reader-tools.spec.ts`, which passed against the stack unchanged, and seven helper
    functions.
  - **Rewritten, two tests.** The twelfth test of `undo-typing.spec.ts` asserts events of
    BL-17020's `pageHistoryRecorder`, and that a click in the box after Ctrl+Z empties redo,
    which is a property of BL-17020's engine and not something that a snapshot stack needs. The
    third test of `undo-reader-tools.spec.ts` asserts that a change of the Leveled Reader's
    level reloads the page and so empties the history; `master` no longer reloads the page for
    that change (BL-17486), so with typing on the stack the typing can still be undone.
  - **Written again for the stack, four helpers:** `checkUndoRoundTripAfterEachTest` (in
    BL-17020's `helpers/undoRoundTrip.ts`), `waitForPageHistory`, `undoWithCtrlZAndExpect` and
    `redoWithCtrlYAndExpect`, because BL-17020's versions walk its page history. The spike
    branch's `helpers/spikeStackUndo.ts` is the model: its round-trip check redoes everything,
    undoes everything and redoes it again, and after each step compares the HTML of every text
    box on the page with what it was at that point before.
- **The changes of the preparation PR (8521) are redone on `master` inside this project**, with
  Hatton credited as co-author on each commit (§10 decision 13). That PR stops the reader tools
  and Show Invisibles from rewriting text boxes that they only need to read, and stops a canvas
  element from being resized by a fraction of a pixel each time it is selected. Each such rewrite
  is an unrecorded change (§4.6), and fewer of them makes snapshot undo safer. The PR itself
  conflicts with `master` in 6 files and stays Hatton's; §6 ("Preparation from PR 8521") says
  which of its changes go into which PR here.

## 5. Keeping up with master

The project runs for months against a fast-moving `master`, and its files are among the most
frequently edited in the front end (§5.1). The defence is to land small PRs promptly, each one
dormant behind the flag (§5.2); §5.7 is about keeping each PR's conflicts small in the first place.

### 5.1 How much drift there actually is

Guessing at this would give either paranoid over-syncing or a nasty surprise, so it was measured
(30 days to 2026-08-06):

| | Commits |
| --- | --- |
| All of `master` | **522** (~17/day) |
| Touching any file this project touches | **50** (~1.7/day) |

And the risk is concentrated — four paths are 74% of it:

| Commits (30d) | File |
| --- | --- |
| 19 | `bookEdit/js/bloomEditing.ts` |
| 9 | `bookEdit/toolbox/toolbox.ts` |
| 5 | `bookEdit/bloomField/BloomField.ts` |
| 4 | `lib/ckeditor/` |
| 3 | `bookEdit/StyleEditor/StyleEditor.ts` |
| 2 | `bookEdit/toolbox/readers/readerToolsModel.ts` |
| 1 each | `editableDivUtils.ts`, `canvasElementManager/CanvasElementManager.ts` |
| **0** | `workspaceRoot.ts`, `origami.ts`, `ImageUndoManager.ts`, `editablePage.ts` |

> **Correction (2026-09-07):** the zero row was measured with the wrong path for `workspaceRoot.ts`
> (it is `bookEdit/workspaceRoot.ts`, not `bookEdit/js/`). Re-measured over the following month
> (2026-08-06 → 09-07): `workspaceRoot.ts` **5** commits — BL-16558 changed `handleUndo` itself —
> `editablePage.ts` **3**, `origami.ts` and `ImageUndoManager.ts` genuinely 0. So Stage 1's
> integration risk was low, not zero, and the BL-16558 change had to be folded into the legacy
> providers. **When measuring drift, get the paths from `git ls-tree`, not from memory.**

**Measured again on 2026-12-18** (30 days to that date), because `master` now moves three times
as fast: 1701 commits on `master` (about 57 a day, most of them new e2e specs), and 101 that touch
a file on this project's list (about 3 a day). The busiest: `talkingBook/audioRecording.ts` 21,
`bloomEditing.ts` 20, `CanvasElementManager.ts` 16, `bookEdit/editablePage.ts` 14, `toolbox.ts` 10,
`StyleEditor.ts` 7,
`pageEditingMarkup.ts` 6, `readerToolsModel.ts` 6, `Book.cs` 6, `workspaceRoot.ts` 5,
`origami.ts` 3, `BloomField.ts` 2, `bookEdit/undo/` 2, `lib/ckeditor/` 1.

Three things follow directly:

- **Three commits a day is a weekly sync, not a daily one.** A month between syncs would mean
  about 100 commits to reconcile at once, which is what made the one Stage 0 rebase painful.
- **Stage 1's integration risk is low** (not zero — see the correction above). Stages 3 and 6 are
  where the cost lands, because that is where `bloomEditing.ts` and `toolbox.ts` are.
- **`lib/ckeditor/` is patched now and then**: 4 commits in the 30 days to 2026-08-06, and one
  since (BL-17304, §2.1). Each is a behaviour somebody needed. Stage 5 must diff that directory
  against the project's start point and account for every change, rather than deleting a
  directory assumed frozen.

### 5.2 Topology: small slices that merge dormant

Stages 0 and 1 each went to `master` as one squashed PR from a short branch, and Stage 3 goes the
same way (§10 decision 12): it is cut into slices (§6), and each of slices 3.0 to 3.5 is a PR
against `master` that merges by itself after John's review, with the flag off, changing nothing a
user can see. Dormant code on `master` cannot drift, and every other PR's reviewers and tests
keep it compiling. Slice 3.6 and Stage 4 are decided when they are reached.

A slice's branch is cut from `master` when the slice starts, and never from another slice's
branch: a chain of slice branches costs one merge per branch at every sync. A slice that needs
code from an earlier one waits for that one to merge.

The rules of §5.7 are what keep the cost down: nearly all the code is in new files, and each
existing file gets a one-line dispatch. Slices 3.1 to 3.5 are almost entirely new files; slice 3.6
and Stage 5 are the ones that edit busy files, and they are done last and quickly.

Each slice PR gets its own YouTrack card, a subtask of BL-6681, and its branch name starts with
that card's id, because preflight reads the card id off the branch name.

### 5.3 Sync procedure: merge, never rebase, once a person has reviewed

A branch that lives longer than a few days merges `origin/master` in. It is not rebased once a
reviewer has looked at it: a rebase discards the review threads and needs a force-push. A branch
that nobody has reviewed may be rebased, as `BL-17003-undo-delete-canvas-element` was on
2026-12-18. Keep `git config rerere.enabled true` so that a conflict resolved once is replayed.
The squash at review time is the only other rewrite of history.

### 5.4 Keep every slice boundary shippable

Every slice must be a state that could ship as it is: green with the flag off, and no dispatch
half finished. If the project stalls, Bloom is then no worse off, and whatever has merged is the
most valuable part and not an arbitrary one.

### 5.5 Coverage that a branch does not get by itself

The nightly workflow runs against `master` only, and it is the only thing that runs the full C#
suite, the visual-regression suite and all of the e2e specs. A branch that changes editing and lives
more than a week runs it by hand: `gh workflow run nightly.yml --ref <branch>`. From slice 3.0 on,
the nightly also has a pass with the new editor on (§7).

### 5.7 Keeping the conflicts small in the first place

These rules predate the no-merging constraint and all survive it — several matter considerably more
now than they did when stages were landing weekly.

1. **Almost all new code in new directories** — `src/BloomBrowserUI/bookEdit/undo/` and
   `src/BloomBrowserUI/bookEdit/textEditor/`. New files never conflict, which is the single biggest
   reason a months-long branch is survivable at all.
2. **Integration points into existing files are one-line dispatches** wherever possible:

   ```ts
   export function attachToCkEditor(element) {
       if (useNewTextEditor()) return attachBloomTextEditor(element);   // ← the whole edit
       ...existing body unchanged...
   }
   ```
   Note the dispatch goes *inside* `attachToCkEditor`, so its four call sites (`bootstrap`,
   `CanvasElementManager.addEventsToFocusableElements`, `setUpBoxesBuiltAfterLoad` and
   `imageDescription.tsx`) need no edit at all.
3. **The one place where a dispatch was not enough already has its seam.** The toolbox keystroke
   pipeline (`handlePageEditing` in `toolbox/pageEditingMarkup.ts`) interleaves bookmarks, comment
   removal, the double bookmark around asynchronous markup (BL-10133) and the non-breaking-space
   cleanup. Stage 0 extracted its save and restore of the selection into the four functions of
   `toolbox/markupSelectionPreservation.ts`, so slice 3.2 swaps four function bodies and leaves
   the pipeline alone.
4. **The flag is read in exactly one function**, `useNewTextEditor()`, in one new file — a
   synchronous body-class check, set by C# at page-generation time from an
   `ExperimentalFeatures` token. See **§4.12** for why, and for what falls out of it.
5. **All deletion is last** (Stage 5), in a few mechanical commits. **Regenerate them, never
   reconcile them** — if a deletion commit conflicts with an incoming master change, throw it away
   and redo it mechanically against the new state. §5.1's finding that `lib/ckeditor/` is still
   being patched makes this concrete rather than theoretical.
6. **Avoid the churn-prone files** until late: `bloomEditing.ts` (2367 lines in December 2026),
   `CanvasElementManager.ts` (3596), `toolbox/pageEditingMarkup.ts`, `audioRecording.ts` (5538),
   `StyleEditor.ts` (2756). §5.1's measurements confirm the guess: `bloomEditing.ts` and the
   toolbox's keystroke pipeline alone were 56% of all watchlist churn.
7. Keep [PROGRESS.md](PROGRESS.md) current so an interrupted session resumes cleanly — and record
   each master-sync SHA there (§5.3).

## 6. Stages

Stages 0 and 1 are done. Stage 2 is parked. **Stage 3 is next**, and it is the replacement itself.
Every stage and slice ends in a state that could ship as it is (§5.4).

### Stage 0: inventory, safety net, and the one prep commit (done)

Merged 2026-09-21, PR 8153. It left `BEHAVIOR-INVENTORY.md`, `PASTE-DROP-BASELINE.md`,
`editableDivUtilsSelectionSpec.ts`, and the caret-preservation seam
`toolbox/markupSelectionPreservation.ts`, whose four functions are where bookmarks become selection
offsets in slice 3.2. Two of its checks were never finished and are picked up by Stage 3's exit
criteria: inventory row G2 (the caret through Talking Book's asynchronous markup, BL-10133) and
rows G6 and G7 (the reader tools' and Talking Book's highlights survive typing and undo).

### Stage 1: one entry point for undo (done)

Merged 2026-10-13, PR 8387, and extended by PR 8629. §3 describes the result.

### Stage 2: the undos the user most wants

**2a, undo delete page: dropped** (§10 decision 7).

**2b, undo delete canvas element: in review**, on branch `BL-17003-undo-delete-canvas-element`,
draft PR 8451, card BL-17003. It was parked from 2026-10-13, while tables and inline images
proved the stack instead, until John sent it to review on 2026-12-25 (§10 decision 15). The
branch is one commit on `master`: `CanvasElementDeleteUndo.ts` with its tests and an e2e spec,
and a small hook-up in `CanvasElementManager.ts`. The entry puts the
same element back between the neighbours it had, rejoins its comic family by reversing
`deleteBubbleFromFamily`, and refuses only if the canvas is gone. It does not depend on Stage 3
and Stage 3 does not depend on it.

**2c, undo for style changes: deferred**, not built. A snapshot of `userModifiedStyles` would do
it, and the entry contract already allows it.

### Stage 3: the new text editor, behind a flag that is off by default

The new code goes in the new directory `bookEdit/textEditor/`. The stage is cut into seven
slices. Each is one PR with its own card, each leaves Bloom unchanged with the flag off, and the
order is by risk: the things most likely to change the design come first.

**The measure of progress is one number: how many e2e specs fail with the flag on.** Slice 3.0
makes that number available; every later slice must lower it and must not add a failure with the
flag off. Stage 3 is finished when a spec fails with the flag on only if it also fails with the
flag off, for a reason that is not the editor's (the nightly of 2026-12-25 had four such files,
from one defect on `master`; §12.4). The number with the flag on leaves out the tests whose subject is CKEditor itself, which run only with the
flag off (slice 3.0 says which, and why).

**Where the number stood on 2026-12-25.** The measure is taken over the whole suite. With
CKEditor not loaded and nothing in its place, 138 of 624 spec files failed that pass with
CKEditor (§12.4). The 49 text-editing files of §12.1 are the list to run on a developer's
machine between slices, because they finish in minutes. Of those 49, 35 failed with nothing in
CKEditor's place (§12.1). With the throwaway slice of typing and undo in place (§12.3), 30
failed in the one run of all 49, and 29 once `tables-extended` passed after a fix that was made
after that run. Four of those files fail because of what they assert and not for a missing
behaviour (slice 3.2 gives them new expectations). The counts of 30 and 29 belong to throwaway
code on the spike branch and are not a state of `master`. The baseline that the slices are
measured against will be the whole-suite run that slice 3.0 makes with its guards in, which is
the second such run after the spike's run of §12.4.

| Slice | What it delivers | New files | Edits to existing files |
| --- | --- | --- | --- |
| **3.0** The flag and the baseline | With the flag on, Bloom's Edit tab runs without CKEditor loaded, and nothing throws for lack of it. The whole e2e suite can run that way. A committed list of what fails. | `textEditor/useNewTextEditor.ts`; `docs/retire-ckeditor/FLAG-ON-BASELINE.md` | The token and the developer's environment variable (§4.12); `Book.AddJavaScriptForEditing`; a guard or dispatch at each place that §4.12 lists as not coping without CKEditor; the fixture's `BLOOM_E2E_EXPERIMENTAL_FEATURES`; a flag-on job in `nightly.yml` that reports and does not fail the night |
| **3.1** The pure engines | Functions with no caller yet: formatting over a Range, the paste allow-list, selection offsets, box snapshots with islands, the one-URL autolink | `inlineFormat.ts`, `pasteSanitizer.ts`, `selectionApi.ts`, `boxSnapshot.ts`, `autolink.ts`, with specs | None |
| **3.2** Typing and undo | With the flag on: every box gets the new editor; typing, and nothing else yet, is recorded on the stack in transactions; the undo keys, pressed in the page, in the toolbox or in the top bar, and the Undo button undo it in order with tables and pictures; the browser's own undo is fenced off; the caret survives the markup pass without bookmarks, and the text node is split at the caret where a Devanagari conjunct needs it | `BloomTextEditor.ts`, `typingTransactions.ts`, `textEditHistory.ts`, `markupSelectionOffsets.ts` | One dispatch in `attachToCkEditor`; one in `pageUndo.setUpPageUndo` (which key handler, which providers); one in each of the four functions of `markupSelectionPreservation.ts`; new expectations in four e2e spec files that assert a limit of the old undo engines |
| **3.3** Keys | Enter, block joins, Shift+Enter, Ctrl+B/I/U, Ctrl+Space, F6 to F8, Ctrl+Alt+0/1/2, each as one recorded edit | `keyCommands.ts` | A dispatch in `AddEditKeyHandlers` and in `BloomField`'s Shift+Enter and no-indent hooks |
| **3.4** The toolbar | The floating selection toolbar in React: bold, italic, underline, superscript, colour through Bloom's colour picker, clear formatting, link | `FormatToolbar.tsx`, `formatToolbarPlacement.ts` | e2e `helpers/selectionToolbar.ts` learns the new toolbar; `CanvasElementClickOutside.ts` counts it as inside |
| **3.5** Clipboard | Copy, cut, paste and drop owned by Bloom: the allow-list on paste and drop, the BloomField paste transforms, the Paste button and a whole-element paste, one undo entry each | `clipboard.ts`, `pasteHandler.ts` | Dispatches in `cutSelectionImpl`, `pasteImpl` and `BloomField`'s paste hooks; the flag's checkbox and string (§4.12) |
| **3.6** The rest of the surface | Every remaining entry of the flag-on failure list: the format gear's wait, placeholders, pictures and tables in text, Talking Book's cleanup, the reader tools' own history standing down, the save's clean copy | As needed, small | One dispatch per consumer in §2.1's table |

#### Preparation from PR 8521

Hatton's PR 8521 (§4.15) holds three changes that are right on `master` whatever the flag says.
They change what Bloom does with the flag off, so they are not part of a dormant slice: each is a
small PR of its own against `master`, with its own card under BL-6681, reviewed like any other
change, and Hatton is co-author of its commits (§10 decision 13). Each is redone from his branch
`BL-17020-undo-prep` against `master` as it is then, with his unit tests, and not cherry-picked:
`master` has changed the same files since October, the undo keys of a reader tool among them
(PR 8629), so each change is first checked for what `master` already does.

| Change in PR 8521 | Its files there | When it is needed |
| --- | --- | --- |
| **The reader tools read the text boxes and paint highlights, and never rewrite a box.** The markup pass records and restores the caret only when a box may be rewritten (Talking Book's asynchronous markup, or a comment or an nbsp to clean up). | `readerToolsModel.ts`, `readerHighlights.ts`, `jquery.text-markup.ts`, `pageEditingMarkup.ts`, `decodableReaderTool.tsx`, `leveledReaderTool.tsx`, with `readerToolsMarkupSpec.ts` and `pageEditingMarkupCaretSpec.ts` | **Best before slice 3.2, which does not depend on it.** A rewrite of the box while a typing transaction is open is exactly the unrecorded change that §4.6 has to survive, and the fewer boxes the markup pass rewrites, the less the selection offsets of §4.3 have to carry. The experiment of §12.3 ran without this change, and every test of the caret that ran passed, so slice 3.2 can be built without it. What the change still buys is fewer unrecorded rewrites of a box, and no walk of the box after each key while a reader tool is open (§4.3). |
| **Show Invisibles splits only the text nodes that hold invisible characters, and puts the same nodes back.** | `showInvisibles.ts`, with `showInvisibles.test.ts` | **With slice 3.6.** A box snapshot does not need node identity, so nothing earlier depends on it; it removes one more rewrite of a box's HTML by a regex. |
| **A canvas element's resize ends fitted to its picture, and selecting an element that fits writes nothing**; duplicating an element copies its recording with one request. | `CanvasElementManager.ts`, `CanvasElementHandleDragInteractions.ts`, `CanvasElementDuplication.ts`, with `canvasElementResizeFitSpec.ts` | **At any time; no slice depends on it.** It changes no text box. It matters to canvas entries on the stack (Stage 2b and whatever follows it), which should not see a size change that the user did not make. |

The parts of PR 8521 that exist only for CKEditor's filling character (leaving U+200B out of the
reader tools' analysis and snapshots) are taken with the first change, because CKEditor stays the
editor with the flag off until Stage 5.

#### Slice 3.0: the flag and the baseline

The edits are those of §4.12, and the spike branch of §12 already has the two that matter. Its
product is `FLAG-ON-BASELINE.md`: for the whole e2e suite run with
`BLOOM_E2E_EXPERIMENTAL_FEATURES=new-text-editor`, each failing spec, the first error, and which
slice is expected to fix it. A spec that fails only because a *helper* reads `CKEDITOR.instances`
is listed under the helper, once. The list is regenerated at the end of each slice.

**A flag-on list has the flag-off list of the same build beside it.** Some specs fail for a
reason that is not the editor's, and only a flag-off run of the same build shows which. On
2026-12-25, `source-bubble-cursor-focus` failed with the flag off as well as with it on, from a
defect on `master` ([BL-17619](https://issues.bloomlibrary.org/youtrack/issue/BL-17619)), and
`keyman-longpress-off` failed both ways when the UI was served by the Vite dev server (§12.3).
The whole-suite run of §12.4 had such a control, and that section lists what else the run added
to this slice.

**The baseline is this slice's own whole-suite run, made with the guards in.** The run of §12.4
was made with no guard, and 101 of its 138 failing files stopped at one of the first four
entries of §4.12's list. Once
the guards are in, each of those files either passes or fails at its next missing behaviour, and
that second list is what slices 3.2 to 3.6 are sized against. The run is dispatched on CI in the
way that §12.4 describes, from this slice's branch.

**Two failures of §12.4 are not this slice's to fix, and the baseline lists them under slice
3.2.** With CKEditor not loaded, showing a page of a reference book and leaving it wrote the page
(`reference-books-survive-a-visit`), and typing into a Choose Word button's text box left the box
empty (three specs). The follow-up to §12.4 traced both to the filler `<br>` that CKEditor keeps
in an empty paragraph, and the first also to the attributes that CKEditor sets on every box
(§4.14 items 25 and 27). No guard of this slice changes either, because the cure is something
that the new editor does when it attaches to a box.

The nightly gets a second e2e pass with the variable set. It reports its failures as a count on
its own check and never fails the night, until Stage 4 makes it the main pass. The pass is added
only after a dispatched flag-on run has shown that every shard finishes well inside the job's
time limit: in the run of §12.4 the slowest shard's tests ran for 155 minutes, because each
failing test waits out its own time limit, and the workflow stops a shard's tests and drops the
unfinished ones 165 minutes after the shard's job starts, a time that includes the job's setup
and build. So that shard had fewer than ten minutes to spare.

This slice is also where the guards go in (the list is in §4.12), so that from here on a flag-on
failure means a missing behaviour. With the flag off it changes nothing that a user or a test can
see. The five e2e helpers that read CKEditor's objects (`selectionToolbar.ts`, `undo.ts`,
`canvasElements.ts`, `ckeditorStartup.ts`, and `blockCkeditorCanUndo` in `inlineImages.ts`) learn
to ask Bloom instead, through one page-side function that says whether the focused box is ready
for typing and has a selection, so that a spec does not fail for the helper's sake. The same
function is the helpers' signal that the editors are ready; the throwaway slice of §12.3 stood
in for that signal with "some box is marked", which is too crude to keep (§4.12). The one spec
that reads `bloomCkEditor` itself, `reader-tool-keeps-caret`, goes through a helper too.

**Tests whose subject is CKEditor itself run only with the flag off.** No change to a helper can
make them pass without CKEditor, because what they check does not exist there:
`typing-before-ckeditor-is-ready.spec.ts` holds back the request for `lib/ckeditor/config.js` to
type while CKEditor is still loading, and the tests of `undo-routing.spec.ts` that assert which
CKEditor history a key reached. This slice marks each of them to be skipped when
`BLOOM_E2E_EXPERIMENTAL_FEATURES` holds `new-text-editor`, with the reason in the skip, and
`FLAG-ON-BASELINE.md` lists them apart from the failures, so that they are never counted as
something a slice must fix. They keep running with the flag off, and so keep covering the old
path, until Stage 5 deletes them with the code they test. The behaviour that a user sees in the
same places (typing as soon as a page shows, each undo key reaching the newest change) gets a
spec that does not name an editor, in slice 3.2, and that spec runs both ways.

Exit: flag off, everything green as before. Flag on, the Edit tab loads, takes typing and saves in
a Basic Book, a Decodable Reader, a Talking Book and a comic page; the baseline, from a
whole-suite run with the guards in, is committed.

#### Slice 3.1: the pure engines

New files that nothing imports, so this slice cannot break anything and can be written by several
agents at once, one file each. Each is a function of a DOM fragment or a string, tested in vitest:
plain specs for the string work, and `*.browser.spec.ts` (which vitest runs in headless Edge)
wherever a real `Range`, `Selection` or layout is needed.

| File | What | Must reproduce |
| --- | --- | --- |
| `inlineFormat.ts` | Bold, italic, underline, superscript, colour and clear-formatting over a `Range`, with no `execCommand` (§4.5) | §4.14 items 6, 7, 9 and 10: a pending format at a collapsed caret, legacy `b`/`i` counted as bold/italic, the toggle rule from the start of the selection, merging of neighbours, colours that never nest, clear-formatting's splitting. It must leave `audio-sentence`, `bloom-highlightSegment` and `bloom-linebreak` spans and every island exactly as they are. |
| `pasteSanitizer.ts` | The default-deny allow-list that replaces `config.pasteFilter` (§4.8), as a function from an HTML string to an HTML string | §4.14 items 13 to 15. Its tests are the adversarial rows of `PASTE-DROP-BASELINE.md`, asserted on what survives. |
| `selectionApi.ts` | `captureSelectionOffsets` and `restoreSelectionOffsets` for a caret or a range (§4.3), taking a root element and not a hard-coded frame; `getCleanHtml` (§4.7) | A caret and a range through every rewrite that the markup pass makes, a range that was selected backwards (its focus before its anchor), and the two cases that characters and `<br>` counts alone cannot tell apart (§4.3): the end of a paragraph against an empty paragraph after it, and the two sides of a picture in the text |
| `boxSnapshot.ts` | Capture and restore of one box's content with selection markers and islands (§4.6) | Round trips over boxes holding pictures in the text, a nested table with live handlers, `audio-sentence` spans, an empty box, a box of bare text |
| `autolink.ts` | A paste that is exactly one URL or one email address becomes a link (BL-6845) | Paste only, never on typing |

The undo snapshot is `boxSnapshot.ts` and not `pageSnapshot.ts`, because `js/pageSnapshot.ts` is
the copy of the page that is sent for saving (BL-13502). The first work on `boxSnapshot.ts` is to
find a case that fails when a box that holds a picture is restored from a plain string, and to
make that case a test, because the experiment of §12.3 found no such failure in the e2e suite
(§4.6).

Exit: the specs pass; `pnpm lint` and `pnpm typecheck` are clean; nothing imports the files.

#### Slice 3.2: typing and undo

Slice 3.2 rests on two design decisions: selection offsets through the markup pass, and box
snapshots as undo entries. Both held in the throwaway version of this slice that the experiment
of §12.3 built on 2026-12-25. Five items of the list below come from that experiment: the
listeners that closing a typing transaction takes, the undo keys of the other frames, the split
of the text node at the caret, a `tabindex` on each box, and the specs that assert a limit of
the old undo engines. Two more come from the follow-up to the whole-suite run of §12.4: the
filler in an empty paragraph with the attributes that CKEditor sets, and the save of a page.

- `BloomTextEditor.ts`: `attachBloomTextEditor(box)`, synchronous. `attachToCkEditor` begins with
  `if (useNewTextEditor()) return attachBloomTextEditor(element);`, so its four call sites need no
  edit. In this slice it sets `spellcheck="false"` (BL-12205) and `tabindex="0"` (§4.14 item
  26), and `role="textbox"` and `aria-label="false"` (§4.14 item 25, §10 decision 18). It puts a filler `<br>` into each empty paragraph of the box and keeps one there
  whenever an edit leaves a paragraph empty (§4.14 item 27). It sets the paragraph separator to
  `p`, starts the typing transactions, and owns what
  `BloomField.WireToCKEditor` hung on CKEditor's events and that does not belong to a later
  slice: the BL-13779 content-changed hook, the BL-11745 qtip order on focus and blur, and
  `EnsureCaretNotInsideLineBreakSpan` on `selectionchange`.
- The save of a page: with the flag on, `copyCkEditorDataToClone` writes each box through
  `getCleanHtml` (§4.7), which takes the fillers out and writes a box that holds one empty
  paragraph as an empty box. This comes forward from slice 3.6, because without it a page that
  nobody edited is saved differently from how `master` saves it (§12.4). A unit test gives
  `getCleanHtml` an empty box, a box with text, and a box with an empty paragraph between two
  paragraphs of text.
- `typingTransactions.ts`: §4.6. `beforeinput` opens a transaction, and the composition events
  hold it open through a composition. Closing a transaction takes more listeners than
  `beforeinput`: `keydown`, `input`, `focusout` and the composition events on the box,
  `mousedown` and `mouseup` on the document, and `blur` on the window (§4.4 says which rule each
  one serves). The file cancels `beforeinput` `historyUndo` and `historyRedo` and sends them to
  the stack (§4.4). It blocks a delete whose target ranges cover a `bloom-preventRemoval`
  element, which replaces `PreventRemovalOfSomeElements`'s `execCommand("undo")`.
- `textEditHistory.ts`: the seam of §4.15. It is the only file in `textEditor/` that imports from
  `undo/`.
- Undo keys in the page frame: with the flag on, `setUpPageUndo` installs a handler that sends
  Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z to the stack always (origami in Change Layout mode and form
  fields excepted), and does not register the `ckeditor` and `toolbox` providers. The reader
  tools' own history is then redundant, because a box snapshot holds whatever the box held;
  `readerToolsHandleUndoKeys` answers no with the flag on. Table entries can gain redo here (§10
  decision 8 said so).
- Undo keys in the toolbox frame and in the workspace's own window. The handler that
  `setUpPageUndo` installs is in the page frame. After a click on a control of the toolbox the
  focus is in the toolbox frame, and after a click on the top bar it is in the workspace window,
  and a Ctrl+Z that is pressed there does not reach the page frame's handler: in the experiment
  of §12.3 the first test of `undo-reader-tools.spec.ts` failed with the stack seeing no undo,
  until the experiment's throwaway code listened in those two windows as well. So with the flag on, a listener on the
  toolbox frame's window and one on the workspace window send the three undo keys to the page's
  stack. Three details each cost the experiment a failing run:
  - **Which controls pass the keys on.** A checkbox, a radio button and a button pass the keys
    on to the page's stack (a MUI switch is an `input[type=checkbox]`). A text field, a dialog
    and an open list keep the keys for themselves.
  - **The listener is replaced when the page changes.** The page frame's stack is new on each
    page load (§4.2), but the `window` objects of the toolbox frame and of the workspace are the
    same objects from one page to the next. So "already installed" is decided by the page's
    `document`, and a listener that was installed for an earlier page is removed. This is the
    cross-frame half of §4.10, met in practice.
  - **The toolbox may load after the page.** So the listener is installed again when typing
    starts.
- `markupSelectionOffsets.ts`: the four functions of `markupSelectionPreservation.ts`, on selection
  offsets of the shape that §4.3 gives, and recording nothing when nothing can rewrite the box
  (§4.3). It splits the text node at the caret after it puts the caret back, where
  `caretSplitToKeep` wants the split, and `typingTransactions.ts` makes the same split before a
  Backspace or Delete lands (§4.3, BL-17288). The split before a Backspace or Delete passed in
  the experiment; the split after a restore has not been tested in a running Bloom, so this
  slice adds an e2e test of the Devanagari edit in which a tool rewrites the box during the
  edit.
- New expectations in four e2e spec files that assert a limit of the old undo engines or read
  CKEditor's own state. **This is a change that a user will see.** On `master`, typing that was
  done before a picture change cannot be undone. With typing on the stack, Ctrl+Z will walk back
  through typing and picture changes in the order in which they were made. Slice 3.2's PR
  description and its notes for testers say so.
  - `inline-images-undo-keyboard` (its sixth test) and `inline-images-decodable-reader` (two of
    its six tests) assert the old limit. Each of those tests gets the new order as its
    expectation with the flag on, and keeps the old limit as its expectation with the flag off,
    because no slice may add a failure with the flag off.
  - `undo-routing`, and the e2e helpers `blockCkeditorCanUndo` and
    `waitForUndoAvailableFrom(page, "ckeditor" | "readerTools")`, name the engine that an undo
    comes from. With the flag on there is one engine. Slice 3.0 sets aside the tests of
    `undo-routing` whose subject is CKEditor; this slice writes the spec of the same behaviour
    that names no editor.
  - `reader-tool-keeps-caret`: its first test (switching to another program and back) reads
    `bloomCkEditor._.savedSelection` in its own setup, and needs a setup that works with the new
    editor. Its other two tests passed in the experiment.

Not yet in this slice: formatting, Enter, paste. With the flag on those still fall to the browser,
which is why the flag stays a developer's switch until 3.5.

Exit: with the flag on, the typing, undo, reader-tool and Talking Book specs of the baseline pass
(the list is in `FLAG-ON-BASELINE.md`). So do the tests of `undo-typing.spec.ts` and
`undo-reader-tools.spec.ts` that come over from BL-17020: 11 tests and 4 tests as they are, and
one test of each file rewritten, with four helpers written again for the stack (§4.15). The two
files cannot pass as they are on BL-17020's branch, because one test of each asserts something
that is not true of the stack on `master`. The four spec files with new expectations pass with
the flag on and with it off. With the flag on, `reference-books-survive-a-visit` passes for
every one of its books, which is the check that a page that nobody edited is saved as `master`
saves it, and the three Choose Word specs of §12.4 pass. A person has typed with Keyman, a Windows IME and the long-press
panel, and pressed the physical undo keys (`undo-physical-keys.manual.ts`); the checklist of
§12.5 is the model for that hour.

#### Slice 3.3: keys

`keyCommands.ts`, through `beforeinput` (`insertParagraph`, `delete*`, `formatBold`,
`formatItalic`, `formatUnderline`) and `keydown` for the shortcuts that have no input type
(Ctrl+Space, F6 to F8, Ctrl+Alt+0/1/2). §4.14 items 1 to 7 are its specification, as measured in
WebView2 (§12.2): only the behaviours where Chromium by itself does the wrong thing get code.
That makes three pieces. **Enter** is left to the browser and corrected after the event: the
trailing `&nbsp;`, the `bloom-noIndent` class, and the separator set to `p`. **Joining blocks** is
Bloom's own code, for Backspace, Delete and an insertion over a selection that crosses blocks,
because the browser's join strips an `audio-sentence` span of its id and class. **The formatting
shortcuts** cancel the browser's `beforeinput` and call `inlineFormat.ts`. Shift+Enter is already
Bloom's own handler and works without CKEditor. The slice replaces every `execCommand` call in
the page frame, and each command is one `recordTextEdit`.

Exit: the formatting-shortcut and paragraph specs pass with the flag on, and new browser specs
cover Enter inside an `audio-sentence` span, inside bold, and in a no-indent paragraph, and a join
across paragraphs by Backspace, by Delete between two `audio-sentence` spans, and by typing over
a selection that crosses two paragraphs.

#### Slice 3.4: the toolbar

`FormatToolbar.tsx`, a React component placed from the selection's rectangle, localized directly,
hidden for `bloom-userCannotModifyStyles` (BL-14947), hosting the same hyperlink dialog as today
(§10 decision 2). §4.14 items 8, 9, 11 and 12 are its specification: pressed states, the colour
picker's live reports as one undo step, focus and selection kept while a button is pressed. Its
placement must do what `ckeditorToolbarPlacement.ts` does (BL-17442). The e2e helper
`helpers/selectionToolbar.ts` finds the toolbar by test ids that both toolbars can carry, so the
specs do not change.

Exit: `text-formatting-shortcuts`, `all-format-controls`, `text-color-picker`,
`canvas-bubble-text-formatting`, `canvas-bubble-toolbar-at-page-top`, `copy-formatted-word` and
`decodable-reader-marks-survive-formatting` pass with the flag on. A person has looked at the
toolbar beside CKEditor's and at its colours and icons.

#### Slice 3.5: clipboard

`clipboard.ts` owns `copy` and `cut` on a text box and produces `text/html` and `text/plain`
behind one seam (§4.9, §10 decision 3); read `origin/BL-16459-clipboard-failure-reporting` and
PR 8140 first. `pasteHandler.ts` owns the `paste` event, drops, and the C#-initiated
`pasteClipboard`, including the path that replaces the whole content of a canvas element that is
selected but not being edited, and it leaves a picture paste to `inlineImagePaste.ts`. §4.8 and
§4.14 items 13 to 19 are the specification. The BloomField transforms (verse markers, audio-span
ids, first-paragraph unwrapping) move here and run after the sanitizer;
`restoreHtmlMarkupIfNecessary` (BL-12357) is checked against its repro and not ported, because
both things it compensates for are CKEditor's.

Exit: the ten paste specs and `talking-book-paste` pass with the flag on; the adversarial rows of
`PASTE-DROP-BASELINE.md` are an e2e spec that passes for paste and for drop. **From here on the
flag is worth a tester's time**, and the checkbox is announced to them.

#### Slice 3.6: the rest of the surface

Whatever `FLAG-ON-BASELINE.md` still lists, consumer by consumer from §2.1's table. Expected:
`StyleEditor.AttachToBox`'s wait, `PlaceholderProvider`, `inlineImageInteractions`
(`restartTypingHistories`), `tableEditing`'s attach order, `audioRecording.cleanUpCkEditorHtml`,
the BL-16916 focus workaround, and `pasteImageCredits`. Its test for `role` and `aria-label`
stays as it is, because the new editor sets both (§4.14 item 25, §10 decision 18), so this
slice takes up only what its spec still fails on.

Exit, and the exit of Stage 3: **the whole e2e suite passes with the flag on wherever it passes
with the flag off** (apart from the tests of CKEditor itself that slice 3.0 set aside);
`pnpm test`, `pnpm lint`, `pnpm typecheck`, `build/agent-vite.sh` and the C# suite are green; the
behaviour inventory has no open row.

### Stage 4: flip the default and soak

- `Book.AddJavaScriptForEditing` loads CKEditor only when a new token, `old-text-editor`, is on;
  the nightly's two passes swap. The old path stays reachable through the development period only.
- The `ckeditor` and `toolbox` providers, `ckeditorChanges.ts`, the CKEditor half of
  `changeOrder.ts` and the old `undoKeys.ts` stay through this stage, and are used only when
  `old-text-editor` is on. On the old path, typing is still in CKEditor's own history, and those
  files are what lets the Undo button and the undo keys reach it and order it against the
  stack's entries. Without them the old editor would have no working undo, and it could not be
  compared with the new one during the soak. Stage 5 deletes them with the old path.
- Convert origami's undo to entries on the stack, **keeping the clone** (it carries the
  jQuery-bound handlers that make its restore work, §4.11), and retire its own key handler in the
  same commit, so that its Redo never stops working. Convert `ImageUndoManager`'s commits to
  entries. `legacyUndoProviders.ts` then holds only the two providers of the old editor.
- Soak on real books: a Talking Book, a decodable and a leveled reader, a drag-activity book, a
  right-to-left book, a book with pictures and a table in its text, and typing with Keyman and an
  input method.

### Stage 5 — Delete (mechanical; regenerate rather than rebase)

- `src/BloomBrowserUI/lib/ckeditor/**` (1.5 MB) and `typings/ckeditor/`.
- The undo wiring of the old editor, which Stage 4 kept for the `old-text-editor` path:
  `undo/legacyUndoProviders.ts` (by then only the `ckeditor` and `toolbox` providers),
  `undo/ckeditorChanges.ts`, the CKEditor half of `undo/changeOrder.ts`, and the old
  `undo/undoKeys.ts`.
- C#: the script tag in `Book.AddJavaScriptForEditing` (and the dead commented line above it);
  the skin path in `ProjectContext.cs`; the icon special case in `BloomServer.cs`; the script
  strip in `BookProcessor.cs`.
- Everything in §2.1's table that says so: `keepTypingWhenCkEditorLoads.ts`,
  `ckeditorToolbarPlacement.ts`, `OverflowChecker.ckEditorsStillLoading`,
  `copyCkEditorDataToClone`, `onlyPutTextBack`, `restartTypingHistories`, the BL-16916 focus
  workaround, the `errorHandler.ts` exception, and BL-17178's table placeholders if they have
  merged. The Devanagari split (BL-17288) is not deleted: `mergeAdjacentTextNodes` and
  `caretSplitToKeep` stay, and only their handling of CKEditor's filling character goes (§2.1,
  §4.3).
- CSS: `.cke_*` rules in `editMode.less`, `audioRecording.less`, `qtipOverrides`; the whole
  `hideAllCKEditors` mechanism (BL-12448 becomes moot — our toolbar simply isn't rendered until
  we want it).
- TS: `localizeCkeditorTooltips`, `updateCkEditorButtonStatus`, `doWhenCkEditorReady*`,
  `removeCommentsFromEditableHtml` (BL-4775 was a CKEditor artifact), `setCkeditorBookmarkContent`
  and `cleanUpNbsps`'s bookmark-emptying, `removeTrackedCkEditorFillingChar`,
  `fixUpEmptyishParagraphs` and `safelyReplaceContentWithCkEditorData` (verify first),
  `removeCkEditorMarkup` in `jquery.text-markup.ts`, `PlaceholderProvider`'s `instanceReady`
  branch, `StyleEditor.AttachToBox`'s gate, and the `activateLongPressFor` re-attach after the
  editors are wired (in `bootstrap` and in `setUpBoxesBuiltAfterLoad`).
- The **duplicate Ctrl+V `keydown` handler** in `bloomEditing.ts`, which exists only
  because CKEditor swallows `paste` inside editables. Once it doesn't, the document-level
  `paste` listener fires normally. Verify that before deleting — this is exactly the kind of
  workaround whose removal is the payoff.
- Renames: `ckeditableSelector` → `richTextEditableSelector`, `attachToCkEditor` →
  `attachBloomTextEditor`, and the `ckeditorCanUndo`/`ckeditorUndo` cross-frame exports.
- **The flag itself** (§4.12): both tokens, the Experimental page's checkbox and its XLF entry,
  the `BLOOM_NEW_TEXT_EDITOR` variable, the fixture's use of it, the nightly's second pass, the
  body class and `useNewTextEditor()`.
  The XLF entry is `translate="no"` and therefore freely removable (§4.12). **If `master`
  branches for a beta before this has happened, the beta branch is patched to take the checkbox
  out** (§4.12, §10 decision 17), so this deletion has no calendar deadline.
  Deliberately *not* doing: clearing the obsolete token from users' saved settings. There is
  precedent for it (`MigrateFromOldSettings` does `SetValue("webView2", false)`), but the flag never
  ships beyond in-house testers, so a handful of stale tokens in their settings is harmless and not
  worth the migration code.
- Specs encoding CKEditor artifacts: `editableDivUtilsSpec.ts`, `toolboxSpec.ts`,
  `audioRecordingSpec.ts`, `jquery.text-markupSpec.js`, `ckeditorChangesSpec.ts`,
  `inlineImagesCkEditor.browser.spec.ts`, `keepTypingWhenCkEditorLoads.test.ts`, and the e2e spec
  `typing-before-ckeditor-is-ready` with `helpers/ckeditorStartup.ts`.
- **Keep, but relabel, the legacy-book cleanups.** Books on disk contain `cke_*` classes,
  `cke_bm_*` spans, `data-cke-saved-href`, ZWSPs and `<br></p>`. Move the `cke_` class stripping
  of `editorChromeCleanup.ts`, `HtmlDom.CleanupAnchorElements`'s `data-cke-saved-href` part,
  `BookData.IsCkEditorBookmarkSpan`, `XmlHtmlConverter`'s `<br></p>` regex and `PublishHelper`'s
  ZWSP scrub into one new `LegacyCkEditorCleanup` class, documented as migration-only, and leave
  the call sites. Removing them is a separate future decision (§10 "Still genuinely open").

### Stage 6 — Reap the simplification

With the CKEditor references gone, the async-init scaffolding has no reason to exist:
`doWhenPageReady` becomes trivial, `SetupElements` no longer races anything, and the
`requestPageContentDelay` bookkeeping can probably shrink. Do this as a **separate** pass with
its own review, not smuggled into Stage 5, because it changes real page-load ordering.

Also examine, but do **not** assume deletable: `audioRecording.setHighlightSession`
(`audioRecording.ts:198-202`), a superseding counter for overlapping page-setup rounds
("*newPageReady fires twice*", BL-15300 highlight flash). It is the surviving relative of the
race that originally opened BL-6681 (see §11), but "newPageReady fires twice" is not obviously
CKEditor's doing. Measure before touching it.

## 7. Test strategy

- **The e2e suite with the flag on is the acceptance test.** `src/BloomE2E` has about 620 spec files
  that drive the real Bloom; about 50 are about text editing, and the rest edit text on the way to
  something else. Running all of them with `BLOOM_E2E_EXPERIMENTAL_FEATURES=new-text-editor`
  (§4.12) is what says the new editor does what CKEditor did, and the count of failures is the
  project's measure of progress (§6). A behaviour of the inventory that no spec covers gets a spec
  in the slice that replaces it, written to pass on CKEditor first, so that it tests the behaviour
  and not the new code.
- **The specs must not know which editor is in use.** Five helpers do know today
  (`helpers/selectionToolbar.ts`, `undo.ts`, `canvasElements.ts`, `ckeditorStartup.ts`, and
  `blockCkeditorCanUndo` in `inlineImages.ts`), and so does one spec, `reader-tool-keeps-caret`,
  which reads `bloomCkEditor._.savedSelection`. Those are the places that change, and the spec's
  read moves into a helper. A test whose subject is CKEditor itself
  (`typing-before-ckeditor-is-ready`, and the CKEditor route of `undo-routing`) cannot pass
  without CKEditor whatever the helpers do. From slice 3.0 it is skipped when the flag is on and
  keeps running with the flag off, slice 3.2 adds a spec of the same behaviour that names no
  editor, and Stage 5 deletes it with the code it tests (§6, slice 3.0).
- **Vitest, plain specs** for what is a function of strings or of a static DOM: `pasteSanitizer`,
  `autolink`, the arithmetic of selection offsets, `UndoStack`.
- **Vitest, `*.browser.spec.ts`** for what needs a real browser: `inlineFormat` over real Ranges,
  `boxSnapshot` round trips, and the `beforeinput` layer (`typingTransactions`, `keyCommands`).
  `pnpm test` runs these in headless Edge, the same engine as WebView2, so native editing,
  `beforeinput` and `getTargetRanges()` are real there, and this layer needs no running Bloom.
- **Input methods.** `helpers/keys.ts` can show and commit an input method's composition over
  CDP, so the composition path has automated coverage. Keyman, a real Windows IME and the physical
  undo keys still need a person once per slice that touches typing.
- **`pasteSanitizer` gets the most aggressive tests in the project**, because it guards a safety
  property whose failure is silent (§4.8): an adversarial corpus, assertions on what *survives* so
  that an unlisted tag cannot slip through, and payloads captured from real web pages, Word,
  LibreOffice and Google Docs (`paste-keeps-text-formatting.spec.ts` already holds such samples).
- **C# tests** through `build/agent-dotnet.sh` for the flag and, in Stage 5, `LegacyCkEditorCleanup`.
- **A person looks at what only a person can judge**: the toolbar's look, the feel of undo
  grouping while typing, and each slice's notes from the `add-human-test-ideas` skill.

## 8. Risks, ranked

1. **Inline-formatting engine correctness.** Nesting, selections crossing element boundaries,
   RTL, Bloom's structural spans. *Mitigation:* pure functions, heavy unit tests, a dev harness
   page, and shipping behind the flag long before it's default.
2. **Snapshot restore re-initialization.** Restoring HTML must leave canvas elements, Comical,
   qtips and talking-book highlighting working. Origami is precedent for the *concept* only —
   it restores a `clone(true)` (handlers and data included) in layout mode where
   `contentEditable` has been stripped, so it is not precedent for the innerHTML restore path.
   *Mitigation:* the handler-lifetime design in **§4.10** is the prerequisite, not an
   afterthought — including calling `applyToolboxStateToPage()` so the toolbox frame's observers
   recover. Land `reinitializePageAfterRestore()` in Stage 3 where no CKEditor instances need
   resurrecting. **Mostly dissolved by tiering (§4.11)**: typing and formatting undo restore one
   editable's `innerHTML` and reinit nothing; canvas-element undo restores one subtree through the
   existing `refreshCanvasElementEditing`; origami keeps its own working clone restore. Nothing left needs a generic full-page reinit, so **don't build
   one.** Navigation-based restore was considered and rejected — it would require the book DOM to
   already hold the undone state, whose only route in is the save's merge phase (§4.11).
3. **Silently losing paste/drop sanitizing.** Ranked this high not because it is hard but
   because it is **invisible**: nothing fails, no test goes red, and the damage arrives later as
   a user's book containing a pasted table that Bloom's UI cannot edit or delete. Drop is the
   sharper edge of the two, since Bloom has no drop filtering of its own at all today and
   CKEditor has been quietly covering it (§4.8 point 3). *Mitigation:* adversarial inventory
   rows captured **before** any change, a pure sanitizer built early, and both paths tested.
4. **Native browser undo diverging from our stack.** Addressed by the `beforeinput`
   `historyUndo`/`historyRedo` fence (§4.4); listed here because forgetting it is silent and
   corrupting rather than obvious.
5. **Save interleaving.** Dissolved by BL-13502: the page sends Bloom a clean copy after every
   change, an undo included, and there is no in-flight save to collide with (§4.11). What is left
   is to check that the clean copy is right for a box with no CKEditor.
6. **IME / longpress / complex scripts.** The current `keydown` code has a history here
   (BL-3900, BL-5215). `beforeinput` plus composition-awareness is the fix, but it needs testing
   with a real IME and with the longpress character map.
7. **Paste fidelity.** The BloomField transforms encode hard-won behaviour. Move them unchanged
   and test against the inventory — except BL-12357, which cannot be moved unchanged (Stage 3).
   Distinct from risk 3: that one is about letting *too much* through, this one about mangling
   what we do let through.
8. **Talking-book audio files vs undo — mostly benign, one path to check.** Support-file cleanup
   runs only from `Book.BringBookUpToDate` (`Book.cs:1112`) and publish/upload paths
   (`BookStorage.CleanupUnusedSupportFiles`, `BookStorage.cs:2623-2632`), **not** on page save.
   So within an edit session, files referenced by restored spans still exist. The remaining
   exposure is the talking-book tool's *explicit* delete / re-record actions; scope the
   investigation to that path only.
9. **Cross-frame lifetime.** Settled in §4.2: the stack lives in the page frame and dies with it,
   so no entry can outlive the page it describes. Keep it settled.
10. **Unrecorded changes.** Much that changes a page will stay unrecorded for a long time (§4.1),
    and any of it can leave the page in a state an older entry does not expect. Mitigated by the
    check-before-undo rule (§4.1) and by keeping entries narrow; tests should interleave recorded
    and unrecorded changes. Typing entries deliberately do not compare (§4.6), because unrecorded
    changes to a box are routine; what they risk instead is undoing such a change along with the
    typing, which is acceptable for markup that the tools put back and must be tested for
    Talking Book's recordings (risk 8).
11. **Two undo engines.** John chose the stack on 2026-12-25 (§10 decision 11), but BL-17020 is
    neither merged nor withdrawn (§4.15), so the choice could be reopened, and work on the stack
    would then have to be redone on the page history. Mitigated by the seam in
    `textEditHistory.ts`, which keeps that cost to one file.
12. **More than text inside the text.** Pictures in a box, and soon tables, are live elements,
    and a string is not expected to restore what is attached to them (§4.6 says what is shown
    and what is not). The island rule of §4.6 covers typing undo; formatting, paste,
    cut and block joins each have to step round an island too, and each needs a test with a
    picture in the middle of the selection.
13. **The suite knows the old editor.** Specs that pass on CKEditor for incidental reasons (a
    wait for `CKEDITOR.instances`, a `cke_` selector) fail with the flag on without saying
    anything about the new editor. Mitigated by fixing the helpers first, in slice 3.0's
    baseline, so that the failure count means what it says.

## 9. Follow-ups this design makes cheap

- **A visible Redo button.** Redo itself is in scope, but Ctrl+Y-only (§10 decision 1). A toolbar button is
  where the remaining cost sits: there is **no Redo plumbing in C# at all** today — no
  `RedoCommand`, no `SetEditingCommands` parameter, nothing in the `updateEditButtons` websocket
  payload, no icon, no XLF entry. All of that is separable and can be added later without touching
  the stack.
- **Undo labels in the UI** — "Undo Delete canvas element" as the button tooltip.
- **Wider undo scope** — style changes, book-level operations, multi-page undo all plug in as new
  entry types without touching the stack.
- **Taking `role="textbox"` and `aria-label="false"` off the text boxes**, as a change of its own
  after Stage 5 (§10 decision 18). Through Stage 5 the new editor sets both as CKEditor does;
  `aria-label="false"` is an accident of Bloom's CKEditor configuration (`config.title = false`).
  The change alters what Bloom saves for a page that nobody edited (§4.14 item 25), which is
  why it is kept apart from the replacement. It needs new reference books for the e2e spec
  `reference-books-survive-a-visit`, and another way for `EditableDivUtils.pasteImageCredits`
  to know the box that it pastes into.

## 10. Decisions

Everything here is settled. Recorded with the reasoning so a later session doesn't reopen it.

1. **Redo: in scope, extended rather than dropped — keys only (Ctrl+Y, and Ctrl+Shift+Z, which
   is also Redo today and stays), no toolbar button.**
   Origami has a Redo today, and removing it while unifying the stacks would be a small regression
   for layout-mode users. The cost is small provided we take the two cheap routes in §4.1: an
   index-based stack, and capturing the redo state lazily at undo time (origami's existing trick),
   so nothing is paid per keystroke. Ctrl+Y is a JS-only key handler, matching origami's current
   affordance exactly and needing **zero C# plumbing** — which matters, because Bloom has no Redo
   plumbing whatsoever today (no `RedoCommand`, no `updateEditButtons` field, no icon, no XLF
   entry). A visible button is deferred to §9 and can arrive later without touching the stack.
   `redo?()` stays optional, so an entry kind whose redo is hard can come later, acting as a redo
   floor until it does.
2. **Hyperlink UI: keep the current `showLinkTargetChooserDialog` flow exactly.** The new
   `FormatToolbar.tsx` hosts the same button invoking the same dialog. No behaviour change.
3. **Clipboard (BL-16459): seam only.** `clipboard.ts` produces rich **and** plain payloads and
   keeps the write behind one interface, but still writes from JS, so a genuinely safe cut remains
   impossible and BL-16459 stays open — much cheaper to close later, because the seam is the part
   that is expensive to retrofit (§4.9). Explicitly **not** doing the C# multi-format write or the
   "HTML Format" byte-offset header in this project.
4. ~~Delete-page undo keeps every deletion in the session~~: superseded by decision 7, which drops
   delete-page undo.
5. **The flag** is an `ExperimentalFeatures` token, latched into the page by a body class (§4.12).
   Developers turn it on with `BLOOM_NEW_TEXT_EDITOR`, the e2e suite on the command line, and
   testers, from slice 3.5, with a checkbox on the Experimental page of Collection Settings. The
   checkbox's XLF entry is `translate="no"`, so removal is free. The checkbox is not meant to be
   in any beta: decision 17 says what happens when a beta branch is made before Stage 5 has
   removed it. Deliberately *not* clearing the obsolete token from testers' settings.
6. **A `runUndoable` gesture is one compound entry of everything pushed inside it** (§4.13),
   decided 2026-10-02 in John's review of Stage 1. Undo reverses all the parts, last first; redo
   replays them in order, and only if every part can. Keeping just one of the pushes would work only
   if the outer operation's entry happened to capture the whole gesture, and would oblige every inner
   layer to wrap itself in a scope of its own. And a failed undo or redo, of any entry, discards the whole stack rather than offering a
   retry, because what it leaves is a state no remaining entry can be trusted against.

7. **Undo is scoped to the page as it is currently loaded; undoing a page deletion is dropped**,
   decided 2026-10-06 after Hatton's review of Stage 1 (raised in standup, then on PR #8387). The
   stack lives in the page frame and dies with it (§4.2). Undoing a page deletion was the only
   reason it had lived in the workspace frame, and keeping it there cost page ids on entries,
   generation counts guarding `runUndoable` scopes against reloads, cross-frame calls for the
   button and Ctrl+Y, and a rule that entries be pure data. Nothing users had depended on it: every
   pre-existing undo already died with the page frame, and the workspace stack cleared its page
   entries on every reload too. Two rules came with the decision (§4.1): entries check before they
   undo, and they *prefer* state that would survive a reload, without insisting, noting exceptions
   in comments, so that undo surviving a same-page reload stays affordable to add later.
8. **Table undo is native to the stack, not a legacy provider**, decided 2026-10-09 when Bloom
   Tables (BL-16818) reached master while #8387 was in review. Tables arrived with a fifth
   mechanism, the bloom-table library's own history, ordered against CKEditor by a counter in
   `undoOrdering.ts`. Rather than wrap it, each operation the library announces becomes a stack
   entry that asks the library to undo it (`undo/tableUndo.ts`). The ordering against CKEditor
   became one general rule: entries and CKEditor's changes are numbered from one counter
   (`undo/changeOrder.ts`), and the CKEditor and reader-tools providers (whose undo takes back
   CKEditor typing) stand aside while the stack's newest entry is newer. Table entries have no
   redo yet: the library redoes by restoring the whole table as it was at the undo, which would
   lose typing in its cells since; redo can come when typing joins the stack in Stage 3. A provider whose undo finds nothing passes the turn on, and an entry can be
   unavailable for now (tables in Change Layout mode). The library's own menus offer no Undo or
   Redo in Bloom (checked 2026-10-09), so nothing undoes a table operation behind the stack's back.
9. **Typing entries are snapshots of one text box, with islands, and are not compared before
   undoing** (§4.6), proposed 2026-12-18. Decision 11 settles that typing is recorded as snapshot
   entries; the experiment of §12.3 checked the box snapshot itself on 2026-12-25, without
   islands, and it undid typing correctly. Whole-page or whole-canvas
   snapshots stay out; a box is the unit because nothing attaches to the nodes inside one except
   through an island.
10. **The plan cites functions, not line numbers**, from 2026-12-18 (the note under the title).
11. **The new text editor records typing as snapshot entries on the `UndoStack` that is on
    `master`** (`bookEdit/undo`), decided by John on 2026-12-25. BL-17020's page history (§4.15)
    is not the engine: it has not moved since 2026-10-31, it conflicts with `master` in 39 files,
    and `master` has gained three more features on the stack since. Everything in `textEditor/`
    reaches the stack through the seam `textEditor/textEditHistory.ts` (§4.15), so that a revived
    page history would cost one file. The parts of BL-17020 that do not depend on its engine are
    taken, with credit (§4.15 lists them).
12. **Each slice of Stage 3 from 3.0 to 3.5 is its own PR against `master`**, under its own card
    that is a subtask of BL-6681, and merges, switched off behind the flag, after John's review,
    decided by John on 2026-12-25 (§5.2). Slice 3.6 and Stage 4 are decided when they are reached.
    No agent merges a slice.
13. **The changes of Hatton's preparation PR 8521 are redone on `master` as part of Stage 3**,
    with Hatton credited as co-author on those commits (a `Co-authored-by` trailer with the
    identity on his own commits), decided by John on 2026-12-25. §6, "Preparation from PR 8521",
    says which change goes with which slice. PR 8521 itself is Hatton's to close.
14. **The two experiments that an agent can run went ahead on 2026-12-25**, by John's answers of
    that day: the throwaway slice of §12.3, on the spike branch and with no PR, and the whole e2e
    suite with CKEditor not loaded, once, on CI (§12.4). Neither is a start on Stage 3.
15. **BL-17003, undo of a canvas element deletion, goes to review**, decided by John on
    2026-12-25: the rebased commit was pushed that day, PR 8451 targets `master`, and it stays a
    draft until John has reviewed it (§6, Stage 2).
16. **The stack keeps 50 entries of every kind once typing is on it**, decided by John on
    2027-01-01 (§4.1). `kMaxUndoEntries` stays as it is on `master`, and typing entries are not
    counted apart from the others. From slice 3.2 each typing step will be an entry, and a step
    ends at every pause of a second, every arrow key and every click that moves the caret. So
    after about 50 such steps on one page, which can be a minute or two of careful typing, the
    oldest typing can no longer be undone, and John accepted that. The question came from the
    experiment of §12.3 by reasoning: no run reached the limit. Item 11 of the checklist of
    §12.5 shows the limit at work.
17. **The flag's checkbox is not meant to be in any beta**, decided by John on 2027-01-01
    (§4.12). His words: "This work is unlikely to be an experimental feature in any beta. If 3.5
    merges before master branches for the beta, we will patch the beta branch to remove the
    checkbox." So Stage 5 has no calendar deadline, and the plan does not need the date of the
    next beta. The checkbox and its string still arrive only in slice 3.5, when the editor is
    worth a tester's time; until then developers use the `BLOOM_NEW_TEXT_EDITOR` environment
    variable and the e2e suite the command line. Decision 12 means that the dormant code rides
    in whichever release `master` becomes next, and §4.12 says what the patch to a beta branch
    has to cover besides the checkbox.
18. **The new text editor sets `role="textbox"` and `aria-label="false"` on every text box, as
    CKEditor does, through Stage 5**, decided by John on 2027-01-01 (§4.14 item 25, slice 3.2).
    CKEditor sets both, and they are saved into every book. Bloom builds a book's front and back
    matter pages again from their template, so an editor that did not set them would save each
    such page of every existing book without them the first time it is shown in the Edit tab,
    although nobody edited it. With both kept, a page that nobody edited is saved as `master`
    saves it, the e2e spec that guards that (`reference-books-survive-a-visit`) keeps its
    reference books, and Stage 4's soak can tell a wanted change from an unwanted one. Taking
    the two attributes out is a separate change after Stage 5 (§9).

A defect that the experiment of §12.2 found in Bloom as it is now, the styled span that typing
over a selection across two paragraphs leaves, is card
[BL-17652](https://issues.bloomlibrary.org/youtrack/issue/BL-17652), filed on 2026-12-25.

### What the first review changed (2026-08-04)

The first draft of this plan was reviewed by Fable (Claude) against the real source, and every
finding was independently verified before being accepted. The corrections themselves live in the
sections they concern; this list records *that* they came from review, and why, so a later session
does not reopen them. If you think one of these is wrong, say so explicitly rather than quietly
changing course.

- **Undo entries are data, not closures** (§4.1; relaxed to a preference by decision 7). The page iframe's JS context dies on same-page
  reloads too (ctrl+wheel zoom, origami exit), so page-id-scoped clearing alone would leave entries
  closing over a dead document. `canUndo()` stays synchronous and O(1) for the same section's
  reason: C# polls it on a timer.
- **Native browser undo is actively fenced** (§4.4, Risk 3): `preventDefault()` on `beforeinput`
  with `inputType` `historyUndo`/`historyRedo`. This also replaces
  `PreventRemovalOfSomeElements`'s `execCommand("undo")` — block the deletion instead of undoing it.
- **Stages 1–2 were re-cut** (§6). The draft spent Stage 1 converting three mechanisms that already
  worked and forced in-place snapshot restore to mature on a page full of live CKEditor instances,
  where restoring innerHTML orphans `div.bloomCkEditor` — and because `doCkEditorCleanup` iterates
  that expando, the save path would silently skip cleanup for restored divs. Stage 1 now wraps all
  four mechanisms unchanged; delete-page and delete-canvas-element move to Stage 2; `PageSnapshot`
  waits for Stage 3; conversions are optional Stage 4 cleanups. The draft's "convert the
  reader-tools undo" step was deleted outright: it is a text-typing undo, so converting it would
  need typing transactions first.
- **Delete canvas element is an inverse operation on a narrow subtree, not a page snapshot**
  (Stage 2b), reusing `refreshCanvasElementEditing`. Comical bubble-family re-linking and restoring
  a drag-activity target are the two things to verify first.
- **Delete-page capture happens inside the `SaveThen` callback** (moot: decision 7 drops delete-page undo), and restore re-raises the
  page-list events and navigates rather than just renumbering (Stage 2a).
- **`runUndoable` nests from day one** (§4.13; its rule is decision 6 above).
- **Selection offsets locate the editable structurally, not by `id`** (§4.3): ordinary
  `.bloom-editable` divs have none. The capture side is new code — the draft overstated what
  existed. They cover a range as well as a caret (§4.3); snapshots mark the selection in the
  captured *string*.
- **The toolbox keystroke pipeline is the one place "one-line dispatch" fails** (§5.4), hence the
  behaviour-preserving prep commit in Stage 0 that extracts the save/restore-selection bracket.
- **The flag is not a URL parameter** (§4.12): the page iframe''s `src` comes from C#.
- **Dependencies the draft missed, now in §2 and Stage 3:** the BL-13779 `change`-event
  `data-user-deleted` tracking, the BL-11745 qtip z-order juggling, `EnsureCaretNotInsideLineBreakSpan`
  on selection change, the SetupLink command; the second paste path (a selected but not text-edited
  canvas element) and the C#-initiated `pasteClipboard` entry; that BL-12357''s small-caps transform
  keys on CKEditor''s `cke/id` and may become moot; that jsdom cannot test the `beforeinput` layer
  (§7).
- **Cut:** byte-budget accounting on the stack (a count cap suffices); `focusOffset`/range support;
  the "delete-page depth" open question, answered instead (every deletion in the session, capped ~10).
- **Factual corrections, folded in:** `Equation-style` boxes *do* get an editor (§2); the toolbox
  undo is a per-editable text-typing undo, consulted before CKEditor on purpose (§3); origami''s undo
  is a jQuery `clone(true)` of DOM plus handlers, not an innerHTML snapshot (§3); `deleteCanvasElement`''s
  background-image branch already records an image undo, so wrapping it would double-record (Stage
  2b); support-file cleanup runs only from `BringBookUpToDate` and the publish paths, not on page
  save (Risk 7); the cross-frame export is `getWorkspaceBundleExports` (§4.2).

### Still genuinely open

- **Legacy cleanup lifetime** — leave the C# CKEditor-artifact scrubbers
  (`LegacyCkEditorCleanup`) in place indefinitely, or schedule a one-time book migration? Not
  urgent: nothing in Stages 0–5 depends on the answer, and keeping them is safe. Decide when Stage 5
  lands.

## 11. What BL-6681 itself says

Worth recording, because the ticket's title ("Remove ckeditor?") is much broader than its
original content, and a future reader will otherwise misjudge what it is asking for.

**It was opened in 2018 about one specific bug**, not as a general proposal: the talking-book
`audioCurrent` highlight would vanish, because CKEditor's load code asynchronously re-set a
`.bloom-editable` to its original value and clobbered the class another part of the code had
just written — last write wins (repro on BL-6654). Two mitigations were in place: setting the
highlight several times, and recovering by resetting it to the first element.

**That root cause is already gone — by rearchitecture, not by being fixed.** The highlight is
now tracked in `this.highlightedElement` / `AudioTextHighlightManager` rather than by marking the
DOM; `audioRecording.ts:2711-2715` only strips `ui-audioCurrent` defensively, for "*older Bloom
versions that used DOM marking*". So the ticket's founding symptom is **not** a driver for this
project, and nobody should go looking for it. Its surviving relative is `setHighlightSession`
(Stage 6).

**A 2018 comment observed** that CKEditor "is not designed at all to be able to handle
cross-iframe stuff", while Bloom's toolbox iframe must modify the editable-page iframe — and that
`onload` and its callbacks fire three times, once per frame, so the timing controls may be
waiting on the wrong events. Useful background for the Stage 6 page-load simplification.

**A 2018 comment asked for exactly the inventory in §2** — "*It would help to list just what
it's doing for us*", offering character formatting and paste safety and a question mark. §2 is
that list, eight years later, and it is longer than anyone expected.

**The 2026 comment is the load-bearing one** — the clipboard requirement, now §4.9 and §10 decision 3.

## 12. Validation experiments

Four experiments have been run: two on 2026-12-18, while the plan was being brought up to date,
and two on 2026-12-25, after John's answers of that day (§10 decision 14). Their results are
folded into the sections that they concern. A fifth is proposed and waits for John, because it
needs a person at the keyboard; its checklist is written (§12.5). All of them use the branch
`BL-6681-spike-no-ckeditor`, which is never to be merged and has been local only since
2026-12-25. It holds the two edits that turn CKEditor off (§4.12), the fixture's
`BLOOM_E2E_EXPERIMENTAL_FEATURES`, a probe spec, `tests/zz-spike-native-editing.spec.ts`, and the
throwaway slice of §12.3.

| | Experiment | State | What it tests in the plan |
| --- | --- | --- | --- |
| 12.1 | The text-editing e2e specs with CKEditor not loaded | Done 2026-12-18 | That the flag of §4.12 works, and what slice 3.0's baseline will look like |
| 12.2 | What WebView2 does by itself in a text box, key by key | Done 2026-12-18 | §4.14's guesses about Chromium, which slices 3.2 and 3.3 build on |
| 12.3 | A throwaway vertical slice of typing and undo | Done 2026-12-25 | §4.3 and §4.6: selection offsets through the markup pass, and box snapshots as undo entries |
| 12.4 | The whole e2e suite with CKEditor not loaded | Done 2026-12-25 | That the 49 specs of 12.1 are the whole of the text-editing surface |
| 12.5 | A person at the keyboard | Proposed, about an hour of John's time; its checklist is written | What no suite can drive: Keyman, a Windows IME, voice typing, the physical undo keys |

### 12.1 The text-editing specs with CKEditor not loaded (done 2026-12-18)

**What was run.** `master` at `e612295d6b` with the two edits of §4.12, so that the Edit tab's
page loads without `ckeditor.js`. Nothing replaced CKEditor: a text box was a bare
`contenteditable` plus whatever Bloom code runs without `window.CKEDITOR`. The 49 e2e spec files
about typing, formatting, paste, undo, the reader tools' marks and Talking Book markup (147 tests)
were run once with the feature on, and once with it off as the control, headless, on one machine.

**Result.**

| | Spec files passing | Spec files with a failure | Tests passed | Tests failed | Tests not run (a serial file stops at its first failure) |
| --- | --- | --- | --- | --- | --- |
| CKEditor not loaded | 14 | 35 | 44 | 42 | 61 |
| CKEditor loaded (control) | 49 | 0 | 147 | 0 | 0 |

The control run passed every test, so each of the 35 failures is caused by CKEditor's absence and
none by the machine or the day's `master`.

**What already works with no CKEditor at all** (the 14 files): typing reaches the box and is saved
on every way of leaving the page (`typing-survives-leaving-the-page`, 7 tests); typing survives a
change of layout; the long-press panel inserts its characters and stays off under Keyman; inline
pictures paste, and the Decodable Reader marks around them; hint bubbles and source bubbles; the
bubble toolbar's placement; the reader tools' marks on pages that already hold text, at every
stage and level; and `undo-cut-and-underline` (TC-380), where Chromium's own undo does the work.
So the page, the save and the toolbox do not need CKEditor to stand up. That was the assumption
behind turning it off in one step (§4.12), and it holds.

**Why the 35 fail.** Each failure was traced to its cause in the code. None is flaky, and none
has a cause other than CKEditor's absence.

| Cause | Spec files | Where it is | What fixes it |
| --- | --- | --- | --- |
| **The markup pass after typing does nothing.** `boxParticipatesInMarkup` asks whether the box has a CKEditor, so the reader tools do not re-mark and Talking Book does not re-split after typing. No error is raised. | 9 | Bloom: `toolbox/markupSelectionPreservation.ts` | Slice 3.0 (the guard), then 3.2 (selection offsets in place of bookmarks) |
| **Nothing inserts a paste.** CKEditor's clipboard plugin is the only code that puts pasted content into a text box, and every transform of pasted content hangs on its `paste` event in `BloomField.WireToCKEditor`. | 9 (and 3 more tests of `paste-keeps-text-formatting`) | Bloom | Slice 3.5 |
| **The e2e helper reads `CKEDITOR`**: `waitForCkEditorToHaveSelection`, `getStatusOfFocusedEditor`, `holdCkEditorStartup` (one test of a ninth file, `reader-tool-keeps-caret`, reads `bloomCkEditor._.savedSelection` itself) | 8 | `src/BloomE2E/helpers` | Slice 3.0. Behind four of them the spec then needs the toolbar and the formatting commands (3.3, 3.4) |
| **No format gear.** `StyleEditor.AttachToBox` returns when there is no CKEditor. | 3 | Bloom | Slice 3.0 |
| **`attachToCkEditor` throws when called after page load**, for a new canvas element or new table cells. The throw also stops what follows it, so a new bubble takes no typing and a table's add-row never reaches the undo stack. | 3 | Bloom: `bloomEditing.ts` | Slice 3.0 |
| **Typing is not tracked for undo.** `trackCkeditorChanges` is attached only to a CKEditor, so typing after an undo does not cut off the redo branch; and `undo-routing` asserts that typing is undone by CKEditor. | 2 | Bloom: `undo/ckeditorChanges.ts`; one spec to rewrite | Slice 3.2 |
| **No selection toolbar.** It is CKEditor's own. | 1 | Bloom | Slice 3.4 |

**What it changed in the plan.** Slice 3.0's list of guards (§4.12) came from this run, and is
longer than the four reads of `CKEDITOR` that a search had found: three of the five entries are
places that do not throw and quietly do nothing. The run also found that `bootstrap`'s guard skips
long-press activation, the page's scrollbars and Ctrl+wheel zoom along with CKEditor. And it gives
the first reading of the progress measure of §6: **35 of 49**. With slice 3.0's guards in, 15 of
those 35 should pass or move on to their next missing behaviour. Experiment 12.3 checked that
prediction with crude guards and a throwaway slice of typing and undo in place: 22 of the 35
passed or moved on (§12.3).

**The files, by cause**, as the seed of slice 3.0's `FLAG-ON-BASELINE.md`:

- *Markup pass:* `decodable-reader-hyphen-letter-typing`,
  `decodable-reader-marks-survive-formatting`, `reader-quick-test-english-allowed-words`,
  `reader-quick-test-french-digraph`, `reader-quick-test-turka-diacritics`,
  `reader-tool-keeps-caret`, `talking-book-basics`, `talking-book-no-duplicate-audio-ids`,
  `word-breaks-without-spaces`.
- *Paste:* `inline-images-paste`, `leveled-reader-arabic-word-count`,
  `leveled-reader-thai-zero-width-word-count`, `paste-invalid-xml`,
  `paste-keeps-paragraph-breaks`, `paste-valid-html`, `replace-all-pages-from-word`,
  `show-invisible-characters`, `talking-book-paste`.
- *Helper:* `paste-keeps-text-formatting`, `talking-book-formatted-text`,
  `talking-book-reparse-after-editing-closed`, `text-formatting-shortcuts` (the selection
  helper); `paste-large-text-block`, `paste-paratext-scripture` (the editor-ready check);
  `all-pages-typing-after-a-page-change`, `typing-before-ckeditor-is-ready` (the startup hold; the
  second of these tests CKEditor's own startup and goes with it in Stage 5).
- *Format gear:* `all-format-controls`, `reader-quick-test-stage-5-formatting`,
  `text-color-picker`.
- *`attachToCkEditor` throws:* `canvas-bubble-text-formatting`,
  `canvas-selection-survives-markup-pass`, `tables-extended`.
- *Undo tracking:* `inline-images-undo-keyboard`, `undo-routing`.
- *Toolbar:* `copy-formatted-word`.

The 14 that pass: `canvas-bubble-toolbar-at-page-top`, `change-layout-keeps-typing`,
`inline-images-decodable-reader`, `inline-images-paste-picture`, `keyman-longpress-off`,
`longpress-character-insertion`, `reader-quick-test-french-sight-words`,
`reader-quick-test-french-stages`, `reader-quick-test-leveled-sentences`,
`reader-quick-test-leveled-word-lengths`, `source-bubble-cursor-focus`, `text-box-hint-bubbles`,
`typing-survives-leaving-the-page`, `undo-cut-and-underline`.

### 12.2 What WebView2 does by itself in a text box (done 2026-12-18)

**What was run.** One spec, `zz-spike-native-editing.spec.ts`, on the spike branch. For each of
29 probes it puts known HTML in a text box of a Basic Book page, places the caret or a selection,
presses real keys through Playwright, and records the `beforeinput`, `input` and composition
events that the box saw, the HTML afterwards and the selection. It ran twice: with CKEditor not
loaded, which shows what WebView2 (Edge 159) and Bloom's own handlers do, and with CKEditor
loaded, which shows today's behaviour beside it.

One limit: the probes write the box's HTML directly, which CKEditor does not see as a change. So
the rows about undo mean something only in the run without CKEditor.

**Result, without CKEditor, against what §4.14 expected.**

| Probe | What WebView2 did | What CKEditor does today | For the plan |
| --- | --- | --- | --- |
| Enter in the middle of a `<p>` | Two `<p>`s. A space before the caret became `&nbsp;`: `<p>one&nbsp;</p><p>two</p>` | `<p>one <br></p><p>two</p>` | Right block, wrong space. Tidy the space after `insertParagraph`. |
| Enter in text that has no `<p>` | `<p>one&nbsp;</p><div>two</div>` | Two `<p>`s | As §4.14 item 1 expected: the separator defaults to `div`. Set it to `p`. |
| Enter inside `<strong>`, then type | `<strong>` split in two, the typing in the second half; at the end of a bold paragraph the new paragraph's text is in `<strong>` | The same, with a `<br>` and a zero-width space as fillers | **Item 3 expected `<b>` or `<font>`; it does not happen.** No code needed. |
| Enter inside `span.audio-sentence` with an id | The first half keeps the id; **the second half has the class and no id** | The same | **Item 2 expected a duplicated id; it does not happen.** No code needed, and one test to keep it so. |
| Enter at the end of a `bloom-noIndent` paragraph | The new paragraph is `bloom-noIndent` too | The class is removed (BL-16649) | As item 4 expected. Needs the hook. |
| Shift+Enter | `<span class="bloom-linebreak"></span>`, and no `beforeinput` | The same | Bloom's own key handler does this and does not need CKEditor. |
| Backspace at the start of a paragraph | The paragraphs join, and the moved text is wrapped: `<p>one<span style="text-wrap-mode: initial;">two</span></p>`; moved bold becomes `<strong style="…">` | `<p>onetwo</p>` | As item 5 expected (the style differs from the one it named). Join blocks ourselves. |
| Delete at the end of a paragraph, an `audio-sentence` span on each side | The second sentence's span **loses its id and its class**: `<span style="text-wrap-mode: initial;">Two.</span>` | Both spans survive | Worse than item 5 expected: a join would silently detach a recording. Join blocks ourselves. |
| Type over a selection that crosses two paragraphs | `<p>onx<span style="text-wrap-mode: initial;">o</span></p>` | **The same span, today, with CKEditor loaded** | A defect that is on `master` now: CKEditor leaves this case to the browser. The new join code must cover a typed-over selection, not only Backspace and Delete. |
| Ctrl+B, Ctrl+I, Ctrl+U on a selection | `<b>`, `<i>`, `<u>`; each arrives as a cancelable `beforeinput` (`formatBold`, `formatItalic`, `formatUnderline`) | `<strong>`, `<em>`, `<u>`; no `beforeinput` | As item 7 expected. Cancel the `beforeinput` and apply our own. That event is the hook; no `keydown` handler is needed for these three. |
| Ctrl+B at a caret, then type | The typed letter is bold, in `<b>` | (not measurable by this probe) | Chromium holds a pending format by itself, but with the wrong tag; item 6's pending format stays ours. |
| Ctrl+B over text that holds a legacy `<b>` | One `<b>` over the whole selection | One `<strong>` | Item 7 as expected. |
| Ctrl+Space on bold text | Nothing changes. (Bloom's handler for the key reads `CKEDITOR.currentInstance` and throws.) | The bold is removed | It is CKEditor's command; slice 3.0 guards the handler and slice 3.3 owns the command. |
| Type " two", then Ctrl+Z | " two" is removed; `beforeinput historyUndo`, **cancelable** | | The fence of §4.4 works: the event can be cancelled and sent to the stack. |
| Type " two three", then Ctrl+Z once | **Both words are removed** | | Chromium's own undo takes a whole run of typing as one step. §4.6 follows it: a word boundary does not close a typing transaction. |
| Ctrl+Y and Ctrl+Shift+Z after an undo | Both arrive as `historyRedo`, cancelable | | Item 23 holds: one fence covers both keys. |
| Bold a selection, then Ctrl+Z | The bold is undone | | Without the fence the browser's history would also hold our formatting; with it, nothing reaches that history. |
| Ctrl+Backspace | One word deleted, as `deleteWordBackward`; the space left behind is `&nbsp;` | The same | The same tidy-up of the space as after Enter. |
| An input method composing "ni" to "你" | `compositionstart`, then `insertCompositionText` twice, **not cancelable**, then `compositionend` | The same | As §4.4 says: the composition events hold a transaction open from `compositionstart` to `compositionend`; nothing can be prevented in between. |
| Typing in an empty box; select all, Delete, type | `<p>a</p>` both times | The same | `BloomField`'s own paragraph fix-ups work without CKEditor. |

**What it changed in the plan.** Slice 3.3 is smaller than the earlier drafts made it. Enter can
be left to the browser inside a `<p>`, with the separator set to `p` and three small corrections
after the event (the trailing `&nbsp;`, the `bloom-noIndent` class, and a check that ids are not
duplicated). What must be Bloom's own code is the joining of blocks, in all three forms
(Backspace, Delete, and typing or pasting over a selection that crosses blocks), and the three
formatting shortcuts. §4.14 items 1 to 7 now say what was measured.

**One defect on `master` was found on the way**: typing over a selection that crosses two
paragraphs leaves `<span style="text-wrap-mode: initial;">` around the text that moved up, with
CKEditor loaded. It is card
[BL-17652](https://issues.bloomlibrary.org/youtrack/issue/BL-17652); whether the save strips the
span has not been checked.

### 12.3 A throwaway vertical slice of typing and undo (done 2026-12-25)

**The question.** Slice 3.2 rests on two design decisions that no survey could settle: that the
caret can be kept through the toolbox's markup pass with selection offsets in place of CKEditor's
bookmarks (§4.3), and that a snapshot of one box, taken before a burst of typing and pushed as an
entry on the stack, undoes that typing correctly while the reader tools and Talking Book are
re-marking the same box (§4.6). Had either been wrong, the plan would have changed: the first
would have sent it back to marker elements in the DOM, the second to BL-17020's mutation records
(§4.15).

**The answer.** Both decisions held. Box snapshots on the stack passed 11 of the 12 tests of
`undo-typing.spec.ts` and 4 of the 5 tests of `undo-reader-tools.spec.ts`, which BL-17020 wrote
against another engine, and the two tests that failed assert things that are not behaviour of
typing undo. Selection offsets kept the caret in every test of the caret that ran. One thing that
the plan had left open turned out to be needed: an edit inside a Devanagari conjunct depends on a
split in the text node at the caret, which CKEditor makes and selection offsets do not, so the new
editor must make that split itself (a file of about 40 lines in the slice). Nothing in the
results sends the plan back to marker elements or to mutation records. However, the success
criterion that was written before the run, that twelve named spec files pass, was not met: six
of the twelve pass, five now fail at a behaviour that a later slice owns, and one fails one test
that reads CKEditor's private state.

**What the criteria were**, as they were set before the run:

- The 49 specs of 12.1 again. Success was that the nine markup-pass files and the three files of
  the `attachToCkEditor` throw pass, and among them `reader-tool-keeps-caret`, which is the test
  of the caret through a markup pass.
- `undo-typing.spec.ts` and `undo-reader-tools.spec.ts`, taken from the BL-17020 branch as they
  are (§4.15). They were written against another engine, so passing them is a fair test.
- `inline-images-undo-keyboard` and `tables-extended`: typing, a picture change and a table row,
  undone in order. These test that typing entries and the stack's other entries keep one order.
- A timing: the cost of one snapshot and one restore on the longest box that
  `paste-large-text-block` makes. Success was under 5 ms for the snapshot, which happens while
  the user types, and under 50 ms for the restore.
- The Devanagari case of §2.1: type in a Devanagari box with the Decodable Reader open, and
  check that the caret does not move when the marks are redrawn.

**What was built.** The slice is on the spike branch, `BL-6681-spike-no-ckeditor`, on `master` at
`cc1665a951`: commits `32b5139867`, `2c2c60703e` and `ab48efe16c`, the last of which is a few
lines that give each box a `tabindex`. It is about 830 lines of throwaway product code in four new files
under `bookEdit/textEditor/`, and about 90 lines of edits in six existing files. The estimate
before the run was 400 lines; the rules for ending a burst of typing, the offsets and the undo
keys of the other frames each took more code than expected.

1. Slice 3.0's guards (§4.12), each the crudest thing that works: `bootstrap`, `attachToCkEditor`
   (which attaches the spike editor when CKEditor is absent), the Ctrl+Space handler, Cut, Paste,
   `StyleEditor.AttachToBox`, and `boxParticipatesInMarkup`. The e2e helpers
   `ckeditorStartup.ts`, `selectionToolbar.ts` and `canvasElements.ts` got a path for a box of
   the spike editor.
2. `selectionOffsets.ts`: a selection recorded as counts, with nothing put in the box. Each end
   of the selection is two counts of what comes before it in the box (characters of text; and
   "atoms", which are paragraph starts, `<br>`, `span.bloom-linebreak` and elements that are not
   editable) and a flag for the start of a text node. `markupSelectionPreservation.ts` saves and
   restores with these counts when the box has no CKEditor. The capture and the restore are both
   new code: the functions that `editableDivUtilsSelectionSpec.ts` pins were not used, because
   they record a caret as one character count.
3. `spikeTextEditor.ts`: listeners on each box for `beforeinput`, `input`, `keydown`,
   `compositionstart`, `compositionend` and `focusout`, on the document for `mousedown` and
   `mouseup`, and on the window for `blur`. They take a snapshot of the box (its HTML without
   `.bloom-ui`, and the selection as offsets; no islands) when a burst of typing starts, and push
   one entry on `theOneUndoStack` when the burst ends. A burst ends by BL-17020's rules
   (`TYPING-STEPS.md`): a pause of a second, a Backspace or Delete after typing, the key that
   types after an Enter at the end of a line, a key or a click that moves the caret, a key with
   Ctrl or Alt, the focus leaving, the end of a composition. `beforeinput` `historyUndo` and
   `historyRedo` are cancelled and sent to the stack. An entry's undo puts the snapshot back and
   calls `updateMarkupAfterEditorAction`; it captures the box for redo just before it undoes.
4. With the flag on, `undoKeys.ts` sends Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z in a text box to the
   stack and nowhere else, and the reader tools' own undo answers that it has nothing.
5. Three things that the plan did not list, each added because a check failed without it. Each
   box gets `tabindex="0"`, as CKEditor gives it. The undo keys that are pressed while the focus
   is in the toolbox or in the top bar are sent to the page's stack
   (`sendUndoKeysOfOtherFramesToStack`). And the text node is split at the caret before a
   Backspace or Delete lands, and after the caret is put back from offsets where
   `EditableDivUtils.caretSplitToKeep` says that typing needs the split (`caretSplit.ts`).

The slice adds no test hook that changes what Bloom does: `window.bloomSpike` exposes the stack,
the snapshot functions and timing counters, and the e2e helpers read them and change nothing.

**How it was run.** Every e2e run was headless, through the e2e lock, on one machine (WebView2
159), with the UI served by a Vite dev server from the working tree (`BLOOM_E2E_VITE_PORT`), so
that the product code under test was the code in the tree. The 49 files ran once, at commit
`32b5139867`, before the caret split and the `tabindex` were added. After the split was added,
the files that the criteria name were run again, and their results did not change. After the
`tabindex` was added, `tables-extended` was run again, and it passed. Twelve other files were
then run once more with the flag on (`undo-typing`, `undo-reader-tools`,
`reader-tool-keeps-caret`, `decodable-reader-hyphen-letter-typing`,
`canvas-selection-survives-markup-pass`, `talking-book-basics`, `spike-devanagari-caret`,
`typing-survives-leaving-the-page`, `text-box-hint-bubbles`, `change-layout-keeps-typing`,
`longpress-character-insertion` and `all-format-controls`): 46 tests passed, 3 failed and 2 did
not run, and the three failures are the ones that those files had before the `tabindex` was
added, so the change broke nothing in them. The unit tests and the browser tests were not run
again after the `tabindex` was added. A control run of all 49
files with the flag off was not made on this build: controls were run only for
`tables-extended`, for the Devanagari spec, and for the three files that passed on 2026-12-18
and failed in this run. The runs' logs and traces were kept on the developer's machine and are
not in the repository; the spike specs that this section names are on the spike branch.

**Result: the 49 specs of 12.1.**

| | Spec files passing | Spec files with a failure | Tests passed | Tests failed | Tests not run |
| --- | --- | --- | --- | --- | --- |
| 2026-12-18, CKEditor not loaded, nothing in its place | 14 | 35 | 44 | 42 | 61 |
| 2026-12-25, the slice | 19 | 30 | 87 | 35 | 25 |

The table is the one run of all 49 files. Of the 35 files that failed on 2026-12-18, 8 passed in
that run and 14 failed later than they had: 11 at a behaviour that a later slice owns, 2 at a
read of CKEditor in the spec or its helper, and `tables-extended`, which passed once the slice
gave its boxes a `tabindex`. 12.1 predicted 15 for the files that pass or fail later; it was 22.
The other 13 failed where they had on 2026-12-18.

- *Now pass (8):* `all-format-controls`, `canvas-selection-survives-markup-pass`,
  `decodable-reader-hyphen-letter-typing`, `reader-quick-test-french-digraph`,
  `reader-quick-test-stage-5-formatting`, `reader-quick-test-turka-diacritics`,
  `talking-book-basics`, `text-color-picker`.
- *Now fail at formatting (slice 3.3), after the markup pass worked (3):*
  `decodable-reader-marks-survive-formatting` and `reader-quick-test-english-allowed-words`
  (the marks are not repainted after the browser's own Ctrl+B), and `word-breaks-without-spaces`
  (the spec looks for `<strong>`; the browser makes `<b>`).
- *Now fail at the toolbar (slice 3.4) (5):* `canvas-bubble-text-formatting` (typing now reaches
  a new bubble), `paste-keeps-text-formatting` (its first test), `talking-book-formatted-text`,
  `talking-book-reparse-after-editing-closed`, `text-formatting-shortcuts`.
- *Now fail at a paste (slice 3.5) (3):* `talking-book-no-duplicate-audio-ids`,
  `paste-large-text-block`, `paste-paratext-scripture`.
- *Now fail at a read of CKEditor in the spec or its helper (2):* `reader-tool-keeps-caret` (2
  of 3 tests pass; the third reads CKEditor's private state in the spec itself) and
  `inline-images-undo-keyboard` (7 of 8 pass; the failing test calls a helper that reads
  CKEditor, and asserts a limit of CKEditor's undo).
- *Failed in the run of all 49 for a reason that was found and fixed afterwards (1):*
  `tables-extended` (25 of 28 in that run, with 2 not run; 28 of 28 after the `tabindex` fix,
  which is described below).
- *Unchanged (13):* `copy-formatted-word` (the toolbar); `inline-images-paste`,
  `leveled-reader-arabic-word-count`, `leveled-reader-thai-zero-width-word-count`,
  `paste-invalid-xml`, `paste-keeps-paragraph-breaks`, `paste-valid-html`,
  `replace-all-pages-from-word`, `show-invisible-characters` and `talking-book-paste` (paste);
  `all-pages-typing-after-a-page-change` (the e2e helper `holdCkEditorStartup`);
  `typing-before-ckeditor-is-ready` and `undo-routing` (CKEditor is their subject).

Against the success criterion: of the nine markup-pass files, four pass, four fail later at
formatting or paste, and `reader-tool-keeps-caret` passes two of its three tests and fails
its first in that test's own setup, where the spec reads `bloomCkEditor._.savedSelection`. Of the three
files of the `attachToCkEditor` throw, two pass (`tables-extended` since the `tabindex` fix) and
one fails later at the toolbar. So the criterion as it was written (all twelve files pass) was
not met. However, no file fails for want of the markup pass, of the caret, or of
`attachToCkEditor`.

Three files that passed on 2026-12-18 failed in this run. None of the three failures is a defect
of the slice:

- `inline-images-decodable-reader` (2 of its 6 tests) asserts that three presses of Ctrl+Z after
  "type, resize a picture, type" take back only the second typing, which was a limit of the
  reader tools' own undo. With typing on the stack the three presses took back all three changes
  in order: the text went back to "The cat sat on the mat. The dog sat on the log." With the
  flag off the file passed 6 of 6 on this build, so its two failures come from the flag, and
  from what the two tests assert.
- `keyman-longpress-off` failed in the same way with the flag off on this build. It reads the
  page's resource-timing entries. The likely cause, which was not verified, is that the dev
  server's hundreds of module requests fill the browser's buffer of 250 entries, which would
  make it a limit of running that spec through the dev server.
- `source-bubble-cursor-focus` failed in the same way with the flag off. Bloom raised
  `XPathException: 'pfx:.//pfx:*[@id]' has an invalid qualified name` from
  `BookStarter.RenameComicalSvgIdsForPage` (added by PR 8903, BL-17215) while making a book from
  a source book. That defect is on `master` at `cc1665a951`. It is card
  [BL-17619](https://issues.bloomlibrary.org/youtrack/issue/BL-17619), the same defect that
  fails four files in the control run of §12.4, and its fix,
  [PR 9453](https://github.com/BloomBooks/BloomDesktop/pull/9453), was still open on 2026-12-25.

**Result: the two specs from BL-17020.** Both files were taken byte for byte from
`origin/BL-17020-replace-undo`. Two things were changed so that they could run, and neither
changes what a test does or asserts: the spike branch's commit hook requires every deadline in a
spec to be wrapped in `slowed()`, which `scripts/checkTimeouts.mjs --fix` did; and the helpers
that exist only on BL-17020's branch were supplied. Seven helper functions were copied as they
are (`helpers/spike17020Readers.ts`). Four were written again for the stack, because BL-17020's
versions walk its page history: `waitForPageHistory`, `undoWithCtrlZAndExpect`,
`redoWithCtrlYAndExpect`, and the check that runs after every test,
`checkUndoRoundTripAfterEachTest` (`helpers/spikeStackUndo.ts`). The stack's version of that
check redoes everything, undoes everything and redoes it again, and after each step compares the
HTML of every text box on the page, exactly, with what it was at that point before.

- `undo-typing.spec.ts`: **11 of 12 passed**, each with the round-trip check: the three
  paragraphs, the Enter in mid-line, the pause, 60 characters as one step, the Backspace rules,
  the click that does and does not move the caret, the arrow key, Shift+Enter, the IME
  composition, and the three paragraphs typed with Talking Book open, where the tool wraps each
  sentence in a span while the user types. The twelfth test fails at
  `workspaceBundle.pageHistoryRecorder.getEvents`, an API of BL-17020's engine; the undo and the
  redo before that line passed.
- `undo-reader-tools.spec.ts`: **4 of 5 passed**: typing undone and redone after the Decodable
  Reader is opened; the Leveled Reader's mark on a sentence that is too long going and coming
  with Ctrl+Z and Ctrl+Y; undo after a change of stage; undo after a click in the toolbox. The
  test that failed, the third in the file, asserts that changing the Leveled Reader's level
  reloads the page and so empties the history. On `master` that change no longer reloads the
  page (BL-17486), so the typing can still be undone and the test's last assertion fails. The
  file is serial, so its last two tests ran only in a run that left the failing test out.

**Result: typing, pictures and table rows in one order.** In `tables-extended`, every test of
order passed: "undoes the typing that came after the row, and then the row", "undoes the typing
that came before the row", "Ctrl+Z takes back typing in a new row before the row", and the same
with another cell holding the focus. On 2026-12-18 the file stopped at its fifth test, because
adding a row never reached the stack. In `inline-images-undo-keyboard`, 7 of 8 passed, among
them "typing after Ctrl+Z means Ctrl+Y no longer brings the picture change back". The test that
failed, the sixth in the file, types, resizes a picture and presses Ctrl+Z: the picture change
was taken back and the typing kept, which is the right order. The test then failed at the helper
`blockCkeditorCanUndo`, and it would have failed at its last assertion, that a second Ctrl+Z
must not take back the typing.

**Result: a text box needs a `tabindex`.** One test of `tables-extended` failed with the flag on
in three runs and passed with it off: "copies a page with a table into another book". On the
pasted page, one press in the middle of a cell did not select the cell, and the focus stayed on
the body. The cause was not undo. With CKEditor, every text box has `tabindex="0"`, which
CKEditor's inline editor sets. When a page loads, Bloom gives the focus to the first box that
jQuery UI's `:focusable` matches (`bloomEditing.ts`), and for a `div` that selector wants a
`tabindex`. The slice's boxes had none, so no box had the focus after a page loaded, and the
canvas element manager swallows the first press in a canvas element whose text is not being
edited. A probe spec showed both halves: with the flag on, the focus was on the body and a
`mousedown` never reached the window; with CKEditor, the focus was in the cell's box before any
press. With `tabindex="0"` set on each box of the slice, the probe's trace matched CKEditor's
and `tables-extended` passed 28 of 28. The whole list of 49 files was not run again after that
fix.

**Result: timing.** `spike-snapshot-timing.spec.ts` typed the text of `paste-large-text-block`
(a short line and four paragraphs, 1,450 characters) with real keys, because paste does not work
yet with the flag on. In the page it then called the slice's own snapshot function 200 times and
its restore function 200 times, timed each call with `performance.now()`, whose resolution in
the page is 0.1 ms, and forced layout after each restore. Each cell is the median, the 95th
percentile and the slowest of the 200 calls, in milliseconds.

| Box | HTML | Snapshot | Restore, DOM and selection | Restore with the toolbox's call | Restore with layout forced |
| --- | --- | --- | --- | --- | --- |
| As typed, toolbox closed | 1,485 chars, 5 elements | 0 / 0.1 / 0.1 | 0.7 / 1.7 / 2.3 | 0.8 / 1.8 / 2.4 | 0.8 / 1.8 / 2.4 |
| Talking Book open, each sentence in a span | 4,789 chars, 47 elements | 0 / 0.1 / 0.1 | 1.1 / 1.9 / 2.8 | 1.2 / 2.0 / 3.2 | 1.2 / 2.1 / 4.0 |
| The same with the Decodable Reader open | 4,789 chars | 0 / 0.1 / 0.3 | 0.9 / 1.7 / 3.7 | 1.0 / 1.9 / 4.0 | 1.0 / 1.9 / 4.1 |
| Ten times the text | 47,890 chars, 470 elements | 0.1 / 0.2 / 0.4 | 0.7 / 1.2 / 2.1 | 0.8 / 1.4 / 2.3 | 5.2 / 9.0 / 12.5 |

The targets were 5 ms for a snapshot and 50 ms for a restore. Both were met by a factor of 20 or
more on the real box, and by a factor of 5 on a box ten times as long. The six snapshots that
real typing made took 0.6 ms together, and the restores of one real Ctrl+Z and one real Ctrl+Y
took 1.4 ms and 1.0 ms. What the numbers leave out: the toolbox re-marks the box a moment after
a restore, in a later task, and that work was not timed.

**Result: Devanagari.** `spike-devanagari-caret.spec.ts` types in a Hindi box with the Decodable
Reader open, one key at a time, each as a key event that carries its character. After each key
it waits until the tool has redrawn its marks, and records the caret after the key and after the
redraw, the text, and the lengths of the paragraph's text nodes. It was run with the flag on and
with it off, so that the two traces could be laid side by side.

- *Typing a word that holds a conjunct* (II, SHA, virama, VA, RA, vowel sign II, YA): with
  offsets alone, each key left the caret after its character and no redraw moved it. The trace
  is the same as CKEditor's, key for key.
- *The edit of BL-17288* (after SHA + virama + VA: Backspace twice, then virama, ZWJ, VA):
  **with offsets alone it failed.** The first Backspace took out VA and the caret went to after
  RA and its vowel sign, so the second Backspace took out the vowel sign and the three
  characters landed in the wrong places. The caret moved at the key, not at the redraw. With
  CKEditor the same Backspace left the paragraph in two text nodes with the caret at the split,
  and the edit came out right.
- *Why:* Chromium does not leave a caret inside a grapheme cluster, except at the end of a text
  node. CKEditor splits the text node at the caret before every Backspace and Delete: its key
  handler for WebKit calls `range.checkStartOfBlock()` or `checkEndOfBlock()`, and both begin
  with `range.trim()`, which splits a text node at the range (read in the `ckeditor.js` that
  Bloom ships). So the split that BL-17288 depends on is made by that key handler as well as by
  CKEditor's bookmarks. `devanagariOffsetAnchors.browser.spec.ts`, on the spike branch, shows
  the same in plain Chromium with five ways of keeping the caret: offsets alone and the browser
  alone go wrong in the same way; offsets with a split before each Backspace, offsets with a
  split after each restore, and a bookmark all come out right.
- *With the split added to the slice* (`caretSplit.ts`: before a Backspace or Delete lands, and
  after a restore from offsets where `caretSplitToKeep` wants it), the edit of BL-17288 passed
  with the flag on, and its trace matched CKEditor's key for key, text nodes included. The split
  before a Backspace is what that run exercised; the split after a restore did nothing in it,
  because the caret was already at the end of a text node.

**What it changed in the plan.**

- The Devanagari split of BL-17288 is ported, where the plan had hoped that selection offsets would
  make it unnecessary (§2.1): `mergeAdjacentTextNodes` and `caretSplitToKeep` stay, and the new
  editor splits the text node at the caret before a Backspace or Delete and after a restore from
  offsets. §4.3 says so, and gives the selection offsets the shape that the slice used.
- A word boundary does not close a typing transaction (§4.6). BL-17020's rules, which §4.6
  adopts, make 60 characters one step, and `undo-typing.spec.ts` asserts it. §4.4 lists the
  listeners that closing a transaction took.
- Slice 3.2 gains the undo keys of the toolbox frame and of the workspace's own window, and its
  exit names the tests of the two BL-17020 specs that cannot pass against the stack (§6, §4.15).
- Slice 3.2 also takes four spec files that assert a limit of the old undo engines and need new
  expectations: `inline-images-undo-keyboard` (one test), `inline-images-decodable-reader` (two
  tests; with the slice this file is no longer among the files of 12.1 that pass),
  `undo-routing`, and the first test of `reader-tool-keeps-caret`.
- §4.14 gains an item: CKEditor gives every text box `tabindex="0"`, and the focus that a page
  gets when it loads depends on it. `attachBloomTextEditor` sets it (slice 3.2).
- For the 49 files, the count of §6 at the end of this experiment is **30 of 49** in the one run
  of all 49, and 29 with `tables-extended`, which passed after that run. Four of those files are
  the files of the bullet about new expectations, which fail because of what they assert and not
  for a missing behaviour. The measure for the whole suite is in §12.4.
- The experiment raised the question of whether the stack's limit of 50 entries is enough for
  typing. John decided on 2027-01-01 that the limit stays (§4.1, §10 decision 16).

**What it could not show.**

- *Islands.* The slice restores a box from its HTML string, pictures included. The seven tests
  of `inline-images-undo-keyboard` that passed select, resize and undo a picture after such a
  restore, so nothing in today's suite fails for want of islands for pictures. That is an
  absence of failure and not a proof that pictures need no islands. Tables in text (BL-17178)
  are not on `master` and were not tested.
- *The fence.* The undo keys are taken at `keydown`, so no run reached the cancelling of
  `beforeinput` `historyUndo`. 12.2 showed that the event can be cancelled; nothing in this
  experiment showed the cancelling being needed. It is on the checklist of 12.5.
- *A box rewritten in the middle of the Devanagari edit.* Talking Book rewrites a box only when
  its sentences change, and the non-breaking-space cleanup only when it replaces one, so neither
  happened during the edit. The split after a restore was shown only in plain Chromium.
- *Real input methods.* The IME test sends composition events through the DevTools protocol.
  Keyman, a Windows IME, voice typing and the emoji panel are for 12.5.
- *The 50-entry limit of the stack,* formatting, Enter fix-ups and paste: none of them is in the
  slice.
- *Whether the existing offset functions would have done.* The slice wrote its own capture and
  restore and did not try `makeSelectionIn` and `getElementSelectionIndex`.
- *What the slice does to the specs outside the 49.* No run of the whole suite has been made
  with the slice in. The whole-suite run of §12.4 was made at commit `f97dc54e48`, the spike
  branch's first commit, before the slice existed.

**The spike branch after this experiment.** `BL-6681-spike-no-ckeditor` is local only: its copy
on GitHub was deleted on 2026-12-25, after the CI run of §12.4. With the flag on, six of its spec
files fail because of what they assert and not for a missing behaviour: `undo-typing` (its
twelfth test), `undo-reader-tools` (its third test), and the four files that slice 3.2 gives new
expectations. The branch also holds two spike specs: `spike-snapshot-timing`, which needs the
flag on, and `spike-devanagari-caret`, which runs either way. Failures that the slice's guards
cause or uncover outside the 49 files are not known from this experiment. The whole-suite run
that slice 3.0 will make with the real guards in (§12.4, "What it changes in the plan") is
where failures of that kind will show.

### 12.4 The whole e2e suite with CKEditor not loaded (done 2026-12-25)

**The question.** 12.1 ran the 49 files that a search by topic picked out. The suite has about 620
spec files and 1430 tests. Some of the other 570 files type into a text box on their way to
testing something else, and some lean on CKEditor in ways that nobody had listed. Slice 3.0's
baseline needs the whole list before the slices are sized. What would count as a surprise was set
before the run: more than about ten failing files outside the 49, or any failure whose cause is
not in §4.12's list or §2.1's table.

**What was run.** The suite ran on CI, as John chose on 2026-12-25 (§10 decision 14). `nightly.yml`
has no input for experimental features and does not pass `BLOOM_E2E_EXPERIMENTAL_FEATURES` to its
runners, and a dispatch runs the workflow file of the branch that it names. So the spike branch's
own copy of `nightly.yml` got `BLOOM_E2E_EXPERIMENTAL_FEATURES: new-text-editor` in the `env` of
the step that runs the e2e shards, and the e2e job alone was dispatched from that branch, with no
report to Slack
([run 51862363064](https://github.com/BloomBooks/BloomDesktop/actions/runs/51862363064)). The
branch was at `f97dc54e48`: `master` at `cc1665a951` plus the two edits of §4.12, with no guard
and nothing in CKEditor's place, as in 12.1. The control is that day's nightly on `master` at the
same `cc1665a951`
([run 51718719506](https://github.com/BloomBooks/BloomDesktop/actions/runs/51718719506)).
`typing-before-ckeditor-is-ready` failed in the flag-on run and passed in the control, which
shows that the runners had the feature on. The branch was deleted from GitHub after the run.

**Result.**

| | Spec files | Files with a failure | Tests passed | Tests failed | Flaky | Tests not run |
| --- | --- | --- | --- | --- | --- | --- |
| CKEditor not loaded | 624 | 142 | 1041 | 223 | 1 | 166 |
| CKEditor loaded (control) | 623 | 4 | 1417 | 4 | 3 | 6 |

The four files that fail in the control fail in the flag-on run too. The control's reason is
BL-17619, an exception in `BookStarter` when a book is made from a source book that has speech
bubbles, which is not about CKEditor, and three of the four fail for it in both runs. The
fourth, `basic-plan-feature-tiers`, fails for it in the control, and in the flag-on run fails
earlier, at typing into a new canvas element, so it is one more file that CKEditor's absence
stops, and the counts below leave it out. That leaves **138 files that fail only without
CKEditor: 35 of the 49, and 103 outside them.** The 35 are the same 35 that failed on one machine
on 2026-12-18 (§12.1), so that run is confirmed on CI.

**It is a surprise in reach, and nearly none in kind.** 103 files outside the 49 is ten times the
threshold. However, 98 of the 103 fail for a cause that §2, §4.12, §12.1 or §4.14 already names (87
of them for one of the first four entries of §4.12's list), and one more is the spike's own probe spec. The 49
were picked as the specs *about* text
editing. What they left out is every spec that puts a new text box on a page after it has loaded
(a canvas element with text, or a table), and every spec that opens the Format dialog on its way
to something else.

| Cause | Files | Outside the 49 | Already in the plan | Fixed by |
| --- | --- | --- | --- | --- |
| **`attachToCkEditor` throws for a box made after page load.** The throw at `CanvasElementManager.addEventsToFocusableElements` skips the `SetupElements` call after it, so a new canvas text box is never made `contenteditable`, gets no language tag and is not selected. In a table, the throw in `setUpBoxesBuiltAfterLoad` stops the operation from reaching the undo stack, and every later operation on that table throws again. | 63 | 60 | §4.12 | Slice 3.0 |
| **No format gear**: `StyleEditor.AttachToBox` returns when there is no CKEditor. | 21 | 18 | §4.12 | Slice 3.0 |
| **The markup pass after typing does nothing** (`boxParticipatesInMarkup`). A tool marks a page that it opens on, and never again after typing. | 14 | 6 | §4.12 | Slice 3.0 (the guard), then 3.2 (selection offsets in place of CKEditor bookmarks) |
| **Nothing inserts a paste.** | 13 | 4 | §12.1 | Slice 3.5 |
| **An e2e helper reads `CKEDITOR.instances`** (`waitForCkEditorToHaveSelection`). Behind it, the same specs wait for CKEditor's toolbar. | 7 | 3 | §12.1, slice 3.0 | Slice 3.0, then 3.3 and 3.4 |
| **Specs that hold back or wait for CKEditor's start-up** (`helpers/ckeditorStartup.ts`). | 4 | 0 | §12.1, slice 3.0 | Slice 3.0; two then need paste (3.5) |
| **`bootstrap`'s guard returns early**, and with it go Ctrl+wheel zoom and the tracking of a scrolled box's offset, which holds the language label at the bottom of what the box shows. | 3 | 3 | §4.12 | Slice 3.0 |
| **The selection toolbar and the formatting commands** are CKEditor's. | 3 | 1 | §12.1 | Slices 3.3 and 3.4 |
| **Typing has no undo.** | 3 | 1 | §12.1 | Slice 3.2 |
| **`pasteImageCredits`** knows its target box by the `role` and `aria-label` that CKEditor sets. | 1 | 1 | §4.14 item 25 | Slice 3.2 sets the attributes (§10 decision 18); slice 3.6 takes up whatever its spec still fails on |
| **The focused box's hint bubble is not brought to the front.** The class `active-tooltip` is added and removed only in the CKEditor `focus` and `blur` handlers of `BloomField.WireToCKEditor` (BL-11745). | 1 | 1 | §2 | Slice 3.2 |
| **Typing into a Choose Word button's text box leaves it empty**: an empty paragraph has no filler `<br>` (below). | 3 | 3 | **New**; now §4.14 item 27 | Slice 3.2 |
| **A visit to a page writes the page**: no filler `<br>`, and none of the attributes that CKEditor sets (below). | 1 | 1 | **New**; now §4.14 items 25 and 27 | Slice 3.2 |
| The spike's own probe spec, which could not write its output file on the runner. | 1 | 1 | Test only | Nothing to fix |
| **Total** | **138** | **103** | | |

Each cause was traced through the code at `f97dc54e48`, except the two marked **New**, which the
CI run did not explain and which were traced afterwards in a running Bloom (below). A file is
assigned to its cause by the error and the stack in its test result. The
run's Bloom logs and traces were not read, so for about twenty files, most of them tables and
canvas specs in the first row, the assignment is an inference from the error text.

**The two failures that the CI run did not explain, traced on 2026-12-25.** The CI run showed
that they happen and not why. Both were then reproduced on a developer's machine at the spike
branch's head, `ab48efe16c`, with the UI served by the Vite dev server: each failed with the flag
on and passed with it off. Scratch probe specs then read the page in a running Bloom; they were
deleted afterwards, and their logs are in `%TEMP%\e2e-runs\ck-unexplained-*` on John's machine.
Both failures come from one thing that CKEditor does without being asked: it keeps a `<br>` in
every empty paragraph (§4.14 item 27).

- *Choose Word* (`choose-word-picture-activities`, `game-custom-sounds`,
  `spreadsheet-choice-activity`). The box loaded with the page and is `contenteditable`, the test
  gives it the focus, presses Ctrl+A and Delete, and inserts text, and the box stays empty.
  *Seen in the probes:* `simple-dom-choice-activities.less` shows a button's text box as
  `display: flex` and its paragraph as `display: table`. With CKEditor the empty box held
  `<p><br></p>`, the caret sat in the paragraph, and the text arrived. With the flag on the box
  held `<p></p>`, which `BloomField.EnsureParagraphsPresent` had put there. After a click the box
  had the focus, but the selection had no range, and neither real key presses nor `insertText`
  raised a `beforeinput`; the Ctrl+A and the Delete played no part. With the flag on, a `<br>`
  put into that paragraph made the text arrive, and so did `display: block` on the paragraph.
  Making the box itself a block did not help, and a caret that a script set was dropped. The
  box of the word to match (`.word-to-match`) has the same CSS and was not probed.
- *A visit writes the page* (`reference-books-survive-a-visit`). On `master`, showing each page
  of a reference book and leaving it changes nothing in the book's file. Two of the spec's
  books were run locally, the widget book and the comic Talking Book; the page ids and
  the pixel differences matched the CI run's. Its other books were not run locally, so it is
  not shown that their pages are written for these causes alone. *Seen in the HTML before and
  after a visit*, three differences:
  - **Attributes.** The boxes of every front and back matter page lost `role="textbox"`,
    `aria-label="false"` and `spellcheck="false"`. The widget book's content pages kept them
    and were not written. *Read in the code, not seen in a run:* CKEditor sets the attributes
    when it attaches, the save keeps them, and Bloom builds the front and back matter again from
    its template (`Book.BringXmatterHtmlUpToDate`), so only CKEditor's attach puts them back.
    The spike sets `tabindex` itself (§12.3); at the CI run's commit, which had no such code,
    `tabindex` would have gone too.
  - **Empty boxes.** Each empty box that was shown gained `<p></p>`, on content pages too.
    *Read in the code, not seen in a run:* `copyCkEditorDataToClone` saves CKEditor's
    `getData()`, which returns nothing for a lone empty paragraph (`ignoreEmptyParagraph` in
    `ckeditor.js`); with no editor, the box's `innerHTML` is saved as it is.
  - **The pixel strips.** A canvas element whose visible box is empty was saved 2 to 4px
    shorter (45px to 43px, 34px to 30px). A probe showed why: the empty paragraph was 32px high
    with the flag on and 48px with CKEditor's `<br>` in it, and a `<br>` put into it with the
    flag on brought back the 48px.

  So with the flag on at that commit, a user's book changes merely by having its pages shown,
  which Stage 4's soak could not tolerate. The cure is in slice 3.2 (§6): the new editor sets
  the attributes and the filler when it attaches, and the save takes the filler out again.

**What the run cannot say.** The 13 paste failures show that the *tests* can no longer paste. The
e2e helper sends the box a `ClipboardEvent` that a script made, and a browser inserts nothing for
such an event: on `master` it is CKEditor's clipboard plugin that reads the event and inserts its
content. A person's Ctrl+V without CKEditor is the browser's own paste, with none of Bloom's
clean-up, and no spec in the suite exercises that. Slice 3.5 therefore has to decide how the
suite pastes, as well as how Bloom does.

**What it changes in the plan.**

- **Slice 3.0's guards are worth far more than 12.1 showed.** Among the 49 files they stand in
  front of 14 of the 35 that fail (12.1 counted 15, with one file that this section puts under
  formatting); in the whole suite they stand in front of 101 of 138. After the guards, a
  file either passes or fails at its next missing behaviour, and the count that matters for
  sizing slices 3.2 to 3.6 is the second run's. So slice 3.0 ends with a second whole-suite run,
  and that run, not this one, is `FLAG-ON-BASELINE.md`.
- **The progress measure of §6 is the whole suite**: 138 of 624 files failed only without
  CKEditor in the run of 2026-12-25. The 49 remain the
  list to run on a developer's machine between slices, because they finish in minutes.
- **Slice 3.2 gains two jobs, from the two failures that the CI run did not explain** (§6). The
  new editor keeps a filler `<br>` in each empty paragraph and sets the attributes that CKEditor
  set (§4.14 items 25 and 27), and with the flag on the save goes through `getCleanHtml`, which
  comes forward from slice 3.6 (§4.7). Slice 3.2's exit now includes
  `reference-books-survive-a-visit` and the three Choose Word specs.
- **The new editor goes on setting `role="textbox"` and `aria-label="false"` through Stage 5**,
  which §4.14 item 25 had planned to drop. The follow-up raised it as a question, and John
  decided it on 2027-01-01 (§10 decision 18).
- **A flag-on pass of the nightly costs more than a normal one while many specs fail**, because
  each failing test waits out its time limit before it fails. The control's slowest shard was a job
  of 104 minutes. The flag-on run's slowest was a job of 167 minutes, whose tests ran for 155.
  The workflow stops a shard's tests 165 minutes after its job starts and drops the tests that
  have not finished. Those 165 minutes include the job's setup and build, so that shard had
  fewer than ten minutes to spare. Slice 3.0 plans a second pass
  in every nightly (§6). That pass starts only when the guards are in and a dispatched run has
  shown that every shard finishes with time to spare.
- **Stage 3 needs no further slice.** Every cause found has a slice, or is one of the two that
  slice 3.0 must first explain.

### 12.5 Proposed: a person at the keyboard

Some of what §4.4 and §4.6 depend on cannot be driven by Playwright, because it happens below the
events that a test can send: Keyman, a Windows IME, voice typing, the emoji panel, the physical
undo keys, the browser's own context menu, and spell-check. So a person, John, spends about an
hour at the keyboard on a build of the throwaway slice of §12.3. The hour has not been spent yet.
The checklist below was written on 2026-12-25 from what that slice turned out to do.

**Before the hour.** The build is the spike branch, `BL-6681-spike-no-ckeditor`, started with
`./go.sh`, with `new-text-editor` among the experimental features. The spike has no switch that a
person can use: Bloom reads the token from the saved setting `EnabledExperimentalFeatures`, and
the Experimental page of Collection Settings has no checkbox for it. So before the hour an agent
adds the developer's environment variable of §4.12 (`BLOOM_NEW_TEXT_EDITOR=1`, a few lines in
`ExperimentalFeatures.cs`) to the spike branch and builds it.

**To check that the flag is on**, look for the class `bloom-newTextEditor` on the page's body, or
select text: with the flag on, no CKEditor toolbar appears. Open a Basic Book page with one text
box, and have the Undo button of the top bar in view. Open DevTools on the page frame if you can.
In its console, `bloomSpike.stack.getEntryCount()` says how many undo steps there are, and
`monitorEvents($0, ["beforeinput", "compositionstart", "compositionend"])` on the selected box
prints the events.

**The checklist.** Each item says what to do and what to write down. "One step" means that one
Ctrl+Z takes it back and one Ctrl+Y puts it back, with the caret where it was.

1. **Plain typing, as the baseline.** Type two sentences without pausing, pause two seconds,
   type a third. Expect two steps. Ctrl+Z twice empties the box; Ctrl+Y twice puts it all back.
   If this item fails, stop: the build is not the spike.
2. **Keyman, a keyboard that rewrites what was typed** (a Devanagari or Ethiopic one).
   - Type three words. Does every character appear, and is the text right? Keyman replaces
     characters behind the caret: does a replaced character leave a stray one behind?
   - Does a word typed without a pause undo as one step? Keyman's replacement may arrive as a
     delete followed by an insert, and the slice ends a step at a delete that follows typing. So
     count the steps for one word: more than one is the finding to bring back.
   - After Ctrl+Z and Ctrl+Y, is the text exactly what was typed?
   - Is long-press off while Keyman is the active keyboard?
3. **Devanagari conjuncts, by keyboard** (Keyman or the Windows Hindi layout). With the
   Decodable Reader open, type ईश्वरीय. Click after श्व, press Backspace twice, type virama, ZWJ,
   व. Expect the half form of श followed by a full व, as in Bloom 6.4. Then do the same with the
   toolbox closed, and with Delete in place of Backspace from before व.
4. **A Windows IME** (Japanese or Chinese).
   - Compose a word and commit it. Does the candidate window sit at the caret? Is the committed
     word one step, together with what was typed just before it?
   - Start a composition, pause more than a second, then commit. Expect still one step.
   - Press Ctrl+Z **while composing**. Expect the composition alone to react, or nothing; the
     box must not go back a step under the composition.
   - Cancel a composition with Escape. Expect no new step and no stray characters.
   - With Talking Book open, commit a sentence that ends in 。 Expect the sentence to be marked,
     and one Ctrl+Z to take it back whole.
5. **Voice typing (Win+H).** Dictate a sentence. Does the text arrive, and in how many steps
   does it undo? Dictation arrives in pieces with pauses, so several steps are acceptable; text
   that cannot be undone, or an undo that leaves half a word, is not.
6. **The emoji panel (Win+.).** Insert an emoji and a symbol. Each should be undoable. Note
   whether each is its own step or joins the typing before it.
7. **The physical undo keys.**
   - Type ten short lines with a pause after each. Hold Ctrl+Z down until it repeats. Expect the
     box to step back smoothly to empty and stop, with no error and no beep storm. Hold Ctrl+Y
     the same way; expect all ten lines back.
   - Ctrl+Shift+Z should redo, the same as Ctrl+Y.
   - Click the Leveled Reader's switch in the toolbox, so that the focus is in the toolbox, and
     press Ctrl+Z. Expect the page's typing to be undone. Do the same after a click on the top
     bar.
   - Click in a text field of the toolbox (a Talking Book or reader setting that takes typing),
     type, and press Ctrl+Z. Expect that field's own typing to be undone, and the page left
     alone.
8. **The browser's own Undo.** Right-click in the box. If the menu offers Undo or Redo, use
   them. Expect the same result as Ctrl+Z and Ctrl+Y, and never a state that Ctrl+Z cannot then
   walk back from. The menu is the only way to reach the cancelling of `historyUndo`, which no
   automated run reached (§12.3).
9. **Spell-check and autocorrect.** With CKEditor, each text box gets `spellcheck="false"`
   (BL-12205). The spike does not set it, so the browser's spell-check may be on in this build:
   note whether misspelt words get a red underline, which slice 3.2 will remove. Then use the
   spell-check: type a misspelt word and right-click it. If a replacement is offered, take it:
   expect one step of its own, and Ctrl+Z to bring the misspelling back. If Windows' own
   autocorrect or text suggestions (Settings > Time & language > Typing) change a word as you
   type, note whether the change can be undone separately from the typing.
10. **Undo across what the tools do.** With Talking Book open by sentence, type three sentences,
    record nothing, press Ctrl+Z three times and Ctrl+Y three times. Expect the sentence marks
    to follow the text each time, and the caret to end after the last sentence.
11. **Fifty steps.** Type 55 short words with a pause of over a second after each. Hold Ctrl+Z.
    Expect it to stop with the five oldest words still there: the stack keeps 50 entries. John
    decided on 2027-01-01 that the limit stays 50 once typing is on the stack (§10 decision
    16), before anyone had typed against it, so say whether it felt like too little.

**What to bring back.** For each item: passed, or what happened. For items 2, 4, 5 and 6, also
the `beforeinput` input types that the console printed.
