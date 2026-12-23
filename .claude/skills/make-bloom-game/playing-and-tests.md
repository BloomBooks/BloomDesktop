# Playing a game in bloom-player, and adding tests

## Play it in bloom-player

Bloom's Play tab and bloom-player are two programs that show the page with different styles, so a page
that is right in one can be wrong in the other.

1. **Get a player.** Use the one that your worktree has, `src/BloomBrowserUI/node_modules/bloom-player/dist`, when it is new enough. Otherwise unpack the published one in a new empty folder, or build a checkout of
   bloom-player's `games-2027` branch with `pnpm build:standalone`, which writes `dist`:

   ```bash
   npm pack bloom-player@games-2027 && tar xzf bloom-player-*.tgz    # the player is in package/dist
   ```

2. **Get the book.** The book's folder works for a first look, but it lacks the fonts, so judge the size of words from the Play tab or the published book. What a reader gets is the BloomPUB, so play that
   before you call the game finished:

   ```bash
   node .claude/skills/make-bloom-game/publishBook.mjs "<book folder>" "<.bloomCollection file>" <new>.bloompub <new folder to unzip it in>
   ```

   It runs `Bloom.exe createArtifacts` with `--e2e`, on a copy of the book, with a temporary folder of its own. If you ever run that command yourself, never leave out `--e2e`: without it, a failed assert in a Debug build puts a dialog on the
   developer's screen and waits. Publish one book at a time.

   **Before you publish, look for a black caption box:** a `fill="url(#x)"` in the `.htm` with no element that has the id `x` (`traps.md`, "A heading turned into a black box").

   **A script must find a picture in both of its forms.** In the Play tab a picture is an `img`. Publishing removes many of the `img` elements and makes
   each picture the `background-image` of its `.bloom-imageContainer`. So a script that reads `querySelector("img").src` plays in the Play tab, and in the published book the
   page says "The game on this page cannot be played". Take the `img` when there is one, and otherwise the container's background, as `pictureOf` in `example-fillTheBowl.js` does.
   Play every page that has a script in the published book, to a wrong and a right answer.

   **Look for your recordings in it.** `createArtifacts` and an upload obey `bloomLibrary.audioLangs` in the book's `publish-settings.json`. When that says
   `Exclude` for a language, its recordings and their marks are dropped with no message. To include them, POST
   `publish/includeLanguage?langCode=en&includeAudio=true` to the running Bloom.

3. **Play it**, from the root of a Bloom worktree whose front end is installed:

   ```bash
   node .claude/skills/make-bloom-game/playerShots.mjs <player dist> "<the book's .htm>" <output folder>
   ```

   It saves a screenshot of every page. It plays every Multiple Choice, drag and Order Words page wrong, up to the last try, then Play again or Show Answer, and right. On a page with several right answers it also tries one of them, and all of them with a wrong one. It prints what
   each state showed:
   `08-bda29b5f bda29b5f-... start: playing [check (off)]; wrong: wrong [tryAgain]; try-again: playing [check]; last-wrong: wrong [playAgain, next]; ... right: correct [playAgain, next]`.
   Give page ids at the end to play only those. It prints `NOT PLAYED` for scripted pages and the older choice and quiz pages.

4. **Play the rest yourself**: every page it did not play, where Next goes, the score over several pages, and the menu's links. `example-playMoneyGame.mjs` does all of these for a scripted
   game. A smaller script:

   ```js
   import { openBook, dragTo, check, describe } from "file:///<worktree>/.claude/skills/make-bloom-game/playerShots.mjs";
   const book = await openBook("<player dist>", "<book's .htm>");
   const p = await book.show("<page id>"); // a Playwright page, 1280 x 760
   const page = book.shown(p);
   await dragTo(p, page.locator('[data-draggable-id="birr50"]').last(), page.locator("[data-target-of]"));
   await check(p, page); // press Check, and wait for a result
   console.log(await describe(page));
   await book.close();
   ```

On a pile of pieces, drag the last one: later pieces lie on top. Find choices and pieces by their text, picture or id, never by their place, since a page
can shuffle them. Wait for a page turn to finish before you measure or drag.

With shuffled answers, one order in several is the author's own, so play a few times before you call it a fault. Drop a
piece inside the visible shape of its target, since a script may judge the corner of a round bowl as outside it.

To hear a recording or see a video play, open the page with `book.turnTo(id)`, which comes to it from the page before. It cannot leave a page that keeps the player until it is finished: for a page after such a one, play a copy of the published
`.htm` with `keepPlayerOnPageUntilFinished` taken out. Chrome can refuse to play one on a
page that was opened directly. The tools here play in the installed Chrome, because Playwright's own Chromium cannot play H.264 videos, and their server
(`bookServer.mjs`) sends the part of a file that Chrome asks for. A server that always sends the whole file gives "Sorry, this video cannot be played in this browser". bloom-player then covers the page with a big play button, which `show` presses.

`performance.getEntriesByType("resource")` in the page lists every sound that the player has asked for. Wait for the sound itself and not for a time, because the first one of a page can take half a second. To change the reader's language, press the button with `aria-label="Choose Language"`, then the name inside
`.languageMenu`.

By hand, any server works. The address is
`bloomplayer.htm?url=<path of the .htm, then # and the page id, all URL-encoded>`. A `#` that is not encoded
is ignored, and the book opens at its cover. In your own headless script, set `userAgent` to that of `devices["Desktop Chrome"]`, because
bloom-player can throw while it sizes a page for "HeadlessChrome". 404s for `.distribution`, `questions.json` and
`customCollectionStyles.css` are normal.

A sheet of all the screenshots, to look over at once:
`magick montage -label '%t' <folder>/*.png -tile 6x -geometry 420x+3+3 sheet.png`. Then open at full size
each page that you changed: a sheet hides cut-off words and faint buttons.

## Tests in bloom-player

`e2e/games/` holds one spec for each game book in `public/testBooks/`. `e2e/games/games.ts` has the helpers.
`e2e/games/bloom-games-2027-games.spec.ts` is the pattern to copy.

1. Put the book in `public/testBooks/<name>/`, with only the pages that the test needs. The existing books
   were made by `scripts/make-bloom-games-2027-book.mjs`, which builds pages from Bloom's own templates. An unzipped `.bloompub` works too,
   with its `index.htm` renamed to the folder's name. Check
   that the licence of the pictures lets them be in a public repository.
   Keep it small: keep the pages that matter, and only the files that they name.
2. Write `e2e/games/<name>.spec.ts`. Open each page by its id with `openGamePage`, then use what a player does:
   `choose`, `dragToItsTarget`, `dragToTargetOf`, `check`, `tryAgain`, `showAnswer`, `next`, `playAgain`. Check with
   `expectState`, `expectButtonsShowing`, `expectPlayerOnPage` and `expectSoundPlayed`. On every page test one
   right and one wrong answer, and each setting that the page names.
   `targetOf` and `dragToItsTarget` expect one target for an id. Find places that share an id with `.nth()`, as
   `e2e/interchangeable-targets.spec.ts` does.
3. The helpers find a picture by its file name only for `.svg` files (`pictureSelector` in `games.ts`). Extend that
   function for a book with `.jpg` or `.png` pictures.
4. To try a setting without remaking the book, use `serveBookWithChanges` in `e2e/gameBook.ts`.
   To change more than a text or two, edit the page with jsdom inside `page.route`: a text replacement that finds nothing changes nothing.
5. To test a page that shuffles, replace `Math.random` in `page.addInitScript` with a function that reads a variable. A page keeps the function that it
   started with, so replacing it later does nothing. `e2e/shuffle-options.spec.ts` does this.
   On a page that limits tries, Check is off until something is chosen or placed. Give an answer first, or expect the button to be disabled.
6. To test a video, use one much longer than the test's waits, and log its `playing`, `pause` and `ended` events with times: two videos that overlap do
   not show in a screenshot. Name no global `ev` or `mark` in an init script, because the book then does not load.
7. To test turning a phone, serve the book with `data-bfcanrotate="allOrientations;bloomReader"` on its `body` and change the viewport's size. Changing
   Landscape to Portrait in a page's class does not lay the page out again.
8. Run them:

   ```bash
   pnpm build:standalone
   BP_E2E_PORT=<an unused port> pnpm test:e2e:games
   ```

   Give each run its own port. Playwright reuses a server that is already on the port, which can be
   serving another worktree's build.
9. When bloom-player cannot yet play a page, mark its tests `test.fail(true, "<reason>")`. Playwright then reports
   a failure on the day it can, which tells the next agent to take the mark away.

Unit tests of the shared game code are beside it in `src/shared/`. Run them on Node 24:
`node node_modules/vitest/vitest.mjs --run`. Seven tests in `analyticsChannels.test.ts` fail on Node 26 for a
reason that has nothing to do with games, unless `NODE_OPTIONS=--no-experimental-webstorage` is set. `pnpm test:old-chromium` can take more than two
minutes, so run it in the background. It turns pages and plays no games.

## Tests in BloomDesktop

Follow the `add-e2e-test` skill. The helpers are in `src/BloomE2E/helpers/`:

| File | What it has |
|---|---|
| `games.ts` | `makeBookWithGamePage`, `goToGamePage`, `clickGameTab`, `dragItemOntoItsTarget` |
| `gameAdvancedControls.ts` | the Game tool's Advanced part: `setGamePageSettings`, `markTargetOfPiece`, `addPiecesForTarget` |
| `gamePlay.ts` | the Play tab: `pressGameButton`, `dragInPlay`, `expectGameState`, `expectCheckEnabled`, `expectPiecesOnTarget`, `expectGameScore`, `readPlayMarkupInSavedPage` |
| `scriptedGames.ts` | a page with a script: `addPictureForScript`, `giveGamePageAScript`, `waitForScriptToStart`, `readSavedPageForComparison` |
| `moneyGame.ts` | the Ethiopian Money Game. Its tests skip themselves until the book is in `bloom-testing-inputs` |

The specs are `game-page-settings-play-tab`, `game-drag-marks-play-tab`, `game-scripted-page-play-tab` and `ethiopian-money-game`. Read the nearest one before you write yours.

- Ask what a page shows with `expectGameState`, which checks the result and the exact set of buttons.
- `scriptedGames.ts` uses `example-fillTheBowl.js` and `example-findMouseABed.js` of this skill. Do not rename or move them, and run its spec after a change to either.
- Changing page ends play in the Play tab and clears the score, so test a shared score in the BloomPUB preview. There, wait for each page turn with
  `waitForPreviewTurnToFinish` (`bloomPlayer.ts`) before a click. A page that keeps the player also blocks the way back: use the preview's refresh button.
- Drag the last piece of a pile first.
- A shuffled page can start in the right order by chance. Set the order, or give a wrong answer on purpose.

- When you stop an e2e run that is in the background, Playwright and Bloom go on without the lock. Find the `playwright test` process of your own worktree and end it with `taskkill /PID <pid> /T /F`.
- Do not run the browser unit tests beside other heavy jobs. One that times out writes a screenshot into `src/BloomBrowserUI` (`.vitest-attachments`, `__screenshots__`), and the e2e tests then refuse the build as stale. Move those files out first.

- When you stop an e2e run that is in the background, Playwright and Bloom go on without the lock. Find the `playwright test` process of your own worktree and end it with `taskkill /PID <pid> /T /F`.
- Do not run the browser unit tests beside other heavy jobs. One that times out writes a screenshot into `src/BloomBrowserUI` (`.vitest-attachments`, `__screenshots__`), and the e2e tests then refuse the build as stale. Move those files out first.

A test collection needs
`subscriptionCode: kEnterpriseSubscriptionCode`. Only one such run may go on at a time on the machine: take the lock
with `.claude/skills/improve-test-automation-coverage/e2e-lock.mjs`, whose header gives its commands. After a change to `Games2027.less`, run
`pnpm -C src/content run build` first; after a new bloom-player, `pnpm -C src/BloomBrowserUI run build:ui`. A BloomDesktop
test belongs to what the Game tool and the Play tab do. A game's own right and wrong answers are tested in
bloom-player, without Bloom.
