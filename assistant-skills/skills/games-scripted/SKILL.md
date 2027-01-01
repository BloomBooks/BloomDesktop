---
name: games-scripted
description: "Make a game in a Bloom book that has rules of its own, which a script carries out: several rounds, sums, typed answers, remembering earlier moves, a score over several pages or a menu of levels."
---

# Games with rules of their own

Read [`games`](../games/SKILL.md) first, if you have not already.

**Most games need no script.** Choosing is in the skill [games-quiz](../games-quiz/SKILL.md), and dragging, sorting and counting are in the skill
[games-drag](../games-drag/SKILL.md). For a series of pages with one score, give them the same `addScoreTo`. For a menu of levels, link to the first page of each with
`data-href="#<page id>"`, and let the last one's `goToPageWhenFinished` name the menu. Use a script when the game must remember moves, calculate or take typed answers.

## The page

Add a "Custom Game" page, and keep its canvas and buttons. Put the instruction and pieces on the canvas, so that they show on the Start tab and on
paper. Give each element that the script needs a `data-game-role`, and no other: nobody can delete or copy one with a role in Bloom. People can move and resize them all, and add
their own, so find elements by role within the page and read their places when play starts. Keep words in text boxes, so that they can be translated.

The page's `data-game-script="activity.js"` names an ES module beside the book's `.htm` file, with a simple name of a-z, 0-9 and hyphens. It must stand
alone: no imports, and no file that it names or loads by itself, because Bloom deletes an image that only the script knows.

The Game Tool hides its settings on such a page, because the script may ignore them. Name those that do work in `data-game-script-uses`, with spaces between,
such as `"theme allowTriesPerTask"`. **Take the colors from the theme** (the skill [games-colors](../games-colors/SKILL.md)), and list `theme`. With `judgesAnswers: false`, also list `judges-nothing`: Bloom then shows no buttons.

**Bloom moves the script, the rounds and some settings from a new page into the game**, which is in the book once. To change a game that is there, or to give it levels, read [game-record.md](game-record.md).

## The script

This game is over when the reader taps the piece with the role "finish". Its page has `data-game-settings='{"showCheckButton":false,"offerShowAnswer":false}'`:

```js
export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {},
        canPlayWithCheckButton: false,
        canPlayWithoutCheckButton: true,
    };
}

export function startGame(page, host) {
    const piece = page.querySelector('[data-game-role="finish"]');
    function tapped(event) {
        if (piece.contains(event.target)) host.playerAnsweredRight();
    }
    page.addEventListener("click", tapped, true);
    return {
        stopGame() {
            page.removeEventListener("click", tapped, true);
        },
    };
}
```

**Prefer Bloom's Start button.** Copy `game-start.svg` from the Games template. Use a square picture with `bloom-canvas-button game-start-button bloom-noAutoHeight` and `data-game-role="play"`. Omit `data-game-button`.

For attention use `data-get-attention="gentle-pulse"` on the canvas element of the one thing that the page waits for ("The reader does not see what to do" in [games](../games/SKILL.md)). It stops at a tap,
and starts again when the script hides the thing and later shows it. It is only a look: your script does what the tap does.

Keep counters and the like inside `startGame`, which runs again on replay. Listen for clicks on the page, as here, because in the Play tab they can stop before they reach an element.

- **Judge a move at once**, as here: call `host.playerAnsweredRight()` or `host.playerAnsweredWrong()` when the answer is complete.
- **What the reader taps acts as a button** (it sinks while pressed) when it is a `button` or has a `data-game-role`, and its cursor is `pointer`. Set `cursor: default` once a tap does nothing, as on a wrong answer already tried.
- **Let the reader press Check**: swap the two `canPlay…` values and leave `showCheckButton` out. Call `host.enableCheckButton(true)` when there is
  something to judge, and return `isPlayersAnswerRight()`. It can use `host.findPiecesOn(target)`. Return `pieceWasDropped(piece, target)` to
  act after a drop, `removeWhatCheckShowed()` for a Try Again that keeps the work, and `showRightAnswer()` for Show Answer.
- **Only explore, with no right or wrong**: declare `judgesAnswers: false`.
- **A script that moves its own pieces** declares `doesOwnDragging: true`. Leave out `data-draggable-id` on that page.
- **Several rounds on one layout**: `data-game-tasks='[{"values":{"goal":2}},{"values":{"goal":4},"allowTries":2}]'` on the page, and
  `expectTaskValues: {goal: "number"}`. `startGame(page, host, task)` then gets the values of the round: `task.goal`. Other **images** in
  each round: [game-media.md](game-media.md). For other recordings or videos, use separate pages. **Let the person edit the rounds**, in every game that has them: [rounds.md](rounds.md).
- **A score, stars, or "question 3 of 10"**: [scores.md](scores.md).

## Check it

The validator checks the page and that the module is there, and does not run it. So play it, or ask the person to, in the **Play** tab and in the **BloomPUB preview**: a
move that is not complete, the winning one, a wrong one, and Play again, which must start afresh. In a published book a picture can be a background in place of an `img`.
Look at the Start tab afterwards: play must have changed nothing there. Tell the person which of these you could not check.
