---
name: convert-activepresenter-game
description: Convert a Bloom Library book whose games are ActivePresenter widgets into a Bloom book with native Bloom game pages that play the same. Use when asked to convert, replace or rebuild an ActivePresenter, HTML5 widget or "books with widgets" activity as Bloom games, to decode or play an original widget, or to plan or compare such a conversion.
argument-hint: "the book's Bloom Library link or id"
---

# Convert an ActivePresenter game

You are given one book from https://bloomlibrary.org/activities/books-with-widgets. You produce a Bloom book in
which each widget page is replaced by native Bloom game pages. A player who knew the original finds the same
questions, answers, pictures, sounds and number of tries, in Bloom's Play tab and in bloom-player.

Read the `make-bloom-game` skill's `SKILL.md` first. It covers building, playing, looking at and testing the pages.
This skill gives only what a conversion adds.

| Beside this file | What it is |
|---|---|
| `books.md` | what is known about each of the 247 books, and which to convert next. Search it for your book's id |
| `mapping.md` | which Bloom page and setting each ActivePresenter question becomes, and what is lost |
| `unscramble.md` | the worked example: "6: Unscramble the Sentence" decoded, played, planned and built |
| `decoders/` | four Python programs that read a widget's files |
| `playOriginal.mjs` | plays the original widget in a headless browser |
| `makeDerivative.mjs` | makes the new book from the downloaded one, with its lineage and copyright |
| `dropWidgetPages.mjs` | takes the widget pages out of the new book, with Bloom closed |
| `copyPictureCredit.mjs` | gives a JPEG or PNG the copyright and licence of another picture |
| `writePictureCredit.ps1` | writes a copyright and licence into JPEG and PNG files |

## 1. Get the book, and check its licence

1. **Download it**, in a new empty folder outside any repository:

   ```bash
   node ~/.claude/skills/bloom-services/tools.mjs book https://bloomlibrary.org/book/<id>
   ```

   The book arrives in `./.book/<title>/`, a hidden folder, with every widget complete. Copy it out under a name that says
   what it is, such as `original of Unscramble`. This is **the original**. Never change it. The downloader refuses a book over 300 MB, as
   with Las vocales (364 MB). Do not go around that limit: stop and report it.
2. **Check the licence of the book, and of every picture in it**: `license` in its `meta.json`; then
   `grep -o 'data-license="[^"]*"' <book>.htm | sort | uniq -c`; then `grep -a -o 'cc:license[^>]*' <picture>` on each picture file. A widget's own pictures
   state no licence, so compare them by eye with the book's pictures. One picture with `nd` that the game uses, or that shows the same art, stops the conversion as the book's own
   licence would. Market Game says CC BY-NC-SA, but its cover, which shows the same art as the game, says CC BY-NC-ND, so it was stopped.

   | Licence | What it means here |
   |---|---|
   | `cc0`, `cc-by` | Convert it. Keep the credit. |
   | contains `sa` | Convert it. The new book must have the same licence. |
   | contains `nc` | Convert it, for non-commercial use only. The new book must keep that condition. |
   | contains `nd` | Stop and report it. This licence forbids sharing an adapted copy, and a conversion is one. |
   | none, `ask` or `custom` | Stop and report it. Nobody has given permission. |

3. **Choose the collection.** Its Language 1 must be the book's own language, so there is one collection for each
   such language. `make-bloom-game`'s step 3 names John's. The book's other languages can be Language 2 or 3. Never
   change the languages of a collection that another agent's Bloom has open. In a collection for another language, Bloom gives every
   text box that you fill the wrong language, and shows the book's own boxes empty.
   - *To add a language* while no Bloom has the collection open: in the `.bloomCollection` file, copy the block
     `<Language L2="true">` as `<Language L3="true">` with the new name and code, and fill in `Language3Name` and
     `Language3Iso639Code`. As Language 3 it leaves the title pages of the collection's other books alone.
   - *To make a collection for a new language*, write its file as `make-bloom-game`'s step 3 says, or start from the book's own
     `collectionFiles/book.uploadCollectionSettings`, which has the right languages, sign language and front matter. In that copy, give a new `CollectionId`, set `BrandingProjectName` to
     `Default` and add the test `SubscriptionCode`, and take out `DefaultBookTags`. Keep the exact language tag: `es-SV` is not `es`.
     The folder must exist before the next step, which opens it.
4. **Make the new book** in it, with a running Bloom. A copy of the original goes into the collection too, under its folder's name, which Bloom can
   change to its title. The two then look alike, so keep the new book's folder and id that this prints.

   ```bash
   node .claude/skills/convert-activepresenter-game/makeDerivative.mjs <httpPort> \
     "<.bloomCollection file>" "<downloaded book folder>"
   ```

   The new book has its own id, names the original in its lineage, and says on its credits page that it is an
   adaptation. Its pages have new ids, and can be in another order. Find a page by what it holds,
   never by its old id or its number.

5. **Take the widget pages out of the new book at once**, before Bloom shows it in the Edit tab for long, because a widget can freeze Bloom there. Shut your Bloom down, and run:

   ```bash
   node .claude/skills/convert-activepresenter-game/dropWidgetPages.mjs "<new book's folder>"
   ```

   It prints the id of the page before each widget page, which is where the first game page goes. Then start Bloom again. **Never open the original in the Edit tab.**

Nothing in a conversion uploads a book. Publishing one is for John and the book's authors to decide.

Done when the new book opens in Bloom without its widget pages, and its credits page names the original's title, copyright and licence.

## 2. Find out what the original does

Decode it **and** play it. Decoding shows what the author set, and playing shows what the player gets. The currency
game's plan was made by decoding alone. It could not say whether the answers are shuffled, and it guessed wrongly that
CHECK with nothing chosen uses no try.

### Decode

In the downloaded book, the `iframe` of a widget page names the widget's folder, such as `activities/C_L Template 4_v1.02/index.html`. A book
can have several. In that folder, `rlprez.js` holds every slide, object, answer and action, and `resources/` holds the
pictures, sounds and videos (`res_<n>`) and a small picture of each slide (`thumb_<slide id>.jpg`).

```bash
D=.claude/skills/convert-activepresenter-game/decoders
py -I -B         $D/tojson.py "<widget folder>/rlprez.js" rlprez.json
py -I -B         $D/decode.py rlprez.json "<widget folder>/rlprez.js" decoded.txt
py -I -B -X utf8 $D/dump.py rlprez.json dump.txt
```

- **`decoded.txt`** is the one to read first: slides in order, each object's text, and what each click, right answer
  and wrong answer does. Every export holds Timeout, Resume and Review pop-ups that most books never show: only what a
  slide's actions name is used.
- **`dump.txt`** adds each object's place (`rect=[left, top, width, height]` on a slide of 1280 x 720), its picture's
  `res_` number, and the question's raw data. Take the right answers from it, because `decode.py` can name the wrong
  object.
- `py -I -B $D/qprops.py rlprez.json "<part of an object's name>" "<slide name>" 1500` prints one object whole.

In a question's raw data, `e` holds: `a`, the tries; `m`, the points; `f`, flags, where 16 means shuffled; `v`, the
right answer (on a choice question, the right button; on a drop target, the pieces that belong there). On a drop
target, `dd` holds, counting from 0: item 5, how many pieces it takes (-1 for any number); item 7, whether it takes any
piece; item 8, the pieces it takes. Several targets whose `v` holds the same pieces are places that any of those pieces may fill. A slide with `lp` and `rd: true` is drawn at random from a pool.

### Play

```bash
node .claude/skills/convert-activepresenter-game/playOriginal.mjs "<widget folder>" <output folder>
```

This saves the first screen and prints the names of the objects on it. Then write a short script that imports
`openWidget`, as `unscramble.md` does. The comments in `playOriginal.mjs` explain each function. In particular:

- Drop targets have names too, such as `Objetivo Para Soltar_5`, so `drag("Mayúscula", "Objetivo Para Soltar_5")` works. An object with several
  states can change its name when it is dropped. ActivePresenter 9.1 labels a piece by its text, so equal pieces have equal names: take their places from
  `objects()` and drag with `page.mouse`.
- After each step wait about 2.5 seconds before the screenshot, because a slide fades its objects in.
- Close a pop-up with `dismiss("Try Again")`, not `click`: its button bounces while it appears, and the pop-up takes
  every click until it has faded. The pop-up for an empty answer can have a button of its own, such as "Continuar".
- Play from the start at least once. A slide that you jump to can lack what earlier slides set, and a slide of a random
  pool cannot be jumped to: come to it with `playUntil`.

For every question, save a screenshot of each of these, and write down what happened:

- the question as it opens, with two different seeds: what is shuffled?
- the check button with nothing done: does it use a try?
- the check button with only some places filled: does that count as an answer?
- two pieces of the same kind, each in the other's place: is that right too?
- a second piece dropped on a place that already holds one: does it stack, or send the first back?
- a wrong answer, and what Try Again leaves in place;
- the last wrong answer, when the tries are limited;
- the right answer, and where Continue goes;
- every other button: menu, X, restart, sound, video;
- the report after a perfect game. A score below 100 % means a question that no player can see or answer.

To see the original with the pages around it, open the downloaded book in bloom-player with `openBook` from
`make-bloom-game`'s `playerShots.mjs`.

Done when, for every slide, you can say from your own screenshots what the player sees, what counts as right, how many
tries there are, what each sound is for and where the player goes next.

## 3. Write the plan

Write it as a file outside the repository, with these parts:

1. **Slides to pages.** One row for each slide and question: the slide's id, what it is, the Bloom page type, its
   settings, marks or script, and its pictures and sounds, by `mapping.md`. A slide that only says START, or names the
   template, needs no page when the book's own pages say the same.
2. **Words**, in each language of the book, copied from the original with its errors listed. A widget often has fewer
   languages than its book. Where the page needs words that the original lacks, such as an instruction, do not write them yourself: list them in
   the plan and your report, for a speaker of the language to supply or confirm.
3. **Differences.** Everything that will not be the same, each with its reason: decided by John, not built yet, or
   simpler on purpose.
4. **What is missing in Bloom**, and for each whether you will add it (`make-bloom-game`, step 8) or leave it out.

`books.md` says which books have an older plan in `docs/scripted-games/plans/`. Take only the facts of its section 1
from it, and check them by playing: its pages are older than two of John's decisions, and some of its guesses about the
original were wrong.

Done when every slide and every action in `decoded.txt` that a player can reach is in the plan, as a page, a setting or
a difference.

## 4. Build it

Follow `make-bloom-game` from its step 2, in the new book. A conversion adds:

- **Pictures.** Copy them from the downloaded book, never from the new one, because Bloom deletes a widget's folder when
  no page uses it. Name each for what it shows. When a question shows a picture of the story, use the story's file: it
  is larger than the widget's copy, and has its credit.
- **Credit.** A widget's pictures carry no copyright. When the same picture is elsewhere in the book, above all on the
  cover, give yours that credit with `copyPictureCredit.mjs`. A picture's licence can differ from the book's. Otherwise
  write the book's own copyright and licence into the files with `writePictureCredit.ps1`, unless the credits page names another source. Give no
  invented copyright to stock faces and icons: list them in your report. There is no known way to write a credit into a GIF: list those too.
- **Sounds.** Turn `.m4a` into `.mp3` for the book's `audio` folder: `ffmpeg -i res_139.m4a correct.mp3`. A recorded
  instruction goes on the text box that shows its words (`page-html.md`, "A recording on a text box"). Then look for the
  recordings in the published book, because the new book inherits the original's publishing settings, which can drop
  them (`playing-and-tests.md`, "Get the book").
- **Places.** Multiply a slide's numbers by 0.525 for a Device16x9Landscape page. Then move what collides with the title
  bar at the top or the buttons at the bottom right.
- **Words** become text boxes in **every** language of the book. bloom-player shows nothing where the reader's language
  has no text, so a game page is blank for a language that the widget lacked. Give that language the widget's words and
  places with `copyTextToLanguage` in `bloomGame.mjs`, and report it. Fix an original's error only when it is certain,
  and list it.
- **Videos.** Copy them into the book's `video` folder. They start when the page opens, where the original may wait for a play button.
- **The book's own pages** stay. Look at each one in the new book too: its newer layout and the collection's font can cut off a caption. To give the caption more
  room, change the three equal percentages of the page's split, with Bloom closed. Delete or rewrite a page that
  is only about ActivePresenter, and say so in your report.
- **Text about the widget.** Rewrite `summary` in `meta.json`, with Bloom closed. Bloom empties this version's
  acknowledgments when it makes the new book: read the original's in every language, and write back whoever they credit.
  Report a cover that pictures the old game.
- **Licence and copyright.** Leave the licence that Bloom gave the new book. Fill in its own copyright only when whoever
  gave you the work says whose it is.

Done when `make-bloom-game`'s steps 4 to 6 are done for every new page, and the published book has been played with each
language chosen in the player's language menu.

## 5. Compare it with the original

1. Save your screenshots of the original under the names that `playTabShots.mjs` and `playerShots.mjs` use (`1-start`, `2-wrong`, `3-try-again`, `4-last-wrong`,
   `5-right`), so that a loop can make the pairs. Put the original's screenshot of each state beside bloom-player's screenshot of the same state:

   ```bash
   magick montage -label '%t' original-wrong.png bloom-wrong.png -tile 2x -geometry 900x+4+4 compare-wrong.png
   ```

2. Play both with the same moves, one question after another.
3. Write every difference in one table: what the original does, what the Bloom book does, and why. Go through the
   question and its words; the answers and their order; what is right; tries; what Try Again keeps; what shows and sounds
   after each answer; the pictures and what covers them; the end, and where the player goes next.

A difference with no reason is a fault: fix it.

Done when an agent that built neither has looked at the pairs and found no difference that is missing from the table. In
every conversion that did this, it found some.

## 6. Record the result

Report as `make-bloom-game`'s step 9 says, and add the comparison table with its pairs of screenshots, and which
settings, marks, page types and script calls the book used in which player. The lead then adds the book to the table
below, and marks what it proved in `mapping.md`.

## Not yet verified

- **Typed answers with real keys in the Play tab.** They wait for a fix. In bloom-player they are proven.
- **A widget in more than one language.**
- **Books by other tools.** Four of the 247 are not from ActivePresenter, and nothing here fits them.

## Books converted so far

| Book | Id | Features it used | What it taught |
|---|---|---|---|
| Ethiopian Money Game | ZVv1PUGcT5 | Menu with links; Multiple Choice with Text (3 pages); Custom Game with `makeAnAmount.js` (18 pages); `data-target-holds`, `data-target-accepts`; every setting except `shuffleOptions` | One amount is one page, because a number in a sentence cannot change. It was converted without playing the original, so nobody noticed that Level 1 shuffles its answers. It was laid out in Amharic only, so its English words sit in the wrong place. |
| 6: Unscramble the Sentence | yIIwnVLnbE | Order Words; tries; result sounds; a recorded title bar | The template's 30 pt words run off the page. Check the published book, because its recordings can be missing. 17 minutes. |
| 04 - Cat and Dog and the Hats | rtOOF9ET1T | Custom Game with pictures, and with words into gaps; Multiple Choice with Text, and as True/False; `data-target-accepts`; pieces with no target; 1 and 3 tries; `shuffleOptions`; one `addScoreTo` over five pages; no script | Game pages are blank for a language that the widget lacked. Slides of a random pool must be reached by playing. 32 minutes. |
| Mayúsculas y minúsculas | eY3pGsdxXV | 17 pages, no script, in Spanish with sign language videos: Match Word with Image; drag pages; four with `data-target-holds` and `data-target-count`; four with places that share an id; Order Words of syllables; `shuffleOptions`; one score over 17 pages; sounds `none` | The first by an agent with no earlier knowledge. Building took 5 minutes, and looking, fixing and comparing took 35, with three rebuilds for tiles that were too low and words off center: look at one page of each kind first. Two hidden questions made a perfect game score 89 % in the original. |
| Actividad de suma de números hasta de cuatro cifras | YWNw1poRVE | Ten game pages with 14 questions, in Spanish with sign language videos: Custom Game with three scripts (`example-sumWithTiles.js`, and two with typed answers); several rows in `data-game-tasks`; `prepareDraggables`; true or false; tries of 1, 3, 5 and 6; one score that counts tasks | The first with scripts written for it and with typed answers. Its widget froze Bloom's Edit tab every time. Its videos need Chrome. |

Two books were stopped before anything was built: Market Game, for its licence, and Las vocales, for its size (`books.md`).

## What four conversions took

Minutes, from the clock times in the four reports. Steps overlapped, so read them as rough.

| | Unscramble | Cat and Dog | Mayúsculas | Actividad de suma |
|---|---|---|---|---|
| Game pages, scripts | 1, none | 5, none | 17, none | 10, three |
| Reading the brief, starting Bloom | 2 | not given | 16, beside the next steps | not given |
| Making the new book, or trouble with Bloom before building | 3 | 4, with pictures and sounds | under 1 | 8, for the frozen Edit tab |
| Decoding and playing the original, planning | 1 | 7 | 9 | 10 |
| Building the pages | 7 | 8 | 5, then three rebuilds of 3 to 4 | 14 |
| Playing, looking, fixing, comparing, reporting | 7 | 15 | 40 | 24 |
| **Whole conversion** | **17** | **32** | **about an hour** | **52** |

What cost the most, and what to do about it:

1. **Fixing the look after all the pages were built.** Text sizes, tile heights and centering were wrong on every page of a kind at once. Finish and play one page of each kind in both players, then build the rest.
2. **Bloom not working before the building began**: stale packages, a first page that was never added, a frozen Edit tab. `make-bloom-game`'s `traps.md` has each. Check the packages before the first start, and take the widget pages
   out at once.
3. **Faults found only while playing**: pictures over the places to type in, videos that would not play, recordings missing from the published book. The tools and `traps.md` now cover these three, so when something does not answer, look there first.
