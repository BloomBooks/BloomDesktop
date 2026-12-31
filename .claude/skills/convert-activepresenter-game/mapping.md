# From ActivePresenter to Bloom pages

"Books" is how many of the 243 ActivePresenter books use a question type. **Proven** means that a converted book plays it, and names the book. The attributes
are explained in `make-bloom-game`'s `page-html.md`.

## Page types

| ActivePresenter question | Books | Bloom page | Proven? |
|---|---|---|---|
| Drag-n-Drop, each piece to its place | 157 | Drag Images to Targets, Drag Images to Words, Drag Sound to Word, or Custom Game | **proven** (Cat and Dog, Mayúsculas, Mayor que, Wild Cats, Los números) |
| the same, wooden puzzle pieces: a picture on a card with a knob, and its name on a tile with a notch | in the 157 | Drag Images to Targets, with `puzzlePieces` in the list (`make-bloom-game`'s `page-html.md`, "Puzzle pieces") | tried on copies of pages, not yet in a conversion |
| the same, letters into the places of a word | in the 157 | a drag page, with letters as pieces | **proven** (Mayor que) |
| the same, with one place and several words | in the 157 | Match Word with Image | **proven** (Mayúsculas) |
| the same, where a target takes only some pieces | 43 | add `data-target-accepts` | **proven** (Cat and Dog) |
| the same, where several places each take any one of several pieces (their `v` lists hold the same pieces) | not counted | the same `data-target-of` on each place, and that id on every piece that fits | **proven** (Mayúsculas) |
| the same, where one place takes several pieces | not counted | add `data-target-holds`. When any n of them are right, set it and `data-target-count` to the same n, so that a wrong piece takes a place | **proven** (currency, Mayúsculas) |
| Drag to make an amount (the author's own logic, no question object) | 15 currency books | Custom Game, `data-target-holds="any"`, a script that adds up | **proven** (currency) |
| Words into the gaps of a sentence | not counted | Custom Game, with a target over each gap (`layouts.md`) | **proven** (Cat and Dog) |
| Multiple Choice, one right answer | 97 | Multiple Choice with Text, or with Pictures | **proven** with text (eight books) and with pictures (Figuras, Las vocales, Medios) |
| the same, with a tool to move, such as a ruler | not counted | add a piece with `data-drop-anywhere` and no target | **proven** (Measure) |
| True/False | 72 | Multiple Choice with Text, two choices | **proven** (Cat and Dog, suma, Mayor que) |
| Sequence, words of one sentence | 44 for all sequences | Order Words | **proven** (Unscramble) |
| Sequence, letters or syllables | in the 44 | Order Words, typed with spaces between them | **proven** (Mayúsculas) |
| Sequence, labels of two words, or punctuation as a label | in the 44 | Order Words, with a no-break space (U+00A0) inside a label and an ordinary space on each side of a comma | **proven** (Mayor que) |
| Sequence, pictures | in the 44 | a drag page: a row of targets with the numbers **above** them, and the pieces in a row below (`layouts.md`). Numbers between the rows read as labels of the loose pieces. The original's row is always full, and a drop moves the others along; here a place can be empty, and Check then uses a try | **proven** (Egg) |
| Hotspot (tap a place in a picture) | 15 | Multiple Choice with Pictures, each choice a cut-out of the picture over its own place (`layouts.md`, "Words and places that are part of a picture"); over printed words, Multiple Choice with Text. In the original a second tap takes a mark away, and no more marks go on than `tl`: list the missing limit as a difference | **proven** (Figuras) |
| Multiple Response, several right answers | 11 | Multiple Choice with `data-choice-mode="multiple"`. A question of this type with one right answer keeps its tick boxes too | **proven** (Figuras, Los números) |
| Typed answers, blanks to fill by typing | 6 | a drag page with no pieces and `example-typedAnswers.js` (`make-bloom-game`'s `scripts.md`, "Typed answers") | **proven** (suma, Figuras) |
| Choosing from a drop-down list (`k=32`) | 1, or 2 with the list inside a sentence | none yet. Try one Multiple Choice page for each list, or words dragged into gaps | planned |
| Answers that speak when they are chosen | not counted | a recording on each answer. bloom-player also speaks all of them after the question when the page opens | **proven** in bloom-player (Egg) |
| A sum to finish with number tiles, drawn from the author's own numbers | not counted | Custom Game with `example-sumWithTiles.js`, one row for each sum | **proven** (suma) |
| A stopwatch that the player starts and stops (`k=23`) | some Kachok lessons | a script with `judgesAnswers: false` | planned |
| Cards or words that speak and judge nothing | the Kachok lessons | Custom Game with `example-tapToHear.js`, one page for each card; "Play when touched" for pictures and letters | **proven** (Kachok) |
| Answers judged at the first tap, with no Check button | groups 5 and 13, and others not counted | Custom Game with `example-tapTheAnswer.js` | **proven** (Big Fish) |
| Read a word and tap its picture, which then appears in a scene (the author's own logic) | not counted | Custom Game with `example-tapPictureOfWord.js`, one task for each word. It also speaks the word when the text has a recording, which no book has yet | **proven** (five books). `tap-picture-game/` makes such a book from its widget |
| A menu of levels | not counted | an ordinary page with canvas buttons, or the book's own menu page | **proven** (currency, Las vocales) |

## Settings

| In the original | In Bloom | Proven? |
|---|---|---|
| tries (`e.a`; 187 books limit them) | `allowTriesPerTask` | **proven** |
| Try Again only hides the pop-up, so the player's work stays (every game read so far) | `tryAgainKeepsPlayersWork: true` | **proven** |
| no Show Answer (every game read so far) | `offerShowAnswer: false` | **proven** |
| the player cannot leave before the end | `keepPlayerOnPageUntilFinished: true`. bloom-player adds an X that goes back to the menu, so leave out the X or menu button of the original | **proven** |
| one score or report over several questions | the same `addScoreTo` on each page. A page with several tasks counts each task | **proven** in nine books |
| Continue goes back to a menu | `goToPageWhenFinished` | **proven** (currency) |
| shuffled answers or pieces (flag 16 in `e.f`; 152 books) | `shuffleOptions: true`, on Multiple Choice and drag pages. Order Words always shuffles | **proven** in eight books |
| restart, for one question | Play again, which a finished page offers | **proven** |
| restart, for the whole game | a canvas button that links to the first page of the score | **proven** in eight books |
| a video that shows a question | a video on the page | **proven** in eight books |
| a teaching slide, with no question | an ordinary Canvas page | **proven** (suma, Figuras, Aunty's Eyes) |
| result sounds on the pop-ups | `data-correct-sound`, `data-wrong-sound`. For a question that is silent in the original, set both to `none` | **proven** |

## What a conversion loses

List these in the plan and go on.

- **Decided by John:** the report slide, pass mark and review; a different pop-up after the last try; the "Incomplete" message; the author's words on the buttons.
- **Chosen for Bloom's games:** pressing Check with nothing answered does nothing on a Multiple Choice or drag page that limits tries, where some originals charge a try. On Order Words it still uses a try, as in the originals. After an
  answer, the pieces that were not used are hidden. Play again on one question sets the whole score to zero. The score shows while a question shows, and nothing shows it at the end.
- **Not built:** drawing pages at random from a pool (59 books); a video that starts again on Play again, or plays on through Check; a gap that moves with its sentence; animated decorations; a click sound on buttons.

Pages that were drawn at random get a fixed order. Check that no question's picture or words answer the next one.
