# Plan: Click & Learn "6: Unscramble the Sentence"

The game is Education for Life's Click & Learn template "6: Unscramble the Sentence", uploaded by
`educationforlife@sil.org`, https://bloomlibrary.org/book/yIIwnVLnbE. It is an ActivePresenter
9.3.0 export (project name "LinguaBits") on a Bloom widget page. The player sees a picture of two
children with a dog and seven word tiles in a random order, drags the tiles into the order "The
children are playing with their dog.", and presses READY.

**Verdict.** The design can play this game as its author built it, with one script, one task and
the page settings that exist (§2.1), provided the script can read the sentence's text in the
player's language, which the design does not yet offer (§2.6 forbids finding the visible language
by class, and §3.3 has no call that returns a text box's text). The plan keeps the sentence as
ordinary text in one text box, so a translator translates it like any other text, with any number
of words in any order, and the script cuts it into tiles and shuffles them. What is lost: the X
button that restarts the whole activity (no host call restarts a page), and READY no longer counts
a try when pressed before any move. What changes on purpose: the feedback words become Bloom's
and translatable, two tiles with the same word are interchangeable, and the sentence shows in its
right order on every tab other than Play and in the PDF and thumbnail (§1.3). For a language
written without spaces the design is silent on who cuts the sentence; the plan proposes a rule.

## 0. Sources, and what I could not check

- Read: `design.md` (all of it); "How this was read" in
  `D:\bloom-game-experiments\widget-survey\teacher-games.md`; the book's rows in `inventory.md`
  (group 50; Books table row 50); the book's record in `work\books.json` and its file list in
  `work\files.json`.
- Downloaded into `D:\bloom-game-experiments\widget-survey\downloads\unscramble\` (with
  `scripts2\unscramble\fetch.py`): `6 Unscramble.htm`; from `activities/C_L Template 4_v1.02/`:
  `rlprez.js`, `index.html`, `player/rlplayer.js`, the pictures `res_10067_c_6.jpg`,
  `res_10117.png`, `res_10136.png`, `res_10137.png`, `res_10141.png` and the thumbnails
  `thumb_813.jpg`, `thumb_882.jpg`, `thumb_883.jpg`. I did not download the three sounds
  (`res_10093.m4a`, `res_139.m4a`, `res_143.m4a`) or the fonts; their durations come from the data.
  The book has no `meta.json` in its file list.
- Decoded with `work\tojson.py` into `scripts2\unscramble\rlprez.json` and `work\decode.py` into
  `scripts2\unscramble\decode.txt`. Positions, styles and the question's raw fields come from small
  scripts over the JSON (output kept in `scripts2\unscramble\slide2.json.txt`).
- Runtime rules settled by reading `player/rlplayer.js` (minified, version 9.3.0, 2025-04-08):
  - A sequence question (`k: 21`, internal type `yt`) is right when every child's
    `sequentialOrder` equals its index among the question's children: `if(b[t].sequentialOrder!==t)
    {O=!0;break}`. So the right order is the order of the Answer Labels in the data, and nothing else.
  - The runtime shuffles the labels itself: `clear` calls `this.ku===s.yt&&this.shuffleAnswers()`,
    and the order comes from `_s(this.children.length)`, a random permutation built with
    `Math.random`. Nothing stops the permutation from being the right order.
  - Dragging a label onto another moves it there and shifts the labels between (each other label's
    `sequentialOrder` is decremented or incremented), so a move is an insert, not a swap. The labels
    sit in a flex container whose CSS `order` follows `sequentialOrder`.
  - The check compares objects, not texts: two labels with the same word would not be
    interchangeable. This sentence has no repeated word, so it never matters here.
- Could not settle, and assumed:
  - The instruction audio object (#19) has the timeline entries `[200,0,0]`, `[1002,0,0]`,
    `[1004,0,1829]`, `[400,3089,0]`, `[1003,3089,0]`. I read these as "show, and play the 1829 ms
    recording when the slide opens". I assume the speaker icon at `[50,130,48,48]` also replays it
    on a click, as ActivePresenter audio objects usually do; the data has no click handler for it.
  - Bit 16 of the question's flags (`"f": 17`) is not one I could name; bit 1 (`It=1`) means the
    question has a right answer.
  - The question has a Timeout handler (event 27, "Timeout Feedback"), but `testMaxTime` is 0 and I
    found no time limit on the slide, so I assume no timer runs.
  - The widget page has `data-player-options="{'hideNavigation':true}"`. I assume bloom-player hides
    its page-turn buttons there, so the question slide, which has no arrows, keeps the player on it.
    I did not check whether a swipe still turns the page.
- I did not run the game.

## 1. The game as the author built it: facts

**Which template.** The inventory lists the widget folder as `C_L Template 4_v1.02`, and that is the
folder name in the book (`<iframe src="activities/C_L%20Template%204_v1.02/index.html">`). The
content is template 6, "Unscramble the Sentence": the start slide's caption is
`'Unscramble the Sentence'`, slide 2 holds a Sequence Question, and the book title is
"6: Unscramble the Sentence". The folder numbers in this set do not follow the book numbers:
"4: Match Audio and Word" uses `C_L Template 7_v1.0`, and "7: Sign language Example" uses
`C_L Template 6_v1.0` (inventory rows 47 and 51). `index.html` and the data name the project
`"LinguaBits"`, author `"efl-manager"`, language `"en-US"`, `textDir "ltr"`.

**Book.** Created 2023-02-23, last uploaded 2025-11-13, English only, tags
`bookshelf:EFL-ClickLearn`. Copyright "SIL-PNG Education for Life".

**Slides.** Three slides, 1280 × 720.

- Slide 1 (#882), start: back arrow `Image_1` (`res_10136`, posts
  `navigate-to-previous-page`), forward arrow `Image_2` (`res_10137`, posts
  `navigate-to-next-page`), `'VERSION 1.0'`, button `'START'` (`nextSlides 1`), caption
  `'Unscramble the Sentence'`, the Click & Learn logo `Image_12` (`res_10141`).
- Slide 2 (#813), the question:
  - `Text Caption_20` at `[273,17,734,65]`: `'Put the words in the correct order.'`, white on a dark
    bar.
  - Audio `Put the words in the correct order` (#19, `mi: 10093`, `md: 1829` ms) at
    `[50,130,48,48]`.
  - `Image_17` (`res_10067_c_6.jpg`) at `[307,121,667,412]`: two children playing with a dog.
  - `Sequence Question_2` at `[230,552,819,129]`, `e: {"a": 2, "m": 1, "f": 17, "s": -2}`: 2 tries,
    1 point. Its seven `Answer Label`s, in the data's order, which is the right order:

    | Label | Text | Position in the question (per cent × 1000) |
    |---|---|---|
    | `Answer Label_4` | `The` | `0%, 0%` |
    | `Answer Label_5` | `children` | `25580%, 0%` |
    | `Answer Label_6` | `are` | `51161%, 0%` |
    | `Answer Label_7` | `playing` | `76741%, 0%` |
    | `Answer Label_8` | `with` | `0%, 51714%` |
    | `Answer Label_9` | `their` | `25580%, 51714%` |
    | `Answer Label_13` | `dog.` | `51161%, 51714%` |

    Every label is the same size (`23260%` × `47831%`, about 190 × 62 px), in a grid of four over
    three, `font-family:'Open Sans';font-size:33px;font-weight:bold`, with a yellow-to-orange
    gradient fill. The capital of "The" and the full stop of "dog." are part of those words'
    labels; there is no separate piece for punctuation. Each label is one word.
  - Handlers on the question: answered correct → `playAudio [139, 2006]`, `showFeedback Correct
    Feedback`; answered incorrect → `playAudio [143, 2503]`, then `Incorrect Feedback` if
    `[0, 3, 3, [-1]]` (tries used equal the maximum), else `Try Again Feedback`; event 27 →
    `Timeout Feedback`.
  - `Button_3` `'READY'` at `[1049,617,196,73]`: `submit [0, 0]`. It has no condition, so READY
    is active from the start.
  - `Image_21` (`res_10117.png`, a yellow X) at `[1186,15,80,79]`: `restart null`, which restarts
    the whole presentation from slide 1.
- Slide 3 (#883), end: the two arrows again, the logo, and `'This activity was made with a Click &
  Learn template. For more information visit www.mytalkingbooks.org or contact use at
  educationforlife@sil.org'`.

**Feedback layouts** (English, inside the widget): Correct `'Correct'` / `'Congratulations, your
answer is correct.'` / `'Continue'` (`nextSlides 1`); Incorrect `'Incorrect'` / `'Sorry, your
answer is not correct.'` / `'Continue'` (`nextSlides 1`); Try Again, the same words with
`'Try Again'` (`hideFeedback`, so the player's arrangement stays).

**Variables and scoring.** `apScoreSubtract = '0'`; `reportMethod 0`, `lms false`; no report slide.

**Bloom pages around it.** The book's `.htm` has: the front cover; a "Picture on Left" page whose
English text begins "The activity on the next page is based on a 'Click & Learn' template. These
templates are created with Active Presenter..."; the widget page (`custom-widget-page`,
`data-activity="iframe"`, `hideNavigation`); title page; credits; inside covers; back cover.

**Copies compared.** None: there is one sentence, one book, one language.

## 2. The pages of the book

| Bloom page | From |
|---|---|
| Front cover | the book's front cover |
| "Picture on Left": about Click & Learn templates | the book's page 1 |
| Ordinary page: title "Unscramble the Sentence" and the Click & Learn logo | slide 1 (the START button and arrows are dropped; bloom-player turns pages) |
| Game page: "Put the words in the correct order." | slide 2 |
| Ordinary page: "This activity was made with a Click & Learn template..." | slide 3 (could also be the credits page) |
| Title page, credits, inside covers, back cover | the book's back matter |

The ordinary page for slide 1 is optional: the book's first page already introduces the game. I
list it because the original has it.

## 3. The game page

### Settings (§2.1)

```html
<div class="bloom-page ..." data-game-script="unscrambleSentence.js"
     data-game-settings='{
        "tryAgainKeepsPlayersWork": true,
        "allowTriesPerTask": 2,
        "offerShowAnswer": false,
        "showAnswerWhenTriesRunOut": false,
        "keepPlayerOnPageUntilFinished": true}'
     data-correct-sound="unscramble-correct.m4a"
     data-wrong-sound="unscramble-wrong.m4a"
     data-game-tasks='[{}]'>
```

- `tryAgainKeepsPlayersWork: true`, because the original's Try Again only hides the feedback and
  leaves the tiles where the player put them.
- `allowTriesPerTask: 2` is the question's `"a": 2`.
- `offerShowAnswer: false` and `showAnswerWhenTriesRunOut: false`, because the original never shows
  the right order.
- `keepPlayerOnPageUntilFinished: true`, because the question slide has no arrows and the widget
  page hides bloom-player's navigation (an assumption, §0).
- `showCheckButton`, `goOnAfterCorrect`, `showResultScreens`, `takeTasksFrom` keep their defaults.
- The two sounds are `res_139.m4a` and `res_143.m4a` from the widget, copied into the book's
  `audio` folder under the names above.
- No `setGame`: the script has no settings of its own.

### Rows (§2.2)

Every row of the original, which has one sentence:

```json
[{}]
```

The row has no values: the sentence is page text, not a row value, because a row holds no text
that a translator would translate (§2.2). A copy with several sentences on one page has one row per
sentence, each naming its sentence text box and its picture (§2.3):

```json
[{"showElements": ["sentence-1", "picture-1"]},
 {"showElements": ["sentence-2", "picture-2"]}]
```

### Elements

| Element | Attributes | Content |
|---|---|---|
| Instruction text box | `data-game-role="instructions"` | "Put the words in the correct order.", recorded by the author with Bloom's talking-book recording (this replaces `res_10093.m4a`) |
| Picture | none on a one-sentence page; `data-game-element-id="picture-1"` on a page of several | `res_10067_c_6.jpg` |
| Sentence text box | `data-game-role="sentence"`; and `data-game-element-id="sentence-1"` on a page of several | "The children are playing with their dog." in each language's `bloom-editable` |

The sentence text box sits where the tiles should appear (the original's `[230,552,819,129]`).
During play the script hides it and lays the tiles out at its place and size. The tiles are made
by the script and are not page elements, so they carry no `data-draggable-id` or `data-target-of`
(§2.7): a reorder game has no targets.

Correct tab: Bloom's Correct elements, plus a text box "Congratulations, your answer is correct."
Wrong tab: Bloom's Wrong elements, plus a text box "Sorry, your answer is not correct." Both are
ordinary translatable text, where the original's were English inside the widget.

No shared data page (§2.5): the game uses no things.

## 4. The script `unscrambleSentence.js`

`declareWhatGameNeeds()` returns:

```ts
{
    expectTaskValues: {},
    useRoles: ["sentence", "instructions"],
    canPlayWithCheckButton: true,
    canPlayWithoutCheckButton: false,
}
```

`startGame(page, host, task, elementsOfTask)`:

1. Finds the sentence text box: among `elementsOfTask` the one with `data-game-role="sentence"`;
   if the row names none, the page's only element with that role (§2.6, §3.1).
2. Reads its text in the player's language. **The design has no call for this** (§6, first item).
   The plan assumes a new `host.readTextOf(textBox): string`, which returns the plain text of the
   `bloom-editable` that shows in the player's language, as `playRecordingOf` already finds the
   recording in that language (§3.3).
3. Cuts the text into pieces, by this rule (proposed, §6):
   - if the text contains `|`, cut at each `|` only, and trim spaces from each piece; this lets an
     author or translator make a piece of several words ("with their"), or cut a language written
     without spaces;
   - otherwise, cut at spaces and at the zero-width space (U+200B), which writers of Khmer, Thai,
     Lao and Burmese often type between words;
   - drop empty pieces. Capitals and punctuation stay with the piece they are typed in, as in the
     original ("The", "dog.").
   Fewer than two pieces is an author's mistake: the script throws, and Bloom reports it.
4. Keeps the pieces in that order as the right order.
5. Makes one tile per piece, in the font and direction of `host.describePlayersLanguage()` (§3.3),
   shuffled with `Math.random`, shuffling again while the order equals the right order (the
   original allowed the right order by chance, about 1 in 5040). The tiles flow in rows that wrap,
   at the place and size of the sentence text box, which the script hides (§3.4).
6. Lets the player drag a tile: while it is dragged over another tile, the tiles between shift to
   make room, as in the original (an insert, not a swap). The script does the dragging itself (§2.7
   says so for drag games).
7. On the first move that changes the order, calls `host.enableCheckButton(true)` (§3.3, §4.4).
   It never disables Check again, because every arrangement is a finished answer.
8. On the first task of the page only (remembered in `host.keepAcrossTasks()`, §3.3), plays the
   instruction text box's recording with `host.playRecordingOf` (the original plays it when the
   slide opens). A tap on the instruction text box plays it again (the original's speaker icon).

It returns:

- `isPlayersAnswerRight()`: compares the tiles' texts, in their current order, with the right
  order. Comparing texts makes two tiles with the same text interchangeable.
- `showRightAnswer()`: moves the tiles into the right order. The original page never calls it
  (`offerShowAnswer` and `showAnswerWhenTriesRunOut` are false), but a copy that turns either on
  gets it.
- `stopGame()`: removes the drag and tap listeners. Bloom puts the page back (§4.10), which removes
  the tiles and shows the sentence text box again.
- No `removeWhatCheckShowed`: the check draws nothing.

Play, under the settings above: the page opens; Bloom shows Check, disabled (§4.2); the script
plays the instruction and shows seven shuffled tiles. The player moves a tile, which enables Check.
Check right: the correct sound, the Correct screen, Next (§4.5); the page is finished (§4.11).
Check wrong the first time: the wrong sound, the Wrong screen with Try Again only (§4.6); Try Again
leaves the tiles as they were (§4.7). Check wrong the second time: the Wrong screen with Next
(§4.9), and the task counts wrong.

## 5. Every behavior a player or an author would notice

| Behavior of the original | Under the design |
|---|---|
| A start slide with the title, "VERSION 1.0", the logo, a START button and two page arrows | Supported with a change: an ordinary Bloom page before the game page holds the title and logo. There is no START; the game starts when its page opens. bloom-player's own navigation replaces the arrows. |
| The instruction "Put the words in the correct order." on a dark bar | Supported: a text box (§2.6 role `instructions`). |
| The instruction's recording plays when the question opens | Supported with a change: the author records the text box in Bloom, and the script plays it with `host.playRecordingOf` at the first task (§3.3). The design does not say whether Bloom itself plays a game page's recordings when it opens. |
| A speaker icon replays the instruction (assumed, §0) | Supported with a change: a tap on the instruction text box replays it; there is no separate icon unless the author adds a picture with its own role. |
| A picture of the sentence | Supported: a picture on the page, or a row's element (§2.3). |
| Seven word tiles in a random order, shuffled again each time the slide is shown | Supported: the script cuts the sentence and shuffles (§3.4 lets it make elements). |
| The random order can be the right order | Supported with a change: the script never shows the right order at the start. |
| Drag a tile; the tiles between shift to make room | Supported: the script does the dragging (§2.7). The design offers no help for dragging. |
| Equal-size yellow tiles in a grid of four, Open Sans bold 33 px | Supported with a change: tiles sized to their text, wrapping in the sentence box's area, in the player's language's font (§3.3 `describePlayersLanguage`). Their colours and size come from the script's own style; the design does not say where a script's style lives. |
| The capital of "The" and the full stop of "dog." are on those tiles, so they give the first and last word away | Supported: the pieces keep what the text has. An author who wants no such hint writes the sentence without them, or with `|` cuts that put the full stop on its own piece. |
| One right order, the order of the labels in the project | Supported: the order of the text in the sentence text box. |
| Two labels with the same word are not interchangeable (the check compares objects) | Supported with a change: the check compares texts, so such tiles are interchangeable. Not visible in this sentence. |
| A second acceptable order | Not in the original, and not supported: the plan has one right order per sentence. |
| READY is active from the start; pressing it before moving anything uses a try | Supported with a change: Check is enabled after the first move (§4.4), so it cannot use a try before then. |
| Right: sound `res_139.m4a`, "Correct / Congratulations, your answer is correct. / Continue", Continue goes to the end slide | Supported: `data-correct-sound`, the Correct tab's text box, Bloom's Next (§4.5). The button says Bloom's "Next", not "Continue" (§4.15). |
| First wrong answer: sound `res_143.m4a`, "Incorrect / Sorry, your answer is not correct. / Try Again"; the tiles stay where they were | Supported: `allowTriesPerTask` 2, `tryAgainKeepsPlayersWork` true, `offerShowAnswer` false (§4.6, §4.7). |
| Second wrong answer: the same words with Continue to the end slide; the right order is never shown | Supported: §4.9, with `showAnswerWhenTriesRunOut` false. |
| One point for a right answer; no points taken off (`apScoreSubtract 0`) | Supported: Bloom's one point (§4.5). |
| A Timeout feedback exists but no time limit runs | Nothing to support. |
| The X button restarts the whole activity from the start slide, with a new shuffle and fresh tries | Not supported: no host call restarts a page from its first task with no tries used. The nearest is a picture with a role that calls `host.goToPage` to the page before; on return, an unfinished page plays its task again from its start (§4.12), which comes close. |
| The question slide has no arrows, and the widget page hides bloom-player's navigation | Supported with a change: `keepPlayerOnPageUntilFinished` true (§4.14). The player can always finish, because two tries end the task. |
| The end slide's credit text and arrows | Supported with a change: an ordinary page or the credits page. |
| The feedback words are English inside the widget; no translator can change them | Supported with a change: Bloom's buttons speak the reader's interface language (§4.15), and the feedback sentences are text boxes on the Correct and Wrong tabs that a translator translates. |
| The editor thumbnail of the question shows the placeholder "Sequence Question" | Supported with a change: on every tab other than Play, and in the PDF and thumbnail, the page shows the sentence text box with the sentence in its right order (§1.3). The answer shows there. |
| **A translator** of the original must get the ActivePresenter project, retype each label, change the label count to the translation's word count, keep the labels in the translation's order, re-record the audio, re-export, and leave the feedback English | Under the design: translates the sentence in the sentence text box like any text, with any number of words in any order; records the instruction; translates the two feedback sentences. A language written without spaces types `|` (or the zero-width space) between pieces. |
| **An author making a new copy with their own sentence** in ActivePresenter: open the project (not in the book; EFL offers it on request), edit the labels of the Sequence Question (add or delete labels; their order in the question is the right order), replace the picture, record the instruction, export HTML5, put the folder in a Bloom widget page | Under the design: duplicate the game page (or the book), type the new sentence, change the picture. No files and no export. Several sentences: either one page per sentence by duplicating the page, which needs no attribute editing; or one page with one sentence text box and picture per sentence, each with `data-game-element-id` and `data-game-role="sentence"`, and one row per sentence. The second needs editing page attributes, for which the design has no control in the Game tool (§2.3 Open, §2.6). |

## 6. Where the design was unclear or silent, or forced an awkward plan

1. **No way to read a text box's text in the player's language.** The game's whole content is a
   sentence, but §3.3 offers `playRecordingOf(textBox)` and `Thing.textBox` (for things only) and
   no call that returns text, and §2.6 forbids finding the visible `bloom-editable` by class.
   I assumed `host.readTextOf(textBox): string`, returning the plain text of the language that
   shows. Change: add it to §3.3, and say whether it returns the text of the language shown on the
   page or of `describePlayersLanguage`, which may differ on a bilingual page.
2. **Where a cut-up text's right answer lives.** §2.2 keeps translatable text out of rows, and §2.7
   describes a drag question's key as tiles and targets. Neither fits a sentence whose pieces
   differ in number and order per language. I assumed the right answer is the text itself, in
   its own order, in the player's language. Change: say in §2.7 (or a new part) that a key may be a
   text on the page whose order is the answer, and that the script makes its tiles from it.
3. **Who cuts the text, and what happens without spaces.** The design is silent. Page settings
   (§2.1) belong to the page, not to a language, so a rule such as "cut at spaces" cannot be set per
   language there, yet an English page and its Khmer translation need different cuts. I put the
   rule in the script and let the text drive it: `|` if present, else spaces and U+200B. Change:
   make the rule Bloom's, as a host call (`host.cutIntoPieces(text)`), so that every game that cuts
   text cuts it the same way, and decide whether Bloom also offers word breaking by
   `Intl.Segmenter` for languages without spaces. The `|` marks then show in the Edit tab, the PDF
   and any reading of that text box; the design should say whether Bloom hides them outside Play.
4. **When Check is enabled when every arrangement is an answer.** §4.4 says Check is disabled while
   the player has "plainly not done the task". Seven tiles in any order are a complete answer, so
   nothing is plainly undone. I assumed "until the first move". Change: say so in §4.4, or let a
   script enable Check at the start.
5. **The answer shows outside Play.** §1.3 shows the page as the author laid it out on every other
   tab and in PDF and thumbnails, so the sentence appears in its right order there. The design has
   no way to mark an element as the source of a game that should not show, or to give the page a
   look for those views. Change: a class or attribute that hides an element outside Play (with the
   Edit tab still showing it to the author), or a statement that this is accepted.
6. **Random order inside a task.** The design shuffles rows (`shuffleTasks`) but says nothing on a
   script shuffling its own pieces, nor how that meets a fresh start on Try Again (§4.7: a new
   shuffle) and a resume (§4.12: the task plays again from its start, so a new shuffle). I assumed a
   script may use `Math.random` and that a new shuffle on each start is right. Change: say so in
   §3.4.
7. **The look of elements a script makes.** `describePlayersLanguage` gives a font and direction,
   but the design says nothing about colours, sizes or where a script's CSS lives, or whether tiles
   should take the sentence text box's style (which Bloom's styles and the book's theme set). I
   assumed the script's own style plus the language's font. Change: say where a script's style
   comes from, and that made text takes the style of the text box it came from.
8. **Script-made text that does not fit.** A translation longer than the English may not fit as
   tiles in the sentence box's area. Bloom checks overflow only for text boxes in the editor. I
   assumed the script wraps tiles and shrinks the font. Change: say who handles it, since the author
   cannot see the tiles outside Play.
9. **Playing a recording when the page opens.** The design does not say whether Bloom plays a game
   page's narration on its own when bloom-player opens it (as it does for talking books), so the
   script plays it, and could play it twice. Change: say whether Bloom's own narration runs on a game
   page.
10. **No restart.** The original's X restarts the activity. No host call restarts a page with its
    tries reset. Change: `host.restartPage()`, or a statement that a page cannot restart.
11. **A page of one task.** §2.2 does not say whether a page with no `data-game-tasks` plays one task
    with no values. I wrote `[{}]`. Change: say that a missing table means one row with no values.
12. **Finding a role among the row's elements.** On a page of several sentences every sentence text
    box has the role `sentence`, and those of other rows are hidden (§2.3). The design does not say
    whether a role search should look only among shown elements. I made the script look in
    `elementsOfTask` first. Change: say that a script looks among the row's elements for a role that
    several rows use, or give a host call that finds a role among shown elements.
13. **Stopping a recording.** `stopGame` cannot stop the instruction recording if the task ends while
    it plays: §3.3 has no call to stop playback. I assumed Bloom stops any recording when a task
    ends. Change: say so in §4.10 and §4.14.
14. **Formatting inside the sentence.** A `bloom-editable` may hold bold, italics or the spans of a
    recording. Reading plain text drops them. I assumed plain text is enough for tiles. Change: say
    that `readTextOf` returns plain text.
15. **Editing rows and roles for a page of several sentences.** The second way of making a new copy
    (one page, several sentences) needs `data-game-element-id`, `data-game-role` and a row per
    sentence, and the design has no control for any of them (§2.3 Open, §2.6). A one-sentence page
    needs none of this, so the template's authors are not blocked, but a "several sentences on one
    page" copy is out of reach of an author who cannot edit HTML. Change: a row editor in the Game
    tool that also sets roles.
