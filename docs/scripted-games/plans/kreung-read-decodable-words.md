# Plan: "read decodable words" in the Kreung (`xkk`) literacy lessons

The game is the ActivePresenter widget that ian_hodgson's Kreung literacy lessons repeat in each
lesson, in a folder named `book 1.N read decodable words`. This plan reads it in two lessons:

- Lesson 1.2, "ហ្យាន់ហ៍ អាន មណឹលហ៍ កឆគ់ វគ្គ ១ ផាប់ ២ - ឯកសារ​ព្រាង", https://bloomlibrary.org/book/CRmpptrygY,
  folder `activities/book 1.2 read decodable words/` (94 files).
- Lesson 1.3, "ហ្យាន់ហ៍ អាន មណឹលហ៍ កឆគ់ វគ្គ ១ ផាប់ ៣ - ឯកសារ​ព្រាង", https://bloomlibrary.org/book/wVnst3Tzrp,
  folder `activities/book 1.3 read decodable words/` (89 files).

Lesson 1.12 (https://bloomlibrary.org/book/PHiT9Ihmuf) and lesson 1.4
(https://bloomlibrary.org/book/b928Ww18Vr) were glanced at to confirm the pattern.

**Verdict.** The design can play this activity as its author built it, but only by using none of
what the design is built around. The activity has no questions: the player sees one word at a
time on a card, taps it to hear it, steps forward and back with two arrows, and ends on a grid of
all the lesson's words, each of which plays its recording when tapped. A script can do all of that
(§3.3 `playRecordingOf`, §2.5 `findThings`), on a page with no Check button and no result screens,
by never reporting an answer. What is lost is small for the player: the back arrow on the first
card no longer returns to the title (the host has no call to turn back a page), and the English
"Resume Presentation" offer goes. What is unclear is larger: the design does not say what a page
that never reports is (it never finishes, §4.11, and its saved record stays empty), whether
bloom-player narrates the recorded words by itself, and how a page copied into the next lesson's
book keeps its script. The comparison of two lessons answers the question this game was chosen
for: everything but the words and their recordings is the same in every lesson, so with the words
on one page of shared data (§2.5) the other two pages copy unchanged from lesson to lesson. A later
lesson's words are not a superset of an earlier one's: no word of lesson 1.2 appears among lesson
1.3's.

## 0. Sources, and what I could not check

- Read: `design.md` (this folder's parent), the section "How this was read" in
  `D:\bloom-game-experiments\widget-survey\teacher-games.md`, and the Kreung rows of
  `inventory.md` (groups 4, 23, 24 and 152).
- Downloaded, under `D:\bloom-game-experiments\widget-survey\downloads\kreung\`: each book's `.htm`
  and `meta.json` for lessons 1.2, 1.3 and 1.12; every file of the two widget folders except
  `player/` (all pictures and recordings, `rlprez.js`, `rlprez.css`, `index.html`); the
  `rlprez.js` of `book 1.12 read decodable words` and of `book 1.4 read decodable words`. I ran no
  downloaded code and opened no downloaded HTML.
- Decoded with `work\tojson.py` and `work\decode.py`; the outputs are
  `D:\bloom-game-experiments\widget-survey\scripts2\kreung\l12.txt`, `l13.txt`, `l112.txt` and
  `l14.txt`. My own scripts in the same folder: `fetch.py` (downloads by objectId and folder),
  `pages.py` (lists a book's pages and texts: `l12-pages.txt`, `l13-pages.txt`, `l112-pages.txt`),
  `rects.py` (each object's rectangle: `l12-rects.txt` and so on) and `sheet.py` (matches each
  word card with its grid cell by the MD5 of their recordings, and draws both pictures side by side:
  `l12-sheet.png`, `l13-sheet.png`, `l12-map.txt`, `l13-map.txt`). MD5s of files I did not download
  come from `work\files.json`.
- In lessons 1.2 and 1.3 every word is a **picture** of text, not text. I read the 31 pictures by
  eye. Every one of them also appears as text in the same book's quiz pages (the "Quiz Page"
  pages, as a word of a sentence or as an answer choice), and I quote the Khmer from that text. For
  one word, lesson 1.2 slide 8, I could not tell from the picture alone whether the vowel is ឹ or
  ឺ; the quiz text has "ឃឺង", and I use that.
- No English gloss of any word or instruction is given in the widget or in the books, so I give
  none. The only English the author wrote is the folder name, "read decodable words", and the
  ActivePresenter project name, "stage 1 decodable words flashcards". The books' English title
  calls the language "Kachok" ("Learn to read Kachok Unit 1 Book 2 - DRAFT"); the inventory and
  the brief call the series Kreung. I use the language code `xkk`, which both agree on.
- Not settled, because I did not run the game:
  - whether ActivePresenter's player toolbar shows inside Bloom (`ShowToolbar` is
    `[true, true, true, true]` in `params`, and `Navigation` is `[2, 2, 2, 1]`, whose meaning I
    did not look up);
  - what the second number of `playAudio [10105, 705]` is. It is not the file's length: ffprobe
    gives res_10105.m4a 1.173 s, res_10109.m4a 1.382 s, res_10118.m4a 0.987 s, against 705, 914 and
    549;
  - whether tapping a second word while one plays stops the first;
  - what the player sees when the last slide's 3-second timeline ends (it has no `pause`), and
    whether the project-level "Resume Presentation" offer ever shows inside bloom-player.

## 1. The game as the author built it: facts

**The same in both lessons** (the same object names, rectangles and handlers; same MD5 for every
shared picture):

- Project `"stage 1 decodable words flashcards"`, slide size `[1280, 720]`, author `"hodgs"`.
  The same project name is in lessons 1.4 and 1.12, so each lesson's widget is a copy of one
  project with the words replaced.
- **Slide 1** (#70), a title: `Image_93` (res_10050, an orange bar, `[22, 22, 502, 106]`) under
  `Shape_92` text `'លំហាត់ ៖ ពាក្យ​អាច​អាន'`; `Image_95` (res_10122 in 1.2, res_10185 in 1.3, same MD5:
  a red bar, `[267, 280, 662, 106]`) under `Shape_94` text `'លំហាត់ ៖ សូម​អាន​ពាក្យ​មួយៗ'`;
  `Image_90` (res_10031, a red circle with a white right arrow, `[1179, 317, 86, 86]`), on click
  `nextSlides 1`. ON load `pause null`. The two texts are character for character the same in
  lessons 1.2, 1.3, 1.4 and 1.12.
- **One slide per word** (slides 2 to 17 in 1.2, 2 to 16 in 1.3): one picture of the word on a
  green card (`Image_89` or `Image_90`, about `[192, 180, 897, 362]`), on click
  `playAudio [<recording>, <n>]`; `res_10031` at the right, `[1179, 317, 86, 86]`, on click
  `nextSlides 1`; `res_10034` (a left arrow) at the left, `[15, 317, 86, 86]`, on click
  `prevSlides 1`. ON load `pause null`. The recording does not play until the player taps.
- **The last slide**, a grid (slide 18 #69 in 1.2, slide 17 #69 in 1.3): `Image_74`, a 4 × 4 grid
  of green cells (`res_10000_c_20` in 1.2, `res_10000_c_22` in 1.3, same MD5, `[0, 177, 1280,
  530]`); over each cell, a second picture of one word (transparent background, its own file), on
  click `playAudio` of that word. The grid holds the words in the order of the word slides, row
  by row (`l12-map.txt`, `l13-map.txt`). The slide has no arrows and no `pause`.
- No question anywhere: no answer key, no tries (`e.a`), no points (`e.m`), no variables but
  `apScoreSubtract = '0'`, no JavaScript. The six feedback pop-ups (Correct, Incorrect, Try Again,
  Complete, Incomplete, Timeout) are ActivePresenter's English defaults and nothing shows them. A
  project-level handler shows "Resume Presentation / Would you like to resume the presentation
  from the last slide viewed?" with Resume and Restart when `apLastSessionIncomplete` is true.
- Each word's recording is stored twice with the same bytes: once for its card and once for its
  grid cell (1.2: res_10105 = res_10072, ... res_10121 = res_10088; 1.3: res_10171 = res_10140, ...
  res_10184 = res_10155; 1.12: 48 recordings, 24 distinct).

**What changes between lessons 1.2 and 1.3:**

| | Lesson 1.2 | Lesson 1.3 |
|---|---|---|
| Words | 16 | 15 |
| Word slides | 2 to 17 | 2 to 16 |
| Grid | 16 cells filled | 15 cells filled, the last cell (row 4, column 4) empty |
| Word pictures | res_10089 to res_10106 (cards), res_10055 to res_10070 (grid) | res_10156 to res_10170, res_10125 to res_10148 |
| Recordings | 32 files, 16 distinct | 30 files, 15 distinct |

Lesson 1.2's words, card order (= grid order, row by row), with the card's recording:

| # | Word | Card slide, picture, recording | Grid picture, recording |
|---|---|---|---|
| 1 | កតែក | 2, res_10089, res_10105 | res_10056, res_10072 |
| 2 | ពិញ | 3, res_10106, res_10107 | res_10068, res_10073 |
| 3 | ជែម | 4, res_10091, res_10108 | res_10066, res_10074 |
| 4 | កណា | 5, res_10092, res_10109 | res_10055, res_10075 |
| 5 | ឃម | 6, res_10093, res_10110 | res_10061, res_10076 |
| 6 | ឃ្លុយ | 7, res_10094, res_10111 | res_10064, res_10077 |
| 7 | ឃឺង | 8, res_10095, res_10112 | res_10062, res_10078 |
| 8 | កុង | 9, res_10096, res_10113 | res_10057, res_10079 |
| 9 | ធូ | 10, res_10097, res_10114 | res_10067, res_10080 |
| 10 | គែល | 11, res_10098, res_10115 | res_10060, res_10081 |
| 11 | គែប | 12, res_10099, res_10116 | res_10059, res_10082 |
| 12 | យត | 13, res_10100, res_10117 | res_10070, res_10083 |
| 13 | គើប | 14, res_10101, res_10118 | res_10058, res_10085 |
| 14 | ឃូ | 15, res_10102, res_10119 | res_10063, res_10086 |
| 15 | ពែត | 16, res_10103, res_10120 | res_10069, res_10087 |
| 16 | ចន្ទី | 17, res_10104, res_10121 | res_10065, res_10088 |

Lesson 1.3's words:

| # | Word | Card slide, picture, recording | Grid picture, recording |
|---|---|---|---|
| 1 | ចៀម | 2, res_10156, res_10171 | res_10125, res_10140 |
| 2 | កេង | 3, res_10157, res_10172 | res_10126, res_10141 |
| 3 | កថឹយ្គ | 4, res_10158, res_10173 | res_10127, res_10142 |
| 4 | ដេ | 5, res_10159, res_10174 | res_10128, res_10143 |
| 5 | លិង | 6, res_10160, res_10175 | res_10129, res_10144 |
| 6 | ហា | 7, res_10161, res_10176 | res_10130, res_10145 |
| 7 | ចាវ | 8, res_10162, res_10177 | res_10131, res_10146 |
| 8 | កឹយ្គ | 9, res_10163, res_10186 | res_10148, res_10147 |
| 9 | ចកិយ្គ | 10, res_10164, res_10178 | res_10133, res_10149 |
| 10 | ចួ | 11, res_10165, res_10179 | res_10134, res_10150 |
| 11 | ឡួម | 12, res_10166, res_10180 | res_10135, res_10151 |
| 12 | សសិយ្គ | 13, res_10167, res_10181 | res_10136, res_10152 |
| 13 | ហឹយ | 14, res_10168, res_10182 | res_10137, res_10153 |
| 14 | ពោ | 15, res_10169, res_10183 | res_10138, res_10154 |
| 15 | សឡា | 16, res_10170, res_10184 | res_10139, res_10155 |

**No word is shared between the lessons.** No word of lesson 1.2 is among lesson 1.3's, and none of
either is among lesson 1.12's 24 (`'សឹះ'`, `'តាស់'`, `'តះ'`, `'ម៉ាសម៍'`, `'ប៉ក្លាស'`, `'ប៉ក្លះ'`, `'ញួម'`,
`'ហគ់ម៍'`, `'យ៉ះ'`, `'យ៉ាក់'`, `'ទែះ'`, `'តនិះ'`, `'ចុះ'`, `'ន្ទែម់'`, `'ដោះម៍'`, `'គ្រិះ'`, `'ណះ'`, `'កោះ'`,
`'ប្យ៉ល់'`, `'អូះ'`, `'ន្តូះ'`, `'សឹក'`, `'តូះ'`, `'ដយ់'`) or among the 34 distinct text captions of
lesson 1.4's widget (checked by script against the decoded text). No recording file of the
two lessons has the MD5 of a file in the other. Each lesson's list is new words; it is not a
superset of the last lesson's.

**Within one lesson, the words are shared with other activities.** In lesson 1.2, the widget
`book 1.2 write decodable words1` holds the same 16 card pictures and both arrows (18 files with
the same MD5). In lesson 1.3, `book 1.3 write decodable words1` holds 17 of this widget's
pictures. The book's quiz pages use the words as text inside sentences, for example lesson 1.2's
"១. កន កតែក ... ជែម កក។" and the answer choices "ពិញ", "ចា", "យ៉ោប". The quiz pages carry no
recordings, so the recordings of the words exist only inside widgets.

**How the author's method changed in later lessons.** In lessons 1.4 and 1.12 the words are text
(`Text Caption_92`, click `playAudio`) over one card picture (`res_10173`), not pictures of text.
Lesson 1.12 has 24 words and splits its grid over two slides of 12 (`Slide 26`, `Slide 27`, 3 rows
of 4); the first has both arrows and the second only the left one. In lesson 1.4, slide 25 shows the text `'ហៃ'`, whose caption plays
res_10197, while the card picture under it plays `[10105, 705]`, which is lesson 1.2's recording
of កតែក (same file name, same MD5 in both books). That handler was left over when the project was
copied from an earlier lesson; a player who taps the card's edge hears the wrong word.

## 2. The pages of the book

Lesson 1.2's book has 24 pages. The widget is page 8 (page number 5), after the consonant and
vowel review grids and before "write decodable words". This plan replaces only that one widget
page, with three pages; the other widgets stay widget pages and are out of this plan's scope.

| # | Page | From |
|---|---|---|
| 0 to 3 | Front cover, inside front cover, title page, credits | the book |
| 4 | "អក្ស៝ ផៀសា កឆគ់ (អក្សរភាសាកចក់)", a chart of letters | the book |
| 5 | "តួរអក្សរ​ក្នុង​មេរៀនេះ", the letters of this lesson (pictures) | the book |
| 6, 7 | widgets: consonant review grid2, vowel review grid5 | the book, unchanged |
| **8a** | **ordinary page: the title and the instruction** | slide 1 |
| **8b** | **game page: one word at a time** (`wordCards.js`) | slides 2 to 17 |
| **8c** | **game page: all the words; also the lesson's shared data** (`hearWordOnTap.js`) | slide 18 |
| 9 to 11 | widgets: write decodable words1, read sight words, read sentences | the book, unchanged |
| 12 to 18 | seven Quiz Pages | the book |
| 19 | "ប៉ះ​ពាក្យ​មុន​គេ" with a picture | the book |
| 20, 21 | widgets: consonant review grid3, vowel review grid4 | the book |
| 22, 23 | back covers | the book |

Lesson 1.3 is the same with its own pages around it: the widget is page 11, and 8a, 8b, 8c take
its place. Lesson 1.12 needs two grid pages (8c and 8d), one for each of its grid slides.

## 3. The game pages

### 3.1 Page 8a, the title (ordinary page)

Two text boxes in `xkk`: "លំហាត់ ៖ ពាក្យ​អាច​អាន" on an orange box and "លំហាត់ ៖ សូម​អាន​ពាក្យ​មួយៗ" on a red
box. No script. The slide's next arrow becomes the ordinary page turn.

### 3.2 Page 8c, all the words (the lesson's shared data)

This page comes first in the description because page 8b reads its words from it.

Settings and rows:

```html
<div class="bloom-page ..." data-game-script="hearWordOnTap.js"
     data-game-settings='{"showCheckButton": false, "showResultScreens": false}'
     data-game-tasks='[{}]'
     data-correct-sound="none" data-wrong-sound="none">
```

One row with no values (§2.2, a row may have none). The page reports nothing, so the result sounds
never play; `none` is set so that the page says so.

Elements:

- A picture of the 4 × 4 green grid (res_10000_c_20, the same picture in every lesson), always
  shown.
- One `xkk` text box per word, placed by the author over a cell, row by row, each recorded with
  Bloom's Talking Book tool, each carrying `data-game-kind="decodableWord"` and
  `data-game-value="<n>"` (§2.5). These text boxes are the lesson's real data. Lesson 1.2:

| `data-game-value` | text box (`xkk`) | recording to bring in |
|---|---|---|
| 1 | កតែក | res_10105.m4a |
| 2 | ពិញ | res_10107.m4a |
| 3 | ជែម | res_10108.m4a |
| 4 | កណា | res_10109.m4a |
| 5 | ឃម | res_10110.m4a |
| 6 | ឃ្លុយ | res_10111.m4a |
| 7 | ឃឺង | res_10112.m4a |
| 8 | កុង | res_10113.m4a |
| 9 | ធូ | res_10114.m4a |
| 10 | គែល | res_10115.m4a |
| 11 | គែប | res_10116.m4a |
| 12 | យត | res_10117.m4a |
| 13 | គើប | res_10118.m4a |
| 14 | ឃូ | res_10119.m4a |
| 15 | ពែត | res_10120.m4a |
| 16 | ចន្ទី | res_10121.m4a |

  Lesson 1.3:

| `data-game-value` | text box (`xkk`) | recording to bring in |
|---|---|---|
| 1 | ចៀម | res_10171.m4a |
| 2 | កេង | res_10172.m4a |
| 3 | កថឹយ្គ | res_10173.m4a |
| 4 | ដេ | res_10174.m4a |
| 5 | លិង | res_10175.m4a |
| 6 | ហា | res_10176.m4a |
| 7 | ចាវ | res_10177.m4a |
| 8 | កឹយ្គ | res_10186.m4a |
| 9 | ចកិយ្គ | res_10178.m4a |
| 10 | ចួ | res_10179.m4a |
| 11 | ឡួម | res_10180.m4a |
| 12 | សសិយ្គ | res_10181.m4a |
| 13 | ហឹយ | res_10182.m4a |
| 14 | ពោ | res_10183.m4a |
| 15 | សឡា | res_10184.m4a |

  In lesson 1.3 the cell at row 4, column 4 stays empty, as in the original. Lesson 1.12 has two
  such pages, with values 1 to 12 on the first and 13 to 24 on the second; findThings collects
  both (§2.5, "from every page of the book").

- No `data-game-role` and no `data-game-element-id`: the script finds the words by
  `data-game-kind` (§2.6).
- Correct and Wrong tabs: nothing; the page shows no result screens.

### 3.3 Page 8b, one word at a time

```html
<div class="bloom-page ..." data-game-script="wordCards.js"
     data-game-settings='{"showCheckButton": false, "showResultScreens": false}'
     data-game-tasks='[{}]'
     data-correct-sound="none" data-wrong-sound="none">
```

One row with no values. The whole deck of words is one task, because a task can only end with a
reported answer and the player must be able to go back (see §6, the first two points).

Elements, the same in every lesson:

- The card: a box with the green background, at the slide's place (`[192, 180, 897, 362]` of
  1280 × 720), `data-game-role="wordCard"`. It holds no text of its own in the saved page.
- The right arrow picture (res_10031), `data-game-role="nextWord"`, at the right edge.
- The left arrow picture (res_10034), `data-game-role="previousWord"`, at the left edge.
- Correct and Wrong tabs: nothing.

On every tab but Play (§1.3), the card shows empty, because the word is put there by the script.
This is a change: the original's editor showed the first word.

## 4. The scripts

### 4.1 `hearWordOnTap.js` (page 8c)

- `declareWhatGameNeeds()` returns
  `{ expectTaskValues: {}, useKindsOfThing: ["decodableWord"], canPlayWithCheckButton: false,
  canPlayWithoutCheckButton: true }`.
- `startGame(page, host, task, elementsOfTask)`: finds every element of the page with
  `data-game-kind="decodableWord"` (§2.6) and adds a tap listener to each, which calls
  `host.playRecordingOf(box)` (§3.3; one recording at a time). It returns `{ stopGame }`.
- `stopGame()` removes the listeners.
- It never enables Check, never reports a move or an answer, and never calls `finishPage`.

### 4.2 `wordCards.js` (page 8b)

- `declareWhatGameNeeds()` returns
  `{ expectTaskValues: {}, useKindsOfThing: ["decodableWord"], useRoles: ["wordCard",
  "nextWord", "previousWord"], canPlayWithCheckButton: false, canPlayWithoutCheckButton: true }`.
- `startGame(page, host, task, elementsOfTask)`:
  - `words = host.findThings("decodableWord")`, ordered by value (§2.5, §3.3): 16 in lesson 1.2,
    15 in 1.3, 24 in 1.12, with no setting to say how many.
  - `memory = host.keepAcrossTasks()` (§3.3); the index of the shown word is
    `memory.index ?? host.readSavedRecord()?.index ?? 0`, so that a player who leaves and comes
    back sees the word they left (§4.12 would otherwise restart the one task from word 1).
  - `show(i)`: empties the card, clones `words[i].textBox` (§3.3 `Thing`: the script clones before
    putting it on the page) into the card, hides the left arrow when `i` is 0, saves `i` with
    `host.saveRecord({ index: i })`.
  - Tap on the card: `host.playRecordingOf(words[i].textBox)`.
  - Right arrow: `show(i + 1)`; on the last word, `host.goToNextPage()` (§3.3), which turns to the
    grid page 8c, as the original's last card goes to the grid slide.
  - Left arrow: `show(i - 1)`.
  - Returns `{ stopGame }`.
- `stopGame()` removes the listeners and the cloned word.
- It never enables Check and never reports. The page is never finished in the sense of §4.11.

## 5. Every behavior a player or an author would notice

| Behavior of the original | In this plan |
|---|---|
| A title slide with "លំហាត់ ៖ ពាក្យ​អាច​អាន" and "លំហាត់ ៖ សូម​អាន​ពាក្យ​មួយៗ" and a right arrow | Supported with a change: an ordinary page; the page turn replaces the arrow. |
| One word per card, in the author's order | Supported: `findThings` ordered by value (§2.5, §3.3). |
| The word is a picture of text (1.2, 1.3) | Supported with a change: an `xkk` text box in the collection's font. The author of 1.4 and 1.12 had already moved to text. |
| Tapping the card plays the word's recording; nothing plays by itself | Supported (§3.3 `playRecordingOf`), if bloom-player does not narrate the recorded text boxes of a game page on its own; the design does not say (§6). |
| Right arrow: the next word | Supported, inside one task (§4.2 of this plan). |
| Left arrow: the previous word | Supported inside one task. With one task per word it would not be supported (§6). |
| Left arrow on the first card: back to the title slide | Supported with a change: the arrow is hidden on the first word and the reader turns back the page; the host has no call to turn back (§6). |
| Right arrow on the last card: the grid | Supported: `host.goToNextPage()` (§3.3). |
| A grid of all the words, each plays its recording when tapped | Supported: page 8c and `hearWordOnTap.js`. |
| Lesson 1.3's grid has one empty cell; lesson 1.12 splits 24 words over two grid slides | Supported: the author lays out the text boxes; things are found on every page (§2.5). |
| The grid slide has no arrows, so the widget ends there | Supported with a change: the reader turns the page, as on any page. |
| No judging, no score, no feedback | Supported with a change: the pages never report, so Bloom shows no button and no screen (§2.1 `showCheckButton`, `showResultScreens`). The pages are never "finished" and their saved record counts nothing (§6). |
| "Resume Presentation" offer, in English, after an unfinished session | Supported with a change: no offer (§4.1 resumes without asking); the card page reopens at the word left, by `saveRecord`. |
| ActivePresenter's toolbar, if it shows | Not supported, and not settled whether it shows. Bloom has its own page controls. |
| Each recording stored twice, once per card and once per grid cell | Supported with a change: one recording per word, on its text box, used by both pages. |
| Tapping one part of a card plays a word left over from another lesson (lesson 1.4, slide 25) | Gone: each word is one text box with one recording, so the two cannot disagree. |
| Author making the next lesson | Copies pages 8a, 8b and 8c into the new book; changes only page 8c: the words, their recordings, and `data-game-value` 1 to N on each box, set by editing the page (§2.6 gives no Game tool control; §2.5 does not say how kind and value are set). Pages 8a and 8b do not change. Whether the copied page keeps its script is not designed (§6). |
| Author adding a word between two others | Renumbers every later box's `data-game-value` by hand (§6). |
| A "write decodable words" page of the same lesson, if converted | Supported: it can use the same kind `decodableWord` and the same page 8c (§2.5). |
| Translator | Translates the two instruction texts on page 8a. The words are the lesson's reading content in `xkk` and are not translated; a version in another language is a new lesson, with new words. |

## 6. Where the design was unclear or silent, or forced an awkward plan

1. **A page with nothing to judge.** The whole of §4 is about answers, and this activity has
   none. The plan works by never calling a report, which the design does not forbid, but it does
   not say what follows: the page never reaches §4.11, its `SavedPageProgress` stays at
   `tasksPlayed: 0`, `addScoreTo` has nothing to add, and `finishPage` cannot be used because a
   finished page ignores moves (§4.16), which would stop the grid's words from playing. I assumed
   that a script may run without ever reporting. Change: let `WhatGameNeeds` say that the script
   judges nothing; Bloom then shows no buttons, records the page as visited (or finished when the
   script says so) and keeps passing moves to the script after it is finished.
2. **Going back to an earlier task.** Tasks only go forward, and a task ends only when an answer
   is reported (§4.5 to §4.10). A plan with one row per word, the natural use of the table of
   tasks, cannot offer the left arrow, and would have to report each word as answered right to
   move on, which counts 16 right answers that no one gave. So the plan puts the whole deck in one
   task and leaves the table of tasks empty. Change: a host call that ends the task without a
   result and names the next task (the previous row, or the next), or a page setting that lets
   the player step between rows.
3. **No call to turn back a page.** `GameHost` has `goToNextPage`, `goToContentsPage` and
   `goToPage(pageId)`, but no previous page. The first card's left arrow, which went back to the
   title, is therefore hidden. `goToPage` would need the title page's id in a script setting, and
   `ValueKind` has no string kind for it (point 5). Change: add `goToPreviousPage()`.
4. **Does bloom-player narrate a game page's recorded text?** The words are recorded text boxes,
   which is how Bloom's talking books play text. If bloom-player plays a page's recordings when
   the page opens, as a talking book, the grid page would read all 16 words aloud by itself, which
   the original never does. The design does not say. I assumed it does not. Change: say that on a
   game page bloom-player plays no recording by itself; only the script does.
5. **The kind a script uses is fixed in the script.** `useKindsOfThing` is a constant list, and
   `expectGameSettings` uses `ValueKind`, which has no string, although `setGame` values may be
   strings (§2.1). So `wordCards.js` cannot be told by its page to show `sightWord` things
   instead of `decodableWord` things, and the lesson's "read sight words" widget, which has the
   same name pattern and, by its folder name, the same purpose, needs a copy of the script.
   I did not decode that widget. Change: add `"string"` to `ValueKind`, and let a page name in
   `setGame` the kind the script reads.
6. **A thing's value is a number, and the order is by value.** Words have no number; the plan
   gives each its position, 1 to N. Inserting a word means renumbering every later one by hand.
   Change: order things of one kind by their place in the book when their values are equal or
   absent, or let a value be a string key.
7. **How the author sets `data-game-kind` and `data-game-value`.** §2.6 says roles are set by
   editing the page, with no Game tool control; §2.5 is silent for kinds and values. For this
   series that is 15 to 24 boxes, two attributes each, in each of more than 15 lesson books. I
   assumed editing the page. Change: a control in the Game tool, or Bloom setting the value from
   the box's order on a page that holds one kind.
8. **Sharing between books.** §2.5 shares data among the pages of one book. This series is many
   books, each a lesson, whose scripts, layouts, pictures and instruction texts are the same and
   whose words differ. The plan handles that by copying pages 8a and 8b unchanged and replacing
   page 8c's words, but the design does not say where `data-game-script`'s file lives, whether a
   game page copied into another book (or made from a template page) brings its script, or how a
   series keeps one copy of a script. Change: say where script files live and that a copied game
   page brings its script and settings.
9. **`playRecordingOf` and clones.** `Thing` says the script clones an element before putting it
   on the page, and in the editor the thing's elements are copies fetched from other pages. The
   design does not say whether `playRecordingOf` can play a copy or a clone, whose recording is
   in a file named by the original's id. I assumed it can, given the thing's `textBox`. Change:
   say that `playRecordingOf` takes any text box of a thing, original or copy.
10. **Stopping a recording.** When the player leaves the page mid-word, or `stopGame` runs, nothing
    in `GameHost` stops the recording. I assumed Bloom stops it when a task ends. Change: say so in
    §4.10 and §4.14.
11. **Text boxes as tap targets in Play.** The grid's words are text boxes that the script makes
    tappable. The design does not say whether text boxes are editable in the editor's Play tab,
    where a tap would put a caret in the word instead of playing it. Change: say that in Play no
    text box is editable.
12. **What the editor shows of a script-filled element.** §1.3 says a page shows the first row's
    elements and values outside Play. A card filled by the script from a thing shows empty there,
    so the author sees an empty card on the Start tab. Change: let a script, or a page setting,
    name a thing to show in a role's element outside Play, or accept the empty card.
13. **Recordings that already exist.** Each lesson's recordings exist as `.m4a` files. The design
    assumes text boxes recorded in Bloom; it says nothing of bringing in recordings made
    elsewhere. Not a design change for scripts, but the author of each lesson would otherwise
    record 15 to 24 words again.
