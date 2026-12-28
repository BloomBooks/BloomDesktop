---
name: advanced-games
description: Author playable Bloom pages with custom rules, task rows, counted drops, multiple answers, scores or levels.
---

# Make an advanced game

Start with the person's book, the usual snapshot and the [game page format](../../format/games.md). Decide what the reader does, what counts as a win, and what happens on another try. Most games need only a template and its settings.

| The reader's action | What to author |
| --- | --- |
| Select one or several answers | Use a Multiple Choice with Text or Pictures page. Each selectable canvas element has `game-choice`; each right one also has `game-choice-correct`. Set `data-choice-mode="multiple"` for several right answers. Keep decorations outside the choices. |
| Put a specified number in a container | On a drag target, set `data-target-of="bean" data-target-holds="3" data-target-count="3"`. Give at least three pieces `data-draggable-id="bean"`. A wrong piece takes up a place. To allow only named kinds to land, set `data-target-accepts` to their space-separated ids. Use `any` for unlimited capacity. |
| Move a ruler or other tool freely | Give the tool a draggable id and `data-drop-anywhere`. It needs no target; a separate choice or script can judge the answer. |
| Link a series of scored pages | On each page use the same string for `addScoreTo` in `data-game-settings`. For a level menu, link to each first page with `data-href="#page-id"`. Its last page's `goToPageWhenFinished` is the menu page id without the hash. Check navigation and the shared score in BloomPUB preview. |
| Remember earlier moves, check a calculation, or accept typed input | Start from Custom Game and attach a book-local module. The [complete minimal module](../../format/games.md#a-custom-game-with-a-script) shows both required exports and how to listen for taps. |

## Page and task setup

Take the game's colors from a theme, one of Bloom's or a new one for this game, and list `theme` in `data-game-script-uses`. The person can then
change the colors in the Game Tool. How: ["Sounds and colors"](../../format/games.md#sounds-and-colors).

Add the chosen template with `tools/pages/add-page.mjs`. Keep its authored parts in the canvas, including its controls. Put instructions and feedback in translation groups. Mark the elements the script needs with `data-game-role`; find them within the current page. On the Correct and Wrong tabs, leave enough space to see what the reader just did.

Use an object for `data-game-settings`, for example `{"allowTriesPerTask":2,"offerShowAnswer":false}`. Use JSON booleans and numbers. Optional switches include `tryAgainKeepsPlayersWork`, `keepPlayerOnPageUntilFinished` and `shuffleOptions`. Set a script's `showCheckButton` to match the interaction. Include a general setting such as `offerShowAnswer` to get the finished-page controls.

For several rounds on the same layout, set `data-game-tasks='[{"values":{"goal":2}},{"values":{"goal":4},"allowTries":2}]'` on the page and declare `expectTaskValues: {goal: "number"}`. The third argument to `startGame(page, host, task)` is the row's **values**: read `task.goal`. With no rows, play starts once with empty values. A new page is often simpler when different rounds need different instructions or pictures.

## Choose how the script judges play

- **Judge a completed move immediately.** Declare `canPlayWithoutCheckButton: true` and `canPlayWithCheckButton: false`. Call `host.playerAnsweredRight()` or `host.playerAnsweredWrong()` when the answer is complete. Keep partial progress inside `startGame`. Return `stopGame()` to remove listeners and timers.
- **Let the reader press Check.** Reverse the two capability flags. Enable Check with `host.enableCheckButton(true)` when there is something to judge. Return `isPlayersAnswerRight()`; it can compare the task goal with the sum of values on `host.findPiecesOn(target)`. Return `pieceWasDropped(piece, target)` to respond after a drop. For Try Again that keeps work, return `removeWhatCheckShowed()`. Provide `showRightAnswer()` when offering Show Answer.
- **Explore without a verdict.** Declare `judgesAnswers: false`. A script that moves its own pieces declares `doesOwnDragging: true`; omit Bloom draggable ids on that page.

## Check the saved book

Run the book validator. It checks page markup and the module file without executing book code. The module must stand alone: no imports, and no pictures or sounds that are not on the page ([why](../../format/games.md#a-custom-game-with-a-script)).

Open a fresh play session in the Edit tab's **Play** tab and in the **BloomPUB preview**. Wait until the scripted controls are ready. Try an incomplete move, the winning move, any wrong-answer path, and Play again. Watch the actual counter or result change and confirm that replay clears it. In a published book a picture can be a background image instead of an `img`. Reopen the Start tab and confirm that play left the authored page intact. Tell the person which of these checks you could perform.
