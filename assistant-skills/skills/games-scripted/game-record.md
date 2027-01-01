# Where a game is kept in the book

Each page of a game has the game's id: `data-game="<id>"`. The game itself is once in `#bloomDataDiv`, in a JSON list of all games of the book. Escape `&`, `<` and `>` in it.

```html
<div data-book="games" lang="*">[{"id":"<id>","name":"Counting Game","script":"count.js","scriptUses":"theme rounds scoring","theme":"blue-on-white",
"settings":{"scoring":"firstTry","keepPlayerOnPageUntilFinished":true},
"levels":[{"id":"<level id>","rounds":[{"id":"<round id>","values":{"howMany":2}}],"shuffleRounds":true,"stopAfterRounds":5}]}]</div>
```

- **A level is a list of rounds.** It has no name, and knows nothing of pages. Bloom calls it "Level 1" by its order. Levels that differ only in their rounds share one page: do not make a page for each.
- **`mediaPage` on a level and `media` on a round** say where the images of the rounds come from: [game-media.md](game-media.md).
- **What starts a level**: `data-game-level="<level id>"`, on a button beside its ordinary `data-href="#<page id>"`, or on a page, for a reader who comes without such a button. Without it, or when the level is gone, the first level plays.
- **The script plays the pages with `data-played-by-script="true"`.** Any other game page in the game, such as a quiz, plays as its own kind does. A game has one script.
- **What the page keeps**: what is on it, the level that it starts, `goToPageWhenFinished`, and settings that are not in the list below.
- **What belongs to the game**: `script`, `scriptUses`, `theme`, `levels`, and of the settings `scoring`, `allowTriesPerTask`, `tryAgainKeepsPlayersWork`, `offerShowAnswer` and `keepPlayerOnPageUntilFinished`. On a page of a game these do not count. The theme's class is on each page too: change both.

**A new page may say it all by itself**, with `data-game-script`, `data-game-script-uses`, `data-game-tasks` (the rounds) and `data-game-settings` on the page, and no `data-game`. When Bloom reads the book, it makes the game: a menu that links only to such pages, its levels and the page that they go on to become one game, if they have the same script, theme and settings. From then on, change the game in the list, and never put those attributes back on the page.
