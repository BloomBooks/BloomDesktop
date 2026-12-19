# What the second round of plans showed about `design.md`

## 19 December 2026, later: the eight plans against Bloom's own drag games and John's first principle

John: "a game without a script is better than a game with a script." All eight plans assumed the
old `design.md` §2.7, under which Bloom's drag code did not run on a scripted page, so every drag
question got its own script. The new §2.7 (proposed) lets Bloom's drag code run everywhere, and adds
marked elements for what it lacks. Counted below: how many game pages of each plan (after the pages
decision above) a person can set up with the Game tool and no script.

Two conditions hold for every count. First, the design's page settings that are not about a
script (a limit on tries, a shared score, keeping the player on the page, where Next goes) must
apply to the Game tool's own pages, with controls (§2.7, item 1). John decided on 19 December 2026
that they will, with the controls in a collapsed "Advanced" part of the Game tool, as will the four
marked elements of §2.7, item 3. Today those pages have none of them. Second, the Multiple Choice page types exist only on this branch, from the prototype commits
of BL-17472, and not on master.

| Plan | Game pages with no script | What a page gets with no script | What still needs a script, and whether it drags |
|---|---|---|---|
| `currency.md` | 1 of 4 (3 of 6 if level 1 is split) | Level 1's "how much is this pile?" is a choice of one number: a Multiple Choice page per pile. | Levels 2 to 4: the amount comes from the row and the answer is a sum of note values. A script judges it with `host.findPiecesOn`; the notes drag by Bloom onto a table that holds several (`data-target-holds`), so no dragging code. Sorting level 1's pile freely needs `data-drop-anywhere`. |
| `suma.md` | 0 of 9 | Nothing whole: every page draws its grid from the row's numbers. | All. The drag pages (8, 11, 13) make their digit tiles and drop places from the values and call `host.prepareDraggables()`, so Bloom drags them: no dragging code. Typing, "is it right?" and the pyramids are scripts without dragging. |
| `mayor-menor.md` | 10 of 10 | Pages 7, 8, 10, 13 and the four word pages are Drag Images to Targets or Drag Letters to Targets (distractors with "Part of the right answer" off); page 9 is a Multiple Choice page with two choices; page 12 is Order Words if its labels are written as the words of one sentence. | Nothing, though the play, pause and replay pictures under the video become the video's own controls. |
| `kreung-read-decodable-words.md` | 1 of 2 | The grid of words is a page whose words play their recordings when tapped, as drag pages already do for text (`playAudioOfTarget`), once a Game tool page can have no Check (§4.17 as a setting). | The word cards, one word at a time from the lesson's data page, need a script; no dragging. |
| `match-audio-and-word.md` | 29 of 29 | The 25 vowel questions are Multiple Choice with Pictures; 38b's two are Drag Images to Targets with distractors; 38c is Order Words ("A E I O U"); 38d, the template's own game, is Drag Sound to Word, whose pieces already play their recording when grabbed. | Nothing. |
| `unscramble-the-sentence.md` | 2 of 2 | Order Words does the whole game: it cuts the sentence at spaces, shuffles the words, lets the player move a word with the others moving aside, and compares the order. | Nothing. |
| `cat-and-dog-hats.md` | 5 of 5 | The hats page is Drag Images to Targets with the wrong hats' "Part of the right answer" off (with `data-target-accepts`, Cat's head takes only Cat's hats); the three questions are Multiple Choice pages; the words page is Drag Images to Words with targets placed over the gaps (or, with §2.8, gaps in the text). | Nothing. |
| `market-game.md` | 0 of 2 as planned (10 of 10 as one-word pages) | One page per word is a Multiple Choice with Pictures page: the word with its recording, and the seven produce pictures. | The produce that fills the table word by word, and the Play and quit buttons, need a script; no dragging. Giving those up makes every page scriptless. |

In whole games: four of the eight need no script at all (Mayor que menor que, "Las vocales" with
template 4, Unscramble the Sentence, Cat and Dog and the Hats); two need scripts that do no
dragging of their own (the money game and the addition game, for sums and grids drawn from numbers);
two have no dragging (Kreung, Market Game). None of the eight still needs its own dragging code,
provided Bloom adds the four marked elements of §2.7, item 3, and `host.prepareDraggables()`.
Without them, the money game (several notes on one table, a pile sorted freely) and the addition
game (tiles made from the row's digits) would.

## 19 December 2026: what John's decision after the mockups changes in the eight plans

John decided, after `later-rows-mockups.html`, that a task with its own pictures, text, recordings
or video is a page of its own, and that such pages add to one score. A row of the task table now
holds values, mostly numbers, and names no elements of the page (`design.md` §1.2, §2.2, §2.3;
the proposals for a set of such pages are §4.19). The eight plans are not rewritten; this says how
each would change. Page counts are of game pages.

| Plan | Game pages before → after | What gets simpler | What gets harder |
|---|---|---|---|
| `currency.md` (Ethiopian Money Game) | 4 → 4, or 6 | Level 1's three questions each showed its own pile of coin pictures. Kept as one page, the row instead gives the pile as numbers (how many of each note) and the script draws the notes from the money data page (§2.5), which is the math use the table is for. Levels 2 to 4 are unchanged. | Drawing the pile moves into the script, and the author no longer places the coins by hand. The other way, three pages for level 1, keeps the author's piles and needs the pages of one score to be shuffled (§4.19), as the level's rows were. |
| `suma.md` (Luis Reyes, addition) | 7 → 9 | Most pages have rows that differ only in their sums, with one sign language clip for the whole page, so they keep their rows; the clip no longer has to be named by every row to be restarted (§2.3 now restarts every video of the page). | Page 15's three pyramids each had their own picture, text and clip, so it becomes three pages, each with a copy of the instruction and of the Correct and Wrong tabs. |
| `mayor-menor.md` (Luis Reyes, greater and less) | 7 → 10 | Page 11's four words each had their own instruction, symbol, video, tiles and targets, listed in four rows of `showElements`; as four pages there are no ids to list and each word's tiles and targets are simply on its page. | Three more pages carry the same Correct and Wrong tabs, the same video buttons and, for MAYOR, MENOR and IGUAL, the same instruction, which §4.19's keeping-the-same must cover. |
| `kreung-read-decodable-words.md` | 2 → 2 | Nothing changes: the word cards draw the lesson's words from a data page (§2.5) and no row names elements. | Nothing. |
| `match-audio-and-word.md` ("Las vocales", template 4) | 8 → 29 | Each vowel page's five questions (23 elements stacked at one place) become five pages that an author and a translator see one by one, and page 38b's two questions become two pages. The template copied by an author is a page of one question, and adding a question is Duplicate Page. | 25 pages for the five vowels, each carrying the question text where it has one, the Correct and Wrong tabs and the setting that keeps the player on the page; FUDIPES's book grows from 41 to about 62 pages, and the thumbnails get long. |
| `unscramble-the-sentence.md` (template 6) | 1 → 2 | The two sentences, each with its own picture, become two pages; nothing is hidden from the translator, who now sees the second sentence. | The two pages carry the same instruction and result screens. |
| `cat-and-dog-hats.md` | 3 → 5 | Page 16c's three questions become three pages, so a translator sees all of them, which was the plan's main burden (its §6.10). Their order can be random again across the four pool questions (16c's three and the words page), which the plan had lost (its §6.6), if a score can shuffle only some of its pages (§4.19, open). | Five pages carry the same Correct and Wrong tabs and sounds, which the plan already wanted shared (its §6.5) and which §4.19 now proposes Bloom keep the same. |
| `market-game.md` | 2 → 10, or 2 | Each word has its own text box and recording, so each word becomes its own page; or, kept as two pages, the words go on a data page as things (§2.5) and each row names its word by value, which keeps the rows as values. | As ten pages, the produce earned on earlier words must show on later pages, so memory must span the pages of a score (§4.19 proposes that `keepAcrossTasks` does). As two pages, the words leave the game page for a data page. |

**Burdens that disappear.**
- Reaching the elements of later rows in the editor: nothing is hidden on any page, so neither an
  author nor a translator needs a chooser (`cat-and-dog-hats.md` §6.10, the burden that two plans
  called their heaviest).
- Translating later rows: every question's text is on a page of its own, which a translator pages
  through as in any book.
- Keeping the lists in `showElements` right when an element is duplicated or deleted, and the
  question of how to model which elements belong to which task (`elements-of-a-task.md`).
- `startGame`'s fourth argument and the special case of a video named by every row so that it
  restarts.

**Burdens that appear.**
- Many more pages: "Las vocales" goes from 8 game pages to 29. An author pages past them, and a
  reader who is not kept on a page pages through them.
- Keeping repeated parts the same across the pages of a score: the result screens and their
  sounds, the instruction, the settings. Each plan above that splits a page repeats these on
  every new page. §4.19 proposes that Bloom keep the settings and the Correct and Wrong tabs the
  same across a score, and that shared text use `data-book`, which is not yet checked on game pages.
- Shuffling and stopping across pages, which Bloom does not do today: needed by Cat and Dog, by
  the currency plan's level 1 if split, and by any game that drew questions at random from a pool
  of slides with their own pictures.
- Memory across pages, for a game whose later questions show what earlier ones earned (Market
  Game as ten pages).
- Play again and keeping the player on the page must read across the whole set (§4.19).

Five agents each surveyed one real game from Bloom Library and planned it against `design.md`
as revised for John's decisions of 19 December 2026. The agents did not read `requirements.md`,
the first round's plans or `findings.md`. The plans:

- `kreung-read-decodable-words.md`: "read decodable words", the activity that ian_hodgson's Kreung
  (`xkk`) literacy lessons repeat in every lesson, read in lessons 1.2 and 1.3
  (https://bloomlibrary.org/book/CRmpptrygY, https://bloomlibrary.org/book/wVnst3Tzrp)
- `match-audio-and-word.md`: Click & Learn template 4, "Match Audio and Word"
  (https://bloomlibrary.org/book/alohaoxPSI), and the book that FUDIPES made from it, "Las
  vocales" (https://bloomlibrary.org/book/zTCUQpPDna)
- `unscramble-the-sentence.md`: Click & Learn template 6, "Unscramble the Sentence"
  (https://bloomlibrary.org/book/yIIwnVLnbE)
- `cat-and-dog-hats.md`: the activity of "04 - Cat and Dog and the Hats"
  (https://bloomlibrary.org/book/rtOOF9ET1T) with its Adzera translation "Tupum da Iyam da Kep
  Iru'run" (https://bloomlibrary.org/book/3lrWWWsDAQ)
- `market-game.md`: "Market Game" (https://bloomlibrary.org/book/TO6HT6Nj4A)

`design.md` as these plans tested it is the current file. The first round's version is
`design-as-first-tested.md`, and `findings.md` cites that version's section numbers. Every change
below is a proposal for `design.md`.

## Why these five

The brief suggested the five, and I kept all of them, because each tests something the first
three games did not: data that many pages and books share (Kreung), what an author changes in a
template (template 4 and "Las vocales"), text that a game cuts up (template 6), a game made of
the story's own pictures and words (Cat and Dog), and tasks drawn at random (the fifth).

The fifth did not test what it was chosen for. The brief said to search the `rlprez.js` of
Numberline game, Tables of Multiplication, Math Logic Puzzles and Market Game for `Math.random`,
take one that uses it, and take Market Game if none did. None of the four uses `Math.random`, so
Market Game was planned. Its planner then found that it is not a math game at all: its
`meta.json` summary is "Read the word and find the correct picture", and it has no arithmetic and
nothing random.

After that, I looked at the four games' data myself for ActivePresenter's own way of drawing at
random, which needs no script: question pools, which the runtime draws from with its shuffle
function `_s`. **Tables of Multiplication does draw its tasks at random.** Its `pools` has six
pools of hand-typed questions ("2 x 5 =", "3 x 5 =", …), five of 8 slides and one of 16. Each level
plays 8 or 10 slides marked `rd: true` that draw from one pool: five levels play their 8 questions
in a random order, and one draws 10 of its 16. Math Logic Puzzles has one pool of 3 slides;
Numberline game and Market Game have none. I did not plan Tables of Multiplication. What it shows
is enough for these findings: the random tasks of these EFL games are the author's own typed rows,
played in a random order or drawn N at a time, which `shuffleTasks` and `stopAfterTasks` (§2.1)
already carry. The Cat and Dog activity draws its four questions the same way. No game on Bloom
Library that any survey has read computes a task's values at run time; only Alpha Tiles does.

## How the plans were checked

I checked a sample of each plan's claims against the decoded data. All of them held.

- **Kreung:** lesson 1.2 has 16 word cards and a grid of 16 cells, each card's picture and
  recording paired with a grid cell (`scripts2\kreung\l12-map.txt`); lesson 1.3 has 15.
- **Template 4 and "Las vocales":** the per-vowel widgets `Las vocalaes Va` and `Las vocalaes Ve2`
  each have 5 questions, all with `maxAttempts=1`, and no `playAudio` action at all. The
  template's drag question has `maxAttempts=2` and its tiles keep the template's names (`cat`,
  …). The keyed radio buttons per slide are as the plan lists them.
- **Unscramble:** slide 2's Sequence Question has `maxAttempts=2 points=1` and seven Answer Labels
  "The", "children", "are", "playing", "with", "their", "dog.", with the capital and the full stop
  on their words. Its Wrong handler shows "Incorrect Feedback" when the tries are used up and
  "Try Again Feedback" before.
- **Cat and Dog:** in the 2025 English and the Adzera widgets the hats question has
  `maxAttempts=1` and flags 1 (no shuffle); in the older English widget it has 3 tries and flags
  17 (bit 16 shuffles). The Adzera buttons are translated ("Watsuar" for Check, "Watip
  waintsa'!" for Try Again), but "Continue", "Resume", "Restart", "Previous" and "Next" on the
  feedback and navigation slides are still English.
- **Market Game:** `pools` is empty, and each word's handlers compare the variable `Fruit` with
  the word typed into them (`IF $Fruit == 'Banana'`).

The plans correct the inventory and the brief in four places:

- **The Click & Learn folder numbers do not match the book numbers.** "4: Match Audio and Word"
  holds `C_L Template 7_v1.0`, "6: Unscramble the Sentence" holds `C_L Template 4_v1.02`, and
  "7: Sign language Example" holds `C_L Template 6_v1.0`. The games inside match the book titles.
- **Only one slide of "Las vocales" comes from template 4:** slide #1051 of the review widget
  `Las vocalaes`. The five per-vowel widgets come from the same EFL project ("LinguaBits") but
  are multiple-choice questions. The inventory's overlap of files is with that one slide and the
  shared runtime.
- **Five translations of Cat and Dog and the Hats carry the older English widget unchanged.**
  The Somali, Seychelles Creole, Tongan, Omwunra-Toqura and Telugu-script books have all 80 of the
  older widget's files byte for byte, so their readers get an all-English activity whose English
  recordings start by themselves.
- **Market Game is a reading game, not math** (above).

## Does the design support each game as written?

**Kreung "read decodable words": yes, by using none of the design's answer machinery.** The
activity has no questions. The player steps through one word per card with two arrows, taps a
card to hear the word, and ends on a grid of all the lesson's words, each of which plays when
tapped. The plan is an ordinary title page, a card page whose whole deck is one task with an empty
row, and a grid page that also holds the words as things (§2.5). It works because nothing forbids
a script that never reports; but such a page never finishes (§4.11), its saved record counts
nothing, and `finishPage` would stop the grid's words from playing. Lost: the first card's back
arrow to the title (no call turns back a page) and the English "Resume Presentation" offer.

The comparison of two lessons answers what this game was chosen for. Lessons 1.2 and 1.3 are one
ActivePresenter project with the words replaced: the scripts, layout, arrow and bar pictures and
both Khmer instruction texts are identical in 1.2, 1.3, 1.4 and 1.12; only the words, their
recordings and their number change (16, 15, and 24 over two grids in 1.12). No lesson's words are a
superset of another's, and no word is shared among 1.2, 1.3, 1.4 and 1.12. So the data that would
be entered once is the game, and the data entered per lesson is one list of words with recordings.
That list is already used twice in the original (cards and grid, each with its own copy of every
recording) and again in the lesson's "write decodable words" widget, with the same pictures.
Lesson 1.4 also carries a copying error: one card's edge plays lesson 1.2's recording of a
different word.

**Template 4 and "Las vocales": every question plays; the reports and the restart do not.** Each
per-vowel widget becomes one choose-one-of-three game page with five rows, each row's sign video
and pictures being elements of that row (§2.3). The review widget becomes three game pages that add
to one score. Lost: the report slides, the restart button on the end slides, and the different
result sounds of two questions that land on one page. FUDIPES's copy of the template maps exactly
onto edits of page elements, with no change to rows, values or settings. They changed pictures
and texts only: the key is byte for byte the template's, the tiles are still named `cat`, `hat`,
…, and tapping a handshape still plays the template's English "cat", "hat" recordings. The
template itself needs one addition: a tile that speaks its word when tapped has no host call that
plays it.

**Unscramble the Sentence: yes, with one addition.** One script, one row with no values, and
existing settings (`tryAgainKeepsPlayersWork` true, `allowTriesPerTask` 2, `offerShowAnswer`
false). The sentence is ordinary text in one text box, which a translator translates like any
text, and the script cuts it into tiles and shuffles them. The addition: no host call returns a
text box's text in the player's language, so the plan assumes `host.readTextOf`. Lost: the X button
that restarts the activity. Changed: two tiles with the same word become interchangeable (the
original compares objects, not text), and the sentence shows in its right order on every tab
other than Play and in a PDF (§1.3).

**Cat and Dog and the Hats: every question plays; the story's text cannot be reused.** Three game
pages (the hats on a drag script, three choice questions as shuffled rows of one page, the
drag-words question on the drag script), between two ordinary pages, adding to one score. The
game pages show the story's own picture files and can play a story page's whole recording through
§2.5. They cannot take a story sentence, cut words out of it, and leave gaps that each translator
places: a row holds no text (§2.2), a slot holds numbers only (§2.4), and a thing gives a whole text
box. So the translator still retypes the question sentences, as the Adzera translator did inside
ActivePresenter (a fresh translation whose answer words are not all in the Adzera story, with the
glottal stop spelled differently). Lost: the random order across kinds of question
(`shuffleTasks` works within one page), the rule that Cat's head takes only Cat's hats, the
Replay button and the animated decorations. The decided losses also apply here: one Wrong
screen, Bloom's button words and no "Incomplete" message.

**Market Game: yes, with changes.** Two game pages of five rows each, no Check button, no result
screens, a wrong tap reported with `playerMovedWrong`. The design cannot easily keep the results
of earlier tasks on screen: the produce placed on the market table must stay there for the next
words, but Bloom puts the page back after every task (§4.10) and tells the script nothing about
the tasks already played. The script rebuilds the table from its own memory and guesses when a new
run has begun. Lost: the restart buttons; changed: Bloom resumes an unfinished page where the
original always starts afresh.

## Changes to the design that the plans needed, most important first

Where a change was also found in the first round, the item says so, with the number of the item
in `findings.md`.

1. **A script must be able to work with the words of the page.** Needed by Unscramble and Cat and
   Dog, and by any game whose content is text rather than numbers; all three first-round games
   were about numbers. New in this round. The parts:
   - a host call that returns a text box's plain text in the language the page shows
     (Unscramble assumed `host.readTextOf`);
   - a rule for cutting a text into pieces that every game shares, including languages written
     without spaces (Unscramble proposes `|` marks or the zero-width space, or Bloom using
     `Intl.Segmenter`), and whether marks are hidden outside Play;
   - a gap inside a translated sentence that is a drop target, placed per language by the
     translator as a slot is (§2.4), so that nobody positions targets over gaps by hand;
   - a way to take a sentence and its words from a story page, so that the questions follow the
     story's own text in every translation (Cat and Dog offers marking answer words in the story
     text, or showing a live copy of another page's text box).

   "A row holds no words" still holds: the words stay in text boxes that translators translate.
   What changes is that a script may read them.

2. **A game page that judges nothing.** Needed by Kreung (flash cards and a word grid), and by
   the start and end slides of Cat and Dog, Market Game and template 4, whose buttons (Replay,
   restart, decorations that animate) have no home. New. *Recommendation:* `WhatGameNeeds` can
   say that the script judges nothing; Bloom then shows no buttons and no result screens, keeps
   passing moves to the script after the page is finished, and records the page as visited, or
   finished when the script calls `finishPage`.

3. **Reaching the elements of later rows in the editor.** Open in §2.3 since the first draft; the
   first round did not press it. Template 4 calls it the plan's worst burden: a per-vowel page
   stacks about 23 row elements in a few places, and making the next vowel's page, as FUDIPES did
   four times, means replacing pictures and videos that the author cannot see. Cat and Dog finds
   it sharper for a translator, who must find and translate the text of rows 2 and 3. Market Game
   and Unscramble meet it too. See question 3.

4. **Recordings and sounds on a game page.** Needed by four plans; partly found in the first round
   (item 15, video controls; item 7, result sounds).
   - Whether bloom-player's narration reads a game page's recorded text boxes by itself. On the
     template 4 page it would read the answers aloud; on the Kreung grid, all 16 words (Kreung,
     template 4, Unscramble). *Recommendation:* it does not; only the script plays recordings.
   - A call that plays a sound belonging to an element or a file of the book, under Bloom's
     one-sound-at-a-time rule (template 4's speaking tiles, Market Game's own sounds). Template 4
     prefers that a tile name the text box whose recording it plays, so that translating means
     recording the words.
   - A recording that plays when each task starts, such as an instruction (template 4,
     Unscramble).
   - Bloom stops any recording when a task ends or the page is left (Kreung, Unscramble, Market
     Game), and waits for what the script plays after a right answer before it moves on (Market
     Game: a recording of up to 7.2 s against a fixed two-second pause).
   - Controls on a row's video: whether the player can pause and replay it, whether its taps reach
     the script, whether it stops when a result shows (template 4; first round item 15).

5. **Things whose value is a name, with a video, and value kinds for strings.** Needed by Kreung,
   template 4, Cat and Dog and Market Game. New. A thing's value is a number (§2.5), which fits
   coins and not words or story pages: the plans numbered words 1 to N, so inserting one means
   renumbering by hand, and used a page number as an id. `ValueKind` has no string, although
   `setGame` allows strings, so a page cannot tell a script which kind to read, which file to play
   or which page to go to. *Recommendation:* a thing's value may be a name; `ValueKind` gains
   `"string"`, and perhaps `"fileName"` and `"pageId"`, which Bloom can check; `Thing` gains its
   first video; and a value kind holds a list of thing values.

6. **Moving within a page's tasks, and starting a page again.** Needed by Kreung (step back to
   the last word), Market Game (a screen that keeps earlier tasks' results), and every game with a
   restart button (Unscramble, Market Game, Cat and Dog, template 4; also the Reyes games of the
   first round). New, apart from the restart, which the first round listed as unsupported. The
   parts:
   - `startGame` is told which rows this run has already played, so that a script can draw what
     earlier tasks left without keeping its own record;
   - a way to start a page again from its first task with no tries used (see question 4);
   - a call to turn back a page (`goToPreviousPage`), for a back arrow on a page's first task;
   - whether `host.goToPage` works while `keepPlayerOnPageUntilFinished` holds (Market Game's
     quit button), and what is recorded for a page left that way.

7. **Shared content across pages and books.** Kreung's lessons are 15 or more books with one game
   and different words, and Cat and Dog's result screens repeat on three pages per episode and in
   every episode. The design does not say where a script file lives, whether a game page copied
   into another book or made from a template brings its script, or how a series keeps one copy.
   The first round found the result screens (item 14). *Recommendation:* say that a copied game
   page brings its script and settings, and let pages take their Correct and Wrong content from a
   page of shared data.

8. **The drag key, in more detail** (§2.7, which the first round's item 5 created).
   - Which tiles a target accepts at all, apart from which is right: Cat's head takes only Cat's
     hats (Cat and Dog).
   - How a target that takes no tile, and a tile that no target takes, are written (template 4).
   - Whether the Game tool's pairing of tiles with targets works on a scripted page (template 4).
   - Where a choose-one question's key lives: an attribute on the right option or a row value
     (template 4).
   - That a text's own order can be the key, for a game that reorders it (Unscramble).

9. **A page without result screens, in detail.** `showResultScreens` false (§2.1) does not say
   whether the right and wrong sounds still play, what "whenPlayerPressesNext" shows with no
   screen, or what shows when the page is finished (Market Game). New.

10. **What a page shows outside Play.** Unscramble's sentence shows in its right order on the Edit
    tab and in a PDF; Kreung's cards, which the script fills from things, show empty. The first
    round found the empty case (item 16). *Recommendation:* a way to mark an element as hidden
    outside Play while the Edit tab still shows it to the author, and a way to show a thing in a
    role's element outside Play.

11. **Smaller gaps:**
    - When Check is enabled if every arrangement is a complete answer (seven tiles in any order).
      Unscramble assumed "after the first move". New, and the only strain on John's Check
      decision in this round.
    - Shuffling the order of pages that add to one score, for questions drawn in a random order
      across kinds (Cat and Dog).
    - Result sounds per row (template 4, Cat and Dog's "no more chances" sound); the first round
      found per-question sounds (item 7) and solved them with a page each.
    - A sound when Bloom's buttons are pressed (Cat and Dog; first round, the currency games).
    - A missing `data-game-tasks` means one row with no values (Unscramble).
    - A script looks for a role among the row's elements first (Unscramble).
    - "An element that no row names" means no row's `showElements` (Market Game).
    - Bloom shows the row's elements and calls `startGame` with no paint between, so that an
      element the script holds back does not flash (Market Game).
    - In Play no text box is editable (Kreung).
    - `playRecordingOf` plays a copy or clone of a thing's text box (Kreung), and plays one
      sentence of a box recorded sentence by sentence (Cat and Dog).
    - Where a script's style comes from, and who handles script-made text that does not fit
      (Unscramble).
    - A script may shuffle within a task, and a fresh start shuffles again (Unscramble).
    - A row's video is made with the Sign Language tool, and a version in another sign language
      replaces it (template 4).
    - A picture element may use a picture file of another page of the book (Cat and Dog).
    - `keepPlayerOnPageUntilFinished` holds from the page's first moment, where template 4's
      original let the player leave from its start slide.

## Behaviors that no plan could support

| Behavior | Game | Why |
|---|---|---|
| A button that restarts the whole activity (X, Replay, restart on the end slide) | Unscramble, Cat and Dog, Market Game, template 4 | no call starts a page again; an ordinary page has no button that goes to a page |
| A report per widget: right out of total, score, percentage | "Las vocales" | no report (§4.11, §4.13; decided by John) |
| Cat's head accepts only Cat's hats | Cat and Dog | §2.7 says which tile is right, not which tiles a target takes |
| Questions of different kinds drawn in a random order | Cat and Dog | `shuffleTasks` works within one page, and each kind is a page |
| Decorations that animate when tapped, on the start and end slides | Cat and Dog | an ordinary page runs no script, and a game page needs a task |
| A tile that speaks its word when tapped | template 4 | no host call plays a sound of an element |
| The instruction recording plays when the question opens | template 4 | nothing plays a recording at the start of a task |
| Play, Pause and Replay buttons on a sign video | "Las vocales" | the design says nothing about a row video's controls |
| A click sound on Check, Next and Try Again | Cat and Dog | Bloom's buttons have no sound of the page's choosing |
| Different result sounds for questions on one page | "Las vocales" review | sounds are page attributes |
| A game page always starts afresh when the player comes back | Market Game | Bloom resumes an unfinished page (§4.1) |
| The question sentences taken from the story's own text | Cat and Dog | no way to read text from a story page or put a gap in a sentence |
| A back arrow from the first word to the title page | Kreung | no call turns back a page |

The plans drop the copying errors of the originals rather than reproduce them: English left in
translated widgets (Adzera's "Continue" and "Next", "Las vocales"'s English recordings behind the
handshapes, "Resume Presentation" everywhere), lesson 1.4's wrong recording, and the five
translations of Cat and Dog that carry an all-English activity.

## Questions for John

1. **May a script read the words of the page, and may a sentence hold a gap?** Unscramble and
   Cat and Dog need it, as will any game about words.
   - (a) Yes: a host call returns a text box's text in the shown language; Bloom has one rule for
     cutting a text into pieces; and a translator can place a gap in a sentence as a drop target,
     the way a slot is placed. The words stay in text boxes. *Recommended:* it keeps every word
     translatable in Bloom, which is what the five Cat and Dog translations that ship an English
     activity lack.
   - (b) Only words as things (§2.5), each a text box with its recording; a script never reads a
     sentence. Unscramble and the drag-words question would need one text box per word.

2. **Can a game page judge nothing?** Kreung's flash cards and word grid, and the start and end
   slides with buttons in three other games.
   - (a) Yes: a script can declare that it judges nothing; Bloom shows no buttons or result
     screens and keeps passing moves. *Recommended:* the Kreung lessons are built of such
     activities, and it costs the design one declaration.
   - (b) No: such pages are talking-book pages and ordinary pages, and the buttons are lost.

3. **How does an author or translator reach the elements of a page's later rows?** Template 4 and
   Cat and Dog found it the heaviest burden, and `requirements.md` says that no effort goes into
   interfaces for entering a game's data.
   - (a) A row chooser in the Game tool that shows one row's elements on every tab.
     *Recommended:* the burden here is not entering data but seeing and translating what is
     already on the page, and a translator is not helped by an AI's chat.
   - (b) A row whose elements hold text gets a page of its own, so every text shows on some page.
   - (c) The AI that set the game up shows and changes later rows in its chat.

4. **Can the player start a page, or a set of pages that add to one score, again?** Four games of
   this round and both Reyes games of the first have a button for it.
   - (a) Yes: the finished page's result screen offers "Play again", in Bloom's words, which
     starts the page from its first task with no tries used. *Recommended.*
   - (b) Also a host call, so that a script's own button can do it.
   - (c) No: a later visit starts afresh (§4.11), and that is enough.

5. **Does bloom-player's narration read a game page's recorded text?**
   - (a) No; on a game page only the script plays recordings, and a page can name an instruction
     whose recording plays when each task starts. *Recommended:* otherwise template 4's page
     reads its answers aloud.
   - (b) Yes, as on any page; a game that must not be read marks its text boxes.

## Additions for the requirements file's table "What authors built on purpose that the model does not cover yet"

| What the author built | Where it was found | Where it stands |
|---|---|---|
| Flash cards: one word at a time, forward and back, tap to hear, nothing judged | The Kreung lessons ("read decodable words") | Not in the model: every page judges |
| A grid of all the lesson's words, each playing when tapped | The Kreung lessons | Not in the model: no game page without answers |
| One game reused in a series of lesson books, with only the words changed | The Kreung lessons (15 books) | Partly: data is shared within a book; how a series shares a game is not designed |
| A sentence cut into word tiles that the player puts in order | Click & Learn template 6 | Not in the model: a script cannot read a text box's text |
| Gaps inside a sentence into which the player drags words | Cat and Dog and the Hats | Not in the model: a slot holds numbers, and targets are separate elements |
| Questions made from the story's own sentences | Cat and Dog and the Hats | Not in the model: a game page cannot take text from a story page |
| A target that accepts only some tiles | Cat and Dog and the Hats | Not in the model |
| Questions of different kinds drawn in a random order | Cat and Dog and the Hats | Not in the model: shuffling works within one page |
| Questions drawn at random from a pool of the author's typed questions | Tables of Multiplication; Cat and Dog | Covered by `shuffleTasks` and `stopAfterTasks` |
| A tile that speaks its word when tapped | Click & Learn template 4 | Not in the model |
| An instruction recording that plays when the question opens | Click & Learn template 4 (template 6 too, by the plan's assumption) | Not in the model |
| Results of earlier tasks that stay on the screen (the market table) | Market Game | Partly: the script can redraw them, but is told nothing about earlier tasks |
| Decorations that animate when tapped | Cat and Dog and the Hats | Not in the model |

Existing rows to extend: "A button that starts the whole quiz again from the report" also holds
for template 6, Cat and Dog, Market Game and "Las vocales"; "A signed video of each question's
instruction, with play, pause and replay buttons" also for "Las vocales"; "Questions with no result
sound beside questions with one" also for the "Las vocales" review; "A sound on pressing a pop-up's
button" also for Cat and Dog; "A report at the end" also for "Las vocales".

## What these five showed that the first three did not

- **Games about words, not numbers.** The first three games were arithmetic, so a script needed
  numbers and a slot to write them. Three of these five are about words, and a script needs to
  read, cut and leave gaps in text that translators own. That is the largest new gap.
- **Activities that judge nothing.** The design was built around answers. A whole family (the
  Kreung lessons) has none, and three other games have start and end slides with buttons.
- **Sound as content.** Recorded words, speaking tiles and instruction recordings carry the game in
  template 4 and Kreung; the first three games had only result sounds and sign videos.
- **What authors and translators do to copies.** FUDIPES changed only page elements of the
  template, which the design handles without touching rows or settings, but the elements of later
  rows are out of sight in the editor. Translators of Cat and Dog retyped every string inside the
  widget, and five translations did not do it at all, so their readers play in English. Putting the
  words in Bloom's text boxes fixes the second; the first needs question 3.
- **Data across books.** A series of lesson books shares a game and differs only in a word list.
- **Random tasks, again untested.** The random games on Bloom Library draw from the author's typed
  questions, which rows already cover. Values computed at run time are still seen only in Alpha
  Tiles.

## Is the design settling or still moving?

The core is settling. Every decision John made on 19 December held across five new games: Check
disabled until the script enables it, a fresh start by default, one Wrong screen with Next when
the tries run out, Bloom's button words, several pages adding to one score, and a page that keeps
the player until it is finished. The only strain on them is small: when to enable Check where every
arrangement is a complete answer. No plan needed the answer machinery changed.

The scope is still moving. Each new family of games added a new area rather than revising a
decided one: words that scripts read, pages that judge nothing, sounds as content, and data shared
across books. The five questions above are about those edges, and one more round on games of a new
kind (a sign-language alphabet book, a Dinámica Bíblica book of one-question widgets) would show
whether they are the last of them.
