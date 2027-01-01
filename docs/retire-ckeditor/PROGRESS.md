# CKEditor retirement — progress log

**Ticket:** BL-6681. **Plan:** [PLAN.md](PLAN.md). **Settled decisions and open questions:**
[PLAN.md](PLAN.md) §10.

## How to resume

Issue **`/resume-ckeditor`** (`.claude/skills/resume-ckeditor/SKILL.md`). Equivalent plain-English
prompt: *"Read docs/retire-ckeditor/PROGRESS.md and continue from the next unchecked item."*

The plan, this log and the resume skill are on `master`. Work in progress is on the branches in
the table below; trust the table over any branch name you remember.

## Current state (2027-01-01)

Stages 0 and 1 are on `master`, and so is the undo work that followed them: tables and inline
images as entries on the one stack, and the undo keys routed to it. Stage 2b is in review.
**Stage 3, the replacement of CKEditor itself, is next and has not started.** John answered the
plan's questions on 2026-12-25 (PLAN.md §10, decisions 11 to 15): typing is recorded on the stack
that is on `master`, and each slice merges to `master` switched off after his review. The two
experiments that an agent can run were done the same day (PLAN.md §12.3 and §12.4), and the plan
now holds their results. On 2027-01-01 he answered the three questions that those experiments
left (decisions 16 to 18): the stack keeps 50 entries, the flag's checkbox is not meant to be in
any beta, and the new editor sets `role` and `aria-label` as CKEditor does through Stage 5. The
experiment that needs a person (PLAN.md §12.5) waits for John.
PLAN.md §0 is the summary.

| Branch | What | State |
| --- | --- | --- |
| `BL-6681-plan-update` | The plan update of 2026-12-18, the decisions of 2026-12-25 and 2027-01-01, and the results of the experiments of 2026-12-25 (docs only). Draft PR 9325 | For John's review |
| `BL-17003-undo-delete-canvas-element` | Stage 2b: undo deleting a canvas element. Draft PR 8451, card BL-17003 | Rebased onto `master`, pushed 2026-12-25, PR retargeted to `master`. A draft for John's review; worktree `C:\wt\BL-17003` |
| `BL-6681-spike-no-ckeditor` | The experiments of PLAN.md §12: a flag that starts the Edit tab without CKEditor, the fixture's suite-wide switch, a probe spec, and the throwaway slice of §12.3 | Throwaway, no PR. Never merge it; slice 3.0 redoes its real edits properly. Local only: its copy on GitHub was deleted on 2026-12-25, after the CI run of §12.4. Kept for the hour at the keyboard of §12.5 |
| `BL-6681-bug-repros` | The scripts that reproduce four bugs found in September 2026 (table in the 2026-10-01 entry) | Kept for whenever those bugs are filed |
| `BL-17020-*` (Hatton's) | The page history, a different undo engine (PLAN.md §4.15) | Draft PRs, untouched since 2026-10-31. Not ours. This project redoes the changes of its preparation PR 8521 (PLAN.md §6) |

## Next actions

1. **John reviews the updated plan** (PR 9325) before any full-scale implementation starts, and
   says when Stage 3 may start. The plan changed on 2026-12-25 with the results of the
   experiments of PLAN.md §12.3 and §12.4, and on 2027-01-01 with his answers to the three
   questions that they left (PLAN.md §10, decisions 16 to 18). Two questions are left, and
   neither holds up the start of Stage 3: a conditional one that is slice 3.1's to ask (PLAN.md
   §4.6), and the lifetime of the legacy cleanups, which waits until Stage 5 lands (PLAN.md
   §10, "Still genuinely open"). PR 8451 waits for his review too.
2. **Slice 3.0** (PLAN.md §6), after that review: the flag done properly, the guards, the
   fixture's variable, the nightly's second pass, and `FLAG-ON-BASELINE.md` for the whole suite.
   The run of §12.4 gives the list to start from, and the baseline itself is a second whole-suite
   run that is made when the guards are in. The two failures that the run of §12.4 did not
   explain (a Choose Word button that takes no typing, and a visit to a page that writes the
   page) are traced, and their cure is in slice 3.2, so slice 3.0 only lists them in the
   baseline. It gets its own card under BL-6681 and a branch named for that card.
3. **The first preparation PR from Hatton's PR 8521** (the reader tools stop rewriting text boxes;
   PLAN.md §6, "Preparation from PR 8521"). It is best done before slice 3.2, but the experiment
   of §12.3 showed that slice 3.2 does not depend on it. It is independent of slices 3.0 and 3.1
   and can be done beside them.
4. **Slice 3.1**: the pure engines, one new file each, which several agents can write at once.
5. Then slices 3.2 to 3.6 in order, each lowering the count of e2e specs that fail with the flag on.
6. **John spends an hour at the keyboard** on the checklist of PLAN.md §12.5 (Keyman, an IME,
   voice typing, the physical undo keys), on a build of the spike branch. Before that hour an
   agent adds the `BLOOM_NEW_TEXT_EDITOR` variable to the spike branch and builds it, because the
   spike has no switch that a person can use. The hour blocks nothing before slice 3.2, which
   uses what it finds.

Standing chores while a branch is open (PLAN.md §5.3, §5.5): merge `origin/master` in if it lives
longer than a few days; run the nightly on it if it changes editing and lives more than a week.

Carried from Stage 0, to close inside Stage 3: inventory row G2 (the caret through Talking Book's
asynchronous markup) and rows G6 and G7 (the tools' highlights survive typing and undo). Before
designing `clipboard.ts`, read PR 8140 and `origin/BL-16459-clipboard-failure-reporting`.

Five bugs found in September 2026 are still not filed, by John's choice at the time: the paste
filter that a styled span bypasses (BL-12357's `cke/id` test), the double undo and the stale
bookmark span in the reader tools' history, the edit key handlers that accumulate on every
`SetupElements`, and the dead `data-page-id` check in `ImageUndoManager`. Stage 3 removes the
first three; the scripts are on `BL-6681-bug-repros`.

## Log

### 2026-08-04 — survey, plan, review round 1

Surveyed the whole CKEditor surface: `attachToCkEditor` / `BloomField.WireToCKEditor`,
`config.js`, the bookmark & filling-char machinery in `editableDivUtils.ts` and `toolbox.ts`,
the startup-race workarounds in `toolbox.ts` / `StyleEditor.ts` / `PlaceholderProvider.ts` /
`GamePromptDialog.tsx`, and the C#-side artifact scrubbing in `HtmlDom`, `BookData`,
`XmlHtmlConverter`, `PublishHelper`, `BookProcessor`, `BloomServer`, `ProjectContext`. Mapped
the five existing undo mechanisms and how `workspaceRoot.handleUndo`/`canUndo` arbitrate.

Wrote [PLAN.md](PLAN.md), had Fable review it against the real source, verified every finding
independently, and revised. The material changes from the review are recorded in
[PLAN.md](PLAN.md) §10 ("What the first review changed"); the two that changed the shape of the
plan were:

- **Undo entries must be data, not closures** — the page iframe's JS context dies on same-page
  reloads (zoom, origami exit), so closure-bearing entries would mutate detached documents.
- **Stages 1–2 re-cut** — snapshot restore now waits for Stage 3, because restoring innerHTML
  under live CKEditor orphans `div.bloomCkEditor`, and since `doCkEditorCleanup` iterates that
  expando the **save path would silently skip cleanup** for restored divs. Delete-page and
  delete-canvas-element moved earlier, since they're what the user actually asked for and are
  independent of that machinery.

### Findings worth remembering (all folded into the plan)

- `bootstrap()`'s BL-3125 `.bloom-canvas` guard (`bloomEditing.ts:1216`) is **dead code** —
  `this` is `undefined` in a strict-mode module function, so `$(this).find(...)` is always empty.
  Canvas-element editables do get CKEditor via `CanvasElementManager.addEventsToFocusableElements`.
- `toolbox.ts:1530-1537`'s comment that ArithmeticTemplate boxes get no editor is **wrong**;
  `.Equation-style[contenteditable='true']` is in `ckeditableSelector` (`utils/shared.ts:16-19`).
  The real no-editor case is `cursor: not-allowed` (`bloomEditing.ts:1952`).
- `workspaceRoot.ts:125`'s "*see also Browser.Undo*" C# fallback comment is **stale** — no such
  fallback exists in the WebView2 code.
- `config.undoStackSize = 0` doesn't disable the stack; CKEditor 4 reads
  `config.undoStackSize || 20`, so it silently means 20.
- The toolbox "undo" is a per-editable **text-typing** undo, not a reader-setup undo, and its
  precedence over CKEditor's is deliberate.
- Support-file cleanup runs only from `Book.BringBookUpToDate` and publish/upload paths, not on
  page save — so undo restoring audio spans is largely safe within a session.

### 2026-08-04 (later) — BL-6681 read and folded in

`$YOUTRACK_BOT` is now set and authenticates as `Bot`. Read the ticket and its five comments.
Two findings changed the plan; both were verified in the code first.

- **A clipboard requirement the plan had missed entirely** → new §4.8, new `clipboard.ts` in
  Stage 3, new open question §10 q4. The 2026 comment from the BL-16459 investigation states the
  test a replacement must pass: *can Bloom supply the clipboard payload (rich and plain) and be
  told whether the write succeeded?* Chromium never reports clipboard write failure to JS, and a
  .NET clipboard *read* doesn't fail either (OLE serves a cached copy), so only a C# **write**
  gives an honest success signal — which is why a JS-only safe cut is impossible. PR #8140 built
  the copy-then-delete fix and withdrew it because Bloom's own cut can only write plain text, so
  every cut lost bold/links/inline pictures. Branch
  `origin/BL-16459-clipboard-failure-reporting` is deliberately preserved; **read it before
  re-deriving any of this.**
- **A CKEditor interference the plan had missed** → new §2 table row 13. CKEditor
  `preventDefault()`s copy/cut inside `.bloom-editable` and swallows paste, which is why a
  duplicate Ctrl+V `keydown` handler exists at `bloomEditing.ts:1764-1770`. Its own comment says
  as much. Deletable in Stage 5 once CKEditor is gone.

Also recorded the ticket's history in **§11**, because its title is much broader than its
original content and would otherwise mislead a future reader:

- BL-6681 was opened in 2018 about **one bug** — the talking-book `audioCurrent` highlight
  vanishing because CKEditor's async load re-set a `.bloom-editable` and clobbered a class
  (repro BL-6654) — not as a general proposal to remove CKEditor.
- **That root cause is already gone**, by rearchitecture: the highlight now lives in
  `AudioTextHighlightManager` / `this.highlightedElement`, and `audioRecording.ts:2711-2715`
  only strips `ui-audioCurrent` defensively for "older Bloom versions that used DOM marking".
  So the founding symptom is **not** a driver for this project. Don't go hunting for it.
- The surviving relative is `setHighlightSession` (`audioRecording.ts:198-202`, BL-15300), a
  superseding counter for overlapping page-setup rounds. Flagged in Stage 6 as *measure before
  touching* — "newPageReady fires twice" is not obviously CKEditor's fault.
- A 2018 comment noted CKEditor "is not designed at all to handle cross-iframe stuff" while
  Bloom's toolbox iframe must modify the page iframe, and that `onload` fires three times, once
  per frame. Useful background for the Stage 6 page-load simplification.

### 2026-08-04 (later still) — paste/drop filtering promoted to a first-class requirement

John pointed out that CKEditor's filtering of pasted HTML wasn't visible in the plan's inventory.
It *was* there, but buried inside a "paste pipeline" table row as if it were an implementation
detail, with no statement of why it matters. Fixed, and the investigation turned up a real gap:

- New **§4.8**, with the rationale in John's terms (users must not be able to introduce
  structures Bloom's UI could never create and that are hard to edit or delete) **and** the
  second rationale already written in `config.js:107-112` about not promising translators
  formatting they can't replicate. Preserved because Stage 5 deletes that file.
- **Verified gap: drop is currently filtered only by CKEditor.** Its clipboard plugin attaches
  its own `drop` listener and routes drops through the same filter as pastes
  (`ckeditor.js:622`). Bloom's own drop handling covers only internal canvas-element drags via a
  custom `text/x-bloom-canvas-element` type (`CanvasElementManager.ts:2069-2088`) and does
  nothing for externally-dropped HTML. **So this protection is invisible today and would vanish
  silently.** The new sanitizer must cover `insertFromDrop` as well as paste.
- Recorded the `allowedContent = true` + restrictive `pasteFilter` split as deliberate: the first
  attempt at BL-3899 filtered all content and broke BL-3976. So the sanitizer applies at the
  clipboard/drop boundary only — never as a DOM invariant, or it would reject Bloom's own markup.
- Recorded the BL-4775 ↔ BL-12357 tension: BL-4775 removed `span` from the filter entirely,
  BL-12357 had to allow `span{font-variant,color}` back for small caps and colour.
- Promoted to **risk 3** (renumbering the rest), moved `pasteSanitizer.ts` earlier in Stage 3,
  and added adversarial inventory rows to Stage 0 — to be captured against *today's* behaviour
  before anything changes.

Lesson for the remaining planning: a guarantee that fails **silently** needs its own inventory
row and its own risk entry, not a mention inside a row about something else.

### 2026-08-04 (later still, 2) — event-handler lifetime designed; an existing bug found

John asked what re-attaches event handlers, observers and the like after a snapshot restore, and
whether we need either an idempotent central setup function or document-level delegation. Counted
the real landscape first: **~40 `addEventListener` sites, ~50 jQuery `.on()` sites across ~25
files, 17 observer sites**, plus jQuery-UI `draggable`/`resizable`, `qtip`, `nicescroll`,
`longPress` and Comical. Answer written up as **§4.10**.

The design: distributed registration, centralized invocation, **teardown by `AbortSignal`**.
Each module calls `registerPageContributor(...)` in its own file; `setUpPage`/`tearDownPage`
know none of them; every listener takes `{ signal }` so one `abort()` removes them all, and
observers hang off the same scope via `addCleanup`. This is deliberately *not* the
"idempotent re-run" framing of the question: idempotency requires every handler to be dedupable
(no arrow functions, no closures — the discipline `CanvasElementManager.ts:943-945` is pleading
for), whereas signal-scoped teardown makes closures safe, so the easy way to write a handler
becomes the correct way. Enforcement by ESLint rule plus a CDP `DOMDebugger.getEventListeners`
leak test, because convention alone won't hold.

**Existing bug found while checking whether `SetupElements` is idempotent — it isn't.**
`SetupElements(container)` is already called re-entrantly on subtrees
(`CanvasElementManager.ts:1007` in `refreshCanvasElementEditing`, `imageDescription.tsx:336`),
but it calls `AddEditKeyHandlers(container)` (`bloomEditing.ts:727`), two of whose handlers attach
to **`document`** rather than the container (`:291` Ctrl+Space clear-formatting, `:301`
Ctrl+R/L/E justify), and which also attaches per-editable `keydown` handlers via jQuery `.on()`.
So handlers accumulate on every canvas-element refresh, today, with no restore path involved.
Most duplicated commands are near-idempotent, which likely explains why it went unnoticed; F6's
`insertHTML("<sup>"+selection+"</sup>")` is the plausible visible symptom.
**Found by code reading, not reproduced.** Attempt a repro in Stage 0 and file it as its own
card — it is independent of CKEditor and is the best evidence that this area needs the §4.10
design rather than more discipline. *Not yet filed in YouTrack.*

Two further consequences recorded:

- **The cross-frame half can't be solved by a page-frame registry.** `motionTool`, `GameTool`,
  `audioRecording`, `PlaceholderProvider`, `StyleEditor` and `BloomSourceBubbles` all observe
  page-frame elements from the *toolbox* frame. Reuse the hook that already exists for this:
  `applyToolboxStateToPage()` (`workspaceRoot.ts:164-170`). Restore must call it — "the DOM was
  replaced under you" is indistinguishable from "a new page loaded" for every one of these.
- **This strengthens the case for reload-based restore.** A real page load re-runs everything and
  needs zero migration of ~90 attachment sites. Recommended posture: ship full-page undo that
  way, treat in-place restore as a later optimization gated on `pageScope` adoption. Undo is not
  latency-critical, and it decouples undo from a large refactor. `pageScope.ts` is a new file
  that can land early and be adopted module by module — one small independent commit each.

### 2026-08-04 (later still, 3) — restore cost tiers; reload-without-save confirmed feasible

John noted that page reload is slow, so using it for every undo would be a visible regression for
small undos like typing, and asked whether an undo could reload without forcing a save. Both
points now in **§4.11**.

**Tiering (the more important half).** Restore cost is keyed to how much the operation touched:

- **Tier 1 — one editable** (typing, inline formatting, paste/cut in a box): restore
  `editable.innerHTML` + the saved caret. No reload, no C# round-trip. **Verified handler-safe** —
  nothing attaches handlers to nodes *inside* editables (no `addEventListener`/`.on()` on
  `audio-sentence`, `bloom-highlightSegment`, `bloom-linebreak`); they live on the
  `.bloom-editable` div, which survives an `innerHTML` replacement. And there is already a working
  precedent: `readerToolsModel.undo()` (`readerToolsModel.ts:574-591`) does exactly this. So the
  cheapest tier is the existing reader-tools undo, generalized with a proper record of the caret.
- **Tier 2 — one `.bloom-canvas` subtree**: restore subtree HTML + `refreshCanvasElementEditing`.
  No reload.
- **Tier 3 — page-structural** (essentially origami layout): full reinit, reload-based first.

So the overwhelming majority of undos never leave the page frame, and Tier 3's cost is acceptable
because it is rare. This also shrinks risk 2 considerably.

**Reload-without-save: yes, and the coupling runs the opposite way from the intuition.** Saving
does not exist to enable the reload — saving *forces* it, because the save path strips UI elements
and leaves the page invalid for editing (`State.SavedAndStripped`, `EditingStateMachine.cs:16-21`,
BL-13502). Nothing requires a disk write before navigating. Findings:

- `SaveThen(skipSaveToDisk: true)` already exists and already skips the disk write
  (`EditingModel.cs:220, 451`).
- For undo, even the `requestPageContent` round-trip is unnecessary — we already hold the HTML.
  So Tier 3 wants a narrower entry point than anything today: *install this HTML as page X in the
  book DOM, don't ask the browser, don't write to disk, then navigate.* Remaining cost: one
  HTML→XML conversion plus the navigation.
- Undo should deliberately **not** write to disk — the disk copy is already whatever it was, Bloom
  saves on page change, and an undo shouldn't create a save point.
- **Sharp edge:** an undo arriving during `SavePending` must not let the in-flight save merge the
  content being discarded. `DiscardInFlightSave()` (`EditingStateMachine.cs:367`) exists for this
  shape of problem. Folded into risk 5; decide discard-vs-defer deliberately.
- **BL-13502 is the same knot.** If saving stopped leaving the page invalid, `SaveThen` wouldn't
  need to navigate at all, making Tier 3 cheap and helping far more than undo. Out of scope, but
  worth noting on that ticket that undo is another reason to want it.

**Measure, don't guess** — added to Stage 0. The disk-plus-conversion hypothesis is plausible but
unmeasured, and the alternative (page-DOM regeneration + browser parse + `bootstrap`) wouldn't be
helped by skipping the save. Bloom's existing performance-log feature can attribute the time, and
the same measurement gives the baseline for showing that removing CKEditor made page loads faster —
a reload currently waits on CKEditor's async init.

### 2026-08-04 (later still, 4) — Tier 3 corrected: in place, and probably empty

John queried the Tier 3 proposal, correctly spotting that it conflated two mechanisms and
hand-waved the hard part: *if we navigate, the document comes from C# out of the book DOM, so how
does the undone state get in there apart from a Save?* It doesn't. **§4.11's Tier 3 was wrong and
is rewritten.**

- The only route into the book DOM is the save's merge phase —
  `UpdateBookDomFromBrowserPageContent` → `Book.UpdateDomFromEditedPage`
  (`EditingModel.cs:1760-1766`) — which strips the editing UI, propagates the data-div through
  `BookData`, recomputes feature requirements and decides full-vs-partial. We can skip asking the
  browser for content and skip the disk write, but **not the merge**. So "reload without saving" is
  "a save minus two of its three phases", and the phase it keeps (whole-book data-div propagation)
  is plausibly costlier than the disk write it drops. **Rejected.**
- Tier 3 now does what John described: install the snapshot into the live document, then run normal
  page init. No C#, no navigation, no save.
- Kept one incidental finding because it inverts a natural assumption: the coupling runs the
  opposite way — saving *forces* the reload, since the save path leaves the page stripped and
  invalid for editing (`State.SavedAndStripped`, BL-13502). Nothing requires a disk write before
  navigating.

**And Tier 3 is probably empty, so don't build a generic full-page restore.** Enumerated what would
land there: origami layout (already restores in place and works — `origamiRoot.replaceWith(clone)`,
sound because layout mode strips `contentEditable` at `origami.ts:132` **and** origami attaches all
its UI handlers via jQuery `.click()` at `origami.ts:404-457`, which is exactly what `clone(true)`
preserves — so **keep it**, and note that migrating origami to `addEventListener` would silently
break its undo); delete-page (C#-side, navigates anyway); style changes (deferred). Nothing left.

**Knock-on: `pageScope` (§4.10) is no longer a prerequisite for undo.** Still worth doing for the
handler-accumulation bug and for the new editor's own handler lifetime, but it gates nothing, so it
can be adopted module by module at any pace. Also means the origami and `ImageUndoManager`
conversions in Stage 4 depend on nothing in Stage 3 and could be pulled forward to Stage 1.

### 2026-08-04 (later still, 5) — the feature flag redesigned so testers can use it

John pointed out that a `localStorage` switch needs devtools, so testers can't use it, and asked
about an environment variable or a temporary Help-menu item. Bloom already has the right mechanism.
Now **§4.12**.

- **`ExperimentalFeatures`** (`ExperimentalFeatures.cs`) keeps tokens in
  `Settings.Default.EnabledExperimentalFeatures`, persisted per user, surfaced as checkboxes in
  **Collection Settings → Advanced** (`AdvancedSettingsPanel.tsx` + `CollectionSettingsDialog.cs`).
  Add `kNewTextEditor`. Better than a Help-menu item: no new menu, one place testers already know.
- **Plus `BLOOM_NEW_TEXT_EDITOR=1`** for developers and the canvas e2e specs, which launch Bloom
  themselves. Precedent: `BLOOM_AI_EDITOR_URL`, `BloomWV2Path`, `BloomSandbox`.
- **The page frame reads it synchronously from a body class**, because `useNewTextEditor()` runs
  per editable and the experimental-features API is async — reintroducing an async-init ordering
  problem in *this* project would be absurd. So C# decides in `Book.AddJavaScriptForEditing`
  (`Book.cs:621-629`): flag on → skip the CKEditor script tag **and**
  `AddClassToBody("bloom-newTextEditor")` (helper already exists, used for `template` at
  `Book.cs:1864`).

Two good properties fall out, neither of which the localStorage plan had:

1. **The flag is latched per page load by construction**, so you can never get a page with some
   editables on the CKEditor path and some on the new one. A setting change takes effect at the
   next page load.
2. **With the flag on, CKEditor is not loaded at all** — a far stronger test than loading it and
   bypassing it, since the flag-on build then cannot lean on CKEditor for anything we forgot.

**And the integration is already largely de-risked:** "CKEditor is absent" is an existing supported
mode, because `BookProcessor` strips the script tag for off-screen page processing. Guards are
already present at all four main integration points — `bloomEditing.bootstrap:1214`,
`StyleEditor.AttachToBox:1210-1211`, `toolbox.doWhenCkEditorReadyCore:995`,
`editablePage.ckeditorCanUndo:315`. With the flag on they already do the right thing, so the Stage 3
dispatches become "*also* start the new editor" rather than "skip CKEditor".

**John's decisions on the two costs I flagged:**

- **XLF:** the entry gets `translate="no"` — which is the `xlf-strings` skill's default for new
  entries anyway ("*Always mark new entries `translate="no"` unless instructed otherwise*"), so no
  translator effort is spent and later removal is free. **But this creates the project's one hard
  calendar deadline: the flag must be removed before the release carrying it goes beta**, since that
  is when strings are picked up for translation and the skill then forbids changing an entry's ID or
  source. Flagged with a ⚠ in Stage 5.
- **Don't clear the obsolete setting.** The flag never ships beyond in-house testers, so a handful of
  stale tokens is harmless and not worth migration code. The `SetValue("webView2", false)` precedent
  is noted in the plan as deliberately *not* followed, so a later reader doesn't "fix" it.

### 2026-08-04 (later still, 6) — last three open questions answered; §10 is now "Decisions"

- **Hyperlink UI: keep as-is.** `FormatToolbar.tsx` hosts the same button invoking the same
  `showLinkTargetChooserDialog`. No behaviour change.
- **Clipboard: seam only.** `clipboard.ts` produces rich+plain payloads behind one interface but
  still writes from JS; BL-16459 stays open. Explicitly *not* doing the C# multi-format write or the
  "HTML Format" byte-offset header. Added to the non-goals in §1.
- **Redo: in scope, extended rather than dropped — Ctrl+Y only, no toolbar button.** John was
  inclined to extend it if cheap, so I priced it first:
  - There is **no Redo plumbing in C# at all** today — no `RedoCommand`, no `SetEditingCommands`
    parameter, nothing in the `updateEditButtons` payload, no icon, no XLF entry. So a *button* is
    where the real cost is; Ctrl+Y is a JS-only handler needing none of it, and matches origami's
    existing affordance exactly.
  - Two cheap routes keep the stack cost near zero (now in §4.1): **index-based** stack with
    truncate-on-push, and **capturing the redo state lazily at undo time** rather than at commit
    time — so nothing is paid per keystroke, only when the user actually undoes. That lazy trick is
    already in the codebase: `origamiUndo` stashes a fresh clone before decrementing
    (`origami.ts:288-292`).
  - `redo?()` stays optional, so an entry without it acts as a redo floor. Delete-page redo (the one
    case needing real C# work) can therefore be deferred without blocking anything.
  - Sequencing constraint added to Stage 4: origami's `keydown.origami` handler must be retired in
    the *same commit* that converts its entry, or its Redo breaks in between.
  - Incidental: `readerToolsModel.redo()` (`:609`) appears **unreachable** — nothing exports or
    calls it. Noted in Stage 1; deleted in Stage 5 regardless.
    **← WRONG. Corrected 2026-08-06; see that day's entry. It is called from
    `decodableReaderTool.tsx:170`.**

§10 is retitled from "Open questions" to "Decisions", with reasoning kept inline so a later session
doesn't reopen settled ground. **One genuinely open item remains**, and it blocks nothing: whether
the C# `LegacyCkEditorCleanup` scrubbers stay indefinitely or get a one-time book migration. Decide
when Stage 5 lands.

### 2026-08-04 — Stage 0 started

Branch `BL-6681-stage0-inventory` off `master` at `2ca9f2f08c`.

**Environment fix needed first.** The first commit failed: a stale **husky v4** `pre-commit` hook in
`.git/hooks/` (installed 2026-01-29 from a *different* worktree, `…/BloomDesktop.worktrees/Version6.3`)
hard-codes `packageManager=yarn`, and yarn then died on the pnpm workspace. The repo has already
replaced husky with its own `.githooks` dispatcher, but `core.hooksPath` was unset in this clone, so
git was falling back to the stale hooks. Fixed the documented way (`.githooks/README.md`, "How to
enable it (per clone)"):

```sh
git config core.hooksPath .githooks
```

The dispatcher then correctly routed to `src/BloomBrowserUI/.vite-hooks/pre-commit` and the checks
passed. **Worth knowing for other clones/worktrees** — the symptom is a yarn lockfile error on
commit, and the fix is one git-config line, not `--no-verify`.

**`BEHAVIOR-INVENTORY.md` written.** Sections A–K plus cross-cutting X1–X7. Design choices in it
worth keeping:

- It covers only behaviours **at risk** — implemented by CKEditor or in code we will move. It
  deliberately excludes `BloomField.ManageField`'s CKEditor-independent behaviours (BL-786, BL-933,
  BL-952, BL-2274, BL-7061, BL-16518 …), which stay exactly where they are; listing them would dilute
  the rows that matter.
- Rows are tagged **⚠ capture first** (all of section C — paste/drop filtering) and
  **✗ must NOT survive** (workarounds we intend to delete, so nobody faithfully reimplements them).
  The ✗ rows are: the duplicate Ctrl+V keydown handler, the CKEditor artifact scrubbers on the
  *browser* side (C# ones stay for legacy books), the mid-word bookmark bug, and `bootstrap()`'s dead
  BL-3125 guard.
- Four rows need a *new* implementation rather than a port, each with the reason: **D8** (BL-12357
  small caps — depends on `cke/id`, meaningless without CKEditor), **K4** (`bloom-preventRemoval` —
  currently uses `execCommand("undo")`, the very stack we're fencing off), **A7/A9** (colour panel —
  superseded by Bloom's own colour dialog), and **G1** (should get strictly *better*, since selection
  offsets don't perturb the markup).
- H10–H17 record the project's *new* undo behaviour as acceptance criteria, separate from H1–H9's
  no-regression rows.
- X4 ("no listener leak") **fails today** — stated as such, so it reads as a known-red criterion
  rather than a passing one.

### 2026-08-04 — Stage 0 part 2: characterization tests, then blocked

**Found that existing coverage was much better than the plan assumed.** Inventory rows D1–D3, D5,
D6, B9, B10 and K3 are already tested in `bloomFieldSpec.ts`; F1, F2 and F4 in
`editableDivUtilsSpec.ts`. So rather than duplicating them, hunted for the genuine gap.

**The gap that mattered: `makeSelectionIn`'s `divBrCount`.** Nothing in the app passes anything but
`-1` for it (`readerToolsModel.ts:587-592`, `toolbox.ts`), yet §4.3's new selection offsets depend on
exactly that `<br>`-stepping behaviour. So it was completely unpinned. Now covered by
`bookEdit/js/editableDivUtilsSelectionSpec.ts` — 10 tests over the offset round-trip, counting across
inline markup, `divBrCount` 0/1/2-with-only-one-`<br>`, the not-at-a-boundary case, and `atStart`
either way.

**All 10 passed first run, which for characterization tests is a reason for suspicion, not
satisfaction.** So I falsified deliberately: changed the `divBrCount`-1 expectation from 2 to 99 and
confirmed it failed with `expected 2 to be 99`. The assertions genuinely observe the DOM rather than
passing vacuously. Reverted, re-confirmed green.

**A design finding the tests forced out:** both functions hard-code
`parent.window.document.getElementById("page")` and operate on that iframe's window, which is why the
test harness has to build such an iframe. The replacement `selectionApi.ts` should take a
document/root instead — testable, and reusable outside the page frame. Recorded in the spec's header
comment and in the commit message.

**Then hit the environment wall** (see the boxed warning at the top). The remaining three Stage 0
items all need either `toolboxSpec.ts` to run or Bloom to launch, and both need a working
`node_modules`.

I initially misdiagnosed this as "upgrade Node via Volta"; John pointed at `ReadMe.md`, which says
to install `vp` (vite-plus) and notes Volta was dropped precisely because it doesn't fully support
pnpm. The boxed warning now records the documented path and the two traps. **Lesson: check
`ReadMe.md`'s Building section before reasoning about toolchain state from what happens to be
installed** — the machine had Volta on PATH and no `vp`, which looks like a Volta project until you
read the docs.

Deliberately **did not** press on with the `toolbox.ts` prep commit: it refactors the most delicate
keystroke code in the app, its own spec can't currently load, and doing that unverified is exactly
the wrong trade. Better to stop and ask.

### 2026-08-05 — environment fixed, prep commit done

**Environment.** John installed `vp` and ran `init.sh`, but `react-dom` was still 17.0.2 — `init.sh`'s
backgrounded `pnpm install` had evidently failed under Volta's Node. Ran `CI=true vp install` in
`src/BloomBrowserUI` directly (nothing running, verified first); react-dom is now 18.3.1 with
`./client` exported, and the previously-unloadable specs pass. Full suite: **591 passed, 5 skipped**.

The residual PATH finding is in the boxed warning: Volta still wins for bare `node` and *cannot* be
outranked by User-PATH reordering, because Machine scope always precedes User scope. So all project
commands go through `vp`.

**Prep commit `2707d98a8` — `markupSelectionPreservation.ts`** (§5.7.3). Extracted the
save/restore-selection bracket out of `handleKeyboardInput` into four functions —
`boxParticipatesInMarkup`, `saveSelectionForMarkup`, `restoreSelectionAfterMarkup`,
`restoreAndResaveSelectionForMarkup` — keeping the CKEditor-bookmark implementation exactly as it
was. The saved value is typed `unknown[]` so callers can't peek; the planned replacement stores a
character offset instead. Now the swap to selection offsets changes four function bodies and leaves the pipeline
alone.

Two things worth carrying forward:

- **One deliberate behaviour difference**, commented at the site and in the commit message. The async
  path previously called `createBookmarks` unguarded; had the editor reported no selection there it
  would have thrown inside an async function nobody awaits — an unhandled rejection leaving the pass
  half-done, comments already stripped and marker spans possibly still in the DOM. It now abandons
  the pass cleanly, which is what the first save has always done.
- **Corrected a long-wrong comment.** It claimed ArithmeticTemplate number boxes get no editor
  "because the logic that invokes WireToCKEditor is looking for classes like bloom-content1".
  `ckeditableSelector` explicitly includes `.Equation-style`, added for that very template. The real
  no-editor case is `cursor: not-allowed`. (Same error the inventory caught in the plan's own §2.)

**Verification gap to close:** `toolboxSpec.ts` covers only `cleanUpNbsps` and
`removeCommentsFromEditableHtml`, not the keystroke pipeline, so this refactor has **no direct test
coverage**. It rests on the typecheck, lint, the full suite, and a strictly mechanical diff. Inventory
rows **G1–G3** must be verified live before the PR — that is now an explicit checklist item.

### 2026-08-05 — live session: caret seam verified, harder half still open

Bloom launched cleanly from this worktree (HTTP 8089, CDP 8091). Two obstacles worth recording,
because both will recur:

- **The `2 EFL Books` collection is a Team Collection and Bloom is *Disconnected*,** so its books
  cannot be checked out — the Edit tab and "EDIT THIS BOOK" are both `aria-disabled`. Selecting a
  book is not enough. **Workaround that works: create a new book from a template**; new books are
  local, so the disconnected-TC block doesn't apply, and Edit becomes enabled immediately. (The
  alternative — switching to a non-TC collection such as `English Books` — means driving Bloom's
  WinForms collection chooser, which CDP can't reach, or restarting with different settings.)
- **A Basic Book's toolbox offers only Talking Book and "More…"**, and both stayed
  `visible: false` even after toggling `#pure-toggle-right`; no `audio-sentence` spans appeared, so
  `updateMarkup` never ran. The reader tools need a **Decodable Reader** or **Leveled Reader** book.

**What is verified.** `docs/retire-ckeditor/verifyCaretPreservation.mjs` (kept in the repo so the
next session doesn't rebuild it) types a character mid-word and checks where the caret lands. Run
twice independently, **PASS** both times:

| Check | Result |
| --- | --- |
| Text after typing `z` at offset 4 of "house" | `housze` ✓ |
| Caret character-offset afterwards | **5** — immediately after the typed character ✓ |
| Leftover `cke_bm_*` bookmark spans | **0** — the restore ran and consumed them ✓ |
| Stray ZWSP filling chars | **0** ✓ |

That exercises the wiring of all four extracted functions on the synchronous path, and confirms the
bookmark lifecycle still balances. It is real evidence the prep commit didn't break the pipeline.

**What is NOT verified — do not let this be forgotten.** With no tool active, `updateMarkup` never
runs, so the DOM is *unchanged* between save and restore. That is the easy half. Still open:

- **G1 proper** — caret survival while markup actually rewrites the DOM around it (the case
  bookmarks exist for at all).
- **G2** — the async-markup path and BL-10133 (keystrokes during the `await` must not land at the
  wrong position). This is the branch where the prep commit made its one deliberate behaviour
  change, so it deserves direct attention.
- **G3** — longpress interaction (BL-3900, BL-5215).

**To finish it:** create a book from the **Decodable Reader** template (not Basic Book), open the
toolbox, activate the reader tool, then re-run the harness — it already prints the span counts
needed to confirm markup ran. My initial expectation string in the harness was wrong (`houzse` for
`housze`, an off-by-one in my own arithmetic, not a defect in Bloom); it is corrected in the
committed version.

**Leftover to clean up:** creating the test book left `Book-121f7932` in
`Documents/Bloom/2 EFL Books/`. Harmless, but it is mine, not the developer's.

### 2026-08-05 (later) — rebased onto master; BL-16558 changes two premises

**Drift was real and immediate.** Master had moved **64 commits** ahead, and three files this stage
touches had changed: `toolbox.ts`, `bloomEditing.ts`, `BloomField.ts`. Rebased onto `origin/master`;
one conflict, in `toolbox.ts`, in exactly the region the prep commit refactored. Resolved by keeping
master's change and re-wording only my trailing comment. Now **0 behind master**; typecheck clean;
`toolboxSpec.ts` (7 tests now — master added two), `editableDivUtilsSelectionSpec.ts` and
`bloomFieldSpec.ts` all green, 63 tests.

Worth noting for the project's rebase strategy: this is the first stage, it sat unpushed for part of
one day, and it already collided. The plan's "land small PRs promptly, don't keep a long-lived
branch" is not theoretical — **get Stage 0 onto master.**

> **Overtaken by events, 2026-08-06.** That rule no longer exists: nothing may merge to master until
> the 6.5 branch is cut, so the project *must* keep a long-lived branch. §5 is rewritten around that.
> The observation itself still stands and is now the evidence for syncing weekly rather than
> occasionally — see §5.1, which measures the drift instead of guessing at it.

**BL-16558 (on master) invalidates two premises and adds a requirement.** The decodable and leveled
reader tools no longer rewrite the DOM to show violations: they paint `::highlight()` pseudo-elements
over **live `Range` objects** (`bookEdit/js/textHighlightManager.ts`, `readerHighlights.ts`, styles
at `editMode.less:1074-1100`). Talking Book's current-sentence highlight is the same
(`editMode.less:1145`). Consequences, now folded into the plan and inventory:

1. **§4.3's case against bookmarks got stronger, not weaker.** DOM-mutating marker spans are now
   actively hostile: inserting and removing nodes around the caret is exactly the churn live Ranges
   cannot survive. Previously the argument was "bookmarks briefly confuse the markup"; now it is
   "bookmarks would break the highlight architecture".
2. **New obligation on our restore paths (§4.11).** A Tier 1 undo restores `editable.innerHTML`,
   which rebuilds the text nodes and **collapses every live Range**, so the highlights vanish —
   with no error. `reinitializePageAfterRestore()` must repaint via `textHighlightManager` and
   `audioTextHighlightManager`. This is exactly why BL-16558 had to move `updateMarkup()` to after
   `cleanUpNbsps` and make the latter write `innerHTML` only when it changed something.
3. **New inventory rows G6/G7**, with the acceptance test `toolbox.ts` itself prescribes: type in a
   Leveled Reader book and watch the over-long sentences stay highlighted.

**G1 proper is now verified — by John, manually.** He switched to a non-TC collection, opened a
decodable reader, and reports "real typing seems fine". That is precisely the check master's own
comment asks for, and it covers the case automation could not reach (a reader tool active, markup
running). Combined with the automated harness result, the prep commit is verified on both halves.
**G2 (async path / BL-10133) and G3 (longpress) remain unverified.**

### 2026-08-05 (later still) — Stage 0 preflighted; PR #8153 open as draft

**PR:** https://github.com/BloomBooks/BloomDesktop/pull/8153 (draft). Branch pushed, card linked,
QA test-ideas comment posted, Devin consultation logged.

Reviewer outcomes at HEAD `178269d78`:

| Reviewer | Outcome |
| --- | --- |
| Local review (light, 1 subagent) | Clean — no correctness problems. It mutation-tested the new spec (neutering `selectAtOffset` fails 9 of 10 tests) and raised one accuracy note, which was fixed. |
| Devin | **Re-review clean** — 0 bugs, 0 investigate flags, 8 informational. Three informational items acted on; the rest declined with reasons, recorded in the PR consultation log. |
| CI (`pr-automation`) | pass |
| CodeRabbit | see the run's final report |

**Three things Devin's informational tier caught that were worth fixing** — a reminder that the
lowest-signal tier is not always noise:

1. The committed harness hard-coded `repoRoot = "C:/github/BloomDesktop"`, so it only ran in the
   checkout it was written in. Now derived from `import.meta.url`.
2. **The extraction has two deliberate behaviour differences, not one.**
   `restoreSelectionAfterMarkup` re-reads the editor and no-ops if it has gone, where the old code
   sat inside `if (ckeditorOfThisBox)` and would have thrown. Unreachable in practice
   (`bloomCkEditor` is assigned once and never cleared) but real, and now documented on the
   function. Notable because this branch already corrects two *other* comments in the same pipeline
   that misled by overstating — a third would have been poor form.
3. The inventory pointed at `PASTE-DROP-BASELINE.md` as if it existed.

**G3 (longpress) is now verified too** — John spot-checked it manually and reports it basically
works. So of the G rows, G1 and G3 are verified, and **G2 (async markup path / BL-10133) is the one
still open**, along with the new G6/G7 highlight rows.


### 2026-08-06 — Stage 1's new code written; two plan claims about Undo found wrong

Stage 0's PR (#8153) is waiting on a human reviewer, so Stage 1's *new* code was written in parallel
on a **temporary local branch `BL-6681-stage1-undostack`** (branched off Stage 0's HEAD, so the docs
are in scope). New files only — nothing imports them, so the change is behaviourally inert and the
two reviews stay independent. The edits to existing files that would activate it are written up in
the new **[DEFERRED-EDITS.md](DEFERRED-EDITS.md)**, to land after Stage 0 merges. *(Superseded a few
hours later by the no-merging constraint — see the next entry. The edits are no longer blocked,
because Stage 0's commits became the integration branch's base.)*

**New:** `src/BloomBrowserUI/bookEdit/undo/` — `undoTypes.ts` (`IUndoEntry`,
`ILegacyUndoProvider`, `kMaxUndoEntries`), `UndoStack.ts` (index-based with truncate-on-push, O(1)
`canUndo`/`canRedo`, count bound, page scoping, lazy redo capture, legacy-provider arbitration,
`runUndoable` scope plumbing), `legacyUndoProviders.ts` (the four wrappers), `runUndoable.ts`, and
specs. **31 tests**, typecheck clean, no new lint warnings.

**Mutation-tested rather than trusted**, since they passed first run — three separate mutations, each
caught by exactly the test that should catch it: dropping truncate-on-push failed 1 test; disabling
the nested-push suppression failed 6; making `keepOnly` recompute the index unconditionally failed 1.

**Two claims in the plan turned out to be wrong, both found by spending the "worth a moment's check"
the plan itself asked for.** Both are corrected in PLAN.md at the point of error, not only here.

1. **`readerToolsModel.redo()` is *not* unreachable** — `decodableReaderTool.tsx:170` calls it. So
   there are **two** existing Redos, not one, and Stage 5's "deleted regardless" would have silently
   removed a working Ctrl+Y/Ctrl+Shift+Z for reader-tool typing.
2. **§3's ordering table describes the *button* path only.** `handleUndo()` has exactly one caller,
   `topBarButtonClick` (`bloomEditing.ts:1633-1648`) — the toolbar Undo button. There is **no Ctrl+Z
   handler in the workspace frame at all**, and C#'s `UndoCommand.Implementer` is an empty lambda
   (`WebView2Browser.cs:890`) that exists only so the button's `Enabled` can be set. Ctrl+Z is
   claimed in the *page* frame, by whichever gets it first: origami's `keydown.origami`
   (`origami.ts:137`, layout mode), the reader tools' per-editable handler
   (`decodableReaderTool.tsx:158-178`, whenever `currentMarkupType !== None` — it `preventDefault`s),
   then CKEditor, then native contenteditable undo.

   Three consequences, all recorded:
   - The deliberate reader-tools-before-CKEditor precedence is enforced for the keyboard by that
     `preventDefault`, **not** by `handleUndo`'s ordering. §3 said the ordering was what preserved
     it, so wrapping the providers "for free" was the right conclusion reached by a wrong argument.
   - Stage 1 is behaviour-neutral for a different reason than the plan gave: it changes only the
     button path. So "one consistent Undo stack" arrives for the button now and for the keystroke
     only when the page-frame handlers are converted (Stages 3–4). Worth being straight about.
   - **Redo cannot be a workspace-frame keydown handler**, which is what Stage 1 assumed. Keyboard
     events inside the page iframe never reach the parent document, and typing is precisely when
     Redo is wanted — which is why both existing handlers are in the page frame. Rewritten as
     DEFERRED-EDITS.md 1e, including that the new binding must be the last resort behind the two
     that `preventDefault`.

**Design points settled while writing it, so they are not reopened:**

- **Legacy providers are consulted before our own entries.** That reproduces today's button path
  exactly. It does *not* give true chronological order across the boundary (an entry recorded here
  followed by a legacy operation undoes in the right order; the reverse does not), which was already
  true between the old mechanisms. Documented on `UndoStack.undo` rather than fixed: inventing
  cross-mechanism sequencing for a state we are deleting is not worth it.
- **`push` is deliberately not exposed across frames.** Handing page-frame code a way to put a
  page-frame *closure* on the stack is the exact failure §4.1 exists to prevent, so the cross-frame
  surface must take data and let the workspace frame build the entry. Designed with Stage 2's first
  real caller, not before (DEFERRED-EDITS.md 1f).
- **`setCurrentPageId` is not enough on its own.** Ctrl+wheel zoom and leaving Change Layout mode
  reload the page frame *without* changing page, so `clearPageScopedEntries()` needs its own hook;
  `pageUnloading()` is the candidate, unverified. Harmless in Stage 1 (nothing pushes yet), and it
  must be settled before Stage 3 records typing.
- Page identity comes from `data-page-id`, reusing what `ImageUndoManager` already does
  (`ImageUndoManager.ts:154-161`) rather than inventing a second notion of it.

Incidental drift fixed while checking citations: `origami.ts:139-146` → `:137`, and the
`origamiCanUndo`/`origamiUndo` range → `:277-294`.
### 2026-08-06 (later) — the no-merging constraint, and §5 rewritten around it

John's manager ruled that **nothing from this project may merge to `master` until a `Version6.5`
branch is cut**, after 6.5 is mostly finished. That invalidates the plan's whole rebase strategy,
whose first rule was "don't keep a long-lived branch — land a dozen small PRs promptly". §5 is
rewritten; the old text is not worth preserving because following it is now impossible.

**Measured the drift instead of guessing at it**, since the sync cadence is the main decision and a
guess would give either paranoid over-syncing or a nasty surprise. Over the 30 days to 2026-08-06:

- `master` took **522 commits** (~17/day)
- of which **50** touched any file this project touches (~1.7/day)
- and four paths are **74%** of that: `bloomEditing.ts` (19), `toolbox.ts` (9), `BloomField.ts` (5),
  `lib/ckeditor/` (4)

Three things fell straight out, all now in §5.1:

- **Weekly syncing, not occasional.** ~12 watchlist commits per sync is tractable; a month's worth
  (~50) is what made the one Stage 0 rebase painful.
- **Stage 1's integration risk is near zero.** Every file its deferred edits touch —
  `workspaceRoot.ts`, `origami.ts`, `ImageUndoManager.ts`, `editablePage.ts` — had **zero** commits
  in 30 days. The cost lands in Stages 3 and 6, which is where `bloomEditing.ts` and `toolbox.ts`
  are.
- **`lib/ckeditor/` is still being actively patched** — 4 commits in 30 days to the library we are
  deleting. Each is a behaviour someone needed. Stage 5 must diff that directory against the
  project's start point rather than deleting a directory assumed frozen. New, and it would have
  been missed.

**Topology: one integration branch, not a chain of stage branches.** John suggested each stage
branching from the previous one and merging master into each in turn. Same diff and review
properties, worse economics: a chain costs *N* strictly-ordered merges per sync and keeps every
branch alive even when nobody is on it, where one integration branch costs a single merge and every
already-merged stage comes along free. By Stage 4 that is five merges per sync versus one. The chain
also has no natural place to squash; squash-merging each stage PR into integration gives the "one or
a few commits per stage" John asked for as a side effect of the merge button.

**Merge, never rebase — a deliberate reversal of what Stage 0 did.** Rebasing was right for a
short-lived unreviewed branch. It is wrong now: it rewrites commits already reviewed on a PR,
discards their review threads, needs a force-push, and replays every project commit over each new
master state so the same conflict is re-resolved repeatedly. A merge resolves it once and records
it. (`git config rerere.enabled true` is worth setting.) Individual unreviewed stage branches may
still be rebased.

**Two gaps this creates, both now closed in §5.5:**

1. **CI and Devin still work** — checked, rather than assumed: `pr-automation.yml` triggers on
   `pull_request: [opened, synchronize]` with **no base-branch filter**, so a stage PR into the
   integration branch gets the same checks and Devin trigger. Nothing to change.
2. **The nightly does not.** `nightly.yml` is schedule-only and is described in its own header as
   "everything on master" — and it is the only thing that runs the **full C# suite** and the
   **visual-regression suite**. A branch that never merges gets neither, for months, on a project
   that changes editing UI. It supports `workflow_dispatch`, so §5.5 requires
   `gh workflow run nightly.yml --ref BL-6681-ckeditor` after every master sync.

**Did the first sync while setting this up:** created `BL-6681-ckeditor` at Stage 0's HEAD and merged
`origin/master` (`9b6ba1cd9`). 51 commits behind after roughly one day — and **none** of them touched
the watchlist, so the merge was clean. A good illustration of why the raw commit count is the wrong
thing to watch.

**PR #8153 is left targeting `master`** (§5.6). Retargeting a PR mid-review churns it for no benefit,
and it cannot merge either way under the constraint. When the window opens, either merge it with a
**merge commit rather than a squash** (a squash would duplicate content the integration merge then
has to reconcile) or close it as superseded by the integration PR, which contains the same commits.

**One knock-on worth noticing: Stage 1's deferred edits are no longer blocked.** They were waiting on
"Stage 0 merges to master", which is now months away — that would have left Stage 1 unverifiable for
the whole period. Stage 0's commits are the integration branch's base, so the edits can land on the
Stage 1 branch now, and DEFERRED-EDITS.md's trigger is updated to say so.

### 2026-09-07 — master sync, Stage 1 activated and live-verified, BL-13502 assessed

Autonomous session (John mostly unavailable). Everything below is pushed.

**Master sync (§5.3).** Merged `origin/master` `f0d9f1472` into `BL-6681-ckeditor`: 433 commits, 11
on the watchlist, one conflict — `toolbox.ts`, in exactly the region the Stage 0 prep commit
extracted. Master's **BL-16717** (ligature glyphs vanishing) made the CKEditor bookmark *conditional*:
it is only taken when a tool is active or the box has a comment/nbsp to clean up, because the bookmark
span splits the text node. Rather than let that logic grow back inline, the seam learned it:
`saveSelectionForMarkup(editableDiv, boxMightBeRewritten)` records nothing when nothing can move the
caret, and `restoreSelectionAfterMarkup` no-ops on such a record. The decision is made *before* the
record, as master did, because the bookmark span itself contains an nbsp. Master's
`mergeAdjacentTextNodes` sweep stays in the pipeline after the restore — it is about backspace and
long-press splits too, so it must survive the swap to selection offsets. Full suite 794 green; nightly triggered.

Two things to know about that merge:

- **The pre-commit hook reformatted three of master's own files** that were staged as part of the
  merge (`crowdin.yml`, `aiImageEditorOverlay.test.ts`, `SIL-Niger/branding.less`) — master's copies
  don't satisfy this repo's prettier. Restoring master's bytes needs a `--no-verify` commit, which I
  did not do without asking. Harmless noise; **John: say the word and it's one commit.**
- **§5.1's drift table was wrong for `workspaceRoot.ts`** — measured with the wrong path. It had 5
  commits, one of them BL-16558 changing `handleUndo` itself (see below). Corrected in PLAN.md.

**`Version6.5` exists.** See the box at the top. Not acted on.

**Stage 1 activated** (`f92383031`): DEFERRED-EDITS 1a–1e applied, three ways different from how they
were written:

1. **BL-16558** (master, 2026-08) had made `handleUndo` call `updateMarkupAfterUndoOrRedo()` after the
   reader-tools and CKEditor undos, because both rewrite an editable's innerHTML and so detach the
   `::highlight()` Ranges painted over it. The toolbox and ckeditor providers now do the same;
   `legacyUndoProvidersSpec.ts` pins it, and the order of the four.
2. **Page identity is `.bloom-page`'s `id`, not `data-page-id`.** Nothing in Bloom sets
   `data-page-id` — only `ImageUndoManagerSpec` does — so the check in
   `ImageUndoManager.clearImageOperationUndoOnPageChange` compares undefined with undefined and never
   fires (harmless there: the manager dies with the page frame). The plan's "reuse what
   ImageUndoManager does" would have reproduced a dead check. *Worth a small card of its own.*
3. **Ctrl+wheel zoom no longer reloads the page** — `EditingView.SetZoom` → `workspaceBundle.setZoom`,
   a CSS transform. The plan cited zoom as the canonical same-page reload in §4.1, §4.11 and 1d; all
   corrected. The real same-page reloads (leaving Change Layout mode, importing a video, changing the
   topic) **all go through `workspaceRoot.switchContentPage`** — the only route C# uses to navigate
   the page frame (`EditingView.cs`, three sites) — so 1d's question ("does `pageUnloading` fire on a
   same-page reload?") is moot: `pageFrameNavigating()` clears page-scoped entries in
   `switchContentPage` before the frame is touched, and `pageFrameLoaded()` records the id on load.

Redo is bound in the **page** frame (`undo/redoKeyBinding.ts`, one call from `editablePage.ts`), at
the document, bubble phase, acting only when nothing earlier claimed Ctrl+Y *and* the stack has
something to redo — so origami's and the reader tools' handlers and CKEditor's own redo keep winning
until converted. The workspace bundle grew `canRedo()`/`handleRedo()`.

**Live verification — four harnesses, kept in `docs/retire-ckeditor/liveChecks/`** (see its README).
Each wraps the cross-frame entry points and CKEditor's `afterCommandExec`, so a gesture is attributed
by counters rather than by "the text changed back". Results against Bloom launched from this worktree
(English Books collection):

| Check | Result |
| --- | --- |
| Decodable Reader tool active: Undo button → reader-tools undo only (`tb=1 ck=0 markup=1`, no CKEditor command); our Ctrl+Y binding never fires | **PASS** |
| Basic Book, no reader tool: Undo button → CKEditor undo only (`ck=1 tb=0 markup=1`); Ctrl+Z/Ctrl+Y run CKEditor's commands exactly once; our binding declines; round trip restores the text | **PASS** (7/7) |
| Change Layout mode: Undo button → `origamiUndo` (`ori=1`); origami's Ctrl+Z/Ctrl+Y fire once; ours declines | **PASS** (6/6) |
| Undoable copyright change on an image (`changeImageByElement`, the dialog's entry point): Undo button → `imageOperationUndo` (`img=1`), copyright restored | **PASS** (4/4) |
| Undo button enabled state tracks `canUndo()` in all four | **PASS** (observed each time) |

**Two pre-existing bugs the harness exposed** — both in the reader-tools mechanism, both caused by
the very things this project removes, neither introduced here (the provider calls exactly what the
old `handleUndo` called). Recorded as expected failures A4/A6/A7 in `verifyReader.mjs`:

- **The reader-tools undo restores a snapshot containing a stale CKEditor bookmark span.**
  `readerToolsModel.doMarkup` snapshots `innerHTML` while the `cke_bm_*` span is in the DOM, so
  undoing restores it: after one undo the box read `"…on sun\u00a0"` with a
  `<span id="cke_bm_31C" style="display:none">&nbsp;</span>` inside, and they accumulate (a page had
  two after two runs). The snapshot's `text` also carries the nbsp, so the "is this the current state"
  comparison in `undo()` fails and it steps back one fewer level than intended. This is the
  "mid-word bookmark bug" of the inventory's ✗ rows made concrete, and it is content corruption, not
  just wrong analysis.
- **Ctrl+Z with a reader tool active runs TWO undos.** The reader tools' per-editable handler
  `return false`s, which stops *propagation* — but CKEditor's keystroke handler is on the same
  element, so it fires regardless (`ckCmds: ["undo"]` observed alongside the reader undo). Ctrl+Y
  likewise runs both redos, and the round trip does not restore the typed text (`" pot"` was lost).
  §3's "the reader tools claim Ctrl+Z" is therefore only half true: they act, but so does CKEditor.
  *Should be reproduced on master and filed; it is user-visible today.*

**BL-13502 (`origin/BL-13502-save-without-reload`, PR #8209, draft, 22 commits, 20 behind master)
assessed** — likely to merge before us, and it matters to us more than expected:

- **It removes the in-flight-save hazard entirely.** `SavePending`, `SavedAndStripped`,
  `RequestBrowserToSave`, `editView/pageContent` and `DiscardInFlightSave` are gone; the browser
  *volunteers* the page (`pageSnapshot.ts`, a body `MutationObserver` + 25 ms debounce) and C# saves
  synchronously from the last snapshot. So §4.11's "sharp edge" and risk 5 evaporate — and a Tier 1
  innerHTML restore needs *no* save integration at all: the observer sees it and posts within ~50 ms.
- **Name clash.** Their `pageSnapshot.ts` / `PageSnapshot.cs` mean "the last content the browser
  posted for saving". Our Stage 3 `PageSnapshot` (an undo entry kind) must be renamed — `undoSnapshot`
  or similar — before it is written.
- **A new CKEditor dependency to inventory.** The save path now clones the body and copies CKEditor's
  cleaned data into the clone (`EditableDivUtils.copyCkEditorDataToClone`) instead of writing it back
  over the live editors. REVIEW-NOTES' "restored divs silently skip cleanup" concern changes shape but
  does not go away; Stage 3/5 must give that function a no-CKEditor path. Add to BEHAVIOR-INVENTORY
  once it merges.
- **Stage 2a's citations will be wrong.** `SaveThen` is now `MergeCurrentPageThenSave`, delete-page
  receives its content from the page list and the "capture inside the SaveThen callback" reasoning
  changes. **Do Stage 2a after BL-13502 merges**, re-deriving from the new code.
- **It answers the Stage 0 timing item.** Its design notes (since folded into code comments, the
  per-keystroke figures at `kQuietMs` in `pageSnapshot.ts`) measured a page change at
  ~790 ms, ~80% of it building the new page; gather is 0.4–0.7 ms; and "one keystroke produces ~9
  MutationObserver batches because CKEditor does a lot of DOM work per key". Adopt those numbers as
  the baseline (with their `benchPageChange.mjs`) rather than re-measuring; the ~9 batches per key is
  a ready-made before/after metric for Stage 6.
- Also touches `editablePage.ts` (the ready handler where our one-liner went), `toolbox.ts`,
  `bloomEditing.ts`, `origami.ts` and `decodableReaderTool.tsx` — expect a small conflict at the
  next sync after it lands; nothing structural.

**Handler accumulation (§4.10, inventory X4) — reproduced.** `liveChecks/handlerAccumulation.mjs`
stubs `document.execCommand` in the page frame, dispatches Ctrl+R (the handler on `document`) and F7
(the per-editable handler), and counts how many handlers fired; then calls the cross-frame
`editablePageBundle.SetupElements(page)` again, as `refreshCanvasElementEditing` does on a subtree:

| | Ctrl+R handlers fired | F7 handlers fired |
| --- | --- | --- |
| page as loaded | 1 | 1 |
| after one extra `SetupElements` | 2 | 2 |
| after two | 3 | 3 |

So the code-reading finding of 2026-08-04 is real, not theoretical. (Counting native listeners over
CDP would have shown nothing: jQuery multiplexes all its handlers behind one native listener, which
is why the plan's suggested `DOMDebugger.getEventListeners` check was the wrong instrument.) In real
use the trigger is anything that calls `refreshCanvasElementEditing` — adding or duplicating a canvas
element — after which F6 wraps the selection in `<sup>` twice. *Ready to file as its own card.*

**G2 (async markup path) attempted, still open.** With the Talking Book tool verified current
(`getCurrentTool().id() === "talkingBook"`, `isUpdateMarkupAsync() === true`, toolbox showing), typing
into a Basic Book text box produced **no `audio-sentence` markup at all** — and neither did calling
`updateMarkupAsync()` and applying its result directly. So the async branch of the keystroke pipeline
was not exercised, and the caret harness's PASS in that state proves nothing about G2. The tool has
some gating of its own (probably the box must be its current recording div, or the page must be one
it has set up) that I did not chase. **To close G2:** find what makes the Talking Book tool mark up a
box on typing (start in `audioRecording.ts`'s `updateMarkupAsync`), get spans to appear, then re-run
`verifyCaretPreservation.mjs` and check the caret *and* that the spans are there.

**Paste/drop baseline captured (§4.8, rows C1–C7)** — `liveChecks/pasteDropBaseline.mjs` →
`PASTE-DROP-BASELINE.md`, by dispatching synthetic `paste` and `drop` events carrying `text/html`,
which go through CKEditor's clipboard plugin and Bloom's paste transforms exactly as real ones do.
Every row except C5 behaves as the inventory says, and drop matches paste throughout. **C5 does not,
and the reason is a real bug:** `BloomField.restoreHtmlMarkupIfNecessary` (BL-12357) tests
`dataTransfer.getData("cke/id")` to detect an internal CKEditor copy, but CKEditor assigns an id to
*every* transfer, so the test is always true — and when the pasted HTML contains `<span style=` it
replaces CKEditor's *filtered* HTML with the *full* clipboard HTML. `liveChecks/pasteFilterBypass.mjs`
shows the same payload with and without one styled span: without, `table/iframe/img/div#id` are all
stripped; with, **all four reach the book**. So the BL-3899 guarantee is effectively off for
web-page pastes today. Full write-up in `PASTE-DROP-BASELINE.md` ▸ Findings. **This is worth a card
of its own, ahead of anything else found today** — it is a one-condition fix on master
(`getTransferType() === DATA_TRANSFER_INTERNAL`), and it should be confirmed once with a real
clipboard paste, since the capture used synthetic events.

**A harness lesson:** the jQuery-UI accordion's `h3.ui-accordion-header-active` class is not a reliable
"which tool is active" signal — it said Canvas Tool while the Talking Book panel was plainly open.
`toolboxBundle.getTheOneToolbox().getCurrentTool().id()` is; the harnesses now use that, and
`liveChecks/activateTool.mjs` switches tools through `activateToolFromId`.

### 2026-09-07 (later) — Stage 1 preflighted: PR #8317; two stacks found and fixed

**PR:** https://github.com/BloomBooks/BloomDesktop/pull/8317 (draft, into `BL-6681-ckeditor`). Devin
and a read-only local review both ran; every finding was acted on the same day. Two of them matter
beyond this PR:

1. **There were two "one" stacks.** The Undo button does not call the workspace bundle's
   `handleUndo`: C# runs `getEditablePageBundleExports().topBarButtonClick({command:"undo"})` in the
   **page** frame, and `bloomEditing.ts` imported `handleUndo` from `../workspaceRoot` — so
   `workspaceRoot`'s module (with `theOneUndoStack` and the module-level provider registration) was
   also executing in the page frame, and the button undid from *that* copy. Neutral while both were
   empty, wrong the moment anything is pushed. **Fixed:** `topBarButtonClick` now calls
   `getWorkspaceBundleExports().handleUndo()`, the import is gone, and registration runs only when
   `window.parent === window`. The production build confirms why the guard is needed: Vite still puts
   `workspaceRoot` in a chunk (`requiresSubscriptionBundle-main.js`) that the page and toolbox bundles
   import, so its top level runs in all three frames regardless. **Lesson for the harnesses:** the
   live checks had called `workspaceBundle.handleUndo()` directly and so could not see this;
   `pressUndoButton` now goes through the page frame's `topBarButtonClick`, the real entry point.
2. **Devin's three bugs, all real, all fixed:** a failed undo/redo moved `currentIndex` anyway (now
   transactional — the failing entry stays the next thing to undo, tests for sync and async failure
   both ways); `runUndoable` kept the *first* push inside a scope rather than the outer gesture's own
   entry (now: pushes are held while a scope is open and, when the outermost closes, the first
   depth-1 push wins, else the first inner one — with the discipline that an inner operation records
   inside its own `runUndoable`); and Ctrl+Y in Change Layout mode would have fired origami's redo
   *and* ours once the stack held anything (the binding now stands down when
   `.marginBox.origami-layout-mode` is present, until Stage 4 retires origami's handler). Also a
   dedicated once-only `load` listener records the page id even when the 1500 ms fallback ran first.
   Devin's second round added two navigation races on top of the first fix, both real and fixed:
   the failure rollback now restores by entry identity (a page change during an in-flight async
   undo may have dropped and renumbered entries), and `keepOnly` also filters the pushes held by
   an open `runUndoable` scope.

**Observed, not chased — the reader-tools undo arms itself in books without a reader tool.** In "A
house for mouse" (Basic Book, toolbox shows only Canvas/Talking Book/Settings), after this session
had earlier opened a Decodable Reader book and re-run `SetupElements` on this page, typing in a text
box made `toolboxBundle.canUndo()` true, so the Undo button ran the reader-tools undo instead of
CKEditor's — with the Canvas tool active as well as the Talking Book tool. `doMarkup` (which pushes
the model's undo snapshots) is only reachable from the decodable/leveled tools' own keyup handlers,
so those handlers were attached to this page's editables somehow. Pre-existing (the old
`handleUndo` used the same order and the same `toolbox.canUndo()`), and possibly an artefact of the
session's own harness runs, so it needs a repro from a fresh launch before it is filed. Stage 3
removes both mechanisms anyway.

### 2026-09-16 — Stage 0 moved to its own card (BL-16878); synced to master after the 6.5 cut

- `Version6.5` was cut on 2026-09-04, so the "nothing merges to master" constraint no longer
  applies. John asked for this PR to be brought up to date with `master` (its base) and
  re-preflighted.
- BL-6681 is the umbrella card for the whole project and is back in *In Progress*. Each stage's PR
  gets its own card; this PR's is **BL-16878**. Preflight's automatic ticket detection reads the
  branch name (BL-6681), so the card-side steps for this PR — PR link, test ideas, report link —
  are done against BL-16878 by hand.
- Merged `origin/master` in two steps: first `f0d9f1472`, the point the integration branch
  `BL-6681-ckeditor` had already synced to, so `git rerere` replayed that branch's resolution of
  the BL-16717 conflict in `toolbox.ts` (and `markupSelectionPreservation.ts` was taken from it);
  then current master `3a8120745`, whose BL-16808 change touched the bookmark code the seam had
  moved. Resolved by keeping the seam and carrying the BL-16808 note into
  `markupSelectionPreservation.ts`'s header comment. `toolbox.ts` now differs from master only
  by the seam.
- Merge, not rebase, on purpose: these commits are the base of the integration branch, and
  rewriting them would make its history diverge (PLAN.md §5.2). For the same reason
  `pr-ready-for-human`'s squash is skipped for this PR (§5.6).
- Two master files came out reformatted by the pre-commit hook's repo-wide prettier pass
  (`crowdin.yml` indentation; `src/content/branding/SIL-Niger/branding.less`). Master's copies are
  not prettier-clean under the repo's config, so any commit through the hook reformats them. Left
  as is and flagged in the preflight report.

### 2026-09-21 — review round 1 (Andrew): squashed, review notes folded into the plan

- Andrew's review asked for three things, all done here: the PR description's formatting fixed (an
  earlier edit had flattened its markdown into one paragraph); the branch squashed to one commit;
  `crowdin.yml` restored to master's copy (Crowdin itself writes that file, so the hook's
  reformatting of it is unwelcome — the SIL-Niger `branding.less` whitespace is left as decided).
- `REVIEW-NOTES.md` is gone. Everything in it was already folded into the plan's sections; the
  record of *what the first review changed and why* now lives in PLAN.md §10 so there is one
  document to keep current instead of two that drift.
- Andrew moved his planning folder under `docs/` too and noted the convention in `AGENTS.md`.
- Squashing means the Stage 1 branch, which carries these commits unsquashed, will reconcile them
  when it next merges `master`: same content, so git should merge it clean apart from the docs.

### 2026-09-21 (later) — Stage 0 merged; Stage 1 moved onto a fresh branch off `master` (BL-16900)

- #8153 merged to `master` as one squashed commit. John: start Stage 1 on a new branch based on
  current master. Card **BL-16900** created (subtask of BL-6681); branch `BL-16900-undo-stack` cut
  from `master`; the Stage 1 work brought over with `git merge --squash origin/BL-6681-stage1-undostack`
  as one commit. Conflicts were all add/add on the Stage 0 files (master has them squashed, the old
  branch unsquashed): master's copies taken for the seam module (it carries the BL-16808 note) and
  the resume skill; the plan and this log taken from the Stage 1 side and re-edited by hand (the
  §10 "what the first review changed" subsection re-added, `REVIEW-NOTES.md` dropped, §5 rewritten
  for the new topology); the inventory's two-line Stage 1 change re-applied.
- `BL-6681-stage1-undostack`, `BL-6681-ckeditor` and PR #8317 are superseded and kept for history.

### 2026-10-01 — Stage 1 rebased onto `master` and re-preflighted

- John asked for PR #8387 to be rebased onto current `master` (165 commits newer) rather than
  merged, overriding §5.3 for this once. No human had reviewed the PR yet, so the force-push
  discarded nothing a reviewer had seen. The rebase replayed the four commits without conflict.
- The drift that mattered was master's toolbox refactor: `toolbox.ts` lost ~1000 lines to
  `pageEditingMarkup.ts` and `toolboxBootstrap.ts`. The toolbox-frame exports the legacy providers
  call (`canUndo`, `undo`, `updateMarkupAfterUndoOrRedo`) all survive it, in `toolboxBootstrap.ts`.
  Typecheck clean; the 66 undo tests pass.
- **The live checks became an e2e spec.** John asked for this PR to hold only the undo stack and its
  docs, with the checks in the repo's own TypeScript e2e suite (`src/BloomE2E`) instead of
  `liveChecks/*.mjs`. `tests/undo-routing.spec.ts` does what `verifyCk`, `verifyOrigami`,
  `verifyImage` and `verifyReader` did: each gesture reaches the mechanism that owns the change, and
  only that one, counted by `helpers/undo.ts` (the same wrapping `verifyCommon.mjs` did). It clicks
  the real Undo button (new `data-testid="undo-button"`). It leaves out `verifyReader`'s A4/A6/A7,
  which pin the two reader-tools bugs below, because Stage 3 removes them. Three green runs locally.
- **`liveChecks/` is gone from this branch** and kept, unchanged and still runnable, on branch
  **`BL-6681-bug-repros`** (cut at `0c27183`, Stage 1 as it stood). The scripts there that
  reproduce a bug, for whenever these are filed:

  | Script | Bug |
  | --- | --- |
  | `pasteFilterBypass.mjs` | A styled span in a paste bypasses the paste filter (BL-12357's `cke/id` test) |
  | `verifyReader.mjs` A6, A7 | With a reader tool active, Ctrl+Z runs the reader-tools undo AND CKEditor's; the Ctrl+Y round trip loses typing |
  | `verifyReader.mjs` A4 | The reader-tools undo restores a stale `cke_bm_` bookmark span |
  | `handlerAccumulation.mjs` | Edit key handlers accumulate on every `SetupElements` re-run (F6 double-wraps) |

  The fifth, the dead `data-page-id` check in `ImageUndoManager`, is code reading and needs no
  script. `pasteDropBaseline.mjs` is also there; its output, `PASTE-DROP-BASELINE.md`, stays here.
- **Ctrl+Z reaches the page.** `src/BloomE2E` had claimed Ctrl+Z is a WinForms accelerator that
  never reaches the browser. It is not: the shell's `ProcessCmdKey` only raises an event (used for
  Ctrl+N) and lets the key through, and nothing claims Ctrl+Z or Ctrl+Y. So a person's Ctrl+Z does
  reach CKEditor, the reader tools and origami, which makes the reader-tools double undo
  user-visible. The helper comments are corrected. Playwright's key presses go over CDP and skip the
  shell, so `tests/undo-physical-keys.manual.ts`, run only when `PLAYWRIGHT_INCLUDE_MANUAL` is set,
  waits for a person to press the real keys.
- **Real key presses, tried once by sending OS key events to an e2e Bloom** (a one-off; it has to
  take the foreground, which the suite otherwise never does). A real Ctrl+Z reached CKEditor's own
  undo all five times. A real Ctrl+Y redid it three times out of five; one of those also picked up a
  stray keystroke from whoever was at the keyboard, and the two misses are unexplained (CDP Ctrl+Y
  redoes reliably after any pause from 0 to 2 s, so it is not timing). The opt-in
  `undo-physical-keys.manual.ts`, run by a person at the keyboard, is the way to settle it.

### 2026-10-02 — John's review of Stage 1: one compound entry per `runUndoable` gesture

- Answered five review comments on PR #8387 (clarifying comments in `runUndoable` and `canRedo`,
  a simpler `keepOnly`, undoable pictures by default in the e2e helper).
- **Decision (PLAN.md §10.6, §4.13):** everything pushed inside an outermost `runUndoable` scope
  becomes one compound entry (`bookEdit/undo/compoundUndoEntry.ts`) that undoes the parts last
  first and redoes them in order, redoable only if every part is. The parts stand or fall
  together: a page change that invalidates any of them drops the whole gesture. Replaces the
  earlier rule, which kept one push and dropped the rest.
- **Decision:** a failed undo or redo discards the whole stack and rethrows (`UndoStack.apply`).
  A retry rarely helps, and the failure leaves a state the older entries were not recorded
  against. The retry and rollback paths are gone.
- **Read the CKEditor 4.5.1 code we ship** for problems it solves that the plan did not cover
  (four parallel read-only reviews, spot-checked). Recorded as PLAN.md §4.14 (25 items, each with
  an owning Stage 3 file) and BEHAVIOR-INVENTORY.md section L, with the Stage 3 table, §4.3,
  §4.4, §4.6, §4.8 and §10 decision 1 updated to match. The ones most likely to bite: Enter must
  not be left to the browser (paragraph separator, duplicated audio-sentence ids, BL-16649's
  no-indent rule, Blink's style spans on block joins); a format at a collapsed caret; same-session
  copies are not filtered today, which is what keeps pasted line breaks and audio spans; undo
  restores selected ranges, so selection offsets need ranges (§4.3 said otherwise). Two corrections:
  BEHAVIOR-INVENTORY B12 (autolink is paste-only, never on typing) and §4.3.
- **Decision:** Ctrl+Shift+Z stays a Redo key alongside Ctrl+Y. Stage 2 adds it to
  `redoKeyBinding.ts` when the stack first holds entries.
- Found a pre-existing bug in the BL-9961 plain-text paste; see "Decisions John needs to make".

### 2026-10-06 — Hatton's review: the stack moves into the page frame; delete-page undo dropped

- Hatton's comment on PR #8387 (after standup agreed undo should not cross page loads): the stack
  lived in the workspace frame only so that undoing a page deletion could outlive its page. John
  decided to drop that, and to make the simplifications it allows (PLAN.md §10 decision 7).
- Done on the branch: `theOneUndoStack` now lives in the page frame, set up per page load by the new
  `undo/pageUndo.ts` (registers the legacy providers, binds Ctrl+Y). The Undo button calls it
  directly; `workspaceRoot.canUndo`/`handleUndo` delegate to the page bundle. Removed: `pageId` on
  entries, `setCurrentPageId`, `clearPageScopedEntries`, `keepOnly`, the page-generation count,
  `pageFrameUndoHooks.ts` and its hooks in `switchContentPage`, and the cross-frame calls. The
  reset-generation count stays: it stops a gesture in flight when an undo fails from recording.
- Two rules added to the plan (§4.1) and to `undoTypes.ts`: entries **check before undoing** that
  what they changed is still as they left it (a mismatch counts as a failure, which discards the
  stack), and entries **prefer** state that would survive a reload, without insisting; exceptions
  are noted in comments, so undo surviving a same-page reload stays affordable later. §4.2 lists
  every same-page reload traced in C# and what surviving one would take.
- Discussed and recorded in PLAN Stage 2b: the canvas-element undo records its neighbours, not an
  index, so an intervening (unrecorded) create does no harm.

### 2026-10-09 — master merged into Stage 1; table undo goes onto the stack

- Master had gained Bloom Tables (BL-16818), whose undo was a fifth mechanism in
  `workspaceRoot.handleUndo`, ordered against CKEditor by `js/undoOrdering.ts`. Merged master into
  `BL-16900-undo-stack` (merge, not rebase) and, at John's request, made table undo native to the
  stack rather than a fifth legacy provider (PLAN.md §10 decision 8): `undo/tableUndo.ts`,
  `undo/changeOrder.ts`; `undoOrdering.ts` removed. The library's own menus offer no Undo/Redo in
  Bloom (checked in a live Bloom). Preflight's review then caught two departures from master, both
  fixed: table redo (now reachable by Ctrl+Y) restored a whole table and could lose typing in it, so
  table entries have no redo, as on master; and with a reader tool open its undo came before a
  newer table operation, so the reader-tools provider now uses CKEditor's change number too.
- Local e2e on master needs `output/browser/pageSizesLookup.json`, which only `pnpm build` writes
  (PAPERCUTS.md); `node pageSizes.ts` in `src/content` generates it alone.
- Separately (not in this PR): master's nightly broke on 2026-10-09; another investigation traced it
  to `TypeLoadException: SIL.IO.UnixFilePermissions` after BL-16806 moved BloomExe to libpalaso
  beta0046 while BloomFreezeDoctor.Core, BloomFreezeDoctor.Protocol and WebView2PdfMaker stayed on
  beta0028.

### 2026-10-13 — Stage 2 parked; on to Stage 3

- John's decision: Stage 2's main purpose was to prove the stack with real operations, and table
  undo (native on the stack, §10 decision 8) now does that. So undoing a canvas element deletion
  (BL-17003, draft PR #8451) is **parked**, not dropped: BL-17003 is back in Ready For Work,
  unassigned, and #8451's last comment says what picking it up involves.
- Salvaged from #8451: the comicaljs 0.4.2 bump (stale bubble observers) is its own PR, #8466; the
  detached-box guards on the reader tools' and CKEditor's undo are in #8387. Ctrl+Shift+Z as a Redo
  key waits for the first stack entry that can redo, which should also make typing after an undo
  cut off the stack's redo branch.
- #8387: preflight re-run after master merges and the table conversion; the mirrored Devin
  discussions are resolved on Reviewable. Next: John's own look at the table undo, then
  `pr-ready-for-human`.

### 2026-12-18 — plan brought up to date; Stage 3 re-cut; two experiments run

John asked for the plan to be brought up to date, for whatever was in progress to be rebased onto
`master`, and for an outline of an experiment that would check the plan, with no implementation
until he has reviewed it.

**What was found.**

- **BL-17020 has not landed.** John's comment on BL-6681 of 2026-11-05 parked this project until
  Hatton's page history merged. Its four draft PRs (8520, 8525, 8526, 8527) and the preparation PR
  8521 were last touched on 2026-10-31 and conflict with `master` in 39 files. `master` went on
  building on the stack instead: inline image operations (BL-16822), the undo keys' router and
  typing in time order across boxes (PR 8629). PLAN.md §4.15 records what the page history is and
  which of its parts are worth taking whichever engine is chosen. Which engine the new editor
  records typing into is the first open question in §10.
- **The e2e suite is now the acceptance test.** It has about 570 spec files, about 50 of them on
  text editing. In October the plan budgeted for hand-run checks.
- **More code leans on CKEditor than in October**: PLAN.md §2.1 lists each piece and what Stage 3
  does about it. BL-13502 (save without reload) merged, which removed the plan's worry about an
  undo racing a save.

**What changed in the plan.** New §0 (where the project stands), §2.1, §4.15 and §12; §3, §4.6,
§4.12, §5.2 to §5.5, §6 and §7 rewritten; line-number citations replaced by function names. Stage
3 is now seven slices, 3.0 to 3.6, ordered by risk, and its progress measure is the number of e2e
spec files that fail with the flag on.

**Experiment 1 (PLAN.md §12.1).** On branch `BL-6681-spike-no-ckeditor` (off `e612295d6b`), with
the Edit tab's page loaded without `ckeditor.js` and nothing in its place, 14 of the 49
text-editing spec files passed and 35 failed (147 tests: 44 passed, 42 failed, 61 not run). The
control run, the same files with CKEditor loaded, passed all 147 tests. An Opus agent traced each
of the 35 to its cause: every one is CKEditor's absence, in seven groups, and the list of places
where Bloom's code does nothing or throws without CKEditor is now in §4.12. The most useful single
finding: `boxParticipatesInMarkup` in `markupSelectionPreservation.ts` is the one test that turns
the toolbox's markup pass off for a box with no CKEditor, silently.

**Experiment 2 (PLAN.md §12.2).** A probe spec pressed real keys in a text box with and without
CKEditor and recorded the events and the resulting HTML. Three of §4.14's expectations about
Chromium were wrong in our favour (Enter keeps `<p>` and `<strong>`, and does not duplicate an
id), one was worse than expected (joining two paragraphs strips an `audio-sentence` span of its id
and class), and the undo fence works (`historyUndo` and `historyRedo` are cancelable). So slice
3.3 leaves Enter to the browser and owns the joining of blocks. The probe also found a defect that
is on `master` now: typing over a selection that crosses two paragraphs leaves
`<span style="text-wrap-mode: initial;">` behind. It is not filed.

**BL-17003 rebased, and not yet pushed.** `BL-17003-undo-delete-canvas-element` is now one commit,
`6e3d7803a6`, on `e612295d6b`, in the worktree `C:\wt\BL-17003`. **The force-push that a rebase
needs was refused by the session's permission mode, so it waits for John**: until it is pushed,
PR 8451 still shows the October commits and still targets the merged branch
`BL-16900-undo-stack`. The old tip, `408f586186`, has the local tag
`backup/BL-17003-pre-rebase-2026-12-18`. After the push, retarget the PR to `master`
(`gh pr edit 8451 --base master`) and bring its title and description up to date.

- Dropped, because `master` already has them: the comicaljs bump and the `redoKeyBinding` files.
  Dropped too: the commit that edited PLAN.md, which this plan update replaces.
- Added by the rebase, for John's eye: `finishRestoringCanvasElement` now calls
  `OverflowChecker.UpdatePageOverflowMark(page)`; three BL-17375 fixtures in `master`'s
  `CanvasElementDelete.test.ts` gained a realistic `data-bubble`, with no assertion changed (a
  separate Opus reviewer approved that, and the commit message records it); four deadlines in the
  e2e spec are wrapped in `slowed()`.
- Checked on the rebased commit: `vitest` on `bookEdit/undo` and the two canvas delete test files,
  124 of 124 in 8 files; `pnpm typecheck`, eslint and prettier on the front end; and
  `undo-delete-canvas-element.spec.ts`, 5 of 5, headless, against a build of that worktree.
  `pnpm typecheck` in `src/BloomE2E` fails there as it does on `master`, on 19 bare deadlines in
  `master`'s own files that `checkTimeouts` lists.
**Things that went wrong, for the next session.**

- A PowerShell runner splatted a one-line spec list as a string, so Playwright got one argument
  per character and started all 1370 tests. Wrap a `Get-Content` pipeline in `@( )` before
  splatting it. (That is also how the suite's size is known.)
- The first version of the probe spec put the caret at the start of the paragraph whenever its
  mark was in the middle of a text node, because it called `normalize()` after working out the
  place. Rows from that run were discarded.
- `Measure-Object -Line` skips blank lines. Do not use it to find a line number.

**Branches.** The table at the top of this file is current. `BL-6681-spike-no-ckeditor` is local
and holds the experiments' code; it is pushed only if John wants the whole suite run on CI
(question 4 in §10).

### 2026-12-25 — experiments 12.3 and 12.4 run; the plan updated with their results

John answered the plan's questions on this day. His answers are decisions 11 to 15 in PLAN.md
§10 and are not repeated here. Decision 14 started the two experiments that an agent can run,
and both were finished the same day.

**Experiment 12.3, a throwaway slice of typing and undo (PLAN.md §12.3).** On the spike branch,
about 830 lines of throwaway code recorded typing as box snapshots on the stack and kept the
caret through the markup pass with selection offsets. Both design decisions that slice 3.2 rests on
held. Of BL-17020's two undo specs, run against the stack as they are, 11 of 12 tests and 4 of 5
passed, and the two tests that failed assert things that are not behaviour of typing undo.
Typing, picture changes and table rows undid in one order. A snapshot took 0.1 ms and a restore
2.1 ms at the 95th percentile, against targets of 5 ms and 50 ms. Of the 49 text-editing spec
files, 30 failed in the one run of all 49 (35 on 2026-12-18), and 29 once `tables-extended`
passed after a later fix; four of those fail because of what they assert. The success criterion
that was written before the run, that twelve named files pass, was not met: six pass, five fail
at a behaviour that a later slice owns, and one fails one test that reads CKEditor's private
state. The experiment found three things that the plan did not have: the new editor must split
the text node at the caret before a Backspace or Delete, as CKEditor does, or the Devanagari
edit of BL-17288 goes wrong; the undo keys that are pressed in the toolbox or in the top bar
have to be sent to the page's stack; and every text box needs `tabindex="0"`, which CKEditor
sets, or no box has the focus when a page loads. No whole-suite run was made with the slice in.

**Experiment 12.4, the whole e2e suite on CI with CKEditor not loaded (PLAN.md §12.4).** 138 of
624 spec files failed only without CKEditor: 35 of the 49 text-editing files, which are the
same 35 as on 2026-12-18, and 103 files outside the 49. 101 of the 138 stand behind the guards
of slice 3.0. The run left two failures without a cause: typing into a Choose Word button's text
box leaves it empty, and a visit to a page of a reference book writes the page. Every other
failure has a cause that the plan already names. The run was made at the spike branch's first
commit, `f97dc54e48`, before the slice of §12.3 existed.

**The follow-up to 12.4: the two unexplained failures, traced in a running Bloom (PLAN.md
§12.4, §4.14 items 25 and 27).** Both were reproduced on this machine at the spike's head,
`ab48efe16c`, and probed. Both come from the filler `<br>` that CKEditor keeps in every empty
paragraph and takes out of what is saved. Without the filler, a Choose Word button's paragraph
(laid out as a table inside a flex box) takes no caret, an empty paragraph is 16px shorter in a
canvas element, and the empty `<p></p>` is saved. The visit that writes a page has a second
cause: the `role`, `aria-label` and `spellcheck` attributes that CKEditor sets on every box,
which Bloom's rebuilding of front and back matter drops and only CKEditor's attach puts back.
The cure is in slice 3.2: the new editor sets the filler and the attributes when it attaches,
and the save goes through `getCleanHtml`, which comes forward from slice 3.6. Only two of the
spec's reference books were run locally. One new question for John is in §10: whether
the new editor goes on setting `role="textbox"` and `aria-label="false"`.

**What changed in the plan.** §12.3 and §12.4 hold the results, and §12.5 holds the checklist
for the hour at the keyboard. From experiment 12.3: §2.1 (the Devanagari split is ported, and
the order of undo across typing and pictures changes for the user), §4.1 (the limit of 50
entries is an open question for typing), §4.3 (a point counts characters and "atoms"; the
split at the caret; no selection offsets when nothing can rewrite the box), §4.4 (the listeners that
closing a typing transaction takes), §4.6 (a word boundary does not close a transaction; find
the case that needs islands before building them), §4.11 (the measured cost), §4.12 (notes for
slice 3.0), §4.14 (item 26, `tabindex`), §4.15 (which parts of BL-17020's specs come over), and
§6 (slice 3.2's undo keys in the other frames, its four spec files with new expectations, its
exit, and where the progress measure stood).

**Three questions wait for John** in PLAN.md §10, "Still open on 2026-12-25": when the next
release goes to beta, how many undo steps the stack keeps once typing is on it, and whether the
new editor goes on setting `role="textbox"` and `aria-label="false"` on every text box. PLAN.md §4.6
holds a fourth, conditional one: if no case can be found in which a picture needs an island,
whether islands wait for tables in the text, which §10 decision 9 does not allow as it stands.

**The spike branch is local only.** Its copy on GitHub was deleted on 2026-12-25, after the CI
run of §12.4. Locally, in the main worktree, it holds the commits `f97dc54e48`, `32b5139867`,
`2c2c60703e` and `ab48efe16c` (the `tabindex` change).

**Experiment 12.5 waits for John.** It needs a person at the keyboard for about an hour. Its
checklist is in PLAN.md §12.5, and an agent has to add the `BLOOM_NEW_TEXT_EDITOR` variable to
the spike branch and build it first.

**Next.** John reviews the updated plan (PR 9325) before any full-scale implementation starts.
Slice 3.0 follows that review ("Next actions", above).

### 2027-01-01 — John answers the three questions that the experiments left

John answered the decider form of 2026-12-25 on PR 9325. PLAN.md §10 records the answers as
decisions 16 to 18. The section "Still open on 2026-12-25", which held the three questions, is
gone from §10; its older "Still genuinely open" (the lifetime of the legacy cleanups, to decide
when Stage 5 lands) stays.

- **The undo stack keeps 50 entries of every kind once typing is on it** (decision 16, PLAN.md
  §4.1). Nothing changes in the code.
- **The flag's checkbox is not meant to be in any beta** (decision 17, PLAN.md §4.12). If
  `master` branches for a beta after slice 3.5 has merged and before Stage 5 has, the beta
  branch is patched to take the checkbox out. So Stage 5 has no calendar deadline. PLAN.md §4.12
  adds, as the plan's own reading, that the patch also takes out the XLF entry and makes the
  token do nothing in the beta, because a tester's saved settings may carry the token from a
  build of `master`. Whether a beta reads those settings was not checked.
- **The new editor sets `role="textbox"` and `aria-label="false"` as CKEditor does, through
  Stage 5** (decision 18, PLAN.md §4.14 item 25 and slice 3.2). Taking them out is a follow-up
  of its own after Stage 5 (PLAN.md §9).

PLAN.md §4.6 still holds a conditional question for the time when slice 3.1 looks for the case
that needs islands: if no case can be found in which a picture needs an island, whether islands
wait for tables in the text, which §10 decision 9 does not allow as it stands.

**Next.** Unchanged: John reviews the updated plan (PR 9325), and slice 3.0 follows that review.
Experiment 12.5 still waits for him.
