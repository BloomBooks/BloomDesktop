# From ActivePresenter to Bloom pages

"Books" is how many of the 243 ActivePresenter books use a question type. **Proven** means that a converted book plays it, and names the book. The attributes
are explained in `make-bloom-game`'s `page-html.md`.

## Page types

| ActivePresenter question | Books | Bloom page | Proven? |
|---|---|---|---|
| Drag-n-Drop, each piece to its place | 157 | Drag Images to Targets, Drag Images to Words, Drag Sound to Word, or Custom Game | **proven** (Cat and Dog, Mayúsculas, Mayor que) |
| the same, letters into the places of a word | in the 157 | a drag page, with letters as pieces | **proven** (Mayor que) |
| the same, with one place and several words | in the 157 | Match Word with Image | **proven** (Mayúsculas) |
| the same, where a target takes only some pieces | 43 | add `data-target-accepts` | **proven** (Cat and Dog) |
| the same, where several places each take any one of several pieces (their `v` lists hold the same pieces) | not counted | the same `data-target-of` on each place, and that id on every piece that fits | **proven** (Mayúsculas) |
| the same, where one place takes several pieces | not counted | add `data-target-holds`. When any n of them are right, set it and `data-target-count` to the same n, so that a wrong piece takes a place | **proven** (currency, Mayúsculas) |
| Drag to make an amount (the author's own logic, no question object) | 15 currency books | Custom Game, `data-target-holds="any"`, a script that adds up | **proven** (currency) |
| Words into the gaps of a sentence | not counted | Custom Game, with a target over each gap (`layouts.md`) | **proven** (Cat and Dog) |
| Multiple Choice, one right answer | 97 | Multiple Choice with Text, or with Pictures | **proven** with text (currency, Cat and Dog, Measure). Pictures: planned |
| the same, with a tool to move, such as a ruler | not counted | add a piece with `data-drop-anywhere` and no target | **proven** (Measure) |
| True/False | 72 | Multiple Choice with Text, two choices | **proven** (Cat and Dog, suma, Mayor que) |
| Sequence, words of one sentence | 44 for all sequences | Order Words | **proven** (Unscramble) |
| Sequence, letters or syllables | in the 44 | Order Words, typed with spaces between them | **proven** (Mayúsculas) |
| Sequence, labels of two words, or punctuation as a label | in the 44 | Order Words, with a no-break space (U+00A0) inside a label and an ordinary space on each side of a comma | **proven** (Mayor que) |
| Sequence, pictures | in the 44 | a drag page with a row of targets | planned |
| Hotspot (tap a place in a picture) | 15 | Multiple Choice with rectangles over the picture as choices. The rectangles show, which gives the places away | planned |
| Multiple Response, several right answers | 11 | Multiple Choice with `data-choice-mode="multiple"` | planned |
| Typed answers, blanks to fill by typing | 6 | Custom Game with a script that puts an `input` on the page (`make-bloom-game`'s `scripts.md`, "Typed answers") | **proven** (suma) |
| A sum to finish with number tiles, drawn from the author's own numbers | not counted | Custom Game with `example-sumWithTiles.js`, one row for each sum | **proven** (suma) |
| Cards or words that speak and judge nothing | the Kreung lessons | a script with `judgesAnswers: false` | planned |
| A menu of levels | not counted | an ordinary page with canvas buttons | **proven** (currency) |

## Settings

| In the original | In Bloom | Proven? |
|---|---|---|
| tries (`e.a`; 187 books limit them) | `allowTriesPerTask` | **proven** |
| Try Again only hides the pop-up, so the player's work stays (every game read so far) | `tryAgainKeepsPlayersWork: true` | **proven** |
| no Show Answer (every game read so far) | `offerShowAnswer: false` | **proven** |
| the player cannot leave before the end | `keepPlayerOnPageUntilFinished: true`. Leave it out when an X or a menu button lets the player leave | **proven** |
| one score or report over several questions | the same `addScoreTo` on each page. A page with several tasks counts each task | **proven** (Cat and Dog, suma) |
| Continue goes back to a menu | `goToPageWhenFinished` | **proven** (currency) |
| shuffled answers or pieces (flag 16 in `e.f`; 152 books) | `shuffleOptions: true`, on Multiple Choice and drag pages. Order Words always shuffles | **proven** (Cat and Dog, Mayúsculas, Mayor que, Measure) |
| restart, for one question | Play again, which a finished page offers | **proven** |
| restart, for the whole game | a canvas button that links to the first page of the score | **proven** (Mayor que, Measure, Cat and Dog, suma) |
| a video that shows a question | a video on the page | **proven** (Mayúsculas) |
| result sounds on the pop-ups | `data-correct-sound`, `data-wrong-sound`. For a question that is silent in the original, set both to `none` | **proven** |

## What a conversion loses

List these in the plan and go on.

- **Decided by John:** the report slide, pass mark and review; a different pop-up after the last try; the "Incomplete" message; the author's words on the buttons.
- **Chosen for Bloom's games:** pressing Check with nothing answered does nothing on a Multiple Choice or drag page that limits tries, where some originals charge a try. On Order Words it still uses a try, as in the originals. After an
  answer, the pieces that were not used are hidden. Play again on one question sets the whole score to zero. The score shows while a question shows, and nothing shows it at the end.
- **Not built:** drawing pages at random from a pool (59 books); a gap that moves with its sentence; animated decorations; a click sound on buttons.

Pages that were drawn at random get a fixed order. Check that no question's picture or words answer the next one.
