# What a game page holds in its HTML

Checked against `origin/games-2027` of BloomDesktop and bloom-player on 22 December 2026. The
snippets are from the Ethiopian Money Game, the book attached to
https://issues.bloomlibrary.org/youtrack/issue/BL-17589, with editor-only attributes left out.

## The page

```html
<div class="bloom-page customPage bloom-ignoreForReaderStats bloom-interactive-page no-margin-page
            numberedPage game-theme-white-and-orange-on-blue side-right Device16x9Landscape"
     id="bda29b5f-fa8e-40c8-a45e-9ca64cbd2910" data-activity="multiple-choice"
     data-choice-mode="single" data-tool-id="game" data-analyticscategories="multiple-choice"
     data-correct-sound="correct.mp3" data-wrong-sound="wrong.mp3"
     data-game-settings='{"allowTriesPerTask":2,"tryAgainKeepsPlayersWork":true,"offerShowAnswer":false,
       "addScoreTo":"level1","keepPlayerOnPageUntilFinished":true}'>
```

- **`data-activity`** decides what plays the page: `multiple-choice`, `drag-image-to-target` (all the
  drag-to-target page types and Custom Game) or `drag-sort-sentence` (Order Words).
- **A `game-theme-...` class** gives the header, buttons, words and target borders their colors. A page
  without one has nearly invisible buttons. Several pages of the Games template have none. Choose it with the Game tool's Theme list, or write it in
  the HTML before the page is played: a theme class added during play moves pieces about 3 pixels off
  their targets. The names are in `gamesThemes.less`, in the Games template book.
- **`data-correct-sound`, `data-wrong-sound`** name a file in the book's `audio` folder. `none` is
  silence; with neither, the player's default sound plays. So a page that should be silent needs `none` for both.
- **Check, Try Again and Show Answer** are buttons that the template puts on the page (`check-button`,
  `try-again-button`, `show-correct-button`). The code that plays the page adds Next and Play again.
- **Bloom keeps a page-div attribute only if `attrsToCopy` in `src/BloomExe/Book/HtmlDom.cs` lists it.**
  It lists every one in this file. Attributes inside the page, on canvas elements and targets, are
  saved without a list.

## Page settings: `data-game-settings`

A JSON object. The Game tool writes the settings of this table from "Advanced", at the bottom of its Start tab. An agent may also set the attribute on the live `.bloom-page` in the editor, as
`bowlGameExample.mjs` does (`setTask`); Bloom saves it with the page.

| Setting | Default | What it does |
|---|---|---|
| `allowTriesPerTask` | no limit | A whole number, 1 or more. After that many wrong answers the page is finished: Try Again and Show Answer go, Next and Play again show. On a Multiple Choice or drag page with this setting, Check is dim and does nothing until the player has chosen or moved something (bloom-player 2.23.0-games-2027.8). On an Order Words page, and on any page without this setting, pressing Check with nothing done is a wrong answer. |
| `tryAgainKeepsPlayersWork` | `false` | `true`: Try Again leaves the pieces or the chosen answer as they were. `false`: it puts pieces back or clears the choice. A page whose script judges answers must also return `removeWhatCheckShowed` (`scripts.md`). |
| `offerShowAnswer` | `true` | `false` hides Show Answer on the Wrong screen. |
| `addScoreTo` | none | A name. Pages with the same name share one score while the book is open. Each page counts once, or once for each row of `data-game-tasks`, and is right if its finishing answer was right, whatever try that was. Play again on one page sets the score to 0 / 0 and starts the group's pages again, but the player stays on that page. |
| `keepPlayerOnPageUntilFinished` | `false` | bloom-player hides its page arrows and ignores swipes and links until the page is finished. So a "menu" link on such a page does nothing until then. The page gets an X in the upper left corner, which goes to the menu that links to the page, or else to the next page. Bloom's editor always lets the author leave. |
| `goToPageWhenFinished` | the next page | The `id` of the page that Next goes to, with no `#`. In the Play tab Next always ends play instead. |
| `shuffleOptions` | `false` | `true` puts the choices of a Multiple Choice page, or the starting places of a drag page's pieces, in a random order: when the page starts, on Play again, and on a Try Again that is a fresh start. With `tryAgainKeepsPlayersWork`, Try Again keeps the order. The new order can be the right one by chance (1 time in 24 for four pictures). Needs bloom-player 2.23.0-games-2027.6. |

- **A finished page shows Next and Play again only if it names at least one of these seven settings.** A
  page that names none plays as game pages did before the settings existed. To get the buttons and
  nothing else, name one at its default, such as `{"offerShowAnswer": true}`; but the Game tool removes
  a setting at its default when the author next changes that control.
- **One invalid value loses them all.** bloom-player reports it in the console and plays the page with no
  settings. Bloom refuses to play a scripted page that has one.
- **A page that shuffles** needs options that can trade places: one size for all, or one row or column with room to spare, and 34 px free to the
  left of each choice that has a radio button. When no order fits, the page keeps the author's. Write no words that depend on the order ("the first
  answer"). Leave it off a page with piles of pieces, which it would mix, and off Order Words, which always shuffles. Options drawn with a speech
  bubble do not move.
- **A page is finished** by a right answer, by Show Answer, or when its tries run out.
- **The score** shows in a strip above the page (a star and "right / played") in bloom-player from 2.23.0-games-2027.4. The page is
  drawn 5 to 8% smaller to make the room, so look at small words again once a page has `addScoreTo`. In Bloom's Play tab it
  starts at 0 / 0 on every page.
- **To play a whole score again**, link to its first page: a canvas button with `data-href="#<id of the first page that names the score>"`, on a page after
  the questions. Following that link starts the score again (bloom-player 2.23.0-games-2027.8). A link to any other page, Next, and
  `goToPageWhenFinished` keep the score. So a menu link to a level's first page starts that level's score again.

These five settings work only on a page with a script, and the Game tool has no control for them:
`showCheckButton`, `shuffleTasks`, `playRecordingAtTaskStart` (a `data-game-role`),
`showResultScreens`, `showAnswerWhenTriesRunOut`.

design.md also describes `setGame`, `stopAfterTasks`, `goOnAfterCorrect` and `takeTasksFrom`. They are
not built, and naming one does nothing.

## Multiple Choice

An answer is a canvas element with the class `game-choice`. A right one also has `game-choice-correct`:

```html
<div class="bloom-canvas-element game-choice bloom-noAutoHeight game-choice-correct"
     style="left: 490px; top: 66px; width: 150px; height: 42px;">
  <div class="bloom-translationGroup" data-default-languages="V">
    <div class="bloom-editable GameAnswer-style bloom-content1 bloom-visibility-code-on" lang="am"
         contenteditable="true"><p>ብር 70</p></div>
```

- `data-choice-mode` on the page is `single` or `multiple`. An answer is right when exactly the right
  choices are selected.
- `data-show-choice-markers="false"` on the page takes away the radio buttons or checkboxes. Then, in a
  theme with a white text color, the words of a choice can be white on white: look at them.
- Every text, picture or video dropped from the Game tool's palette starts as an answer. For a picture
  that is only content, uncheck "Answer choice" in its menu.
- For a video answer, put `<div tabindex="0" class="bloom-videoContainer bloom-leadingElement"><video><source src="video/up.mp4"></source></video></div>`
  in the choice in place of the image container. The player plays every video of the page in turn when the page opens. With radio
  buttons, a click on the video plays it and does not choose it; with `data-show-choice-markers="false"` it does both.
- `game-choice-selected` is play state. It must never be in the saved book.

## Pieces and targets

A piece carries `data-draggable-id`, and its target carries `data-target-of` with the same id. The pile of
5 birr notes and the table that takes three kinds of note:

```html
<div class="bloom-canvas-element" data-draggable-id="birr5" data-game-role="note" data-game-value="5"
     style="height: 45px; left: 40px; top: 282px; width: 96px;">...<img src="5 birr.jpg" />...</div>
<div data-target-of="birr5" data-target-holds="any" data-target-accepts="birr5 birr10 birr50"
     data-game-role="table" style="left: 30px; top: 68px; width: 440px; height: 192px;">...</div>
```

- A piece let go within 50 pixels of an ordinary target's place snaps to it, whether or not it is the
  right one. Let go elsewhere, it goes back. An ordinary target holds one piece.
- Check asks that every piece with a target sits on it. A piece whose id no target names is a
  distractor: Check ignores it.
- **Places that any of several pieces may fill** share one id: the same `data-target-of` on each place, and that id as the
  `data-draggable-id` of every piece that fits. Check then asks that each place holds a piece of its id, whichever it is, and pieces
  left over may stay unused. There must be at least as many pieces of the id as places, or the page can never be right. Give wrong pieces
  another id, and do not add `data-target-accepts`, which would keep a wrong piece from landing at all. Needs bloom-player
  2.23.0-games-2027.7. The Game tool pairs the nth piece of an id with its nth place, in document order, so write both in the same order.
- The author's way to make both is "Draggable" in the element's menu, on a drag page. "Part of the right answer" takes the
  target away.

| Mark | Goes on | What it does |
|---|---|---|
| `data-target-holds="<n>"` or `"any"` | a target | Takes a piece whose middle is over it, and lays its pieces out in rows from its top left, touching each other. When it already holds n, its last piece goes back. With no count, Check asks that every piece with the target's id is on it. |
| `data-target-count="<n>"` | a target that has `data-target-holds` | Check asks that exactly n pieces with the target's own id are on it. Pieces with other ids do not count, and do not make the answer wrong. To make them count against the player, let `data-target-holds` be the same n: a wrong piece then takes a place that a right one needs. |
| `data-target-accepts="<id> <id>"` | a target | Only pieces with these ids can land on it. |
| `data-drop-anywhere` (no value) | a piece | Let go away from every target, it stays there, also through Try Again, and goes back to its place on Play again. On a drag page and on a Multiple Choice page, where it is no answer. Give a tool such as a ruler this mark and a `data-draggable-id`, and no target. The author's way on a Multiple Choice page is "The player can move this" in the item's menu. It stays in sight while a result shows, so keep the results clear of where players will leave it. |

**With `any`, the Game tool sizes the target for the pieces that it has**, two at least, in up to four columns. So add all the pieces first, then look at the target's size. Give a number when you want that
many places.

**To show the places inside a target that holds several**, put a plain rectangle behind each place, as wide as a piece, and set
`data-show-targets-during-play="false"` on the page, which takes away the target's own dashed outline.

The Game tool writes these marks from "Advanced" while a piece is selected. Its control for
`data-target-accepts` can only write the target's own id, so several ids must be written in the HTML.
"Add another piece for this target" makes a second piece with the same id. The pieces lie in a pile, the newest on top.
"Add another piece and target (either piece fits either target)" makes a copy of the piece and of its target, with the same id. Both copies start on top of others: change the
copy's words or picture, and move both.

A target must name one piece's id in `data-target-of` even when it accepts several. The Game tool then
shows a copy of that piece in the target on the Start and Correct tabs. On a page with
`data-target-count`, that id is the one that counts.

**A `border` in the style of a canvas element is saved, and no player draws it.** Use `box-shadow: <color> 0px 0px 0px 2px`.

## Puzzle pieces

A picture on a card with a knob at its bottom edge, and its name on a tile with a notch that the knob fits, as in many games of Education for Life. The words stay
ordinary text that can be translated. Three classes make them, and `gamePieces.less` in the Games template book draws them, in Bloom and in bloom-player:

| Class | Goes on | What it does |
|---|---|---|
| `game-piece-knob` | the canvas element of a picture that does not move | Draws the card around the picture, 10 px beyond it on every side, and the knob below, 20 px more. |
| `game-piece-notch` | a draggable text (`draggable-text`), **and its target** | Draws the tile with its notch. On the target it draws the outline, which shows only on the Start tab: in play the knob shows where the word goes. |
| `game-piece-wood` | beside either of the first two, on the picture and the text | Natural wood with dark words. Without it a piece has `--game-draggable-bg-color` and `--game-draggable-color` of the page's theme. |

```html
<div class="bloom-canvas-element game-piece-knob game-piece-wood" style="left: 38px; top: 52px; width: 97px; height: 117px;">...<img src="bus.png" />...</div>
<div class="game-piece-notch" data-target-of="bus" style="left: 24px; top: 177px; width: 121px; height: 64px;">...</div>
<div class="bloom-canvas-element draggable-text bloom-noAutoHeight game-piece-notch game-piece-wood" data-draggable-id="bus"
     style="left: 26px; top: 256px; width: 121px; height: 64px;">...</div>
```

- **In a list for `buildPages.mjs`**, write `puzzlePieces: "wood"` (or `"theme"`) on a drag page, and `knob: "<id of the piece>"` on each of its `pictures`. The builder adds the classes, and makes the
  target in the right place. In HTML that you write yourself, the target's top is the picture's bottom + 8, and its left is the picture's middle − half the tile − 2: a piece lands inside the target's 2 px border.
- **The box of a picture is the picture, without its card.** For a tile as wide as the card, make the tile 20 px wider than the picture. Leave 10 px around the picture for the card.
- **Use pictures without a card or knob of their own.** A picture with a transparent background stands on the wood. Do not add an outline of the empty place.
- **The knob and notch keep their size** in a wider or higher tile. The top 17 px of a tile hold no words, so one line of 20 pt needs a tile about 64 high.
- The author cannot choose these pieces in the Game tool yet. A copy of a tile that the author makes in Bloom keeps its classes, but its new target has no `game-piece-notch`.
- On the Correct tab the author sees the words in place without their tiles. The player sees the tiles.
- Not yet tried on Chrome 54 or iOS 12.2.

## A recording on a text box

**A recorded text of more than one line needs a style with a line height of 1.3** (`layouts.md`, "A style of the book's own"). The game styles have a line height of 1, and the yellow highlight of each line then cuts off the tails
of g, p and y in the line above.

Each id is used once in the book, so copy the `.mp3` under a new name for each text that speaks it.

Put `<id>.mp3` in the book's `audio` folder, and mark the `.bloom-editable` that it speaks with `setRecording` in `bloomGame.mjs`:

```html
<div class="bloom-editable GameHeader-style audio-sentence bloom-postAudioSplit ..." id="ic511f6ec-6307-4973-a47d-8316b472afaa"
     data-audiorecordingmode="TextBox" data-duration="2.29" data-audiorecordingendtimes="2.29" recordingmd5="<md5 of the text>" lang="en">
  <p><span class="bloom-highlightSegment">Put the words in the correct order.</span></p></div>
```

Both players speak a page's recordings when the page opens, and an answer of a Multiple Choice page again when it is chosen. They leave out the recordings of pieces, of an Order Words sentence, and of the Correct and Wrong
tabs, which wait for the answer. A page with a script speaks only what its script asks for. Look for the `.mp3` in the published book:
"Get the book" in `playing-and-tests.md` says how a recording is dropped.

## A place for each language

Bloom keeps the place and size of a canvas element's text for each language, on that language's `.bloom-editable`:

```html
data-bubble-alternate="{`lang`:`en`,`style`:`left: 480px; top: 68px; width: 170px; height: 40px;`,`tails`:[]}"
```

It draws the element at the place of the language that shows, and writes only that one when it saves. The other languages keep what they had,
which in a page fresh from the template is the template's place. So write the attribute for every language of the book (`copyTextToLanguage` in
`bloomGame.mjs` copies words and place from one to another), and look at the page in each language. The Ethiopian Money Game was laid out in
Amharic only, and in English its "Correct!" is drawn over the money.

bloom-player shows nothing in a box that has no text in the language that the reader chose. So a page needs words in every language of the book.

## Order Words

The sentence is a text box in a canvas element with the class `drag-item-order-sentence`. In play it is replaced by one tile for each
word, in the same place and as wide.

- The player drags a word to a new place in the row, and the words between move aside.
- It is cut at each ordinary space. Words joined by a no-break space (U+00A0) stay together on one tile.
- To order letters or syllables, type them with spaces between: "Ma yús cu la".
- Two tiles with the same word are interchangeable. Capitals and punctuation stay on their word.
- The words never start in the right order, unless they are all the same.
- Check is always on, so pressing it with nothing moved is a wrong answer and uses a try.
- Try Again keeps the words where the player left them, whatever `tryAgainKeepsPlayersWork` says.

## Correct and Wrong screens

An element with the class `drag-item-correct` or `drag-item-wrong` shows only after a right or a wrong
answer. Add it on the Correct or Wrong tab, and Bloom gives it the class. On a drag page, the pieces that the player did not move are hidden
while a result shows.

## A picture behind the whole page

The page's `.bloom-backgroundImage` holds it. A game page's canvas is 672 x 378 in landscape. On an ordinary page of a theme with margins the canvas is smaller, so read its `offsetWidth` and
`offsetHeight` (652 x 328 on a Canvas page), scale your places by them, and give the picture the canvas's shape. `fillCanvasPage` in `bloomGame.mjs` does this.

**Bloom makes the white of line art transparent** when it publishes a page that has a background picture, in a JPEG too. A black drawing then nearly disappears on a dark background. Put the class
`bloom-opaque` on the `img` of each drawing that needs its white.

## A menu page

A menu is an ordinary page with canvas buttons (the Canvas tool) whose destination is a page:

```html
<div class="bloom-canvas-element bloom-noAutoHeight bloom-canvas-button"
     data-href="#bda29b5f-fa8e-40c8-a45e-9ca64cbd2910" ...>
```

A link inside a title bar cannot be pressed.

`data-href` takes `#` and the page id, and `goToPageWhenFinished` takes the id alone. The author's way is
"Set Destination" on the button. Make the game pages first, because the links need their ids.

## Marks for a script

`data-game-script`, `data-game-tasks`, `data-game-role` and `data-game-value` are in `scripts.md`.
