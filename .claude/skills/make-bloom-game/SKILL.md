---
name: make-bloom-game
description: Build game pages in a Bloom book from a described game, as an author would with Add Page and the Game tool, then check them in the editor's Play tab. Use when given a book and a game idea to turn into pages, or to set up a collection and book for such pages.
---

# Make a Bloom game

You are given a book and a described game, and you produce game pages that the Game tool could
have made: Bloom adds each page from the Games template, and you fill it in through the live editor
over CDP. Pages made this way keep the template's structure, so a translator can translate them.

Verified so far: Multiple Choice with Pictures (Device16x9Landscape book), Drag Images to
Targets with cropped pictures (A5Portrait book), and two scripted games on Custom Game pages
(A5Portrait books; see "Scripted games"). Other drag games share the drag code but are untried.

Tools beside this file:
- `bloomGame.mjs`: helpers (open a collection and book, add a template page, fill a multiple
  choice or drag page, drop a palette item, crop a picture, switch Game tool tabs, play a round,
  set the zoom). Each function's comment says what it does.
- `genImage.mjs`: generate a picture with OpenRouter from a prompt and reference pictures.
- Worked scripted games (builder, screenshots and checker; then the game script):
  `bowlGameExample.mjs` + `example-fillTheBowl.js` (one round per page; the page's numeral cut
  from the book's picture beside the sentence; a heap of twelve bean pictures, each leaving the
  heap while it is out; Check counts the beans; the "six" pages have their own result pictures
  and sounds and a bean-landing sound) and `mouseBedExample.mjs` +
  `example-findMouseABed.js` (no Check: Mouse wiggles to show it is the thing to drag, a drop on a
  place or a tap on it sends Mouse there, and each place answers at once with its own response,
  beside it, from the Wrong tab).
- `gameCli.mjs`: `add`, `fill`, `play`, `verify` over a JSON spec. Its header documents the spec
  and each command. Examples: `example-spec.json` (Jobs book, three multiple choice pages) and
  `example-drag-spec.json` (A House for Mouse, one drag page with crops).

Start Bloom from your worktree with the `run-bloom` skill and take `httpPort` from
`launcherControl.mjs --status --json` every time: it changes when Bloom restarts.

## What a game page must be

A game that plays correctly can still be a page no author would understand. Three people meet the
page, and it has to make sense to each of them. Design for them before you place anything, and
judge the result by them (`REVIEW.md`), not by whether play works.

- **The author or translator, on the Start tab.** The Start tab shows the game's first moment as
  the player will see it: the same pieces, in the same places, at the same sizes. An author who
  has never seen the game can tell what each thing is and what the player will do. The Start tab
  is never a storage area: no stack of sentences for later rounds, no response texts parked
  beside things, no pieces shrunk into corners.
- **Whatever shows later has its own view.** Bloom already gives two: the Correct tab and the
  Wrong tab show the Start pieces, plus the elements that carry `drag-item-correct` or
  `drag-item-wrong`. What the player sees after a right answer goes on the Correct tab, and what
  they see after a wrong one goes on the Wrong tab, each at the place and size where it will
  appear. When different wrong answers get different responses, each response sits on the Wrong
  tab at the piece it answers for, and the script shows only the one that applies.
- **A game with several rounds is several pages**, one round each, sharing one script. A page
  holds the words of its own round only.
- **The reader where the script does not run** (a PDF, a thumbnail, a player that does not know
  the script). The Start layout is what they get, so it must read as a sensible page: a prompt,
  pictures, nothing overlapping, nothing meaningless.
- **The player, in play.** Everything is big enough to recognise on a phone, nothing covers what
  the player still needs to read, and a generated picture matches the book's own art closely
  enough to sit beside it.
- **The page says how to play.** A player can tell from the page alone whether to tap or to
  drag, and what to drag: the prompt says so in words, or the piece to move shows it (a short
  wiggle at the start of play needs no words).
- **A place the player sends a character to does not already show that character.** A picture of
  Puppy's bed with Mouse in it answers the question before the player moves anything; crop the
  character out, keeping as much of the place as the book draws.
- **Pieces are real.** A piece the player moves leaves the place it came from, and the page
  holds enough of them for the task and for a mistake: twelve beans for "put nine in the bowl",
  never a picture of five that hands out beans without end.
- **A wrong answer says what to change.** The Wrong tab carries words for the player ("Count
  again."), and where the game knows what is wrong it shows that. A lone sad face teaches
  nothing.
- **A win shows what the player did.** The result of the player's last move stays visible (Mouse
  on the shelf, the beans in the bowl); the reward does not cover it.
- **Behaviour that only the script supplies is told to the author.** Anything that will light
  up, move or count sits on the page where an author can guess its use; when that is not
  possible, say in your report what an author could break without knowing.
- **Room for translation.** Each text box holds a text half as long again without wrapping into
  its neighbour, and a highlight or frame around text grows with the text.
- **Nothing touches the buttons** at the bottom right, and no text is clipped.

## 1. Collection and book

1. Make the collection folder, e.g. `D:\bloom-game-experiments\<name>\`, and copy the book's folder
   into it, leaving out anything that is not part of the book (PDFs, reduced copies of pictures).
   Bloom deletes every picture file that no page uses when it opens the book, so add new pictures
   (cut-outs, generated ones) after the book is open, and put them on a page before it reopens.
2. Write `<name>.bloomCollection` (copy `makeCollectionXml` in
   `src/BloomE2E/fixtures/launchBloom.ts`). Use the `XMatterPack` the book uses (its
   `*-XMatter.css` names it) and add `<SubscriptionCode>Fake-Pro-009926-2146</SubscriptionCode>`:
   the Game tool needs the Pro tier. Write this file while no Bloom has the collection open.
   Adding a book to an existing collection gives it that collection's pack: a Traditional book
   in a Device collection gets its title and credits pages moved to the end.
3. `g.openBook(httpPort, collectionFile, bookInstanceId)` opens it (bookInstanceId is in the
   book's `meta.json`). Done when the Edit tab shows a page and the Collections tab says
   "Using Pro subscription".

## 2. Add the pages

1. Find the page id to insert after (`pageList/pages` gives ids; read the `.htm` to see which is
   which). The book's page size (e.g. `A5Portrait` in the page classes) picks the orientation.
2. Pick the template page from `templateIds` in `bloomGame.mjs`. To add a game type it lacks,
   take the page div's id from `src/content/templates/template books/Games/Games.html` (each game
   has a portrait and a landscape page, marked by `data-initial-page-orientation`).
3. `gameCli.mjs ... add` adds one page per spec entry, in order, and writes the new ids into the
   spec. Done when `pageList/pages` lists them where you wanted.

## 3. Fill each page

`gameCli.mjs ... fill` fills every page in the spec; run it again after any spec change (it is
safe to repeat). Bloom fills in the pictures' copyright and licence from the image files when it
saves. A template page keeps the template's own coordinates (Device 16x9 sizes) whatever the book's
page size, so place every element yourself; the canvas is the whole page (A5 portrait: 559 x 794).

**Multiple choice**: types the prompt into the header's translation group, sets each choice's
picture and box, clicks "One answer" / "One or more answers", and marks right answers with each
choice's corner check on the Start tab. Device16x9Landscape layout (canvas 672 x 378): header
~35 px; buttons at x 490-660, y 330-370; the Correct and Wrong pictures at x 420-642, y 62-312, so
keep choices left of x 410; four 144 x 155 choices at (53, 46), (213, 46), (53, 211), (213, 211).

**Drag Images to Targets** (`fillDragPage`): the template has three draggable pictures, each
with a target, and a rectangle plus GIF for each of the Correct and Wrong tabs.
- Pieces are canvas elements with `data-draggable-id`; a piece's target is an empty div with
  `data-target-of="<that id>"`. When the page is added, Bloom shuffles which target belongs to
  which piece, so `fill` keeps those links and moves each piece's target to where the spec says
  that piece belongs.
- More pieces come from the Game tool palette's first `palette-image` (under "Objects to drag"),
  which adds a piece with its own target; plain pictures from its second `palette-image`.
  `dropPaletteItem` dispatches the HTML5 drag; `fill` drops until the counts match the spec.
- `fill` selects each piece before changing its picture, because the Game tool copies a selected
  piece into its target as it changes (that copy shows on the Start tab only).
- Targets take the size of the largest piece, so give all pieces one size.
- Crops: Bloom stores a crop made with the crop handles as the canvas element's box (the part
  showing) plus the img's inline `width` (the whole picture at that scale) and negative
  `left`/`top`; the image container clips the rest. An uncropped img has no style. In the spec,
  `crop: { x, y, w, h }` is the part to show, as fractions of the picture; the box must have the
  crop's shape (for a square picture, width / height = w / h), or the picture stretches. Choose
  crops by cutting the reduced picture with PIL and looking, before Bloom.
- `results` moves the Correct and Wrong rectangle and GIF; put them where they hide nothing the
  player needs to see, e.g. the column the pieces leave empty. `wrongText` adds the Wrong tab's
  line for the player.
- Bloom sets the header box's height to fit its text, so a longer translation grows it
  downward: start the pictures low enough for two lines.

A5 portrait layout that worked (pieces 150 x 150, `example-drag-spec.json`): header 0-35, room to
72 for a second line; two columns of picture-over-target at x 14 and 178 (picture top 72, target
226; picture 406, target 560); a picture cropped narrower or shorter than 150 keeps its crop's
shape, centred in its column and with its bottom 4 px above its target; the pieces mixed up in a
column at x 390; results in that column at y 232-532 and the Wrong line under them at y 540. Keep 4 px between a picture and its target and
~30 px between pairs, so each pair reads as one.

## 4. Look and fix

`gameCli.mjs ... play` saves whole-window shots of the Start, Correct and Wrong tabs, the start of
play, `page<n>-play-wrong.png` and `page<n>-play-correct.png` to `shotsDir`. Set the spec's `zoom` (110 for A5 portrait on a
1080-high screen) so the whole page shows; play puts the old zoom back. Read each image and fix
overlap, tiny pictures, bad crops, text overflow and uneven spacing in the spec, then `fill` and
`play` again. Count the rounds per page for your report.

## 5. Prove it works

- `play` prints per page `OK` or `UNEXPECTED`. Multiple choice: one right answer only (Wrong,
  when there are several), all right plus one wrong (Wrong), exactly the right ones (Correct).
  Drag: every piece dragged with the real mouse onto the next piece's target (Wrong), then each
  onto its own (Correct).
- `verify` saves, reopens the collection and book, and prints whether each page in the `.htm` is
  unchanged (showing where it first differs if not), and that the Game tool still treats it as
  its own: the answer mode and a working corner check (multiple choice), or the drag palette and
  every piece still having its target (drag). Done when all are true.
- Click as a person does. A check that clicks with no time between mouse-down and mouse-up has
  passed on a page where every real click did nothing. `clickCenter` holds the button for
  `kPressMs`; give your own `mouse.click` calls `{ delay: g.kPressMs }`.
- On the Play tab, with nobody touching the page, `changesWhileIdle(page)` is 0, unless the game
  animates by itself.

## 6. Review

Playing correctly is not the finish. Save a screenshot of every view of every page (Start,
Correct, Wrong, and the moments of play) and go through `REVIEW.md` against them, writing an
answer to each question. Fix what fails and review again.

The builder's review does not count as the review: whoever built a page reads it knowing what
each piece is for. The lead gives the screenshots and `REVIEW.md` to a different agent that has
not seen the build and knows only the book and the game's one-paragraph description, and the
game is done when that agent finds nothing that matters.

When finished, stop your Bloom with `launcherControl.mjs --shutdown` unless you were asked to leave
it running.

## Scripted games

A game page can get its play from an ES module in the book's folder: the page div carries
`data-game-script="<file>.js"`. The page's content stays ordinary Bloom markup an author can edit;
only play comes from the script. This runs in the editor's Play tab only (bloom-player and
publishing ignore it; Bloom's upload filter does include root `.js` files).

**The contract** (`scriptedGamePlay.ts`, design.md §3 and §4): on entering Play, after bloom-player's
`prepareActivity`, Bloom imports the module (with a fresh `?v=` query each time, so an edited script
runs at once) and calls `declareWhatGameNeeds()`, which returns:
- `expectTaskValues`: the values each task of the page must give, by name and kind
  (`{ count: "number" }` for the bowl, `{}` for the Mouse page);
- `canPlayWithCheckButton` and `canPlayWithoutCheckButton`: which of the two ways of answering the
  game can play;
- `doesOwnDragging: true` for a game that drags its own pieces (both examples do), and
  `judgesAnswers: false` for one that judges nothing.

The page carries its table of tasks in `data-game-tasks`, a JSON array of rows
`{ "values": {...}, "allowTries"?: n }` (absent: one task with no values), and its settings in
`data-game-settings`, a JSON object (`showCheckButton`, `tryAgainKeepsPlayersWork`,
`allowTriesPerTask`, `offerShowAnswer`, `shuffleTasks` and the rest of design.md §2.1). Bloom refuses
to play a page whose rows lack a declared value, whose `showCheckButton` the game cannot play, or,
for a game that does its own dragging, that has a Draggable element: it shows why, and the script
does not start.

For each task, Bloom calls `startGame(page, host, task)`, where `page` is the live `.bloom-page`
element and `task` the row's values. Bloom keeps the Check, Try Again, Show Answer, Next and Play
again buttons and the Correct and Wrong screens, counts the tries, and calls the game only for the
part that depends on the game. `startGame` returns an object with any of:
- `isPlayersAnswerRight()`: Bloom calls it when the player presses Check. It returns true or false,
  or a promise of it, so the game can show its working first (the bowl counts its beans one by
  one). Bloom then shows the Correct or Wrong screen: it plays the page's sound and shows every
  element that carries `drag-item-correct` (or `drag-item-wrong`). On a page with Check whose game
  gives none, Bloom checks the page's pieces and targets itself.
- `removeWhatCheckShowed()`: on a page whose settings keep the player's work
  (`tryAgainKeepsPlayersWork`), Bloom calls it when the player presses Try Again, so the game can
  take away what its check drew (the bowl's count lights). Otherwise Try Again is a fresh start:
  Bloom puts the page back as it was when the task started and calls `startGame` again.
- `showRightAnswer()`: Bloom calls it when the player presses Show Answer.
- `stopGame()`: Bloom calls it when a task ends for any reason; the game clears its timers and
  listeners.
- `pieceWasDropped(piece, target)`: for a game that uses Bloom's dragging, Bloom calls it when a
  drop has settled; returning false sends the piece back.

`host` has `enableCheckButton(isEnabled)` (Check starts every task disabled: the bowl enables it
when a bean lands and disables it when the bowl is emptied), `playerAnsweredRight()` and
`playerAnsweredWrong()` (the finished answer on a page without Check: the Mouse page),
`playerMovedRight()` and `playerMovedWrong()` (a move on the way, with a short sound and no try
used), `addPoints(n)`, `finishPage()`, `goToNextPage()`, `goToContentsPage()` and `goToPage(id)`
(in the Play tab these end play), `prepareDraggables()` and `findPiecesOn(target)`,
`urlOfBookFile(fileName)` (a URL in the book's folder), `playRecordingOf(textBox)`,
`readTextOf(textBox)` (its text in the language the page shows) and `keepAcrossTasks()`. The script
never touches the buttons or the result classes. While a result or the answer shows, Bloom ignores
the game's reports.
Bloom records the page's DOM just before `startGame` and puts it back on leaving Play, and every
save in between is made from that recorded state, so the script may change anything on the page.

**Design the page on the tabs** (see "What a game page must be"; the worked examples show both
patterns):
- Start tab: the first moment of play, piece for piece. Everything the script needs at the start
  (the bowl, the heap of beans, the row of number words) is an author element there, never
  something the script adds.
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
  of 3, 6 and 9 beans, but its sentence and numeral cannot show each row's number until slots are
  decided, so the bowl builder makes one page per number, with one row each, and makes the other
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

**Build the page** (`build` in the examples; done when the `.htm` has every text, every tag and
`data-game-script`, and no stray elements):
1. Add the Custom Game page (`82330919-7ed8-4684-bc4a-d6b53cdb5b74`; landscape coordinates, so
   place everything yourself).
2. On each tab, drop each element from the Game tool's palette and tag it at once with the
   attributes the script reads (`data-game-role`, `data-game-place`, ...). On the Start tab use
   the "Fixed in place" items, `dropPaletteItem(page, "palette-image" | "palette-none", 1, at)`; on
   the Correct and Wrong tabs each item shows once (nth 0) and what it adds carries
   `drag-item-correct` or `drag-item-wrong`. Find the new element as the one not there before the
   drop. Keep every word and picture name out of the script: words are text boxes, one whole
   sentence per case (languages inflect), pictures are picture elements whose `img` the script
   reads.
3. Set pictures and boxes (`setPicture`), and fix stacking as an author does: select the element,
   focus the page frame (`window.focus()`), then Ctrl+Shift+[ sends it to the back (] to the
   front); Delete removes it the same way.
4. Type the texts with `typeIntoBox`, on the tab where each box shows, bottom box first (see
   Traps); `typeAll` in the examples takes `[tab, selector, text]`. Boxes that need the smaller style: swap `GameTextMediumCenter-style` (30pt) for
   `GameTextSmallCenter-style` (16pt), as the Format dialog does. A 30pt line holds about 25
   characters on A5 portrait; give every box room for a translation half again as long. Wait
   2.5 s after the last box before leaving the page. Text of two sentences that must each stay
   whole (a winning line) goes as two paragraphs, `"Warm and cosy.\nGood night, Mouse!"`, in a box
   wide enough for the longer sentence half again as long; `typeIntoBox` types `\n` as Enter.
5. Set `data-game-script` on the `.bloom-page` and copy the script into the book folder.

**The script**: plain JS, pointer events on the document for moves (finger and mouse), page
coordinates from `getBoundingClientRect()` divided by the canvas's scale (the editor zooms). Put
its rules in a `<style>` it adds (with `!important` where the book's styles have it) and raise the
Correct and Wrong elements above anything it moves (`z-index` 5000). Give tests a hook (an
attribute set when the game has started, `data-in-bowl` on each counted bean). Use CSS
transitions, not keyframe animations: in a Bloom window that is not in front, an animation stays
on its first frame, so a response animated in from opacity 0 never appears.

**Testing** (`shots` and `verify` in the examples): drive the Play tab with the real mouse; wait
for a dropped piece to stop moving before grabbing it again (it animates). Play every page: right,
wrong, Try Again, Show Answer, each wrong piece, and the most pieces the game allows. Prove saves
stay clean by comparing `window.editablePageBundle.getPageContentForSaveWhenReady()` taken on Start
with one taken mid-game, then reopen the collection while on Play and compare the page in the
`.htm`. Compare with each tag's attributes and the page's classes sorted, and without
`data-fraction-of-page` or `title`/`data-title` (`norm` in the examples; the in-memory copy escapes
the tooltip's line breaks one way, a copy taken in Play the other). The first reopen after a new picture is placed
adds its `data-copyright`/`data-creator`/`data-license`; run `verify` again, and that run must come
back unchanged.

**Screenshots for the review** go in one folder per game: every tab of every page, taken of the
whole window (`page.screenshot()`) so the tab bar and toolbox show which tab it is, with the mouse
moved off the tab bar (a hovered tab label looks active); then each moment of play.

## Generating a picture

`node genImage.mjs <out.png> "<prompt>" [ref ...]` sends the prompt and the reference pictures
(for the style) to OpenRouter, model `google/gemini-nano-banana-3` (about 4 US cents a picture).
It reads the key `OPENROUTER_IMAGES` from the Windows User environment through PowerShell and never
prints it. Give one of the book's illustrations as the reference, say "same illustration style as
the attached picture", ask for a plain white background and no text, and pick colours that
contrast with what will sit on it. Look at the result and regenerate when it is poor. Then cut the
background: `magick in.png -alpha set -fuzz 6% -fill none -draw "color 0,0 floodfill" ... -trim
+repage out.png` (flood from each corner). Record copyright and licence the way Bloom reads them,
as XMP in the file (Bloom copies it into the img's `data-copyright`, `data-creator`,
`data-license` on save): copy the source picture's XMP and put it in a PNG iTXt chunk
`XML:com.adobe.xmp` (PIL `PngInfo.add_itxt`), with the creator saying it was AI-generated from the
book's art. The source XMP is UTF-8: decode it as UTF-8, or the © arrives as "Â©". Bloom reads the
file's XMP again each time the book opens. For a character from the book (Mouse), crop it from
one of the book's pictures and ask for "the mouse in the attached picture exactly as it is drawn
... remove everything else, plain pure white background": the result keeps the book's drawing. A
new scene matches better when the prompt names one book picture as the page to imitate ("a new
page for the same picture book ... flat collage shapes, no realistic detail"). After the flood
fill, look for white enclosed by the drawing (inside a curled tail) and flood it too. Three independent generations can run at once (`&`
and `wait`); a clear prompt usually succeeds the first time.

## Traps

Each of these cost a round of debugging; `bloomGame.mjs` already works around the ones marked (h).

- **A page was not deleted**: right after another page was deleted, Bloom answers `deletePage`
  and keeps the page. (h: `deletePage` repeats it)
- **`pageList/pageMoved` answered OK and the page stayed put**, right after the copies were made.
  Check `pageList/pages` and move again (`build` in `bowlGameExample.mjs`).

- **Game tool shows "This feature requires a Bloom subscription tier of at least Pro"**: the
  collection has no code. Bloom holds the `.bloomCollection` open while the collection is open
  (`sed -i` fails with "Device or resource busy"), so `--quit-bloom`, edit, `--start`.
- **`addPage` answered 200 and added nothing**, on the first add after a newly copied book was
  opened: Bloom runs its page layout update on such a book, and `MergeCurrentPageThenSave`
  silently declines while it runs. `addGamePage` waits up to 2 minutes for the page list and
  then throws; run `add` again (it skips pages that already have an id).
- **`workspace/openCollection` throws "Target page ... has been closed"**: Bloom replaces its
  window; connect again. (h)
- **Clicks on choices time out with "comical canvas intercepts pointer events"** on the Start tab.
  Use `force: true`; the Game tool finds the corner check from the click's position. (h)
- **The Game tool's controls are missing though the Start/Correct/Wrong/Play tabs show**: the
  toolbox is closed, or another tool's section (often Talking Book) is the expanded one. A closed
  toolbox sits at x = window width - 1, so `boundingBox()` alone looks open. (h: `showGameTool`)
- **The "One answer" radio's label "is outside of the viewport"**: click the radio itself. (h)
- **Toolbox shows only "Try it out!" and its toggle is disabled**: the page is on the Play tab.
  Jumping to the page that is already showing reloads it, and it goes back to Play a moment later.
  Leave every page on Start, and do not jump to the page already showing. (h)
- **A Play result vanishes, or Play reverts to Start, right after a tab click**: the Game tool had
  not set the page up yet. Wait until the page's parent has a `drag-activity-*` class. (h:
  `goToPage`)
- **The prompt keeps the template's text** after typing: a canvas element was selected, so the
  click on the header only selected the header's element. (h: `typePrompt` clicks until the box
  has the focus and checks the text)
- **Check does nothing, or a drag misses**: the point is below the window (a portrait page at
  150% is taller than the screen). (h: `zoom`, and `clickCenter` scrolls the button into view)
- **A dragged piece sits a few pixels off its target's box**: the target's dashed border makes it
  bigger; compare centres. (h)
- **`locator.click()` on Try Again fails "element is not visible" though it shows**. Click with
  the mouse at the button's box centre. (h: `clickCenter`) Try Again exists only on the Wrong
  screen; leave the Correct screen with the Start tab.
- **An "English" chip with a gear shows over a choice** after typing the prompt: the header box's
  editing control, not page content. Take screenshots after leaving and returning to the page.
- **A page attribute vanished on save**: Bloom keeps only the page-div attributes listed in
  `attrsToCopy` in `HtmlDom.cs`. Add a new one there (needs a Bloom restart).
- **The last box typed before leaving the page lost its text**: Bloom drops an edit made less
  than about two seconds before the page is left. Wait 2.5 s, then check the `.htm` for every
  text and retype what is missing (`typeAll` in the examples).
- **Typing into a column of boxes made copies of them**: the selected element's context controls
  (Duplicate among them) appear over the middle of the box right under it once the mouse is
  there, and its rotate handle sits over the box right above it. Type boxes bottom first;
  `typeIntoBox` clicks a point of the box that nothing covers. Count the canvas elements before and
  after typing.
- **The Delete key or Ctrl+Shift+[ did nothing** to a selected picture: a click on a picture
  leaves the keyboard focus outside the page's frame. `frame.evaluate(() => window.focus())` first.
- **Delete removed a different element**: the click had not yet selected the one meant, so the
  key deleted the element selected before. Wait for `data-bloom-active="true"` on it first.
- **A game script's `Audio` and `play()` belong to the toolbox frame**: Bloom imports the script
  from there. To watch what plays, wrap `HTMLMediaElement.prototype.play` in the toolbox frame;
  after the first request a sound comes from the cache, so network requests undercount.
- **A box that was just dropped never takes the focus** when clicked: click another element
  (the bowl) first.
- **After switching books, every jump was refused** (the log repeating "the edit tab was not in a
  state to save, so the jump was refused"), with the page frame on `about:blank` or still showing
  the other book's page. Going to the Collections tab and back brings the page. (h: `openBook`
  waits for a page of the new book and does this when none shows)
- **`pageList/pageMoved`** takes `newIndex` one more than the target index in `pageList/pages`.
- **The Talking Book tool wraps text in `audio-sentence` spans** on pages where it is the open
  tool, so search the `.htm` for `>text<`, not `<p>text</p>`.
- **`%TEMP%\SIL\Bloom\Log.txt` mixes several Blooms**; check the collection path in each line.
- After the first reopen, Bloom rewrites the canvas's `data-title` tooltip once (`&#xA;` becomes
  `&amp;#xA;`); it is stable after that. `verify` ignores title attributes.
