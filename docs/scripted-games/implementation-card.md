# Game tool: page settings, new drag marks, and the revised script API

## What can be done without John, and what needs his eyes first

Safe to do without John, each as its own pull request with tests, never merged by you:

- **PR 1** (bloom-player): page settings in the drag code: Try Again, Show Answer, a limit on
  tries with Next, where Next goes, and Play again.
- **PR 2** (bloom-player): keeping the player on the page until it is finished, and adding to one
  score across pages.
- **PR 4** (bloom-player): the four new marks on drag elements, and the hooks that a script needs
  in the drag code.

Build these, but let John look at them before they go further:

- **PR 3 and PR 5** (BloomDesktop): the Game tool's "Advanced" controls. Their layout and wording are
  not designed. Post screenshots of the controls on the card before marking the pull request
  ready.
- **PR 6** (BloomDesktop): the revised script API. It lives in code that is not on BloomDesktop's
  `master` (see "Which branch the BloomDesktop pull requests start from"). Build it on a branch,
  and ask on the card which base to open the pull request against.

Do not start without John:

- **PR 7** (statistics). Its design (`design.md` §4.20) is proposed, not decided. Ask on the card
  first.

## What the work is for

Bloom's Game tool lets an author make game pages (drag pictures to targets, put words in order,
choose an answer) by clicking, with no code. A design project is extending it so that authors,
and AIs that make books, can build many more kinds of game, and so that a page can, where nothing
else serves, name a small JavaScript file (a script) that plays the part of the game that Bloom
cannot. John Hatton's first principle governs every choice: "A game without a script is better than
a game with a script. Scripts are there for things that either we have decided to not support
directly or that are not reasonably going to be part of our standard model of interactions. The
goal is to make a declarative system that a human can put together by dragging and dropping and
clicking things." So this card builds settings and marked elements first, and the script API
last.

## Where things are

- **The design.** In BloomDesktop, on branch `games-from-ai`, folder `docs/scripted-games/`:
  - `design.md`: the design. Every part is tagged [Agreed], [Decided by John], [First round],
    [Proposal] or [Open] (its §0 explains the tags). Build only what is agreed or decided.
  - `requirements.md`: the requirements, and John's decisions with dates.
  - `plans/`: eight games planned against the design. Of these, `plans/findings-2.md` sums up the
    second round, `plans/result-screens.md` is an open question, and the files named
    `design-as-*.md` and `design-before-pages-decision.md` are old versions of the design. Do not
    build from the old versions.
- **The experimental hook in BloomDesktop.** `src/BloomBrowserUI/bookEdit/toolbox/games/gamePlayMode.ts`,
  `startGameScript` and `handleScriptedGameButtonClick`. A page with `data-game-script="<file>.js"`
  imports that ES module from the book's folder when the Play tab opens. The module exports
  `startGame(page, host)`, which returns `isPlayersAnswerRight`, `letPlayerTryAgain`,
  `showRightAnswer` and `stopGame`. `host` offers `playerAnsweredRight`, `playerAnsweredWrong` and
  `urlOfBookFile`. This API is from before the design, and `design.md` §3 replaces it. The hook also:
  - records the page's DOM and puts it back when play ends (`recordDomState`);
  - keeps the script's changes out of every save (`withScriptedGameChangesUndone`, called from
    `getPageHtmlForSave` in `bookEdit/js/bloomEditing.ts` through `toolboxBootstrap.ts`).

  `src/BloomExe/Book/HtmlDom.cs` lists `data-game-script` in `attrsToCopy`, so that it is saved.
  The branch's earlier commits (`BL-17472 Prototype bringing legacy game types to canvas` and
  `BL-17472 Corner check for right answers, square in multiple mode`) add the Multiple Choice page
  type, played by `bookEdit/toolbox/games/multipleChoiceRuntime.ts`. That file says that it is
  meant to move into bloom-player beside the drag code.
- **The Game tool.** `src/BloomBrowserUI/bookEdit/toolbox/games/GameTool.tsx`. Its existing page
  settings, such as "Show targets during play" (`data-show-targets-during-play`) and "Targets the
  same size" (`data-same-size`), are page attributes that the tool writes. The page types are pages
  of `src/content/templates/template books/Games/Games.html`, styled by `Games2027.less` beside it.
- **The example scripts and the skill.** `.claude/skills/make-bloom-game/` holds:
  - `SKILL.md`, which tells an agent how to make game pages through a running Bloom;
  - `example-fillTheBowl.js`, the bean game: put N beans in a bowl, then Check, which counts them;
  - `example-findMouseABed.js`, the Mouse game: drag Mouse onto one of several beds, judged at the
    moment of the drop, with no Check button;
  - `bloomGame.mjs`, `gameCli.mjs`, `bowlGameExample.mjs` and `mouseBedExample.mjs`, which make
    such pages in a running Bloom.
- **The drag code.** bloom-player (https://github.com/BloomBooks/bloom-player),
  `src/shared/dragActivityRuntime.ts`: `prepareActivity`, `elementDrag`, `stopDrag`,
  `stopDragWordInSentence`, `rightPosition`, `checkDraggables`, `performCheck`, `performTryAgain`,
  `showCorrectOrWrongItems` and `setReportScore`. Its tests are in `dragActivityRuntime.test.ts`
  beside it (vitest), and its e2e tests are in `e2e/` (Playwright). Paging and the swiper are in
  `src/bloom-player-core.tsx`. Statistics are in `src/page-api.ts`, `src/activities/` and
  `src/externalContext.ts`.
- **How Bloom gets the drag code.** Bloom imports the drag code from the installed npm package:
  `"bloom-player": "alpha"` in `src/BloomBrowserUI/package.json`, version 2.23.0-alpha.9 in
  `src/BloomBrowserUI/node_modules/bloom-player` today. So a change to the drag code reaches the
  editor's Play tab only after bloom-player publishes it and Bloom updates the package.
- **Experiment books.** `D:\bloom-game-experiments\Games from AI\` exists on John's machine only.
  It is a collection that has, among others, "A House for Mouse" (the Mouse game). If you do not
  have it, make your own test book with the make-bloom-game skill (`SKILL.md`, sections 1 to 5 and
  "Scripted games").

## Which branch the BloomDesktop pull requests start from

`games-from-ai` is BloomDesktop's `master` from some weeks ago, plus the two BL-17472 commits, the
design documents, and the hook (committed together with this card's description). None of
these is on `master`, and `master` is about 280 commits ahead. The bloom-player pull requests
(PR 1, 2, 4) do not depend on any of it: base them on bloom-player's `master`.

The BloomDesktop pull requests (PR 3, 5, 6) do depend on it. PR 3 touches the Multiple Choice runtime, and
PR 6 rewrites the hook. Work on a branch made from `games-from-ai` with `master` merged in, and ask
John on the card whether BL-17472 merges to `master` first or these pull requests target another
branch. Do not open a BloomDesktop pull request against `master` that carries the BL-17472
commits unannounced.

## Constraints

- **Existing books play as they do today.** A game page that sets none of the new settings and
  carries none of the new marks plays exactly as it does on `master`, in the editor and in
  bloom-player. Every pull request has a test that shows this for the behavior it touches.
- **Where scripts run.** Scripts run only in the editor's Play tab, and this card keeps it that
  way. Running scripts in bloom-player is agreed but not designed (`design.md` §1.1), and the
  message that an older player shows on a game page is not designed either (§9.2). So nothing in
  this card makes bloom-player load a script. The page settings and the marks, which need no
  script, do run in bloom-player, because they live in bloom-player's drag code.
- **Two repositories.** A change to bloom-player is a pull request in bloom-player. Bloom takes it
  by updating the `bloom-player` package version in `src/BloomBrowserUI/package.json` (pnpm 11.5.2,
  never npm or yarn) in the BloomDesktop pull request that uses it. Code that both the editor and
  bloom-player need goes into bloom-player's `src/shared/` and is exported from the package. Do
  not copy it into Bloom.
- **No merge without John's review.** Open each pull request as a draft and stop. No pull request
  in either repository merges until John has reviewed it.
- **One pull request at a time.** Follow the team's `one-at-a-time-pr-sequence` skill: plan the whole
  sequence first in `docs/scripted-games/SEQUENCE-PLAN.md`, then open, review and merge one pull
  request before splitting off the next. The command or control that lets an author reach a new
  feature comes in the last pull request of that feature.
- **Words.** Say "player", never "child", in code, comments, strings and documents. Every
  function and setting name is a verb phrase whose meaning is plain (`allowTriesPerTask`,
  `findPiecesOn`). Do not invent a name for a thing that the code or the design already names.
- **Strings.** Every new UI string (the Next and Play again buttons, the "Advanced" controls)
  goes into `DistFiles/localization/en/` following the `xlf-strings` skill. Bloom's buttons always
  show Bloom's words in the reader's interface language (§4.15).
- **Tests.** Every behavior that a test can check gets a test in the same pull request, at the
  lowest level that can fail for the right reason. Use vitest unit tests on the DOM functions in
  bloom-player and in `src/BloomBrowserUI` (jsdom). Where a behavior needs layout (snapping, a
  place inside a target), use a `*.browser.spec.ts` in Bloom or a bloom-player Playwright test.
  An e2e test through Bloom (`src/BloomE2E`) only for wiring between the Game tool and the page.
  No fixed delays in tests.

## What is decided (do not reopen)

| Decision | `design.md` |
|---|---|
| The first principle: a setting or a marked element before a script | §0 |
| One set of page settings serves every game page of the Game tool, with or without a script; an existing page that sets none plays as today | §2.7 item 1 |
| These settings apply to the Game tool's own drag and Multiple Choice pages: `allowTriesPerTask`, `tryAgainKeepsPlayersWork`, `addScoreTo`, `keepPlayerOnPageUntilFinished`, `goToPageWhenFinished`, `offerShowAnswer` | §2.7 item 1, §2.1 |
| Their controls sit in a collapsed "Advanced" part of the Game tool | §2.7 item 1 |
| Try Again defaults to a fresh start; `tryAgainKeepsPlayersWork` keeps the player's work | §2.1, §4.7 |
| A limit on tries per task is a page setting that Bloom counts and carries out; a row can replace it; when the tries run out the task counts as wrong and the one Wrong screen shows Next in place of Try Again and Show Answer | §2.1, §2.2, §4.9 |
| A finished page offers Next and Play again; Next can go to a page that the page names; Play again restarts every page of the score | §4.11 |
| `keepPlayerOnPageUntilFinished`, off by default; the editor always lets the author leave | §4.14 |
| Pages of a quiz add to one score (`addScoreTo`); no report page in the first version | §4.13 |
| The four marks on drag elements (`data-target-holds`, `data-target-count`, `data-target-accepts`, `data-drop-anywhere`), carried out by bloom-player's drag code, with controls in "Advanced" | §2.7 item 3 |
| On a scripted page Bloom's dragging runs as on any drag page; `pieceWasDropped`, `host.prepareDraggables`, `host.findPiecesOn`; Bloom's own check when the script gives no `isPlayersAnswerRight` | §2.7 item 2 |
| `doesOwnDragging: true`: Bloom refuses the page if any element has `data-draggable-id` | §2.7 item 4, §3.1 |
| Check is disabled on a scripted page until the script enables it (`host.enableCheckButton`) | §3.3, §4.4 |
| A move is reported apart from a finished answer (`playerMovedRight`, `playerMovedWrong`, `playerAnsweredRight`, `playerAnsweredWrong`); the page says only whether it has a Check button (`showCheckButton`) | §4.0, §4.3, §2.1 |
| `canPlayWithCheckButton` and `canPlayWithoutCheckButton`; Bloom refuses a page whose `showCheckButton` the script cannot play | §3.1 |
| A page that judges nothing shows no buttons and no result screens | §4.17 |
| A task with its own pictures, text, recordings or video is a page of its own; rows of a page differ only in values | §1.2, §2.2 |
| A script may read the words of the page (`host.readTextOf`) | §2.8 |
| Only the script, and the page setting `playRecordingAtTaskStart`, play recordings on a scripted page | §4.18 |
| The words on Bloom's buttons are always Bloom's | §4.15 |
| An older Bloom editor refuses a book that needs a newer one (the book-wide `FeatureRequirement`) | §9.5 |
| In bloom-player, a game feature does not go into the book-wide `FeatureRequirement`; the book stays readable | §9.2 |
| The common kinds of question (drag to targets, choose one, true or false, put in order, tap the spot) are Game tool page types with no script | §6 |

## What is NOT decided (do not build)

If a step cannot be built without one of these, stop that step and ask on the card. Go on with the
steps that do not need it.

- How result screens stay the same across the pages of a score: Bloom copying an edit to every
  page, one result page shown over the game page, or a choice made once for the book.
  `plans/result-screens.md` compares the ways, and John has not chosen (§4.19).
- Everything else in §4.19: shuffling the pages of a score (`shufflePagesOfScore`), stopping after
  N pages, the "Page 2 of 5" line and the button that adds a page to a score, where the score
  shows, and `keepAcrossTasks` shared across a score's pages.
- The rule for cutting text into pieces (`host.cutText`, §2.8).
- Slots for a value inside a sentence (`bloom-game-slot`, §2.4, and `host.writeNumber`), including
  a gap in a sentence that is a drop target (§2.8).
- Records that the pages of a book share by key (`readBookRecord`, `saveBookRecord`,
  `data-game-sets-record`, `data-game-shows-when`, §4.21).
- Saved progress between sessions and resuming a page (`SavedPageProgress`, `readSavedRecord`,
  `saveRecord`, §4.1, §4.12).
- Wrong screen elements for one wrong answer (`data-game-shows-for`, the `wrongAnswer` argument,
  §4.22).
- `readScore` (§3.3).
- Shared data found by kind, pages hidden from readers (`data-game-kind`, `findThings`,
  `bloom-game-data-page`, §2.5).
- `takeTasksFrom` and `chooseNextTask` (§2.1, §3.1), `stopAfterTasks`, `goOnAfterCorrect` other
  than its default, `showResultScreens`, `showAnswerWhenTriesRunOut`, `setGame` and
  `readGameSettings` (§2.1).
- `doesTypedTextMatch`, `doesTypedNumberMatch`, `describePlayersLanguage` (§3.3).
- A Check button enabled by a rule on a page with no script ("when a piece has been moved", §0).
  Until John decides, Check on a page with no script behaves as it does today.
- `shuffleOptions` and the details of the §6 table.
- Results in bloom-player's statistics (§4.20): PR 7 waits for John.
- How an older bloom-player shows a game page (the message in a text box, §9.2), the per-page
  requirement in newer players, and a JSON file beside each script (§9.4).
- Running scripts in bloom-player (§1.1).
- Hosting the Alpha Tiles web player.
- Accessibility (§7) and reporting to a learning management system (§8).

## The pull requests and their steps

### PR 1 (bloom-player): page settings in the drag code

**Step 1.1: read the page settings.**
- *What it does.* Adds a function to `src/shared/` that reads a game page's
  settings and returns each of the six decided settings with its default. Absent settings keep
  today's behavior. The package exports this function so that Bloom's editor and Multiple Choice
  runtime use the same one.
- *Design.* §2.1, §2.7 item 1.
- *Assumption.* The settings are a JSON object in the page attribute `data-game-settings`, as §2.1
  proposes. That form is still marked [Open] (the alternative is a hidden element with one
  attribute per setting). So keep all reading in this one function, and all writing in one Bloom
  function (PR 3), so that a change of form touches two places.
- *Files.* A new file in `src/shared/`; `src/shared/index.ts` to export it.
- *Tests.* Unit: absent attribute gives the defaults; each setting is read; a bad value throws
  (fail fast; do not quietly fall back).
- *Done when* the function and its tests are in, and nothing calls it yet.

**Step 1.2: what Try Again does, and whether Show Answer is offered.**
- *What it does.* `performTryAgain` keeps today's fresh start (every piece back where the author
  put it) unless `tryAgainKeepsPlayersWork` is true. When it is true, Try Again takes the Wrong
  screen away and leaves the pieces where the player left them. `offerShowAnswer: false` hides
  Show Answer on the Wrong screen (by a class on the page that `Games2027.less` and bloom-player's CSS
  honor; find where the button's display is set: `Games2027.less`, near line 226 to 257).
- *Design.* §4.6, §4.7.
- *Files.* `dragActivityRuntime.ts` (`performTryAgain`, `showCorrectOrWrongItems`), the CSS that
  shows the buttons.
- *Tests.* Unit: with no setting, Try Again puts every piece back (as today); with the setting,
  every piece stays; with `offerShowAnswer: false`, the class that hides Show Answer is set.
- *Done when* a drag page with each setting plays as described in bloom-player's dev harness.

**Step 1.3: a limit on tries, with Next.**
- *What it does.* The drag code counts the wrong answers of the page's task. When their number
  reaches `allowTriesPerTask`, the page shows the Wrong screen with a Next button in place of
  Try Again and Show Answer, and the task counts as wrong. The score that bloom-player reports
  already counts only the first check of a page (§4.20), so the report does not change.
- *Design.* §4.6, §4.9, §4.16.
- *The Next button.* The Games template has Check, Try Again and Show Answer buttons as fixed
  `page-content` on every page type, and no Next or Play again button.
  - *Assumption.* The code that plays the page adds the Next and Play again buttons when it needs
    them and removes them when play ends. So existing books need no change and the template need
    not change. Give them the class `game-button` beside a class of their own, so that the
    template's button styles apply.
  - The buttons' English words come from the host, through a function that the host sets (as
    `setReportScore` lets the host set where scores go). bloom-player passes its own localized
    words; Bloom passes its XLF strings.
- *Where Next goes.* To the page named by `goToPageWhenFinished`, or else the next page.
  - The drag code calls a function that the host sets. bloom-player sets it to turn the page.
  - *Assumption* (§2.1 marks the form [Open]): the value is the target page's `id`, the same id
    that a canvas element's `data-href="#<id>"` link uses.
  - *Assumption*: in Bloom's editor, Next ends play and leaves the author on the page, because the
    editor's Play tab has no page turning. Say on the card that you assumed this.
- *Tests.* Unit:
  - with `allowTriesPerTask: 2`, the first wrong answer shows Try Again and the second shows Next
    alone;
  - with no limit, Next never shows (today's behavior);
  - Next calls the host's function with the page id, or with nothing for the next page.
- *Done when* those tests pass and the page plays so in bloom-player's harness.

**Step 1.4: the finished page, with Next and Play again.**
- *What it does.* A drag page's one task is finished when the answer is right, when Show Answer
  has been pressed, or when the tries have run out. The finished page shows Next and Play again.
  Play again puts the page back as at the start, with no tries used.
- *Design.* §4.8, §4.11.
- *Assumption, to keep existing books unchanged.* A page that sets none of the new settings shows
  neither button when finished, as today; a page that sets any of them shows both. Say on the card
  that you assumed this, because §4.11 was written for scripted pages.
- *Tests.* Unit: a page with a setting shows Next and Play again after a right answer, after Show
  Answer, and after the last try; a page with none shows neither; Play again resets the tries.
- *Done when* those pass.

**PR 1 is done when** the four steps are in, the existing tests in `dragActivityRuntime.test.ts`
and `e2e/` pass unchanged, a new test shows a drag page with no settings playing as before, and the
pull request is open as a draft in bloom-player.

### PR 2 (bloom-player): keeping the player on the page, and one score across pages

**Step 2.1: `keepPlayerOnPageUntilFinished`.**
- *What it does.* bloom-player does not turn away from a page with this setting, by swipe or by its
  page-turn buttons, until the page is finished (step 1.4). The page's own Next still works once
  the page is finished.
- *Design.* §4.14.
- *Files.* `src/bloom-player-core.tsx`, where the swiper and the page-turn buttons are handled.
  Look at the existing handling of `allowTouchMove` and of activity pages (`isActivityPage`).
- *Tests.* A bloom-player e2e test (`e2e/`) with a fixture book of two pages: the swipe and the
  page-turn button do nothing until the first page is answered, then work. A unit test if the
  decision can be reached without the swiper.
- *Done when* that test passes.

**Step 2.2: `addScoreTo`.**
- *What it does.* Pages whose settings name the same `addScoreTo` add to one score while the book
  is open: tasks played and tasks right. Play again on any page of that score starts every page
  of the score again: their tries, their finished state, and the shared score.
- *Design.* §4.11, §4.13.
- *Not built.* Saving the score between sessions (§4.12, proposed); showing it anywhere (§4.19,
  open); reporting it to statistics (§4.20, PR 7); which page the player sees after Play again
  (§4.19, proposed). *Assumption*: Play again leaves the player on the page where they pressed it.
- *Tests.* Unit: two pages with one score, answers on both add up; Play again on one resets both;
  a page with no `addScoreTo` keeps its own.
- *Done when* those pass.

### PR 3 (BloomDesktop): the page settings in the Game tool, and on Multiple Choice pages

**Step 3.1: take the new bloom-player.** Update the package version in
`src/BloomBrowserUI/package.json` to the alpha that holds PR 1 and PR 2.

**Step 3.2: save the settings.** Add `data-game-settings` to `attrsToCopy` in
`src/BloomExe/Book/HtmlDom.cs`, beside `data-game-script`. C# test in `src/BloomTests` that an
edited page keeps the attribute through a save.

**Step 3.3: Multiple Choice pages follow the same settings.**
- `multipleChoiceRuntime.ts` uses the exported settings function and the same Try Again, Show
  Answer, limit on tries, Next and Play again behavior as the drag pages (§2.7 item 1).
- `tryAgainMultipleChoice` today clears the selection, which is the fresh start. With
  `tryAgainKeepsPlayersWork`, it keeps the selection.
- If the shared code in PR 1 is written well, this is wiring and no new logic. Logic that would
  have to be copied belongs in bloom-player instead.
- *Tests.* Extend `multipleChoiceRuntime.spec.ts`: each setting, and no settings as today.

**Step 3.4: the editor's Play tab.** `gamePlayMode.ts` sets the host functions of step 1.3 (the
button words from XLF, Next ending play). Tests in `gamePlayMode.spec.ts`.

**Step 3.5: the "Advanced" controls (the entry point; last in the pull request).**
- *What it does.* In `GameTool.tsx`, a collapsed "Advanced" part holds a control for each of the
  six settings on drag and Multiple Choice pages:
  - a number for the limit on tries, empty for none;
  - a checkbox for Try Again keeping the player's work;
  - a checkbox for offering Show Answer;
  - a text field for the score's name;
  - a checkbox for keeping the player on the page;
  - a choice of page for where Next goes.
- *Writing the settings.* The controls write `data-game-settings` through one function, and a
  setting at its default is removed rather than written.
- *Assumption.* The layout and wording are yours to propose. Post a screenshot on the card, and
  build so that the wording is cheap to change.
- *Tests.* Component or unit tests that each control writes and reads its setting, and that a
  page with defaults has no `data-game-settings` attribute.
- *Feature entries.* Add an entry to the Feature list in `src/BloomExe/Book/BookStorage.cs` for a
  page with `data-game-settings`, with the Bloom version that first supports it, so that an older
  Bloom refuses the book (§9.5). Do not set a bloom-player version that would make bloom-player
  refuse the whole book (§9.2): read how the existing drag-game entry sets `BloomPlayerMinVersion`
  and ask on the card if the list cannot express "the editor only".
- *Done when* an author can set each setting in Bloom and play it in the Play tab. "Verify by
  playing" below says how to check this.

### PR 4 (bloom-player): the four marks on drag elements, and the hooks a script needs

**Step 4.1: a target that holds several pieces** (`data-target-holds="<n>"` or `any`).
- *What it does.* A piece dropped on such a target goes to the next free place inside it, in
  rows, and sends no earlier piece back.
- *Assumption.* Places fill left to right and top to bottom at the piece's own size; a target
  that is full behaves as an ordinary target that already holds a piece (it sends the earlier
  piece back).
- *Files.* `elementDrag`, `stopDrag`.
- *Tests.* Layout-dependent, so a bloom-player Playwright test or a browser-mode test.

**Step 4.2: a count in place of a position** (`data-target-count="<n>"` on such a target).
- *What it does.* Check compares with n the number of pieces on the target whose
  `data-draggable-id` matches the target's `data-target-of`. Show Answer puts n matching pieces
  into the target.
- *Assumption.* n is the attribute's own number. Taking it from a row (`data-game-value="count"`)
  waits for slots, which are not decided.
- *Files.* `checkDraggables`, and the Show Answer code.
- *Tests.* Unit: the right count is right; one more or one less is wrong; pieces with another id
  do not count.

**Step 4.3: which pieces a target accepts** (`data-target-accepts="<id> <id> ..."`).
- *What it does.* A piece snaps only to a target that accepts its id. Without the attribute, a
  target takes every piece, as today.
- *Files.* `elementDrag`.
- *Tests.* Unit or browser: a piece let go over a target that does not accept it goes back.

**Step 4.4: a piece that stays where it is dropped** (`data-drop-anywhere` on the piece).
- *What it does.* `stopDrag` leaves such a piece where it is let go when no target takes it.
- *Assumption.* Try Again's fresh start and Play again put it back where the author put it.
- *Tests.* Browser: it stays where dropped; after Try Again it is back.

**Step 4.5: hooks for scripts in the drag code** (§2.7 item 2).
- *Make `prepareActivity`'s setup callable again.* Move the part of `prepareActivity` that records
  the pieces and targets and adds the pointer listeners into a function that can be called again
  for pieces and targets that code added later.
- *A drop listener.* A function that the host sets, called by `stopDrag` and
  `stopDragWordInSentence` when a drop has settled, with the piece and the target it snapped to
  (or `undefined`). If the listener returns `false`, the piece goes back. Name it as a verb phrase
  in the style of `setReportScore`.
- *Pieces on a target.* An exported function that returns the pieces on a target.
- *Tests.* Unit for each: a piece added after `prepareActivity` becomes draggable once the setup
  runs again; the listener receives the piece and the target; returning `false` sends the piece
  back; the function lists exactly the pieces on a target.

**PR 4 is done when** every existing drag test passes unchanged, each mark has its tests, and a
test shows that a page with none of the marks plays as before.

### PR 5 (BloomDesktop): controls for the four marks

- Take the bloom-player alpha that holds PR 4.
- In the Game tool's "Advanced" part, when a target or a piece is selected on a drag page, offer
  the mark that applies:
  - "holds several" with a number, and "count is the answer" with a number, on a target;
  - which pieces it accepts, on a target;
  - "stays where dropped", on a piece.
- *Assumption.* The layout is yours to propose; John may later hide these controls altogether
  (§2.7 item 3, [Open]), so keep them in one component that can be left out.
- *Feature entries.* Add a Feature entry in `BookStorage.cs` for each of the four attributes, as
  in step 3.5.
- *Tests.* Each control sets and clears its attribute. A test that every attribute the drag code
  reads in Bloom's own list of game attributes has a Feature entry (§9.3).
- *Done when* the bean game can be built with no script ("Verify by playing").

### PR 6 (BloomDesktop): the script API as revised

This rewrites `startGameScript` and `handleScriptedGameButtonClick` in `gamePlayMode.ts` to the
API of `design.md` §3 and the states of §4, limited to what is decided.

**Step 6.1: the module and the table of tasks.**
- *The module.* It exports `declareWhatGameNeeds()` and `startGame(page, host, task)` (§3.1).
- *Assumption.* `declareWhatGameNeeds` is [Proposal] as a function, but it is where the decided
  declarations live (`canPlayWithCheckButton`, `canPlayWithoutCheckButton`, `judgesAnswers`,
  `doesOwnDragging`, and the values a row must have, `expectTaskValues`), so build it as §3.1 gives
  it. `useRoles`, `useKindsOfThing` and `expectGameSettings` are left out.
- *The table of tasks.* The page's rows come from `data-game-tasks`, a JSON array of
  `{ values, allowTries }` (§2.2; the JSON form is [Open], and the same advice as step 1.1
  applies). Add `data-game-tasks` to `attrsToCopy` in `HtmlDom.cs`.
- *Running the tasks.* Bloom runs the rows in order, or shuffled when `shuffleTasks` is true
  (§2.1, [Agreed]). Before each, it records the DOM (§4.2), and between tasks it puts the page
  back (§4.10).
- *Refusing a page.* Bloom refuses a page whose rows lack a declared value, or whose
  `showCheckButton` the script cannot play (§3.1). *Assumption.* "Refuses" means the Play tab shows
  a plain message naming what is missing, and the script does not start. Put the message's words in
  XLF.
- *Tests.* Unit, in `gamePlayMode.spec.ts`, with a small script module made in the test:
  - rows run in order with their values;
  - a missing value refuses the page;
  - the DOM is put back between tasks.

**Step 6.2: the states of play for a scripted page.**
- *Check and the reports.*
  - Check starts each task disabled and follows `host.enableCheckButton` (§4.4).
  - `isPlayersAnswerRight` may return a promise. While it works, moves are ignored (a clear layer
    over the page).
  - `playerAnsweredRight` and `playerAnsweredWrong` finish the answer on a page without Check.
  - `playerMovedRight` and `playerMovedWrong` play the short sound and use no try (§4.3).
  - `addPoints` adds to the page's score.
- *The page settings.* Try Again, tries and their limit, Show Answer, Next and Play again follow
  the page settings through the same bloom-player functions as PR 1. On Try Again,
  `removeWhatCheckShowed` replaces the old `letPlayerTryAgain` (§3.2, §4.7). A row's `allowTries`
  replaces the page's limit.
- *The other states.*
  - A page whose script returns `judgesAnswers: false` shows no buttons and no result screens
    (§4.17).
  - `stopGame` is called whenever a task ends (§3.2).
  - `host.finishPage`, `host.goToNextPage`, `host.goToContentsPage` and `host.goToPage`: in the
    editor, the last three end play, as step 1.3 assumes for Next.
  - `host.playRecordingOf`, and the page setting `playRecordingAtTaskStart` (§4.18). *Assumption*:
    the setting names a `data-game-role`, as §2.1 proposes.
  - `host.readTextOf` (§2.8), in the language that the page shows.
  - `host.urlOfBookFile` stays.
  - `host.keepAcrossTasks` (§3.3) returns an object that lives while the page is open.
- *Tests.* Unit, one for each state:
  - Check stays disabled until enabled;
  - a wrong answer under a limit of 2 shows Try Again, then Next;
  - with the default Try Again, `startGame` is called again with the same values;
  - with the work kept, `removeWhatCheckShowed` is called and the page is untouched;
  - a move reported wrong uses no try;
  - a page that judges nothing shows no button;
  - `readTextOf` returns the shown language's text.

**Step 6.3: the drag hooks for scripts.**
- *Bloom's dragging on a scripted page.* It runs as on any drag page (it already does, through
  `prepareActivity`).
  - `PlayingTask.pieceWasDropped` is wired to the drop listener of step 4.5.
  - `host.prepareDraggables` and `host.findPiecesOn` call the bloom-player functions of step 4.5.
  - A script that gives no `isPlayersAnswerRight` on a page with Check gets Bloom's own check
    (§2.7 item 2).
- *`doesOwnDragging: true`.* Bloom refuses the page if any element carries `data-draggable-id`
  (§2.7 item 4).
- *Tests.* Unit: `pieceWasDropped` receives the drop and `false` sends the piece back; a page with
  `doesOwnDragging` and a draggable element is refused.

**Step 6.4: bring the examples and the skill in line, in this same pull request.**
- *`example-fillTheBowl.js`.* Change it to the new module form:
  - `declareWhatGameNeeds` returns `expectTaskValues: { count: "number" }`, Check only, and
    `doesOwnDragging: true`, because it drags its beans itself;
  - `startGame(page, host, task)` takes `task.count` where it read `data-game-count`;
  - it calls `host.enableCheckButton` when the first bean lands and when the bowl is emptied;
  - `letPlayerTryAgain` becomes `removeWhatCheckShowed`;
  - the page sets `tryAgainKeepsPlayersWork: true` (§5 of `design.md` is the worked example).
- *`example-findMouseABed.js`.* Change it the same way: no Check (`canPlayWithoutCheckButton`
  only), `doesOwnDragging: true`, `playerAnsweredRight`/`playerAnsweredWrong`. Its per-place
  Wrong elements (`data-game-place`) stay as they are, because their replacement (§4.22) is not
  decided.
- *The rest of the skill.* Update `SKILL.md`'s "Scripted games" section, `bowlGameExample.mjs` and
  `mouseBedExample.mjs` to write `data-game-tasks` and `data-game-settings`.

**PR 6 is done when** both example games build with the skill and play in the Play tab as
"Verify by playing" says, and the old API is gone. No page in the wild uses it: the hook was never
on `master`.

### PR 7 (bloom-player, then BloomDesktop): results in statistics; ask John first

`design.md` §4.20 proposes how game pages report to bloom-player's statistics: once, when first
finished; grouped by category plus `addScoreTo`; the category `game` for a scripted page. It is not
decided. Ask on the card whether to build it as proposed. Until then, game pages report as they
do today.

## Verify by playing

Do this for each BloomDesktop pull request, in a Bloom built from the branch (the `run-bloom`
skill), and for each bloom-player pull request in bloom-player's dev harness with a book exported
from Bloom. Record what you played in the pull request's description, with screenshots.

- **A page that needs no script.** Rebuild one question of "Las vocales" (FUDIPES, Spanish and
  Salvadoran Sign Language, https://bloomlibrary.org/book/zTCUQpPDna; `plans/match-audio-and-word.md`
  describes it). Use a Multiple Choice with Pictures page whose three choices are word pictures and
  whose right one goes with the vowel. Any three pictures will do. Make three such pages with
  one `addScoreTo`.
  - PR 1 and PR 3: set a limit of 2 tries, then play two wrong answers and see Next.
  - PR 1 and PR 3: set Try Again to keep the work, then play.
  - PR 2: set `keepPlayerOnPageUntilFinished`, then try to swipe away in bloom-player.
  - PR 2 and PR 3: press Play again on the third page; all three pages start again.
  - Repeat the first two checks with a Drag Images to Targets page.
  - Then open a game book made before this work (any page of the Games template on `master`) and
    see it play as before.
- **The bean game with no script** (PR 5). A Drag Images to Targets page:
  - a bowl as one target with "holds several" and "count is the answer" set to 6;
  - twelve bean pieces, all with the bowl's id.

  Check with 5 beans is wrong and with 6 is right, and Show Answer puts 6 in. This is the first
  principle at work: the scripted bean game becomes a page with no script.
- **The bean game with its script** (PR 6). Build it with the skill (`bowlGameExample.mjs`), with
  three rows of counts 3, 6 and 9 and `tryAgainKeepsPlayersWork: true`.
  - Check stays disabled until a bean is in the bowl.
  - Try Again keeps the beans and takes the count lights off.
  - The three rows play in turn.
  - The finished page offers Next and Play again.

  The sentence cannot show each row's count until slots are decided. So word it without the
  number, or play one row whose count matches the sentence.
- **The Mouse game** (PR 6). Build it with the skill (`mouseBedExample.mjs`), or use "A House for
  Mouse" in the experiment collection.
  - No Check button shows.
  - A drop on the wrong bed shows Wrong; a drop on the right one shows Correct.
  - With `allowTriesPerTask: 1`, one wrong drop gives Next.
  - Turning on "Draggable" for any element of the page makes Bloom refuse to play it, with a message.
