# Game scripts

A script is a JavaScript module in the book's folder that supplies the part of play that no page type,
setting or mark can. The page names it: `data-game-script="makeAnAmount.js"` on the page div. The rest
of the page stays ordinary Bloom markup that an author can edit.

**Where scripts run.** In Bloom's Play tab, and in bloom-player from 2.23.0-games-2027.5. An older player
ignores the script and judges the page as an ordinary drag page: on the page that asks for 185 birr, 70 birr plays as Correct. A script's
file goes into the BloomPUB with the book.

**Where the two players differ.**
- `goToNextPage` and `goToPage` turn the page in bloom-player. In the Play tab they end play.
- bloom-player loads a script once for the whole book, so all the pages that name it share its module variables. Keep a game's state
  inside `startGame`, or in `host.keepAcrossTasks()`.
- A picture is an `img` in the Play tab. In a published book it is often the `background-image` of its `.bloom-imageContainer`, with no `img`. Read both, as `pictureOf` in
  `example-fillTheBowl.js` does.
- When a page cannot be played, bloom-player shows one general sentence and puts the reason on the console. The Play tab shows the reason.
- The Play tab's score starts at 0 / 0 on every page. A shared score shows only in bloom-player.
- A script's own link to the first page of a score, with `goToPage`, does not start that score again. A canvas button's link does.
- In the Play tab, Ctrl keys and pasting do nothing in an `input` that a script put on the page. Bloom lets the player type there only on a page with a script.

**Write old JavaScript.** No build rewrites a book's script. It needs Chrome 61 at least, and `?.` and `??` need Chrome 80.

## A complete example

From the Ethiopian Money Game: the player drags notes onto a table until they make an amount. Bloom does
the dragging, so the script only adds up. The page's marks are under "Pieces and targets" in
`page-html.md`. Its one task is `data-game-tasks='[{"values":{"target":185}}]'`.

```js
export function declareWhatGameNeeds() {
    return {
        expectTaskValues: { target: "number" },
        canPlayWithCheckButton: true,
        canPlayWithoutCheckButton: false,
    };
}

export function startGame(page, host, task) {
    const table = page.querySelector('[data-game-role="table"]');
    const notesOnTable = () => host.findPiecesOn(table);
    const total = () =>
        notesOnTable().reduce(
            (sum, note) => sum + Number(note.getAttribute("data-game-value")),
            0,
        );
    // Check means something only once a note is on the table.
    const enableCheckWhenTableHasNotes = () =>
        host.enableCheckButton(notesOnTable().length > 0);
    enableCheckWhenTableHasNotes();
    return {
        pieceWasDropped: () => {
            enableCheckWhenTableHasNotes();
        },
        isPlayersAnswerRight: () => total() === task.target,
        // Giving this function is what lets Try Again keep the notes on the table.
        removeWhatCheckShowed: () => {},
    };
}
```

## A page with several tasks: `example-sumWithTiles.js`

This script, from the converted book "Actividad de suma", played in both players. The page shows a sum in columns, and the player drags number tiles
into its empty places. Each row of the page's tasks gives the numbers and the tiles:
`{"values":{"first":4763,"second":3215,"tiles":[9,7,8,6,7]}}`. After a right answer or the last try, Next starts the next row, and the last row offers Play again. A
score over the pages counts tasks, not pages. The script shows how to:

- **Put the first task on the page itself**, so that the author sees a real sum, and let the script replace only the digits in the author's
  text (`writeDigit`). A comma or a sign beside a digit stays as written, in every language.
- **Name places by what they mean**: `sum-100` is the hundreds of the sum. The author chooses which places are targets, and the script asks for whatever is one.
- **Add pieces**: when a task has more tiles than the page, it copies one, gives the copy a `data-draggable-id` of its own, and calls
  `host.prepareDraggables()`. It puts the copy under the row when the row would run off the page. When a task has fewer, it hides the rest.
- **Judge a piece by what it says**, not by its id: `host.readTextOf(host.findPiecesOn(target)[0])`. Two tiles with the same digit then need no thought.

To test rows that the book does not have, unzip its `.bloompub`, change `data-game-tasks` in a copy of `index.htm`, and play the copy: more pieces than the page has, fewer, and
every special case, such as a sum that carries once.

## A page that judges nothing: `example-tapToHear.js`

Words and sentences that speak when they are tapped, played in both players on 50 pages. `judgesAnswers: false` takes the buttons away. Give each text box that has a recording the role `word`. For a word that the
learner writes down first, a picture with the role `cover` hides it and fades away at a tap. A picture that only plays a sound needs no script: `data-sound`, the author's "Play when touched", is enough.

## A question whose answers are judged at the first tap: `example-tapTheAnswer.js`

A question with small pictures, such as empty circles, as its answers. A wrong tap marks the circle, and the Wrong tab shows for 4.5 seconds while the player can go on; a right tap finishes the page. One book plays it in both players.
It shows how a script brings up what is on the Wrong tab after a tap that does not finish the page: it gives `.drag-item-wrong` an attribute, with `display: block !important` for that attribute. A picture beside a circle can count as
the answer too (`area-of-<n>`): for an animal that is part of the background, lay a second copy of the same file over it, with `crop`.

## Words and pictures that fill a scene: `example-tapPictureOfWord.js`

The player reads a word and taps its picture, and the thing appears in the scene: one task for each word. Five books play it in both players. The comment at its top names every role. With a `sentence-box`, the sentences show at one place in play,
and the Correct tab can hold words and sentences as a list in the order of play. When the text box of a word has a recording, the word is also spoken; that was
tried in bloom-player only. What it shows:

- **No Check button and no result screens:** `{"showCheckButton": false, "showResultScreens": false}`. Bloom then plays no sound for the answer, so the script calls `playerMovedRight()` just before
  `playerAnsweredRight()`. A wrong tap is only `playerMovedWrong()`, which uses no try.
- **State from task to task.** Bloom puts the page back before each task, so the script keeps the list of finished words in `host.keepAcrossTasks()`, and draws them again.
- **Things that show during play and not at the start** stand on the Correct tab, and the script shows them one by one. An author sees them all at once there, and nothing tells the order.
- **Depth.** Bloom draws what is on the Correct tab in front of the whole page (`z-index: 1004`). A script that shows such a thing earlier sets `z-index: auto !important` on it, and the order on the page then decides what is in front.

The page builder's list can put one picture and one text on the Correct tab. For more, give them in `pictures` and `labels` with a `data-game-role`, give the page `correct: {}` and `wrong: {}`, and add the class
`drag-item-correct` to them on the live page after each build.

## Typed answers

The player can type in an `input` that a script adds, in both players. The author puts a rectangle on the page for each answer, and the script puts the input in it.
`example-typedAnswers.js` does this for any page: give each rectangle `data-game-role="answer"` and the right word or number as `data-game-value`. It ignores capitals, accents, spaces at the ends and zeros
in front. Start from Drag Images to Targets with no pieces, which has a title bar, where Custom Game has none. Keep the labels of the original beside the boxes ("a.", "b."). For your own script, copy its `addInput`, and note:

- The input stops `keydown`, or an arrow key would turn the page.
- Check is enabled when every input is filled.
- In `isPlayersAnswerRight`, call `blur()` on every input first. Accept each way of writing a right answer, such as "8" and "8,".
- Return an empty `removeWhatCheckShowed`, or Try Again wipes what the player typed.
- **The rectangles must be in front**, because a picture over one takes the clicks. Give them `inFront: true` in the page builder's list, in reading order, which is also the order of the Tab key. The Game tool puts
  them behind.
- The Game tool does not show `data-game-value`, so say in your report where the right answers are.

## What the page holds for its script

- Bloom moves these attributes of a new page into the game that the page is in, which is in the book's data div:
  `assistant-skills/skills/games-scripted/game-record.md`. Levels that differ only in their rounds share one page.
- `data-game-tasks` on the page div: a JSON array with one row per task, `{"values": {...}, "allowTries": n, "skip": true}`.
  `allowTries` is optional and replaces the page's `allowTriesPerTask`. A row with `skip` is not played. With no attribute, the page has one
  task with no values.
- `data-game-role="<name>"` on each element that the script must find. The script never finds an element by its
  position, class or words. The Game tool has no control for it.
- `data-game-value` on an element, for a number that belongs to it, such as what a note is worth. Only your
  own script reads it: Bloom gives it no meaning today.

## What the script exports

`declareWhatGameNeeds()` returns:

| Field | Meaning |
|---|---|
| `expectTaskValues` | Each value that every row must give, with its kind: `number`, `numbers`, `boolean`, `elementId`, `elementIds`, `choice`, `choices` or `thingValue`. `{}` for none. |
| `canPlayWithCheckButton`, `canPlayWithoutCheckButton` | Which of the two ways of answering the script can play. A page that does not name `showCheckButton` has Check when the first of these is true. |
| `judgesAnswers` | `false` for a page with no right or wrong answer. It shows no buttons and no result screens. |
| `doesOwnDragging` | `true` when the script moves its own pieces. |

Bloom does not start the script, and shows the reason on the page, when a row lacks a value or has one of
the wrong kind, when the page's `showCheckButton` is one that the script cannot play, when
`doesOwnDragging` is true and an element has `data-draggable-id`, or when the settings or tasks cannot be
read.

`describeRounds()` is optional. With it, and `rounds` in `data-game-script-uses`, the Game tool has "Edit Rounds...", in which the author edits the table of tasks. What it returns is in the Assistant's skill
`assistant-skills/skills/games-scripted/rounds.md`.

`startGame(page, host, task)` runs at the start of every task, where `task` is the row's values. It returns an
object with any of these functions:

| Function | When Bloom calls it |
|---|---|
| `isPlayersAnswerRight()` | Check was pressed. Return true or false, or a promise of it; bloom-player refuses the page for anything else. Without it, Bloom checks pieces and targets itself. |
| `removeWhatCheckShowed()` | Try Again was pressed and the page keeps the player's work. If a script judges answers and does not return this, Try Again is a fresh start whatever the page's setting says. |
| `showRightAnswer()` | Show Answer was pressed, or the tries ran out and `showAnswerWhenTriesRunOut` is set. A script that judges its own answers must give this, or set `offerShowAnswer: false` on the page: without either, the button shows nothing. |
| `pieceWasDropped(piece, target)` | A drop by Bloom's dragging has settled. `target` is undefined when the piece did not land on one. Return false to send the piece back. |
| `stopGame()` | The task ended for any reason. Clear timers and listeners. |

## What `host` offers

| Call | What it does |
|---|---|
| `enableCheckButton(isEnabled)` | Check starts each task disabled, so a script on a page with Check must call this. |
| `playerAnsweredRight()`, `playerAnsweredWrong()` | Reports the finished answer on a page without Check. With `showResultScreens: false` it plays no sound. |
| `playerMovedRight()`, `playerMovedWrong()` | Judges one move on the way: a short sound, and no try used. |
| `findPiecesOn(target)` | The pieces on a target. |
| `prepareDraggables()` | Call it after the script adds pieces or targets, so that Bloom drags them too. |
| `readTextOf(textBox)` | The words of a text box in the language that shows. |
| `playRecordingOf(textBox)` | Plays its recording. The promise resolves when the recording starts, not when it ends. It also works after the answer, until Next. |
| `urlOfBookFile(name)` | The URL of a file in the book's folder. Encode the name first: `host.urlOfBookFile("audio/" + encodeURIComponent(name))`. |
| `keepAcrossTasks()` | An object that lives while the page is open. Play again keeps what is in it, so empty it yourself when the first task starts. |
| `addPoints(n)`, `setValue(name, value)` | Points, and values of the script's own, that texts and repeated pictures can show. See the Assistant's skill `games-scripted`, `scores.md`, also for the page setting `scoring`. |
| `finishPage()` | Finishes the page now. |
| `goToNextPage()`, `goToContentsPage()`, `goToPage(id)` | Turns the page in bloom-player, except that `goToContentsPage` only writes a warning there. Each ends play in the Play tab. |

design.md describes more: `readGameSettings`, `findThings`, `cutText`, `writeNumber`, `readScore`, saved records,
`chooseNextTask`, and which wrong answer was given. None of these is built.

- Bloom records the page before the first task and puts it back when play ends, and every save is made from
  that record. So a script may change anything on the page except the buttons and the result classes.
- Bloom imports the script afresh each time Play opens, so an edited script runs at once.
- A script holds no words and no file names. It may replace the digits in the author's words. Words are text boxes on the page, where a translator can reach
  them, one whole sentence for each case.

## Design the page on the tabs

See step 2 of `SKILL.md`; the worked examples show both patterns.

- Start tab: the first moment of play, piece for piece. Everything the script needs at the start
  (the bowl, the heap of beans, the row of number words) is an author element there, never
  something the script adds. The exceptions are boxes to type in, and copies of the
  author's own pieces for a task that needs more.
- Real pieces: every piece the player can move is its own picture element (the bowl page has
  twelve `bean` elements, enough for ten and a mistake). On a grab the script hides that element
  (a class with `visibility: hidden !important`) and moves a stand-in; a piece dropped outside
  the target slides back to its own element, which shows again.
- How to play without words: the piece to move wiggles shortly after play starts, and again
  every few seconds until the player first moves it (`wiggle` in `example-findMouseABed.js`). A
  player who taps a place instead of dragging gets what a drop there gives: the piece travels to
  it. Do not light up a cropped picture with a `filter` glow: it outlines the square box,
  white corners and all.
- What shows after an answer is author elements on the Correct or Wrong tab, which Bloom
  shows. When each wrong piece has its own response, give every element of that response
  `data-game-place="<n>"` (the piece's number) and have the script hide the other places'
  responses with a `display: none !important` rule, then call `host.playerAnsweredWrong()`.
  A response sits beside its piece, never over it, at the size it shows in play, so that on the
  Wrong tab, where every response shows at once, each piece stays recognisable next to its own.
  Leave room for it on the Start tab: the Mouse page gives each place (its `box`) a dream box and a
  line box beside it (`places` in `mouseBedExample.mjs`): Puppy and Parrot side by side with
  their dreams beside them and their lines below, the fish across the page with its dream and line
  to its right, and the bookshelf beside Mouse's home with the winning dream to its right and the
  winning line across the page below. Delete the template's Wrong rectangle and GIF when
  the responses replace them, and its Correct ones when the win has its own response: the
  template's sticker does not belong over a book's art.
- A wrong answer gets a line for the player on the Wrong tab ("Count again."), a text box tagged
  so the builder can retype it on a translated copy.
- A number the player acts on shows as a numeral too, cut from the book's own picture for it (the
  bowl page's `numeral` crops "6 Beans1.jpg"), beside the sentence: a player who cannot read the
  sentence still sees how many.
- A page's values are its table of tasks (`data-game-tasks`, kept by saves since `HtmlDom.cs`
  lists it in `attrsToCopy`). Rows of one page differ only in values: a page can have three rows
  of 3, 6 and 9 beans, but its sentence would have to spell each number and its numeral is a picture,
  so the bowl builder makes one page per number, with one row each, and makes the other
  rounds and the translation by duplicating the finished page and changing its row, the numeral
  picture and the texts.
- Check, Try Again and Show Answer each do something the player can follow. The bowl's Try Again
  keeps the beans and clears the count (its page sets `tryAgainKeepsPlayersWork`); its Show Answer
  fills the bowl with the right number from the heap and counts it. The Mouse page's Try Again is
  Bloom's fresh start, which sends Mouse home, and its Show Answer sends Mouse to the right place.
  A page whose game is played without Check sets `showCheckButton: false` in its settings; the Game
  tool still shows the Check button on its Start tab, since it has no control for that setting.
- A page can have its own result pictures and sounds (`cues` in `bowlGameExample.mjs`). A
  picture made for the game goes in a GIF item from the palette on the Correct or Wrong tab
  (delete the template's GIF and the rectangle behind it; a white-background GIF sits straight on
  the page). A game's sounds live in the book's `audio` folder, and the page names each by plain
  file name: `data-correct-sound` and `data-wrong-sound` on the page div (what the Correct Sound
  and Wrong Sound choosers write) and `data-sound` on a picture (its "Play when touched"). Bloom
  deletes audio files that none of these attributes names, so a sound the script plays is named
  the same way: each bean's `data-sound` is the sound the script plays when that bean lands in the
  bowl (`host.urlOfBookFile("audio/" + encodeURIComponent(name))`), and beans without one land silently.
  A picture made for one round (six beans) goes on that round's page only.
- The Correct and Wrong pictures go where they cover nothing the player still needs. After the win
  the player's last move stays in sight: Mouse stays, small, on the bookshelf, and the beans stay
  in the bowl.

## Build the page

Build it with `buildPages.mjs`, as any other page. In the list:

- The template is Custom Game, or a drag page when Bloom does the dragging and the page needs a title bar.
- `attributes` of the page hold `data-game-script` and `data-game-tasks` (as a JSON string). `attributes` of an item hold its `data-game-role`, `data-game-value` and the like.
- Put the script file in the `media` folder, which is copied into the book. After a change to the script, copy it into the book's folder again.
- A result of more than one picture or text needs a step after the build: "Words and pictures that fill a scene", above, or `mouseBedExample.mjs`, which drops each item on the Correct or Wrong tab.

Done when the saved `.htm` has every text, every role and `data-game-script`, and nothing that you did not mean to add.

## Rules for the script

**Listen for clicks on the page in the capture phase:** `page.addEventListener("click", handler, true)`. In Bloom's Play tab a click on a canvas element does not bubble up as far as the page, so an ordinary
listener there never hears it. A listener on the element itself works in both players.

**A piece that the script drags needs `touch-action: none`** in its style, so that a finger drags it and does not scroll or turn the page. It needs no `touchmove` listener.

**A script plays its own video** with `video.play()`, and listens for the video's `ended` event to go on.

Plain JS, pointer events on the document for moves (finger and mouse), page
coordinates from `getBoundingClientRect()` divided by the canvas's scale (the editor zooms). Put
its rules in a `<style>` it adds (with `!important` where the book's styles have it) and raise the
Correct and Wrong elements above anything it moves (`z-index` 5000). Give tests a hook (an
attribute set when the game has started, `data-in-bowl` on each counted bean). Use CSS
transitions, not keyframe animations: in a Bloom window that is not in front, an animation stays
on its first frame, so a response animated in from opacity 0 never appears.

## Test it in the Play tab

`shots` and `verify` in the examples do this. Drive the Play tab with the real mouse; wait
for a dropped piece to stop moving before grabbing it again (it animates). Play every page: right,
wrong, Try Again, Show Answer, each wrong piece, and the most pieces the game allows. Prove saves
stay clean by comparing `window.editablePageBundle.getPageContentForSaveWhenReady()` taken on Start
with one taken mid-game, then reopen the collection while on Play and compare the page in the
`.htm`. Compare with each tag's attributes and the page's classes sorted, and without
`data-fraction-of-page` or `title`/`data-title` (`norm` in the examples; the in-memory copy escapes
the tooltip's line breaks one way, a copy taken in Play the other). The first reopen after a new picture is placed
adds its `data-copyright`/`data-creator`/`data-license`; run `verify` again, and that run must come
back unchanged.

Screenshots for the review go in one folder per game: every tab of every page, taken of the
whole window (`page.screenshot()`) so the tab bar and toolbox show which tab it is, with the mouse
moved off the tab bar (a hovered tab label looks active); then each moment of play.
