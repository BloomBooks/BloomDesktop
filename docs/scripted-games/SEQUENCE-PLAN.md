# BL-17588 sequence plan: the Game tool's page settings, drag marks and revised script API

This plan is for the agents that do BL-17588's work. A Greenhouse worker wrote it on the card before
coding started, and a Fable sub-agent checked it.

## How the pull requests stand

BL-17588 is a prototype. John Hatton asked on the card (2026-12-20) that workers merge none of the pull
requests and carry on with the sequence as stacked pull requests, each branched off the one before,
for the team to test from. So the order below is the order of the stacks, not of merges:

- bloom-player: PR 1 (https://github.com/BloomBooks/bloom-player/pull/472) on `master`, PR 2
  (https://github.com/BloomBooks/bloom-player/pull/473) on PR 1, PR 4
  (https://github.com/BloomBooks/bloom-player/pull/474) on PR 2.
- BloomDesktop: PR 3 on `games-from-ai`, PR 5 on PR 3, PR 6 on PR 5. They are opened against
  `games-from-ai`, not `master`, so that their diffs show only this card's work; `master` is not
  merged into them.
- The BloomDesktop pull requests use the bloom-player code of PR 1, 2 and 4 before bloom-player has
  published it. Until a bloom-player alpha holds them, run Bloom with
  `./go.sh --with bloom-player=<a bloom-player checkout of PR 4's branch>` (see
  `src/BloomBrowserUI/scripts/devLibraries.mjs`); their `package.json` keeps
  `"bloom-player": "alpha"`, which will pick up the published code.

The pull requests keep the card's numbers. When they merge, the order is PR 1, PR 2, PR 3, PR 4,
PR 5, PR 6. PR 7 (statistics) is not in the sequence until John decides §4.20. Each BloomDesktop pull
request needs a bloom-player alpha that holds the bloom-player pull requests before it. No pull
request merges before John reviews it.

Why this order keeps every master working: PR 1, 2 and 4 change only bloom-player, and every new
behavior there switches on only for a page that carries `data-game-settings` or one of the four new
marks. No Bloom today writes either, so every existing book plays exactly as before, and each of
these pull requests has a test that shows so. An author can first reach a setting through PR 3's
"Advanced" controls, and a mark through PR 5's, so those controls come last within their feature.
PR 6 changes only the experimental hook, which is not on BloomDesktop's `master`.

## PR 1: page settings in bloom-player's drag code (bloom-player)

Files: new `src/shared/gamePageSettings.ts` (with its test), `src/shared/index.ts` (export),
`src/shared/dragActivityRuntime.ts` (`prepareActivity`, `undoPrepareActivity`, `performCheck`,
`performTryAgain`, `showCorrect`, new state and host setters), `src/shared/dragActivityRuntime.test.ts`,
`src/activities/dragActivities/DragToDestination.ts` and `src/activities/ActivityContext.ts` (the
host side in bloom-player), `src/bloom-player-controls.tsx` and `src/bloom-player-core.tsx` (a
control message that goes to a page by id), `src/bloom-player-content.less` (classes that hide
Try Again and Show Answer, styles for the added buttons), `src/l10n/en/messages.json` (Next, Play
again).

Behaviors:
- 1.1 `readGamePageSettings(page)` reads `data-game-settings` (JSON) and returns the six decided
  settings with their defaults, plus whether the page sets any of them. A bad value or bad JSON
  throws. Keys that belong to later work (`showCheckButton`, `setGame`, ...) are ignored here.
- 1.2 Try Again keeps the fresh start unless `tryAgainKeepsPlayersWork`; then it takes the Wrong
  screen away and leaves the pieces where they are. `offerShowAnswer: false` puts a class on the
  page's wrapper that hides Show Answer.
- 1.3 With `allowTriesPerTask`, the drag code counts wrong checks; when they reach the limit the
  Wrong screen shows Next in place of Try Again and Show Answer. Next calls a function that the
  host sets with the page id of `goToPageWhenFinished`, or with nothing for the next page.
  bloom-player sets it to turn to that page, or the next page. The button words come from a
  function that the host sets; bloom-player passes its localized words.
- 1.4 A page that sets any of the six settings is finished after a right answer, after Show
  Answer, or when its tries run out, and then shows Next and Play again. Play again puts the page
  back as at the start, with no tries used. A page that sets none shows neither, as today.

How it is built, so that PR 3 is only wiring:
- The tries, the finished state, the Next and Play again buttons and the wrapper classes live in
  a new `src/shared/gamePagePlay.ts` that knows nothing about draggables, exported from the
  package. The drag code calls it; PR 3's Multiple Choice runtime will call the same functions.
  It keeps its state per page, and Play again calls back into the code that plays the page to put
  the page back as at the start.
- The added buttons carry `game-button`, `bloom-ui` and a class of their own, sit where the
  template's Try Again (Next) and Show Answer (Play again) buttons sit, by copying their inline
  position, or at the end of the page when one is missing. `undoPrepareActivity` removes them and
  the wrapper classes from the page it is given, a detached copy too. `DragToDestination.stop()`
  removes the new wrapper classes.
- `bloom-player-content.less` gives the added buttons full opacity, pointer events and room for
  their words (a book's `Games2027.css` makes every `game-button` dim and unclickable unless it is
  active), and hides Try Again and Show Answer under `.bloomPlayer` with all the state classes, so
  that it beats the book's own rules. PR 3 puts the same rules in `Games2027.less`.
- Play again also rebuilds an Order Words sentence, because Show Answer replaces its shuffled words
  with the answer.
- The host setters default to English words and a Next that does nothing, because BloomDesktop's
  `"bloom-player": "alpha"` can bring PR 1 into the editor before PR 3.
- A page "sets a setting" when any of the six keys is present, even at its default; `{}`, or only
  keys of later work, sets none. Those other keys (§2.1 puts `showCheckButton`, `setGame`,
  `shuffleTasks` in the same attribute) are ignored, so a newer book stays readable (§9.2).
  `allowTriesPerTask` is a positive integer.
- A bad `data-game-settings` makes the reader throw. The drag code catches that, reports it with
  `console.error`, and plays the page as one that sets nothing, so the reader can still turn the
  page.
- In bloom-player, Next sends a control message that carries the page id; the player goes to it
  through its existing `pageIdToIndexMap`, or to the next page when the id is unknown (with a
  warning). Next does not push onto the jump history. Its click does not reach the player.
- After the tries run out, the page is finished: it shows Next and Play again, in place of Try
  Again and Show Answer. The card's "Next alone" (step 1.3) is read as "without Try Again and Show
  Answer", since step 1.4 gives the finished page both.
- Message keys `Game.Next` and `Game.PlayAgain` (`Button.Next` already means "Next Page").

Tests: vitest units for 1.1 to 1.4 and for the copy clean-up, including a drag page with no
settings that plays as before; a Playwright test on a fixture drag-game book with a real
`Games2027.css`: after the last try, Try Again and Show Answer are hidden and Next shows and goes to the
named page. The existing `dragActivityRuntime.test.ts` and `e2e/` tests unchanged.

## PR 2: keeping the player on the page, and one score across pages (bloom-player)

Files: `src/bloom-player-core.tsx` (swiper `allowTouchMove`, page-turn buttons, beside the
handling of activity pages), `src/shared/dragActivityRuntime.ts` (a shared score keyed by
`addScoreTo`, and Play again resetting every page of it), `src/activities/`, an `e2e/` fixture book
of two game pages and its spec.

Behaviors: 2.1 `keepPlayerOnPageUntilFinished` stops swipes and page-turn buttons until the page is
finished (PR 1's finished state), and the page's own Next still works. 2.2 pages with the same
`addScoreTo` add to one score while the book is open; Play again on any of them starts all of them
again. Assumption: Play again leaves the player on the page where they pressed it.

Tests: an e2e test that the swipe and the page-turn button do nothing until the first page is
answered; vitest units for the shared score and for Play again across pages; a page with no
`addScoreTo` keeps its own.

## PR 3: the page settings in the Game tool and on Multiple Choice pages (BloomDesktop)

Files: `src/BloomBrowserUI/package.json` and `pnpm-lock.yaml` (the alpha with PR 1 and PR 2),
`src/BloomExe/Book/HtmlDom.cs` (`data-game-settings` in `attrsToCopy`) with a test in
`src/BloomTests`, `bookEdit/toolbox/games/multipleChoiceRuntime.ts` and its spec,
`bookEdit/toolbox/games/gamePlayMode.ts` and its spec (host setters: XLF words, Next ends play),
`src/content/templates/template books/Games/Games2027.less` (the same hiding classes and button
styles as PR 1's `bloom-player-content.less`), `DistFiles/localization/en/` (Next, Play again, the
"Advanced" strings), `bookEdit/toolbox/games/GameTool.tsx` and a new "Advanced" component with
tests (last), `src/BloomExe/Book/BookStorage.cs` (Feature entry for `data-game-settings`, editor
only).

Behaviors: settings are saved; Multiple Choice pages follow the same settings through PR 1's shared
functions; the editor's Play tab shows Bloom's words and ends play on Next; the collapsed
"Advanced" part writes each setting through one function and removes a setting at its default.
Screenshots of the controls go on the card before the pull request is marked ready.

Needs: the bloom-player code of PR 1 and PR 2 (an alpha, or a linked checkout). Base:
`games-from-ai`.

## PR 4: the four marks on drag elements, and the hooks a script needs (bloom-player)

Files: `src/shared/dragActivityRuntime.ts` (`elementDrag`, `stopDrag`, `stopDragWordInSentence`,
`checkDraggables`, `showCorrect`, `prepareActivity` split so that its setup can run again),
`src/shared/dragActivityRuntime.test.ts`, an `e2e/` fixture and spec for the layout-dependent marks.

Behaviors: 4.1 `data-target-holds`; 4.2 `data-target-count`; 4.3 `data-target-accepts`;
4.4 `data-drop-anywhere`; 4.5 a setup that can run again for pieces added later, a drop listener
that the host sets (returning `false` sends the piece back), and an exported function that lists
the pieces on a target.

Tests: vitest units for 4.2, 4.3 and 4.5; Playwright for 4.1 and 4.4; a page with none of the marks
plays as before.

## PR 5: controls for the four marks (BloomDesktop)

Files: `src/BloomBrowserUI/package.json` and `pnpm-lock.yaml` (the alpha with PR 4), a component in
the Game tool's "Advanced" part (one component, so that it can be left out), `BookStorage.cs`
(a Feature entry per mark), tests that each control sets and clears its attribute and that every
attribute the drag code reads has a Feature entry.

Needs: the bloom-player code of PR 4. Base: PR 3's branch.

## PR 6: the script API as revised (BloomDesktop)

Files: `bookEdit/toolbox/games/gamePlayMode.ts` and `gamePlayMode.spec.ts` (`declareWhatGameNeeds`,
`startGame(page, host, task)`, `data-game-tasks`, the states of §4 that are decided, the drag hooks
of PR 4), `HtmlDom.cs` (`data-game-tasks`), the XLF strings for refusing a page, and
`.claude/skills/make-bloom-game/` (the two example scripts, `SKILL.md`, `bowlGameExample.mjs`,
`mouseBedExample.mjs`).

Base: PR 5's branch; the hook it rewrites is only on `games-from-ai`.
