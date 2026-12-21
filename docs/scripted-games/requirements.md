# Scripted games: requirements

This file records what a design conversation between John and Claude (December 2026) has
concluded about games whose play comes from a script. Nothing in it is built unless a line says
so. Each item says whether John has agreed to it, or whether it is only proposed.

## What exists today

A game page names a JavaScript module in the book's folder with `data-game-script`. When the
author clicks Play in the Game tool, Bloom imports the module and calls `startGame(page, host)`
(`src/BloomBrowserUI/bookEdit/toolbox/games/gamePlayMode.ts`). The page stays an ordinary game page
that an author can edit and a translator can translate. This runs only in the editor's Play tab;
bloom-player does not run scripts yet. The code is uncommitted and has no unit tests.

Two books use it: One Two Three (`fillTheBowl.js`) and A House for Mouse (`findMouseABed.js`).

## Principles (from John)

- **A game without a script is better than a game with a script** (19 December 2026). The goal
  is a declarative system that a person can put together by dragging, dropping and clicking. A
  script fills the gaps: what Bloom has decided not to support directly, and what cannot
  reasonably be part of Bloom's standard model of interactions. So each need that the surveys
  find is first asked "can Bloom's Game tool do this with settings and marked elements?", and
  goes to a script only when the answer is no.
- The script tells Bloom whether the player was right. Bloom shows the Correct and Wrong screens
  and owns the Check, Try Again and Show Answer buttons.
- Every name in the API is a verb phrase whose meaning and effect are plain at a glance.
- Say "player", never "child": the player's age is unknown.
- Books stay small, and nobody will read a book's script.
- The model should support whatever Alpha Tiles has already proven useful.
- Anything that an author built into a game on purpose is tracked, even when the first version
  will not have it. An author who would lose it will not move to the new system. The list is
  under "What authors built on purpose that the model does not cover yet".
- No effort goes into user interfaces for entering a game's data. An AI sets a game up, and it can
  show and discuss the data in its own chat.

## Where the line falls between the script and Bloom

Agreed in outline. How the pieces move, what animates and what lights up is the script's business,
and it does that with the page's DOM. Anything that an author, a translator or Bloom also has a
stake in belongs to a model that Bloom knows about: the right answer, the data a game runs on, the
result screens, the score, and the order of tasks.

## Two groups of services (agreed as the direction)

The API keeps two groups of services apart, because some games use only the first.

**What any game needs from its host, however it draws itself:**

- the page's settings (which game, level and so on), apart from its tasks
- the data it runs on, found through the host (see "Data")
- this person's saved progress for the page, to read at the start and to write as play goes on
- reporting an answer as right or wrong, and reporting points
- saying that the page is finished, and asking the host to go on or to go to a menu page
- being stopped when the page is left

**What a game made of Bloom page content also uses:**

- the Correct and Wrong screens and their sounds
- the Check, Try Again and Show Answer buttons
- the table of tasks, which Bloom plays one row at a time
- things found by kind on the book's pages
- playing the recording of a text box

The bean game uses both groups. A page that hosts a whole game player uses only the first.

### The case that showed this: Bloom hosting the Alpha Tiles web player

The page's script would be a small adapter: `startGame` puts the web player in an iframe on the
page, gives it the language bundle and the page's settings, and passes its messages on to Bloom.
From the protocol in `D:\alphatiles-player-hatton\README.md`, that needs the first group above, and
in particular:

- **Reporting an answer without a result screen.** Alpha Tiles shows its own feedback and has no
  Check, Try Again or Show Answer. So telling Bloom that the player was right must be separable
  from Bloom showing the Correct screen, and a page must be able to say that it uses none of
  Bloom's buttons. For such a page, what Bloom does with an answer is record it.
- **Saved progress per person, per page.** The web player needs the points and trackers at the
  start and sends new totals during play. Proposed: a small saved record that the script reads
  and writes, with a few standard fields (points, finished or not) so that Bloom can show progress.
- **Who is playing.** Saved progress needs player profiles in bloom-player.
- **What comes next.** The web player says when the twelfth tracker is filled and when its
  celebration is over; the host then opens the next game. Bloom needs a rule for the next page,
  such as the next page that is not finished, and a way to go to a contents page.
- **The whole screen.** The page gives the game its whole area, with no margins or page number,
  and a swipe inside the game does not turn the page.
- **Loading a database once.** The host loads a database once per book and hands every page the
  same loaded copy, because opening a bundle of many megabytes on each page turn would be slow.
  The simplest first version keeps the bundle in the book's folder, so one book is one language's
  Alpha Tiles.
- **Code that is not in the book.** The web player's page and scripts need a home outside the
  book, installed with bloom-player or shared by a collection.

Such a page has nothing for an author to edit: on the Start tab it is an empty page with settings,
and in a PDF it is blank.

Whether Bloom supports Alpha Tiles this way, or by expressing each game as a script on a Bloom
page, is undecided and waits for the survey.

## The script's side (proposed)

- The script declares what it needs: the values of a task (such as `count`, or `a` and `b`) and the
  kinds of thing it uses (such as a coin, which has a value and a picture).
- `startGame(page, host, values)` plays one task. The script knows nothing about the sequence of
  tasks.
- It returns `isPlayersAnswerRight` (for a game with a Check button), `showRightAnswer` and
  `stopGame`.
- **What Try Again does is a setting on the page, which Bloom carries out** (agreed by John,
  19 December 2026). An author can change the setting, and the script is not told its value.
  - **A page that does not say gets a fresh start** (decided by John, 19 December 2026). The
    currency games, the Reyes games and the bean game keep the player's work, so their pages
    must say so.
  - **Keep the player's work.** Bloom takes the Wrong screen away and
    leaves the page alone, so the player goes on from where they were. The bean game and the
    currency games behave this way.
  - **A fresh start.** Bloom stops the game, puts the page back as the author made it, and calls
    `startGame` again with the same task values.
  - **Every script accepts more moves from the player after a wrong result**, because any page
    may be set to keep the work. The Mouse game does not yet: its Try Again sends Mouse home.
  - **An optional function for removing what the check showed** (agreed). A script may return a
    function that Bloom calls when the Wrong screen goes away with the work kept, so that the
    script can remove what its check drew (the bean game's count lights). Whether the script
    returns it does not change what Try Again does. It takes the place of `letPlayerTryAgain`,
    and its name is still to be chosen.
  - Not designed for: a game whose wrong answer leaves nothing to continue from. Such a script
    could later say that it supports only a fresh start.
  - To check before building: what Bloom's existing drag games do on Try Again.
  - Open: a limit on tries, and what happens when the tries run out (the currency games allow two
    and then go to the next task without showing the right answer). Bloom has no limit today.
  - To settle with "Values chosen while the game runs": a fresh start needs the same values, so
    Bloom must hold the values of the task being played.
- `host` offers `playerAnsweredRight()`, `playerAnsweredWrong()`, `urlOfBookFile()`, a call that
  plays the recording of a text box, and a call that returns the things of a kind (see "Data").
- Bloom, not the script, ignores the player's moves while a result or the answer shows.
- Whether a page has a Check button is stated on the page, where the author sees it.

## Two ways of answering (raised by John; agreed by John on 19 December 2026)

John's point: the games in the Game tool have the player press Check and then get a result, but
the games that the AI designed wanted a result at once for some moves. That should be designed
for, and not treated as a workaround. Today it is a workaround: a script that returns no
`isPlayersAnswerRight` has its Check button hidden with a style during play, the button still
shows on the Start tab, and a wrong move brings up the whole Wrong screen with Try Again and
Show Answer.

Proposed by Claude:

John added a third case: a game that takes several moves, where the game can tell that the last
move finished the task (the last piece of a puzzle, the last pair matched). So "Check, or each
move judged at once" was the wrong division. Claude's proposal after that, as two separate
questions:

- **Who says that the answer is finished.** Either the player does, with a Check button, because
  only the player knows (three beans in a bowl that needs six may be an unfinished answer). Or
  the script does, because it can tell: the answer is one move (Mouse dropped on a bed), or the
  last of several moves completes it. A page says whether it has a Check button, and a page
  without one shows none on any tab. The script must be one that can play the page's way.
- **Whether moves on the way are judged.** A script may report a single move as right or wrong
  before the answer is finished (a piece dropped in the wrong place goes back). This is optional
  and can happen on a page with a Check button or without one.
- **So the script makes two kinds of report.**
  - *A move was right or wrong.* Bloom plays a sound and counts it. No screen shows, and the
    player goes on.
  - *The finished answer was right or wrong.* Bloom shows the Correct or Wrong screen. On a page
    with a Check button Bloom asks the script for this when Check is pressed; on a page without
    one the script reports it when it sees that the answer is finished.
- **The Try Again setting applies to every wrong finished answer**, however the answer came to be
  finished (all the letters placed, in the wrong order). It does not apply to a wrong move.
- **The same two reports serve other needs:** the Alpha Tiles player, which reports answers and
  wants no result screen; counting wrong moves for a score; and a limit on tries.
- Open: whether a script whose answer is one move reports a wrong one as a wrong move or as a
  wrong finished answer. The Mouse game shows the Wrong screen with a response written for the
  chosen bed, so it reports a wrong finished answer; the choice may simply be the script's.
- To check: how Bloom's older game pages (the ones from before the Game tool) give their
  results, since John wants all of Bloom's games under one model.

## Tasks

- **A page can hold many tasks** (agreed). The author's list of tasks is a table: the script's
  task values are the columns, and each row is one task. Bloom plays the rows, in the author's
  order or shuffled. Ten tasks that differ only in their values are one page, which keeps the book
  small.
- **A row holds no words** (agreed in outline). A row's value is a number, or it points at
  something that has its own text, picture and recording. The sentence on the page therefore
  carries no value that changes ("Put this many beans in the bowl.").
- **Values chosen while the game runs** (required, from Alpha Tiles). Some games draw each task
  from a large body of data under rules, where no author could type the rows. The model must allow
  a task whose values are chosen at run time as well as rows that name their values.
- **Moving on after Correct** (open). With several tasks on a page, something takes the player from
  a Correct screen to the next task: a Next button or a pause.
- **When a page is finished** (open). A list of rows ends when the rows run out. Alpha Tiles ends a
  game after a number of right answers (twelve trackers).

## Data

Data has three lifetimes: for one task (a row), for a page (the scene, the kind of task, the list
of tasks), and for more than one page (a currency, a set of recorded number words, a language's
word list).

- **Pages of the book as the source** (agreed). Data that several pages share lives as ordinary
  elements on a page of the book: a picture of each coin carrying its value, a text box with its
  recording. The book's own pages often hold it already, as a counting book's pages hold the
  number words. Pictures and recordings are then kept and credited like any other page content.
- **Things are found by kind.** A script asks for "the coins" without knowing where they are.
  Elements of the same kind with the same value are one thing, so a coin's picture and its recorded
  name arrive together.
- **Hidden pages** (agreed that they are needed; how is open). An author who does not want the
  introductory pages shown can hide them when the book is published. Either the hidden page ships
  with the book, or publishing copies what the games need into the game pages. In both cases
  something must still refer to the pictures and sounds, so that Bloom's removal of unused files
  keeps them. Claude recommends shipping the page.
- **A book for the whole collection** (idea to keep). A special book in the collection holds texts
  with recordings, and games in the collection's other books use them. John calls this a kind of
  audio dictionary.
- **External databases** (required). For some games, pages cannot hold the data: an Alpha Tiles
  language supplies tables of words, tiles and syllables with hundreds of pictures and recordings.
  The model must let a game run on such a database. The Alpha Tiles format is one example and must
  not be the only format supported.

## Score and progress (required; a gap in Bloom today)

- A page with several tasks reports how many the player got right, where a game page now reports
  one right or wrong.
- Progress is kept between sessions, as Alpha Tiles keeps points and trackers.
- Progress belongs to a person: the Alpha Tiles demo offers twelve player profiles.
- The game decides how many points an answer earns (Alpha Tiles sends a `pointsDelta`), so the API
  needs more than right or wrong.
- The rest of what Alpha Tiles does here is to be taken from the survey when it arrives.

## Running outside the editor

Scripts must run in bloom-player before any of this reaches readers. The editor loads only the page
being edited, so there Bloom fetches shared data from the book's other pages; bloom-player has the
whole book loaded.

## What the two surveys showed (19 December 2026)

Both reports are finished; their paths are under "Sources". Nothing in this section is decided.

### Currency games (15 Bloom Library books, all copies of one template)

**Supports the model:**

- A level is a set of denominations, how many of each the player holds, and a list of 6 or 10
  target amounts that the game shuffles. That is a page with settings and a table of rows.
- Only the total is compared, so any combination that adds up is right.
- Every value that differs by country is typed into the template by hand, once per level and once
  per language. The copies have wrong currency symbols, a Samoan book with Tongan sentences, and a
  level that subtracts a different value than it adds. Data entered once would prevent most of
  these.

**Goes against what this file proposes:**

- **The amount is inside the sentence** ("Put Q52 on the table."), in the middle of it in Amharic,
  Nepali and Bambara. This file says a page's sentence carries no value that changes. A text box
  would need a slot that is filled when the task starts, placed by each translator.
- **How an amount is written differs by language, not only by currency** ("X birr" in English,
  "ብር X" in Amharic; "X CFA", "XCFA" and "CFA X" in one book). The way of writing an amount is
  therefore text that is translated, and also needs digit grouping, a decimal mark and a choice of
  digits.
- **Try Again keeps the player's work.** After a first wrong Check the table stays as it was.
  After a second, the game says Incorrect and goes to the next task. The right answer is never
  shown. This goes against replacing `letPlayerTryAgain` with a restart, and it adds a limit on
  tries, which Bloom does not have.
- **No score.** These games count only the tries on the current task.

**Other facts:** the second kind of task (count a pile and choose the total, in 5 books) is a
multiple-choice question with a hand-placed pile. No book has a give-change task. Amounts run from
0.10 steps to 49000 with no smaller unit, always in Latin digits.

### Alpha Tiles (17 games)

- **No scored game has an authored task.** All 13 draw each task at random from the language's
  word list and tile table under rules of the game. Nothing is stored for one task.
- **Most games show text that nobody typed:** 13 of 17 show tiles or syllables cut from words, and
  6 build spellings that are in no data (a word with a gap, misspellings).
- **The games share a library.** Splitting a word into tiles and joining tiles back is about 460
  lines that know about scripts (multi-character tiles, combining marks, Thai, Lao, Khmer and
  Arabic reordering). So games need shared code that is not copied into each page's script.
- **Recordings belong to things, not to text.** A tile has up to three recordings of a sound. An
  author records them from a list, which is not how the Talking Book tool works.
- **A game remembers across its tasks:** the last 12 words, the secrets not yet used. A script that
  Bloom starts afresh for each task would lose that.
- **One game is many menu entries:** Thailand alone is 60 to 70 of the 90 to 116 entries. A page
  per entry would be over a hundred pages that differ only in settings. Saved progress is kept per
  entry, so a saved record must be keyed by a name the game chooses, and not only by page.
- **Nothing is locked.** After twelve trackers the host opens the next entry that is not finished.
- **Sound:** one clip at a time, with notice when a clip ends, because games chain clips and lock
  their buttons meanwhile.
- **A new language means new data.** Only the pictures carry over.

The survey's own conclusion is that a book page for such a game "would be an empty stage for the
script rather than a layout an author arranges". Claude reads that as support for hosting the
Alpha Tiles web player whole, using only the first group of services.

### The HTML5 activities on Bloom Library (survey of 19 December 2026)

Bloom Library has 247 books with HTML5 activities. 243 are exports from ActivePresenter, a quiz
authoring program, and 3 are PhET simulations. They fall into 154 groups of books that share
files, in about 15 families. The inventory proposes seven groups to read next. Nothing in this
section is decided.

The survey read the five math games of Luis Reyes, a teacher at a school for deaf students in
San Miguel, El Salvador (Salvadoran Sign Language, LESSA, with Spanish). Each is a quiz of 10 to
16 questions built by hand, with every value typed into its question. Nothing is random.

**Supports the model:**

- Many tasks on one page, played in order, with one score.
- Runs of tasks that differ only in their values, which would be rows of a table: four additions,
  nine subtractions, three segments over one picture, four words to unscramble. Typing each by
  hand put the same answer in three places (the sentence, a picture and the answer key).
- Try Again keeps the player's work: the button only hides the result.
- The right answer is not shown after a wrong try, as in the currency games. It is shown only in
  a review that the player asks for at the end.
- One point per question, a report at the end, and the player's place and answers kept in the
  browser between sessions.
- One set of Correct and Incorrect pop-ups with sounds serves every question.

**Goes against the model or is missing from it:**

- **A sign language video belongs to a task.** Nearly every question has a clip of the teacher
  signing its instruction. Some tasks that differ only in values share a clip. The model has
  recordings of text boxes and of things, and no video for a task.
- **The value is inside the sentence** ("Realiza resta en forma vertical 986 - 530"), which is
  the currency survey's finding again.
- **The value is often only in a picture** taken from the national textbook, so a row would
  carry a picture as well as numbers, and the two must agree.
- **The tries are limited per task and vary within one page** (1 for true or false, 2, 3, 5, 6 or
  10 elsewhere). When they run out the task counts as wrong and the game goes on.
- **An answer can be many fields, each judged alone:** a typed subtraction has 6 to 13 blanks.
- **A typed answer is compared exactly,** so the author listed every spelling by hand, and
  "Triángulo" is still refused. The model does not say how typed text is compared (capitals,
  accents, spaces, leading zeros).
- **The way a number is written is part of what is taught:** the thousands comma is in tiles and
  accepted answers, and one task offers both "," and "." as tiles.
- **Several kinds of question on one page with one score,** and teaching slides with long videos
  between the questions. The model has one script per page playing rows of one kind, so a score
  would have to run across several pages.
- **A pass mark (80%) and a review of the answers at the end.** The model has neither.

### Requirements that Claude proposes from that survey (nothing decided)

- **Elements of the page can belong to a task.** A row of the table can name elements on the
  page (a video, a picture, a text box), and Bloom shows them only while that row plays. Several
  rows can name the same element. This gives a task its signed instruction, gives a task the
  picture that carries its value, and lets tasks share a clip. "A row holds no words" stands,
  because the row points at an element and the element holds the words or the video.
- **A limit on tries is a page setting that a row can replace.** When the tries run out, the task
  counts as wrong and Bloom goes to the next task. Whether the right answer is then shown is a
  second page setting. Both surveys of real games limit tries, and these games vary the limit
  within a page.
- **A sentence can have a slot for a task's value.** Two surveys found it, so it is a requirement
  and no longer an open question; how a translator places the slot is still to be designed.
- **A score can run across several pages of a book.** A quiz of several kinds of question is then
  several game pages, each with one script, and the teaching between them is ordinary pages.
  Saved progress for the Alpha Tiles player needs the same thing.
- **Bloom offers scripts a comparison for typed answers:** one for text that can ignore capitals,
  accents and spaces around the text, and one for numbers that compares the value. An author
  then lists one right answer.
- A pass mark and a review of the player's answers are not proposed for the first version. They
  are tracked in the list below.
- **Needs no change to the model:** an answer of many fields is judged by the script, and where
  the way of writing a number is what is taught, the tiles and the accepted answers are values
  of the row.

## What authors built on purpose that the model does not cover yet

John's rule (19 December 2026): each of these stays on this list until the model covers it or
John decides against it. Being on the list does not mean that the first version has it. Add to
the list from every survey.

| What the author built | Where it was found | Where it stands |
|---|---|---|
| A review at the end that replays every question with the right answers shown | Luis Reyes's five math games | Not in the model |
| A pass mark (80%) and "passed or not" on the report | Luis Reyes's five math games | Not in the model |
| A report at the end: how many right, the score, the percentage | Luis Reyes's five math games | Partly: the model has a score. John decided: no report in the first version, because it needs a new tab on a game page |
| A button that starts the whole quiz again from the report | Luis Reyes's five math games | Not in the model |
| An offer to resume where the player stopped, or to start again | Luis Reyes's five math games | Partly: saved progress is required, and the offer is not designed |
| A message when the player submits with nothing answered ("Incompleto") | Luis Reyes's five math games; the currency games | John decided: Check is disabled until the answer can be checked, so there is no message |
| No way to skip a question | Luis Reyes's five math games | John agreed: a page setting, off by default, keeps the player on a game page until it is finished |
| A limit on tries, different for each question | Luis Reyes's five math games; the currency games (two tries) | Proposed |
| The right answer never shown after a wrong try | Luis Reyes's five math games; the currency games | Proposed, as a page setting |
| A signed video of each question's instruction, with play, pause and replay buttons | Luis Reyes's five math games | Proposed, as elements that belong to a task |
| Several kinds of question in one quiz with one score | Luis Reyes's five math games | Proposed, as a score across pages |
| Teaching slides with long videos between the questions | Luis Reyes's five math games | Covered by ordinary pages, if the score runs across pages |
| A typed answer accepted in several spellings | Luis Reyes's five math games | Proposed, as a comparison that Bloom offers |
| A question whose second part nobody checks ("why?") | Luis Reyes's five math games | Needs nothing: it is text on the page |
| An amount inside the sentence, placed differently in each language | The currency games | A requirement; not designed |
| Levels, each with its own denominations and list of amounts | The currency games | Covered by a page per level with settings and rows |
| Different words and pictures after the last wrong try ("Incorrect") from after an earlier one ("Try again") | The currency games | John decided against: one Wrong screen, with Next in place of Try Again |
| A level menu, and a return to it after each level | The currency games | John agreed: a game can send the player to a chosen page, and a page can say where its Next goes |
| A question that opens with a sentence to read and dismiss before the player can answer | The currency games | Not in the model: Bloom shows Check at once |
| Amounts written without digit grouping ("1350") | The currency games (all 15) | Not in the model: the design's slots always group |
| The author's own words on the buttons ("Enviar", "Continuar", "Volver a intentarlo"; "ይፈትሹ", "ቀጥሎ") | Luis Reyes's games; the currency games | John decided against: the buttons always show Bloom's words in the reader's interface language |
| Questions with no result sound beside questions with one, and games with no sound at all | Luis Reyes's games | Not in the model: Bloom plays its default sounds |
| No going back to a question already answered | Luis Reyes's games | Not in the model |
| Resume that keeps the tries used and the answers of a half-done question | Luis Reyes's games | Not in the model |
| A drag question whose key is "this target takes this tile", for several targets | Luis Reyes's games | Not in the model: no task value holds a list of element ids |
| A sound on pressing a pop-up's button | The currency games | Not in the model |
| A choice of language inside the game | The currency games | Partly: how the player picks a language is not designed |

| Flash cards: one word at a time, forward and back, tap to hear, nothing judged | The Kreung lessons ("read decodable words") | Not in the model: every page judges |
| A grid of all the lesson's words, each playing when tapped | The Kreung lessons | Not in the model: no game page without answers |
| One game reused in a series of lesson books, with only the words changed | The Kreung lessons (15 books) | Partly: data is shared within a book; how a series shares a game is not designed |
| A sentence cut into word tiles that the player puts in order | Click & Learn template 6 | Not in the model: a script cannot read a text box's text |
| Gaps inside a sentence into which the player drags words | Cat and Dog and the Hats | Not in the model: a slot holds numbers, and targets are separate elements |
| Questions made from the story's own sentences | Cat and Dog and the Hats | Not in the model: a game page cannot take text from a story page |
| A target that accepts only some tiles | Cat and Dog and the Hats | Not in the model |
| Questions of different kinds drawn in a random order | Cat and Dog and the Hats | Not in the model: shuffling works within one page |
| Questions drawn at random from a pool of the author's typed questions | Tables of Multiplication; Cat and Dog | Covered by rows played in a shuffled order, with a stop after a number of them |
| A tile that speaks its word when tapped | Click & Learn template 4 | Not in the model |
| An instruction recording that plays when the question opens | Click & Learn template 4 | Not in the model |
| Results of earlier tasks that stay on the screen (the market table) | Market Game | Partly: the script can redraw them, but is told nothing about earlier tasks |
| Decorations that animate when tapped | Cat and Dog and the Hats | Not in the model |

These rows also hold for more games than the table names. "A button that starts the whole quiz
again" holds for Click & Learn template 6, Cat and Dog, Market Game and "Las vocales". The signed
video with its buttons and the report at the end hold for "Las vocales". "A message when the
player submits with nothing answered" holds for the currency games, where it uses no try.

## A design document and three written plans (19 December 2026; nothing decided)

John asked whether the model would support real games as their authors wrote them. An Opus
worker wrote `docs/scripted-games/design.md`, which makes this file's model concrete and marks
each part that assumes a proposal or an open question. Three separate agents then each planned
one game from `design.md` alone: `plans/currency.md` (the Ethiopian Money Game), `plans/suma.md`
and `plans/mayor-menor.md` (two games of Luis Reyes). `plans/findings.md` says what they showed.

- Every question of all three games can be played under the design. No game is supported
  exactly as written: what is lost is mostly the quiz around the questions.
- The three changes that matter most: Check can be answered "not finished", which uses no try
  (all three games); a report that Bloom fills for a score shared by several pages (both Reyes
  games); a page setting that keeps the player on a game page until it is finished (both Reyes
  games).
- The plans also found that `startGame` must be given the elements of the row it plays, that a
  drag question's key needs a place on the page, and that what a script draws does not show on
  the Edit tab or in a PDF (the addition game's vertical sums).
- `findings.md` has eight questions for John and sixteen proposed changes to the design.
- **Decided by John on 19 December 2026, from the plans:**
  - **Check is disabled while it should be plain to the player that they have not done the task
    yet.** This takes the place of a "not finished" answer to Check and of the authors'
    "Incomplete" message, and such a press can use no try because it cannot happen. The script
    therefore tells Bloom when the answer can be checked; that call is not designed yet.
  - **No report in the first version.** A report would need a new tab on a game page beside
    Start, Correct, Wrong and Play, which is too much for now. It stays on the list of what
    authors built. Open as a result: where a score that runs across pages shows.
  - **An author may keep the player on a game page until it is finished,** as a page setting
    that is off by default.
  - **A quiz of several kinds of question is several pages,** each with one script, adding to
    one score.
  - **The words on the Check, Try Again, Show Answer and Next buttons are always Bloom's,** in
    the reader's interface language. A page cannot give its own.
  - **A game can send the player to a chosen page,** such as a level menu, and a page can say
    where its Next goes when it is finished.
  - **Try Again gives a fresh start when a page does not say.**
  - **There is one Wrong screen.** When the tries have run out it shows Next in place of Try
    Again; its words and pictures do not change.
- The plans corrected the survey in three places: only five of the ten questions of the
  "Mayor que, menor que" game have a signed video; the addition game plays no sound at all; and
  the Correct and Incorrect pop-ups share their text and pictures, and not always a sound.

## Five more plans (19 December 2026)

`design.md` now has John's decisions; the design as the first three plans tested it is
`plans/design-as-first-tested.md`. Five more agents each decoded and planned one game against
the revised design: the Kreung lessons' "read decodable words", Click & Learn template 4 with
FUDIPES's "Las vocales", Click & Learn template 6 "Unscramble the Sentence", "Cat and Dog and
the Hats" with its Adzera translation, and Market Game. `plans/findings-2.md` says what they
showed.

- John's decisions of 19 December held in all five games. The only strain is when Check is
  enabled where every arrangement is a complete answer (seven word tiles in any order).
- What these games added is new areas, and not changes to decided ones:
  - **Games about words.** A script needs to read a text box's text, cut it into pieces, and
    have gaps in a translated sentence that are drop targets. The first three games were about
    numbers.
  - **A game page that judges nothing:** the Kreung flash cards and word grid, and start and end
    pages with buttons.
  - **Reaching the elements of later rows in the editor.** An author or translator cannot see
    them. Two plans call this their heaviest burden.
  - **Sound as content:** a tile that speaks its word, an instruction that plays when a task
    starts, and whether bloom-player's narration reads a game page's recorded text by itself.
  - **Data across books:** 15 Kreung lesson books are one game with a different list of words.
- No game on Bloom Library that any survey has read computes a task's values while it runs. The
  games that draw at random draw from the author's typed questions. Only Alpha Tiles computes.
- Five translations of Cat and Dog and the Hats carry the English activity unchanged, so their
  readers play in English. Words kept in Bloom's text boxes would prevent that.
- **Decided by John on 19 December 2026, from a form of eight questions:**
  - **A script may read the words of the page.** A host call returns the text of a page's text
    box in the language that the page shows, Bloom has one rule for cutting a text into pieces,
    and a translator can place a gap in a sentence that is a drop target. The words stay in text
    boxes. The rule for cutting a text is not designed yet.
  - **A game page can judge nothing.** The script says so, and Bloom then shows no buttons or
    result screens, keeps passing moves to the script, and records the page as visited. John was
    surprised that Bloom does not already allow a game with no one right answer. A worker
    checked: the Game tool offers no such page. Every page type in the Games template has a
    Check button that the author cannot delete (`Games.html` lines 571-576). An author can turn
    off "Part of the right answer" for every draggable (`canvasControlRegistry.ts`), and
    bloom-player then lets the player drag freely, but Check still shows and always answers
    Correct (`dragActivityRuntime.ts`, `checkDraggables` and `performCheck`).
  - **A limit on tries is a page setting that Bloom carries out, and a row of the task table can
    replace it.** The task counts as wrong when the tries run out.
  - **A script reports a move apart from the finished answer,** as the section "Two ways of
    answering" proposes, and the page says only whether it has a Check button.
  - **A finished page offers Play again, in Bloom's words.** It starts the page from its first
    task with no tries used. Pages that add to one score start again together.
  - **bloom-player does not narrate a game page by itself.** Only the script plays recordings,
    and a page can name an instruction whose recording plays when each task starts.
- **Decided by John on 19 December 2026, after the mockups
  (`plans/later-rows-mockups.html`, panel 3):**
  - **A task that has its own pictures or text is a page of its own,** and the pages add to one
    score. The two questions listed below as still open are settled by this.
  - **The table of tasks is mostly for math.** John: "The rows, the table of parameters that we
    are allowing, is mostly for math. I'm not ruling it out for word work, but as you found,
    once you start trying to use that mechanism for things that involve pictures and text, then
    you get all wrapped up in how will the user translate or record and so forth. Things that
    are designed for math will not have that problem." A row therefore holds values and names
    no elements of the page, and Bloom needs no way to show one row's elements at a time.
  - What follows, proposed by Claude and not decided: `showElements` and `elementsOfTask` leave
    the design; shuffling the order of pages that add to one score becomes needed (the games
    that drew questions at random); and a row of a math game that has its own sign language
    video, as in Luis Reyes's games, is also a page of its own.
  - `design.md` section 4.19 proposes what pages that add to one score then need (nothing
    decided): shuffling the order of those pages and stopping after N of them; settings, result
    screens and result sounds that Bloom keeps the same on every page of the score; making the
    next page with Duplicate Page; Play again only on the page that finishes the score; and
    where the score shows. The cost is more pages: "Las vocales" goes from 8 game pages to 29,
    and Market Game from 2 to 10.
  - **Corrected (raised by John):** `design.md` section 2.7 said that Bloom's own drag-game
    code does not run on a scripted page and that the script does the dragging. John was never
    asked about that, and Bloom has had drag games for a year. A worker read bloom-player's
    `dragActivityRuntime.ts` (the installed package, version 2.23.0-alpha.9) and the hook:
    - Bloom's drag code gives a page, with no script: the key in `data-draggable-id` and
      `data-target-of`, set from the canvas element menu; pieces that follow a mouse or a
      finger; snapping within 50 page pixels and going back otherwise; one piece per target;
      Check; Order Words; Try Again and Show Answer; the result sounds.
    - It lacks: a target that holds several pieces, a count or sum, a list of the pieces that a
      target accepts, a piece that stays where it is dropped, any event when a piece is
      dropped, and pieces added after `prepareActivity` has run.
    - The uncommitted hook already calls `prepareActivity` on a scripted page, so Bloom's
      dragging is live there today. The two example scripts did their own dragging because
      Bloom's could not play them: the bowl holds many beans and is judged by their number, and
      Mouse is judged the moment it is dropped.
    - Section 2.7 as rewritten (proposed, not decided): Bloom's dragging runs on a scripted
      page; a script hears of each drop and can judge it at once; what Bloom's code lacks
      becomes marks on elements that the Game tool sets (`data-target-holds`,
      `data-target-count`, `data-target-accepts`, `data-drop-anywhere`); and the design's page
      settings also apply to the Game tool's own pages, which have no script.
    - Under that proposal, 4 of the 8 planned games need no script at all ("Mayor que, menor
      que", "Las vocales", "Unscramble the Sentence", "Cat and Dog and the Hats"), and none of
      the 8 needs dragging code of its own.
  - **Decided by John on 19 December 2026, from a form of four questions:**
    - **One set of page settings for every game page of the Game tool, with or without a
      script.** An existing book's game pages must keep playing as they do today when they set
      none of them. The project is therefore a design for the Game tool, in which a script is
      one part.
    - **What Bloom's drag code lacks becomes marks on elements** that the Game tool sets and
      bloom-player's drag code carries out: a target that holds several pieces, a count of
      pieces as the answer, the pieces that a target accepts, and a piece that stays where it
      is dropped.
    - **The common kinds of question are page types and settings of the Game tool with no
      script:** drag to targets, choose one, true or false, put in order, and tap the spot.
      Shuffling the options is a page setting.
    - **Open: how the result screens and settings stay the same on the pages of a score.** John
      asked for a mockup, and raised an idea to consider: "whether a results screen is a new
      page in Bloom." `plans/result-screens.md` compares the courses, and
      `plans/result-screens-mockups.html` shows them. Found: neither Bloom nor bloom-player has
      a page outside the reading order today. bloom-player makes every `.bloom-page` a slide;
      Bloom can only leave a page out of a publication (`bloom-noreader`, `bloom-nonprinting`).
      Recommended by the worker and Claude, not decided: one result page per score or book,
      with Correct and Wrong tabs, kept out of the reading order and off paper, whose elements
      bloom-player draws over the game page; a game page with result elements of its own keeps
      them, so existing books do not change; elements for one particular wrong answer and the
      buttons stay on the game page; a page that shows the score is an ordinary page in the
      reading order.
  - `design.md` also has, all proposed: section 0 with John's first principle and a table of
    what the design gives a script; 4.20 statistics (bloom-player today sends one event per
    category of activity page, with `possiblePoints`, `actualPoints` and `percentRight`, once
    every page of the category has reported); `readScore`; 4.21 records shared by key; 4.22
    Wrong screen elements per wrong answer; section 6 the five common kinds of question as page
    types of the Game tool with no script.
- **Open before the mockups, now settled by the decision above:**
  - **Whether a row of the task table names elements of the page.** John: "I suppose it's yes,
    but it's not clear to me how this would work." He asked for the other ways to model the same
    thing to be thought through, such as the element on the page carrying a tag that says which
    task it belongs to. `plans/elements-of-a-task.md` lays out the ways. Its recommendation
    (proposed, not decided): each element carries an attribute that names its task or tasks, and
    the editor shows one task at a time, which is how Bloom already marks the elements of the
    Correct and Wrong tabs (`drag-item-correct`, `drag-item-wrong`).
  - **How an author or a translator reaches the elements of later rows.** John found it too hard
    to judge from text and asked for mockups of the problem and of the possible solutions.

## What ActivePresenter offers that the design lacks (19 December 2026; nothing decided)

John asked what ActivePresenter offers that the model lacks and that seems important. A worker
read the documentation of ActivePresenter 10.7 and counted the use of each feature in the 462
exports of the 243 ActivePresenter books on Bloom Library. `activepresenter-features.md` has the
gaps and the full table. The gaps that the worker judges important:

- **Drag and drop that Bloom carries out for a script:** snapping, sending a tile back, how many
  tiles a target holds, which tiles it accepts. 177 of 243 books drag, and the design makes every
  script write its own.
- **Results reported to bloom-player's analytics,** as its built-in activities do with
  `reportScoreForCurrentPage`. The design does not mention it.
- **Accessibility:** keyboard, screen reader text, focus. Not mentioned anywhere in the design.
  Little evidence of demand in the books.
- **Ready-made scripts for the common kinds of question:** drag to targets (157 books), choose
  one (97), true or false (72), put in order (44), tap the spot (15), with shuffling the options
  as a page setting (152 books shuffle).
- **Wrong screen elements that depend on which wrong answer the player gave** (44 books).
- **Saved records that the pages of a book share by key,** such as a level or a language chosen
  once (56 books have variables).
- **A host call that reads the score.**

**Decided by John on 19 December 2026:** six of the seven are in scope for the design: drag and
drop that Bloom carries out, results reported to bloom-player's analytics, a host call that reads
the score, records that pages share by key, ready-made scripts for the common kinds of question,
and Wrong screen elements that depend on which wrong answer the player gave. Accessibility is
tracked and not designed yet (Claude's proposal; John did not speak to it).

**Reporting to a learning management system is wanted (John).** The books do not use it because
Bloom does not offer it yet. Bloom already puts a score for comprehension questions into its
statistics, and customers like that. So a game's results must reach the same statistics, and
reporting to a learning management system is tracked as something authors and customers would
want, even though no surveyed book has it.

No question in any book has a time limit, and no book uses responsive layouts or reporting to a
learning management system. The worker did not read the full user manual, so the complete lists
of system variables, events and JavaScript calls are unread.

## Games grounded in the book's own content (discussed; nothing decided)

John's point: the reason to have Alpha Tiles style games in Bloom is that they can use the
pictures and words of the story the reader has just read. Bloom will host the Alpha Tiles web
player whole for the full set of games (John agreed), and will not rebuild the 17 games as pages.
What follows is what Alpha Tiles teaches for games that draw on a book.

- **A words page.** A story has sentences with recordings and pictures of scenes. A game wants
  single words, each with its own picture and recording. Someone chooses the book's key words, cuts
  each one's picture out of an illustration, and records the word with the Talking Book tool. That
  is a page of things of the kind "word". An AI can choose the words and crop the pictures.
- **Games that need only whole words** (memory pairs, find the word, match a word to a picture or a
  sound) would work in any book that has a words page, in any language, with nothing else to set
  up. The wrong choices are the book's other words.
- **Games about letters and sounds** need the language's tiles, which a book cannot supply. Bloom's
  Decodable Reader settings (`bookEdit/toolbox/readers/ReaderSettings.ts`) already hold a
  language's letters and letter combinations, stages and sight words. They lack each tile's type,
  its confusable neighbours and its recorded sound. Those would be entered once per collection.
- **A game can be the same in every book.** A script that asks for "the words" by kind contains no
  content, so one script serves every book, and adding the game is adding a page. Such scripts
  would ship with Bloom or a collection, as the Game tool's page types do, and would not be files
  local to one book.
- **Kinds that Bloom defines itself.** "Word" and "page of the story" (a picture, a sentence and a
  recording) should be kinds that any game can count on. A game could ask the player to put the
  story's pictures in order, or to match a sentence they hear to its picture, with no words page.
- **Small pools.** A story gives perhaps ten words, so games that need a large deck or words of
  exact lengths do not fit, and a rule of twelve right answers means repetition.
- **Text the game writes** (a word with a gap, a grid of tiles) must use the book's language, font
  and direction, so the host tells the script those.

## Where the project stands (19 December 2026)

- **20 December 2026:** at John's request everything was committed and pushed as commit
  9f44f73b86 on branch `games-from-ai`, and the card
  [BL-17588](https://issues.bloomlibrary.org/youtrack/issue/BL-17588) asks a Greenhouse worker
  to build the decided part of the design as seven pull requests. Its description is
  `implementation-card.md`. The bullets below describe the state before that commit.
- The hook is uncommitted on branch `games-from-ai`, in `gamePlayMode.ts`, `bloomEditing.ts`,
  `toolboxBootstrap.ts`, `multipleChoiceRuntime.ts` and `HtmlDom.cs`. It still has the API from
  before this design conversation, including `letPlayerTryAgain`. No design in this file has been
  built.
- The bean game was last played in Bloom before the API's names changed. The Mouse game has not
  been played under the current API at all. The hook has no unit tests.
- The books are in `D:\bloom-game-experiments\Games from AI\`, which is in no repository.
- Open questions, in the order Claude would take them: how a script declares its page settings,
  task values and kinds of thing; whether a page can limit the tries, and what happens when they run
  out; a slot for a value inside a page's sentence; how an amount is written per language;
  what takes the player from a Correct screen to the next task; where a page says whether it has a
  Check button; whether a hidden page ships or is copied into game pages.

## To check before building

- Which references Bloom follows when it removes unused picture and audio files, in the book as
  edited and in the published copy.
- Whether Bloom has a way today to keep a page in a published book without showing it.
- How the Talking Book tool treats elements that show on only one tab of a game page.

## Sources that test this model

- Currency games in Bloom Library books: `D:\bloom-game-experiments\currency-survey\currency-games.md`.
- Alpha Tiles: `D:\bloom-game-experiments\alphatiles-survey\alphatiles-model.md`, from the web
  player at `D:\alphatiles-player-hatton`.
- The HTML5 activities on Bloom Library: `D:\bloom-game-experiments\widget-survey\inventory.md`
  (all 247 books, grouped, with a proposal of what to read next) and `teacher-games.md` (the five
  math games of Luis Reyes).
- The make-bloom-game skill: `.claude/skills/make-bloom-game/`.
