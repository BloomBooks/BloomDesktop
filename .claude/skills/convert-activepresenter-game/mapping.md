# From ActivePresenter to Bloom pages

"Books" is how many of the 243 ActivePresenter books use a question type. **Proven** means that a converted book plays it, and names the book. The attributes
are explained in `make-bloom-game`'s `page-html.md`.

## Page types

| ActivePresenter question | Books | Bloom page | Proven? |
|---|---|---|---|
| Drag-n-Drop, each piece to its place | 157 | Drag Images to Targets, Drag Images to Words, Drag Sound to Word, or Custom Game | **proven** with Custom Game (Cat and Dog) |
| the same, where a target takes only some pieces | 43 | add `data-target-accepts` | **proven** (Cat and Dog) |
| the same, where several places each take any one of several pieces (their `v` lists hold the same pieces) | not counted | the same `data-target-of` on each place, and that id on every piece that fits | planned |
| the same, where one place takes several pieces | not counted | add `data-target-holds`; with `data-target-count` when any n of them are right | holding: **proven** (currency). Count: planned |
| Drag to make an amount (the author's own logic, no question object) | 15 currency books | Custom Game, `data-target-holds="any"`, a script that adds up | **proven** (currency) |
| Words into the gaps of a sentence | not counted | Custom Game, with a target over each gap (`layouts.md`) | **proven** (Cat and Dog) |
| Multiple Choice, one right answer | 97 | Multiple Choice with Text, or with Pictures | **proven** with text (currency, Cat and Dog). Pictures: planned |
| True/False | 72 | Multiple Choice with Text, two choices | **proven** (Cat and Dog) |
| Sequence, words of one sentence | 44 for all sequences | Order Words | **proven** (Unscramble) |
| Sequence, pictures or labels | in the 44 | a drag page with a row of targets | planned |
| Hotspot (tap a place in a picture) | 15 | Multiple Choice with rectangles over the picture as choices. The rectangles show, which gives the places away | planned |
| Multiple Response, several right answers | 11 | Multiple Choice with `data-choice-mode="multiple"` | planned |
| Typed answers, blanks to fill by typing | 6 | none: typing is not built | not possible yet |
| Cards or words that speak and judge nothing | the Kreung lessons | a script with `judgesAnswers: false` | planned |
| A menu of levels | not counted | an ordinary page with canvas buttons | **proven** (currency) |

## Settings

| In the original | In Bloom | Proven? |
|---|---|---|
| tries (`e.a`; 187 books limit them) | `allowTriesPerTask` | **proven** |
| Try Again only hides the pop-up, so the player's work stays (every game read so far) | `tryAgainKeepsPlayersWork: true` | **proven** |
| no Show Answer (every game read so far) | `offerShowAnswer: false` | **proven** |
| the player cannot leave before the end | `keepPlayerOnPageUntilFinished: true`. Leave it out when an X or a menu button lets the player leave | **proven** |
| one score or report over several questions | the same `addScoreTo` on each page | **proven** (Cat and Dog) |
| Continue goes back to a menu | `goToPageWhenFinished` | **proven** (currency) |
| shuffled answers or pieces (flag 16 in `e.f`; 152 books) | `shuffleOptions: true`, on Multiple Choice and drag pages. Order Words always shuffles | **proven** (Cat and Dog) |
| restart, for one question | Play again, which a finished page offers | **proven** |
| result sounds on the pop-ups | `data-correct-sound`, `data-wrong-sound` | **proven** |

## What a conversion loses

List these in the plan and go on.

- **Decided by John:** the report slide, pass mark and review; a different pop-up after the last try; the "Incomplete" message; the author's words on the buttons.
- **Being built on 22 December 2026, so check the newest `games-2027` prerelease of bloom-player:**
  - Check with nothing answered will cost no try on a Multiple Choice or drag page that limits tries. Until then it is a wrong answer, and on a page of one try it ends the
    question.
  - A link will be able to start a whole score again. Until then, Play again sets the score to zero but stays on its page, and a link to the first page keeps the old score.
- **Not built:** drawing pages at random from a pool (59 books); typed answers; a gap that moves with its sentence; a piece that can be moved freely on a Multiple Choice page;
  animated decorations; a click sound on buttons.

Pages that were drawn at random get a fixed order. Check that no question's picture or words answer the next one.
