# Showing the score, and other values

## What earns a point

`"scoring"` in `data-game-settings` says what the reader gets for a question. List `scoring` in `data-game-script-uses`, so that the person can change it in the Game Tool.

| Value | For a right answer |
| --- | --- |
| `"anyTry"` (when it is left out) | a point, however many tries it took |
| `"firstTry"` | a point only when the first answer is right |
| `"fewerEachTry"` | 3 points, 2 after one wrong try, 1 after more |

**Tell the person what the game does, and that the others exist.** They are equals: one encourages a child to go on, another shows what the child knew. With `"anyTry"`, a game that lets the reader try until it is right gives everybody the full score.

**Report every wrong try**: `host.playerAnsweredWrong()`, or `host.playerMovedWrong()` when play goes on at once. Otherwise each answer looks like a first try.

**The game can score in its own way**, such as coins, or a point for each part of a question. Return `scoresItself: true` from `declareWhatGameNeeds`, leave `scoring` out, give points with `host.addPoints(n)`, and say how many there are to get with `host.setValue("mostPoints", n)`.

## A game with a menu

The menu has `data-tool-id="game"` and the `data-game` of its game, and no `data-activity`; "Game Menu" in the Games template is the example. Its buttons are `.bloom-canvas-element.bloom-canvas-button` with `data-href="#<page id>"`, `data-game-level="<level id>"` and `data-level-number="1"`, which shows the number while the picture is `game-level.svg`. Put the pages in this order: the menu with a button for each level, the page for playing, then the score page with a button back to the menu. Levels that differ only in their rounds share a page: [game-record.md](game-record.md). Set `"keepPlayerOnPageUntilFinished": true` for the game. Then each level has an X in its upper left corner that goes back to the menu. Do not make a Menu button on a level. For children who do not read yet, use pictures on the buttons, and stars in place of a sentence with the score: [few-words.md](../games/few-words.md).

**Any page can be in a game**: give it the `data-game`, and no `data-activity`, such as a page before the menu that explains how to play. Turning the page goes past the rest of the game from a page that has a button to a later page of the game, or a Next of its own. From any other page it goes to the next one, so an explanation needs no button.

## Showing a value

- **In a text box**, the name in braces: `You got {right} out of {total}`. Each language can put it where it belongs. Never translate the name.
- **As a row of pictures**: the author can choose this in Bloom, with "Game value" in the menu of a picture. In the file, `data-repeat="points" data-repeat-of="5"` on the `.bloom-canvas-element` of a picture shows it 5 times, in color for the part that the reader earned and faded for the rest. The second can also be a name (`mostPoints`). Without it, the picture shows as often as the first value says, such as the apples to count. The pictures fill the box of the element, so make it large enough for the most that there can be.

| Name | Value |
| --- | --- |
| `right`, `total` | questions that earned a point, and questions |
| `points`, `mostPoints` | the same with `anyTry` and `firstTry`; for stars, use these |
| `round`, `rounds` | the number of this round, and how many there are. Only on the page of the game |
| a value of the round, such as `word` | the one of this round. Only on the page of the game |
| a name of your own | what the script gave: `host.setValue("coins", 12)` |

## A page with the score

A page to which `goToPageWhenFinished` of the game leads. Give it `data-tool-id="game"` and the `data-game` of its game, and no `data-activity`. It shows the score of its own game, so one page can serve all the levels, and the Game Tool has its settings. Put two buttons on it: a `.bloom-canvas-element.bloom-canvas-button` with `data-game-button="playAgain"` and the picture `game-play-again.svg`, which starts the same level again, and one with `data-game-button="menu"` and `game-menu.svg`, which goes back to the menu. They need no `data-href`. Copy the two pictures from the Games template, whose "Score Page" is the example to follow. Play again shows only where a game or a level ends: a page that goes on to a later page of its game, such as this one, shows Next alone.
