---
name: convert-activepresenter-game
description: Convert a Bloom Library book whose games are ActivePresenter widgets into a Bloom book with native Bloom game pages that play the same. Use when asked to convert, replace or rebuild an ActivePresenter, HTML5 widget or "books with widgets" activity as Bloom games, to decode or play an original widget, or to plan or compare such a conversion.
argument-hint: "the book's Bloom Library link or id"
---

# Convert an ActivePresenter game

You are given one book from https://bloomlibrary.org/activities/books-with-widgets. You produce a Bloom book in
which each widget page is replaced by native Bloom game pages. A player who knew the original finds the same
questions, answers, pictures, sounds and number of tries, in Bloom's Play tab and in bloom-player.

The `make-bloom-game` skill covers everything about building, playing, looking at and testing the pages. Read its
`SKILL.md` first. This skill gives only what a conversion adds.

243 of the 247 books on that web page were made with ActivePresenter. `books.md` lists all of them, with each one's licence, question types and
tries, the order to convert them in, and which have a plan in `docs/scripted-games/plans/` on the `games-2027` branch. From a plan, take section 1 (the
original's facts). Take the pages from step 3 here, because the plans are older than two of John Hatton's decisions (`findings-2.md`, its first two
sections).

| Beside this file | What it does |
|---|---|
| `books.md` | what is known about each book. Search it for your book's id |
| `makeDerivative.mjs` | makes the new book from the downloaded one, with its lineage and copyright |
| `playOriginal.mjs` | plays the original widget in a headless browser |
| `decoders/` | four Python programs that read a widget's files |
| `copyJpegCredit.mjs` | gives a JPEG the copyright and licence of another |
| `unscramble.md` | the worked example: "6: Unscramble the Sentence" decoded, played, planned and built |

## 1. Get the book, and check its licence

1. Download it. In a new empty folder outside any repository:

   ```bash
   node ~/.claude/skills/bloom-services/tools.mjs book https://bloomlibrary.org/book/<id>
   ```

   The book arrives in `./.book/<title>/`, with every widget complete. This is **the original**. Never change it.
2. Read `license` in its `meta.json`, and `data-license` on its pictures.

   | Licence | What it means here |
   |---|---|
   | `cc0`, `cc-by` | Convert it. Keep the credit. |
   | contains `sa` | Convert it. The new book must have the same licence. |
   | contains `nc` | Convert it, for non-commercial use only. The new book must keep that condition. |
   | contains `nd` | Stop. CC BY-NC-ND and CC BY-ND forbid sharing an adapted copy, and a conversion is one. Report it to whoever gave you the book. Six of the 247 are known to be like this; they have `nd` in `books.md`. |
   | none, `ask` or `custom` | Stop and report it. Nobody has given permission. |

3. Make the new book from it in the collection you were given, with a running Bloom (`make-bloom-game` says what to check before you start it):

   ```bash
   node .claude/skills/convert-activepresenter-game/makeDerivative.mjs <httpPort> \
     "<.bloomCollection file>" "<downloaded book folder>"
   ```

   First give the downloaded folder a name that says what it is, such as `original of Unscramble`: a copy of it goes
   into the collection under that name. The new book has its own id, names the original in its lineage, and says
   on its credits page that it is an adaptation. It takes a few seconds. The collection must have the book's languages before its pages are
   filled.

   The new book's pages have new ids, and can be in another order: the Traditional pack moves the title and credits pages to the front. Find the widget
   page by `data-activity="iframe"`, never by its old id or its number.

Nothing in a conversion uploads a book. Publishing one is for John and the book's authors to decide.

Done when the new book opens in Bloom, and its credits page names the original's title, copyright and licence.

## 2. Find out what the original does

Decode it **and** play it. Decoding shows what the author set, and playing shows what the player gets. The currency game's plan
was made by decoding alone. It could not say whether the answers are shuffled, and it guessed that pressing CHECK with nothing
chosen uses no try. Playing the original showed that they are shuffled, and that the press uses one.

### Decode

A widget page has `data-activity="iframe"`, and its `iframe` names the widget's folder, such as
`activities/C_L Template 4_v1.02/index.html`. A book can have several. In that folder:

- `rlprez.js`: every slide, object, answer and action;
- `resources/`: `res_<n>` pictures, sounds and videos, and `thumb_<slide id>.jpg` pictures of the slides;
- `player/rlplayer.js`: ActivePresenter's own code, the same in every book of one version.

The programs in `decoders/` read these files and never run them:

```bash
D=.claude/skills/convert-activepresenter-game/decoders
py -I -B         $D/tojson.py "<widget folder>/rlprez.js" rlprez.json
py -I -B         $D/decode.py rlprez.json "<widget folder>/rlprez.js" decoded.txt
py -I -B -X utf8 $D/dump.py rlprez.json dump.txt
```

- `decoded.txt` is the one to read first: slides in order, each object's text, and what each click, right answer and
  wrong answer does, in words.
- `dump.txt` has what `decoded.txt` lacks: each object's place (`rect=[left, top, width, height]` on a slide of
  1280 x 720), its picture's `res_` number, and the question's raw data. `decode.py` can name the wrong object as the right
  answer of a choice or drag question, so take answers from `dump.txt`.
- `py -I -B $D/qprops.py rlprez.json "<part of an object's name>" "<slide name>" 1500` prints one object whole.

In the raw data of a question, `e` holds: `a`, the tries; `m`, the points; `f`, flags, where 16 means that the answers
are shuffled; `v`, the right answer (on a choice question, the right button; on a drop target, the pieces that belong
there). On a drop target, `dd` holds, counting from 0: item 5, how many pieces it takes (-1 for any number); item 7,
whether it takes any piece; item 8, the pieces it takes. A slide with `lp` and `rd: true` is drawn at random from a pool.

Slides called "Feedback" hold the Correct, Incorrect and Try Again pop-ups. Every export carries all of them, with a
Timeout, a Resume and a Review pop-up that most books never show. Only what a slide's actions name is used.

### Play

```bash
node .claude/skills/convert-activepresenter-game/playOriginal.mjs "<widget folder>" <output folder>
```

This saves the first screen and prints the names of the objects on it. Then write a short script that imports
`openWidget`, as in `unscramble.md`. It gives `click(name)`, `drag(name, onto)`, `goToSlide(id)` (the number after `#` in
`decoded.txt`), `objects()`, `heard()` (sounds played) and `seed`, which fixes the shuffles. A slide fades its objects in: wait
about 2.5 seconds after each step before the screenshot.

Go from the start as a player does at least once, because a slide that you jump to may lack values that an earlier
slide sets. For every question, play and save a screenshot of:

- the question as it opens, twice with different seeds, to see what is shuffled;
- the check button pressed with nothing done;
- a wrong answer, then what Try Again leaves in place;
- the last wrong answer, when the tries are limited;
- the right answer, and where Continue goes;
- every other button: menu, restart, sound, video.

To see the original as a reader does, with the pages around it, open the downloaded book in bloom-player with
`openBook` from `make-bloom-game`'s `playerShots.mjs`. A widget page usually hides the player's arrows
(`data-player-options="{'hideNavigation':true}"`), and the widget has arrows of its own.

Done when, for every slide, you can say from your own screenshots what the player sees, what counts as right, how many
tries there are, what each sound is for and where the player goes next.

## 3. Write the plan

Write it as a file outside the repository, with these parts; `unscramble.md` is one.

1. **Slides to pages.** One row for each slide and question: the slide's id, what it is, the Bloom page type, its settings,
   marks or script, and its pictures and sounds. A slide that only says START or the name of the template needs no page
   when the book's own pages say the same.
2. **Words**, in each language of the book, copied from the original with its errors listed. A widget is often in one
   language only, or was left in English in a translated book.
3. **Differences.** Everything that will not be the same, each with its reason: decided by John, not built yet, or
   simpler on purpose.
4. **What is missing in Bloom**, and for each whether you will add it (`make-bloom-game`, step 8) or leave it out.

### Which page type

"Books" is how many of the 243 ActivePresenter books use the question type. **Proven** means that a finished conversion
plays it.

| ActivePresenter question | Books | Bloom page | Proven? |
|---|---|---|---|
| Drag-n-Drop, each piece to its place | 157 | Drag Images to Targets, Drag Images to Words, Drag Sound to Word | planned |
| the same, where a target takes only some pieces | 43 | add `data-target-accepts` | planned |
| the same, where a target takes several pieces | not counted | add `data-target-holds`; with `data-target-count` when any n of them are right | holding: proven (currency). Count: planned |
| Drag to make an amount (the author's own logic, no question object) | 15 currency books | Custom Game, `data-target-holds="any"`, a script that adds up | **proven** (currency) |
| Multiple Choice, one right answer | 97 | Multiple Choice with Text, or with Pictures | **proven** with text (currency). Pictures: planned |
| True/False | 72 | Multiple Choice with Text, two choices | planned |
| Sequence, words of one sentence | 44 for all sequences | Order Words | **proven** (Unscramble) |
| Sequence, pictures or labels | in the 44 | a drag page with a row of targets | planned |
| Hotspot (tap a place in a picture) | 15 | Multiple Choice with rectangles over the picture as choices. The rectangles show, which gives the places away | planned |
| Multiple Response, several right answers | 11 | Multiple Choice with `data-choice-mode="multiple"` | planned |
| Typed answers, blanks to fill | 6 | none. Typing is not built | not possible yet |
| Cards or words that speak and judge nothing | the Kreung lessons | a script with `judgesAnswers: false` | planned |
| A menu of levels | not counted | an ordinary page with canvas buttons | **proven** (currency) |

### Which settings

| In the original | In Bloom |
|---|---|
| tries (`e.a`; 187 books limit them) | `allowTriesPerTask` |
| Try Again only hides the pop-up, so the player's work stays (every game read so far) | `tryAgainKeepsPlayersWork: true` |
| no Show Answer (every game read so far) | `offerShowAnswer: false` |
| the player cannot turn away before the end | `keepPlayerOnPageUntilFinished: true` |
| one score or report over several questions | the same `addScoreTo` on each page |
| Continue goes back to a menu | `goToPageWhenFinished` |
| shuffled answers (flag 16 in `e.f`; 152 books) | `shuffleOptions: true`, on Multiple Choice and drag pages. Order Words always shuffles |
| restart | Play again, which a finished page offers |
| result sounds on the pop-ups | `data-correct-sound`, `data-wrong-sound` |

Proven by a conversion: tries, Try Again keeping the work, no Show Answer, keeping the player on the page, going back to a menu, and result sounds. Naming
one score is proven, but no converted book was checked with the score showing. `shuffleOptions` is in no converted book yet.

### What a conversion loses

John decided these, so list them in the plan and go on: the report slide, pass mark and review; a different pop-up
after the last try; the "Incomplete" message; the author's words on the buttons.

These are not built, on 22 December 2026: drawing pages at random from a pool (59 books), a gap inside a sentence as a target, a piece that can be moved freely on a
Multiple Choice page, animated decorations, and a click sound on buttons.

Done when every slide and every action in `decoded.txt` that a player can reach is in the plan, as a page, a setting or
a difference.

## 4. Build it

Follow `make-bloom-game` from its step 2, in the new book. A conversion adds:

- **Pictures, sounds and videos come from the original's `resources/`.** Copy them from the downloaded book, never from the
  new one, because Bloom deletes a widget's folder when no page uses it. Give each a name that says what it is: `res_10067_c_6.jpg`
  becomes `children and dog.jpg`. Turn `.m4a` sounds into `.mp3` for the book's `audio` folder:
  `ffmpeg -i res_139.m4a correct.mp3`.
- **Credit for them.** Pictures from a widget carry no copyright of their own. First look for the same picture elsewhere in the book, above all on
  the cover, and copy that file's credit: `node copyJpegCredit.mjs <JPEG with the credit> <JPEG without> <new JPEG>`. A picture's licence can differ from the
  book's: Unscramble is CC0, and its photograph is CC BY. When the book shows the picture nowhere else, write the book's own copyright and licence into the
  file, as `edit-bloom-book` says ("Image Copyright / License Metadata"), unless the credits page names another source. Bloom shows a file's credit on the
  page the next time that the book opens.
- **A recorded instruction** goes on the text box that shows its words (`make-bloom-game`'s `page-html.md`, "A recording on a text box"). A new book inherits
  the original's publishing settings, and those can drop every recording from the published book: `playing-and-tests.md`, "Get the book", says how to see and
  change that.
- **Places.** A Device16x9Landscape page is 672 x 378, and a slide is 1280 x 720. Multiply a slide's numbers by 0.525. Then
  move what collides with Bloom's title bar at the top or its buttons at the bottom right.
- **Words become text boxes**, in every language of the book, each with its place for that language (`page-html.md`, "A place for each language"). Fix an original's error only when it is certain, and list it.
- **Keep the book's other pages, languages and credits.** Delete the widget page only when its replacement plays. Delete or
  rewrite a page that is only about ActivePresenter, such as "The activity on the next page is based on a 'Click & Learn'
  template", and say in your report that you did.
- **Correct what described the widget.** Rewrite `summary` in `meta.json`, with Bloom closed. When the cover pictures the old game, say so in your report. The
  original's branding, its back cover text and its bookshelf tag go by themselves, because they come from its own subscription.
- **The licence.** Bloom gives the new book the original's licence. Leave it, and fill in the new book's own copyright only when
  whoever gave you the work says whose it is.

Done when `make-bloom-game`'s steps 4 to 6 are done for every new page.

## 5. Compare it with the original

1. Put the original's screenshot of each state beside bloom-player's screenshot of the same state:

   ```bash
   magick montage -label '%t' original-wrong.png bloom-wrong.png -tile 2x -geometry 900x+4+4 compare-wrong.png
   ```

2. Play both with the same moves, one question after another: the same wrong answer, the same number of tries, the same
   right answer, the same way out.
3. Look for each of these: the question and its words; which answers there are and their order; what is right; tries;
   what Try Again keeps; what shows and sounds after each answer; pictures, their size and what covers them; what the
   player can do at the end; where they go next.

Write every difference in one table: what the original does, what the Bloom book does, and why. A difference with no
reason is a fault: fix it.

Done when an agent that built neither has looked at the pairs and found no difference that is missing from the table.

## 6. Record the result

Report as `make-bloom-game`'s step 9 says, and add:

- the comparison table, and the folder with the pairs of screenshots;
- which settings, marks, page types and script calls the book used, and in which player each was played;
- what you added to Bloom or bloom-player, or what the book would have needed;
- what this skill or a decoder got wrong or left out.

The lead adds the book to the table below, and changes "planned" to "proven" above.

## Not yet verified

- **Original videos** in a converted book.
- **`copyJpegCredit.mjs` for a PNG.** It reads JPEG only.
- **`playOriginal.mjs` on more widgets.** It has played two: exports from ActivePresenter 9.3 (Unscramble) and the currency game.
  Dragging was tried on Unscramble only.
- **The reading of `dd` and of random pools** comes from an earlier survey that read `rlplayer.js`. Nobody has checked them by play.
- **Books by other tools.** Four of the 247 are not from ActivePresenter, and nothing here fits them.

## Books converted so far

| Book | Id | Features it used | What it taught |
|---|---|---|---|
| Ethiopian Money Game | ZVv1PUGcT5 | Menu page with links; Multiple Choice with Text (3 pages); Custom Game with `makeAnAmount.js` (18 pages); `data-target-holds`, `data-target-accepts`; `allowTriesPerTask`, `tryAgainKeepsPlayersWork`, `offerShowAnswer`, `addScoreTo`, `keepPlayerOnPageUntilFinished`, `goToPageWhenFinished` | One amount is one page, because a number in a sentence cannot change. A script that judges must return `removeWhatCheckShowed`. It was converted without playing the original, so nobody noticed that Level 1 shuffles its answers. It was laid out in Amharic only, so its English words sit in the wrong place. |
| 6: Unscramble the Sentence | yIIwnVLnbE | Order Words; `allowTriesPerTask`, `offerShowAnswer`, `keepPlayerOnPageUntilFinished`; result sounds; Correct and Wrong words and pictures; a recorded title bar | The template's 30 pt words run off the page. Check the published book and not only its folder, because its recordings can be missing. The build took 7 minutes of a 17-minute conversion. |
