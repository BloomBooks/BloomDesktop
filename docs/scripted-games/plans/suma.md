# Plan: "Actividad de suma de números hasta de cuatro cifras" against `design.md`

The game is Luis Reyes's addition quiz (Spanish text, Salvadoran Sign Language videos), uploaded
to Bloom Library on 2024-07-07 (https://bloomlibrary.org/book/YWNw1poRVE). In the original book it
is one widget page holding an ActivePresenter 9.1.5 export of 19 slides: a start slide, two
explanation slides, 14 questions, a report slide and an end slide. This plan rebuilds it as Bloom
pages with scripted game pages, using only `design.md`, and cites that document by part (§2.4).

**Verdict.** The design can play all 14 questions with their values, tries, Try Again, result
screens and sign-language clips, on seven game pages that add to one score. It cannot reproduce the
report slide (score, percentage, the 80% pass mark), the review of answers ("Revisar Curso"), the
restart button, the "Incompleto" message that costs no try, or the rule that the player cannot skip
a question. Several smaller things change: button labels become Bloom's, Bloom adds result sounds
that this game does not have, and resume no longer asks.

## 0. What I read, and what I could not check

- `design.md`; the survey `teacher-games.md` (section 4 and "What all five share"); the decoded
  `.compact.txt`, `.txt` and `.json`; the book's `.htm` and `meta.json`; the pictures
  `res_10014.png`, `res_10015.png`, `res_10016.png`, `res_10024_c_14.png`, `res_10049.gif`,
  `res_10050.gif` and the slide thumbnails `thumb_72`, `thumb_74`, `thumb_81`, `thumb_183`,
  `thumb_304`; the lengths of the videos (with `ffprobe`); `player/rlplayer.js` and
  `rlplayer.lang.es-ES.js` for a few runtime rules.
- The decode does not print table cells or positions, so I read them from the `.json` with a small
  script: each table's cells, and the rectangle of each tile, drop zone and text input. The
  pairing of tiles with drop zones comes from those rectangles (each zone lies under one column of
  the table), and every sum in the table below checks: the tiles that the key accepts in each zone
  are the digits of the sum.
- I did not run the game. Three runtime details stay unknown: which states of a drag question or
  of a twelve-blank question the runtime calls "Incompleto" (for a single text entry it is "nothing
  typed", `void 0===h` in `rlplayer.js`); what happens when a tile is dropped on a zone that holds a
  tile; and whether the clips autoplay (the survey says they play on load; each video object starts
  at time 0 of its slide's timeline, which agrees).
- This game has **no sound**: the decoded slides contain no `playAudio` action and the resources
  hold no audio file. (The survey's "Correct and Incorrect play a short sound in most questions"
  is about the five games together.)

## 1. The pages of the book

The original's Bloom pages are kept: front cover, inside front cover, title page, credits, and the
page with the greeting video ("Saludo..", `video/88d909fc-….mp4`, 30 s). The widget page is replaced
by pages 6 to 17 below. All pages keep the book's layout, Device16x9Landscape. Every slide of the
original has the same whiteboard background picture (`res_10026_c_13.png`); each new page below has
it as its background picture.

| # | Page | From slide | Kind |
|---|---|---|---|
| 1-4 | Front cover, inside front cover, title page, credits | (Bloom pages) | xMatter, unchanged |
| 5 | "Saludo.." greeting video | (Bloom page) | ordinary page, unchanged |
| 6 | Start: the title | 1 | ordinary page |
| 7 | Explanation 1: "Suma de números de cuatro cifras sin llevar" | 2 | ordinary page |
| 8 | Drag the digits of the sum, without carrying | 3, 4 | game page, 2 rows |
| 9 | Type the digits of both addends and the sum, without carrying | 5, 6 | game page, 2 rows |
| 10 | Explanation 2: "Suma de números de hasta cuatro cifras llevando tres veces" | 7 | ordinary page |
| 11 | Drag the digits of the sum and the three carries | 8, 9 | game page, 2 rows |
| 12 | Type the digits, with carrying | 10, 11 | game page, 2 rows |
| 13 | Drag the missing digits of the addends | 12 | game page, 1 row |
| 14 | Is the result right? (true or false) | 13, 14 | game page, 2 rows |
| 15 | Addition pyramids | 15, 16, 17 | game page, 3 rows |
| 16 | Report ("Reporte") | 18 | **cannot be built** (§4.13); see the table in section 3 |
| 17 | End: "Gracias por su visita mi perfil" | 19 | ordinary page, without its restart button |
| 18-19 | Inside and outside back cover | (Bloom pages) | xMatter, unchanged |

The seven game pages are needed because the design gives a page one script (§1.2) and the
original interleaves kinds of question and explanation slides. The 14 rows across them are the
original's 14 questions, in the original order.

### Page 6, start (slide 1)

Ordinary page: the title "Actividad de suma de números hasta de cuatro cifras" in a text box, the
background picture `res_10031.png` and the pictures `res_10025.png` and `res_10000.jpg` in their
places. The original's "Inicio" button and its two arrows (which posted `navigate-to-previous-page`
and `navigate-to-next-page` to Bloom) are left out: turning the page does what they did.

### Page 7, explanation 1 (slide 2)

Ordinary page: the title text "Suma de números de cuatro cifras sin llevar"; on the left the LESSA
clip `res_10032.mp4` (18 s); on the right the ESMATE explanation video `res_10004.mp4` (113 s). Each
video in the original has its own play, pause and replay buttons. The "Continua" button becomes the
page turn.

### Page 10, explanation 2 (slide 7)

As page 7: the title "Suma de números de hasta cuatro cifras llevando tres veces", the LESSA clip
`res_10041.mp4` (21 s) on the left and the ESMATE video `res_10011.mp4` (87 s) on the right.

### Page 17, end (slide 19)

Ordinary page: background `res_10030.png`, the text "Gracias por su visita mi perfil". The
original's restart button (the picture `res_10029.png`, action `restart`) has nothing to do in the
design and is left out; the previous and next arrows become page turns.

### What every game page has in common

- Settings (§2.1). Every game page names a score shared by all seven, so the quiz has one score
  (§4.13, a Proposal). Every page states `tryAgainKeepsPlayersWork` and `goOnAfterCorrect` even
  where they equal the defaults, because those defaults are Open (§2.1). `offerShowAnswer` is false
  because the original never shows the answer during play.
- The Check button (§2.1 `showCheckButton`, default true) stands for the original's "Enviar".
- Elements that are part of the page (no row names them, §2.3): the background picture, the
  instruction text box (except on page 15), and the place where the script draws: an empty box with
  `data-game-role="sum-grid"` (pages 8, 11, 13, 14) or `data-game-role="typing-grid"` (pages 9,
  12), and on drag pages a box with `data-game-role="tile-tray"`. *Assumption:* the scripts find
  page elements by `data-game-role`, as the worked example does (§5); §2 does not define that
  attribute.
- Correct tab elements, each with `drag-item-correct` (§4.5): a title "Correcto", the sentence
  "Felicitaciones, su respuesta es correcta." and the animated picture `res_10049.gif` (a face
  waving both hands, the applause of Deaf people). Wrong tab elements, each with `drag-item-wrong`
  (§4.6): "Incorrecto", "Lo siento, su respuesta no es correcta." and `res_10050.gif` (a face with
  a hand on its chin). The original shows the same Wrong pop-up text whether tries remain or not;
  only its button differs, as in the design (§4.6, §4.9). The same six elements are copied onto all
  seven game pages, because the design keeps result screens per page.
- The sign-language clip of a task is a video element with a `data-game-element-id`. When the same
  clip serves every row of a page, every row names it in `showElements`, so that Bloom restarts it
  at the start of each task (§2.3, §4.2 step 3), as the original restarts it on each slide. An
  element that no row names would not be restarted (§4.2 starts "the row's videos").
- Shared data: none. No value is used by two pages, so there is no `bloom-game-data-page` and no
  `host.findThings` (§2.5). Each page's data is on that page: its settings, its rows, its elements
  (§2.5, last rule). The videos are files in the book's `video` folder; the pictures are in the
  book's folder.

### Page 8: drag the digits of the sum, without carrying (slides 3, 4)

Script: `dragDigitsIntoSum.js` (section 2.1).

```html
<div class="bloom-page ..." data-game-script="dragDigitsIntoSum.js"
     data-game-settings='{"allowTriesPerTask": 3, "offerShowAnswer": false,
        "tryAgainKeepsPlayersWork": true, "goOnAfterCorrect": "whenPlayerPressesNext",
        "addScoreTo": "suma-cuatro-cifras"}'
     data-game-tasks='[
       {"values": {"firstAddend": 4763, "secondAddend": 3215, "blankPlacesOfFirst": [],
          "blankPlacesOfSecond": [], "blankPlacesOfSum": [1000, 100, 10, 1],
          "askCarries": false, "tiles": [9, 7, 8, 6, 7]},
        "showElements": ["clip-10039"]},
       {"values": {"firstAddend": 8570, "secondAddend": 1215, "blankPlacesOfFirst": [],
          "blankPlacesOfSecond": [], "blankPlacesOfSum": [1000, 100, 10, 1],
          "askCarries": false, "tiles": [7, 8, 5, 6, 9]},
        "showElements": ["clip-10039"]}]'>
```

| Row | Slide | Sum shown | Right answer in the zones | Tiles, left to right (distractor) | Tries |
|---|---|---|---|---|---|
| 1 | 3 | 4,763 + 3,215 | 7 9 7 8 (7,978) | 9 7 8 6 7 (6) | 3 |
| 2 | 4 | 8,570 + 1,215 | 9 7 8 5 (9,785) | 7 8 5 6 9 (6) | 3 |

Elements: the instruction text box "Suma en forma vertical UM C D U + UM C D U sin llevar" (the
letters UM C D U are in this sentence; the table itself has no headings); the clip `clip-10039`
(`res_10039.mp4`, 16 s), named by both rows; the sum grid; the tile tray.

On slide 3 the two tiles "7" are each accepted in both the thousands zone and the tens zone
(`correct=['Forma coincidente_13', 'Objeto Para Arrastrar_28']`). The script judges each zone by
the digit of the tile in it, which gives the same result.

### Page 9: type the digits, without carrying (slides 5, 6)

Script: `typeDigitsOfSum.js` (section 2.2).

```html
<div class="bloom-page ..." data-game-script="typeDigitsOfSum.js"
     data-game-settings='{"allowTriesPerTask": 6, "offerShowAnswer": false,
        "tryAgainKeepsPlayersWork": true, "goOnAfterCorrect": "whenPlayerPressesNext",
        "addScoreTo": "suma-cuatro-cifras"}'
     data-game-tasks='[
       {"values": {"firstAddend": 8041, "secondAddend": 1925}, "showElements": ["clip-10040"]},
       {"values": {"firstAddend": 5237, "secondAddend": 4610}, "showElements": ["clip-10040"]}]'>
```

| Row | Slide | Sentence | The 12 blanks, with every accepted text | Tries |
|---|---|---|---|---|
| 1 | 5 | 8,041 + 1,925 = | "8" or "8,", "0", "4", "1" / "1" or "1,", "9", "2", "5" / "9" or "9,", "9", "6", "6" | 6 |
| 2 | 6 | 5,237 + 4,610 = | "5" or "5,", "2", "3", "7" / "4" or "4,", "6", "1", "0" / "9" or "9,", "8", "4", "7" | 6 |

Elements: the title text box "Suma de números de cuatro cifras sin llevar"; the sentence text box,
whose Spanish `bloom-editable` is `<span class="bloom-game-slot" data-game-value="firstAddend"></span>
+ <span class="bloom-game-slot" data-game-value="secondAddend"></span> =` (§2.4), so it reads
"8,041 + 1,925 ="; the clip `clip-10040` (`res_10040.mp4`, 19 s), named by both rows; the typing
grid. The grid has three lines of four blanks: the first addend, then "+" and the second addend,
a rule, then "=" and the sum, as in the original's fill-in-the-blank text (`'+ \r\n…\r\n='`). There
are no blanks for carries.

### Page 11: drag the digits of the sum and the carries (slides 8, 9)

Script: `dragDigitsIntoSum.js`.

```html
<div class="bloom-page ..." data-game-script="dragDigitsIntoSum.js"
     data-game-settings='{"allowTriesPerTask": 3, "offerShowAnswer": false,
        "tryAgainKeepsPlayersWork": true, "goOnAfterCorrect": "whenPlayerPressesNext",
        "addScoreTo": "suma-cuatro-cifras"}'
     data-game-tasks='[
       {"values": {"firstAddend": 2694, "secondAddend": 5738, "blankPlacesOfFirst": [],
          "blankPlacesOfSecond": [], "blankPlacesOfSum": [1000, 100, 10, 1],
          "askCarries": true, "tiles": [4, 3, 2, 5, 8]},
        "showElements": ["clip-10042"]},
       {"values": {"firstAddend": 2457, "secondAddend": 3786, "blankPlacesOfFirst": [],
          "blankPlacesOfSecond": [], "blankPlacesOfSum": [1000, 100, 10, 1],
          "askCarries": true, "tiles": [2, 4, 3, 5, 6]},
        "showElements": ["clip-10042"]}]'>
```

| Row | Slide | Sum shown | Right answer | Carries (zones over) | Tiles (distractor) | Tries |
|---|---|---|---|---|---|---|
| 1 | 8 | 2,694 + 5,738 | 8 4 3 2 (8,432) | 1, 1, 1 (thousands, hundreds, tens) | 4 3 2 5 8 (5), and three "1" | 3 |
| 2 | 9 | 2,457 + 3,786 | 6 2 4 3 (6,243) | 1, 1, 1 (thousands, hundreds, tens) | 2 4 3 5 6 (5), and three "1" | 3 |

In both rows each of the three
"1" tiles is accepted in any of the three carry zones. The original places the three "1" tiles in a
column to the left of the grid and the three carry zones as small boxes at the top of the answer
row, under the thousands, hundreds and tens columns (`thumb_81.jpg`). With `askCarries` true the
script works out which columns receive a carry, so the number of "1" tiles and zones is not a value
of the row. *Assumption:* that the author's carry zones always sit over exactly the columns that
receive a carry; it holds for both rows here.

Elements: the instruction text box "Coloco los sumandos en forma vertical según el valor
posicional"; the clip `clip-10042` (`res_10042.mp4`, 20 s), named by both rows; the sum grid; the
tile tray.

### Page 12: type the digits, with carrying (slides 10, 11)

Script: `typeDigitsOfSum.js`. Settings as page 9 (6 tries).

```html
     data-game-tasks='[
       {"values": {"firstAddend": 2457, "secondAddend": 3786}, "showElements": ["clip-10043"]},
       {"values": {"firstAddend": 3735, "secondAddend": 3496}, "showElements": ["clip-10043"]}]'
```

| Row | Slide | Sentence | The 12 blanks | Tries |
|---|---|---|---|---|
| 1 | 10 | 2,457 + 3,786 = | "2" or "2,", "4", "5", "7" / "3" or "3,", "7", "8", "6" / "6" or "6,", "2", "4", "3" | 6 |
| 2 | 11 | 3,735 + 3,496 = | "3" or "3,", "7", "3", "5" / "3" or "3,", "4", "9", "6" / "7" or "7,", "2", "3", "1" | 6 |

Elements: the title "Suma de números de cuatro cifras con llevadas"; the sentence with two slots,
as on page 9; the clip `clip-10043` (`res_10043.mp4`, 18 s), named by both rows; the typing grid.
Row 1 is the same sum as page 11's row 2, once dragged and once typed, as the author made it.

### Page 13: drag the missing digits (slide 12)

Script: `dragDigitsIntoSum.js`. Settings as page 8 (3 tries).

```html
     data-game-tasks='[
       {"values": {"firstAddend": 6998, "secondAddend": 2015, "blankPlacesOfFirst": [100, 1],
          "blankPlacesOfSecond": [1000, 10], "blankPlacesOfSum": [], "askCarries": false,
          "tiles": [1, 9, 2, 6, 8]},
        "showElements": ["clip-10044"]}]'
```

| Row | Slide | Grid as shown | Right digits in the zones | Tiles (distractor) | Tries |
|---|---|---|---|---|---|
| 1 | 12 | 6,▢9▢ / + ▢,0▢5 / 9013 | first addend: hundreds 9, units 8; second addend: thousands 2, tens 1 (6,998 + 2,015 = 9,013) | 1 9 2 6 8 (6) | 3 |

The grid as the author drew it (`thumb_183.jpg`): the thousands cell of the second addend shows the
comma after its empty zone ("▢,"), and the sum row shows "9 0 1 3" with no comma.

Elements: the instruction "Escribe el número que debe ir en el cuadrado para que las sumas sean
correctas."; the clip `clip-10044` (`res_10044.mp4`, 18 s); the sum grid; the tile tray. This page
uses the same script as pages 8 and 11 and stays a separate page only because of where the author
put the question.

### Page 14: is the result right? (slides 13, 14)

Script: `isShownSumRight.js` (section 2.3).

```html
<div class="bloom-page ..." data-game-script="isShownSumRight.js"
     data-game-settings='{"allowTriesPerTask": 1, "offerShowAnswer": false,
        "tryAgainKeepsPlayersWork": true, "goOnAfterCorrect": "whenPlayerPressesNext",
        "addScoreTo": "suma-cuatro-cifras"}'
     data-game-tasks='[
       {"values": {"firstAddend": 3965, "secondAddend": 1082, "shownSum": 4947},
        "showElements": ["clip-10045"]},
       {"values": {"firstAddend": 3965, "secondAddend": 1082, "shownSum": 5047},
        "showElements": ["clip-10045"]}]'>
```

| Row | Slide | Grid shown | Right choice | Tries |
|---|---|---|---|---|
| 1 | 13 | 3,965 / + 1,082 / 4,947 | Falso | 1 |
| 2 | 14 | 3,965 / + 1,082 / 5,047 | Verdadero | 1 |

Elements: the instruction "En la siguiente sumas, ¿es el resultado correcto?, ¿por qué? De ser
incorrecto, obtén el resultado correcto."; two text boxes "Verdadero" (`data-game-role="answer-true"`)
and "Falso" (`data-game-role="answer-false"`), so that a translator translates them; the clip
`clip-10045` (`res_10045.mp4`, 18 s), named by both rows; the sum grid. Here the sum row is written
with its comma ("4,947"), as the author did on these two slides. The "¿por qué?" and the corrected
sum are asked and nothing collects them, as in the original.

### Page 15: addition pyramids (slides 15, 16, 17)

Script: `fillPyramid.js` (section 2.4).

The pyramids' given numbers exist only in the author's pictures, and each answer box was placed by
hand over a picture's empty cell. To keep the author's pictures (hexagons on slides 15 and 16,
rectangles on 17, and the red circles and arrows that show 3 + 2 = 5 on slide 15), each row names
its picture and gives each blank's place on it as a percentage of the picture's width and height.
I worked the places out from the `.json` rectangles; they are within a point or two of the
original's.

```html
<div class="bloom-page ..." data-game-script="fillPyramid.js"
     data-game-settings='{"allowTriesPerTask": 5, "offerShowAnswer": false,
        "tryAgainKeepsPlayersWork": true, "goOnAfterCorrect": "whenPlayerPressesNext",
        "addScoreTo": "suma-cuatro-cifras"}'
     data-game-tasks='[
       {"values": {"picture": "pyramid-10015", "answers": [8],
          "blankLeft": [37.5], "blankTop": [11.0], "blankWidth": 25.0, "blankHeight": 19.9},
        "showElements": ["pyramid-10015", "text-15", "example-10024", "shape-15", "clip-10046"]},
       {"values": {"picture": "pyramid-10016", "answers": [14, 5, 9],
          "blankLeft": [38.2, 22.8, 55.1], "blankTop": [11.1, 40.6, 40.6],
          "blankWidth": 22.3, "blankHeight": 18.3},
        "showElements": ["pyramid-10016", "text-16", "clip-10048"]},
       {"values": {"picture": "pyramid-10014", "answers": [58, 6, 9, 6, 7, 15, 15, 13, 30, 28],
          "blankLeft": [41.5, 13.2, 31.9, 51.9, 71.0, 23.0, 41.5, 61.2, 31.9, 51.7],
          "blankTop": [6.1, 60.2, 60.4, 60.4, 60.2, 42.0, 42.5, 42.5, 24.3, 24.1],
          "blankWidth": 14.7, "blankHeight": 15.7},
        "showElements": ["pyramid-10014", "text-17", "clip-10047"]}]'>
```

| Row | Slide | Pyramid (bottom row first) | Blanks and their right answers | Tries |
|---|---|---|---|---|
| 1 | 15 | 3 2 1 / 5 3 / ▢ | top: 8 | 5 |
| 2 | 16 | 2 3 6 / ▢ ▢ / ▢ | top 14, middle left 5, middle right 9 | 5 |
| 3 | 17 | 1 5 4 2 5 / ▢ ▢ ▢ ▢ / ▢ ▢ ▢ / ▢ ▢ / ▢ | top 58; 6 9 6 7; 15 15 13; 30 28 | 5 |

Elements, all owned by one row:

- Row 1: `text-15`, "Una pirámide de sumas es una pirámide en la que el número de cada casilla es
  igual a la suma de los números de las dos casillas sobre las que se apoya."; `example-10024`, the
  worked example picture (`res_10024_c_14.png`, a pyramid 1 1 1 1 / 2 2 2 / 4 4 / 8 with arrows);
  `shape-15`, a coloured shape with no text to the left of the pyramid (I could not tell what it
  shows without running the game); `pyramid-10015`; `clip-10046` (`res_10046.mp4`, 27 s).
- Row 2: `text-16`, "Los números de la base se suman para dar resultado al número que está
  encima."; `pyramid-10016`; `clip-10048` (`res_10048.mp4`, 24 s).
- Row 3: `text-17`, "Pirámides numéricas, es un ejercicio de cálculo, donde se pondrá a prueba
  nuestro razonamiento matemático y lógica matemática."; `pyramid-10014`; `clip-10047`
  (`res_10047.mp4`, 16 s).

The other way to build this page is a script that draws the pyramid from a row's bottom row and a
list of which cells show, and works out the answers. That is closer to the design's idea of values
in rows, but it replaces the author's pictures with drawn cells and loses slide 15's red circles and
arrows, so this plan does not use it.

## 2. The scripts

Every script exports `declareWhatGameNeeds` and `startGame` (§3.1), returns a `PlayingTask`
(§3.2), plays one task and knows nothing of the other rows (§3.1). None calls `playerMovedRight` or
`playerMovedWrong` (§4.3): the original gives no feedback on single moves. None calls
`playerAnsweredRight` or `playerAnsweredWrong`: every page has a Check button, so Bloom asks
`isPlayersAnswerRight` instead (§3.3, §4.4). None calls `addPoints`: each question is worth one
point, which Bloom gives (§4.5). None holds a word: "Verdadero" and "Falso" are page text boxes,
and digits come from `host.writeNumber` (§3.4). *Assumption:* the signs "+" and "=" that the
scripts draw in their grids are symbols, not text a translator translates (§3.4 says only "no
words").

### 2.1 `dragDigitsIntoSum.js` (pages 8, 11, 13)

- `declareWhatGameNeeds()` returns `expectTaskValues: { firstAddend: "number", secondAddend:
  "number", blankPlacesOfFirst: "numbers", blankPlacesOfSecond: "numbers", blankPlacesOfSum:
  "numbers", askCarries: "boolean", tiles: "numbers" }`, `canPlayWithCheckButton: true`,
  `canPlayWithoutCheckButton: false` (§3.1). A blank place is the place value of the cell (1000,
  100, 10 or 1), because no value kind names a cell of a grid (§3.1 `ValueKind`).
- `startGame(page, host, task)` (§3.1, called at §4.2 step 5):
  - finds the sum grid, the tile tray and the instruction text box by `data-game-role`
    (assumption, see section 1);
  - writes each addend with `host.writeNumber(value, 0, instructionBox)` (§3.3), which follows the
    slot rules of §2.4: for the book's language `es-SV` that gives "4,763". It splits the string
    into the four columns UM C D U and keeps each grouping separator with the digit before it, so
    the thousands cell reads "4,", as in the author's table (`['4,', '7', '6', '3']`);
  - draws three rows and five columns: a column for the "+" sign, then UM, C, D, U; a rule under the
    second row. A cell whose place is in the row's blank places becomes an empty drop zone; in an
    addend row, the thousands zone keeps its separator after it ("▢,", slide 12). The sum row is
    written without a separator, as on slides 3, 4, 8, 9 and 12;
  - if `askCarries`, works out the columns that receive a carry, puts a small drop zone for each at
    the top of the answer row in that column, and puts as many tiles "1" in a column left of the
    grid;
  - puts one tile per entry of `task.tiles`, in that order, in the tray, each written with
    `host.writeNumber(digit)`, in the font of `host.describePlayersLanguage()` (§3.3);
  - lets the player drag tiles: a tile dropped on a zone stays there; dropped anywhere else it goes
    back to the tray. *Assumption:* a tile dropped on a zone that holds a tile sends the earlier
    one back to the tray (I did not trace what the original does). After a wrong answer the player
    can move tiles again (§3.4, §4.7).
- `isPlayersAnswerRight()` (§3.2, §4.4): true when every zone holds a tile with the right digit for
  its place (worked out from the addends and their sum), and every carry zone holds a "1". An empty
  zone makes it false; the design has no third answer for "not finished" (§4.4).
- `showRightAnswer()` (§3.2): puts the right tile in every zone. Bloom never calls it in this book
  (`offerShowAnswer` and `showAnswerWhenTriesRunOut` are false); it is there for a review, which the
  design does not have.
- `stopGame()` (§3.2): removes the pointer listeners. Bloom puts the page back (§3.4, §4.10).
- No `removeWhatCheckShowed`: Check draws nothing (§3.2).

### 2.2 `typeDigitsOfSum.js` (pages 9, 12)

- `declareWhatGameNeeds()`: `expectTaskValues: { firstAddend: "number", secondAddend: "number" }`,
  Check button only (§3.1).
- Bloom fills the two slots of the sentence before `startGame` (§2.4, §4.2 step 2).
- `startGame(page, host, task)`: finds the typing grid and draws three lines of four text inputs:
  the first addend; "+" and the second addend; a rule; "=" and the sum. The inputs start empty
  (the player types both addends and the sum). Fonts from `host.describePlayersLanguage()` (§3.3).
  It works out, for each input, the texts that are right:
  - the digit, as `host.writeNumber(digit)` writes it;
  - for the thousands input of each line, also the digit followed by the grouping separator. The
    script takes the separator from `host.writeNumber(1000, 0, sentenceBox)` (the character between
    "1" and "000"), so that the script holds no character of its own.
- `isPlayersAnswerRight()`: true when the text in each of the 12 inputs equals one of its right
  texts exactly, with no trimming, as the original compares (`"c": true`, an exact string match in
  `rlplayer.js`). An empty input makes it false. The script does not use
  `host.doesTypedNumberMatch` (§3.3), because that function ignores spaces and leading zeros and so
  would accept " 8" and "08", which the author's lists refuse; and §3.3 does not say whether it reads
  "8," as 8.
- `showRightAnswer()`: types the digits into the inputs (not called in this book).
- `stopGame()`: removes listeners.

### 2.3 `isShownSumRight.js` (page 14)

- `declareWhatGameNeeds()`: `expectTaskValues: { firstAddend: "number", secondAddend: "number",
  shownSum: "number" }`, Check button only.
- `startGame(page, host, task)`: draws the grid as in 2.1 but with the separator in all three rows
  ("3,965", "1,082", "4,947"); makes the "Verdadero" and "Falso" text boxes act as two radio
  buttons: tapping one marks it chosen and unmarks the other.
- `isPlayersAnswerRight()`: true when the chosen box is "Verdadero" and `shownSum` equals
  `firstAddend + secondAddend`, or the chosen box is "Falso" and it does not. Nothing chosen: false
  (§4.4).
- `showRightAnswer()`: marks the right box (not called in this book).
- `stopGame()`: removes listeners.

The right choice is worked out from the sum rather than typed into the row as a value; it gives
the author's answers (Falso for 4,947, Verdadero for 5,047).

### 2.4 `fillPyramid.js` (page 15)

- `declareWhatGameNeeds()`: `expectTaskValues: { picture: "elementId", answers: "numbers",
  blankLeft: "numbers", blankTop: "numbers", blankWidth: "number", blankHeight: "number" }`, Check
  button only.
- `startGame(page, host, task)`: finds the element whose `data-game-element-id` is `task.picture`
  (Bloom has shown it, §4.2 step 3) and lays one text input over it for each answer, at
  `blankLeft[i]`, `blankTop[i]` per cent of the picture, of the given size, in the player's font
  (§3.3).
- `isPlayersAnswerRight()`: true when each input's text equals `host.writeNumber(answers[i])`
  exactly (the author's keys are single strings such as `['58']`, so " 58" and "058" are wrong).
- `showRightAnswer()`: fills the inputs (not called).
- `stopGame()`: removes listeners.

## 3. Every behavior of the original, against the design

"Supported" means the plan above reproduces it. A change is stated where the design would need one
to reproduce the original.

| Behavior of the original | Status | Where, and what changes |
|---|---|---|
| Drag questions judged zone by zone: each zone wants one digit; two equal tiles may swap (slide 3's two 7s) | Supported as designed | §3.2 `isPlayersAnswerRight`; the script judges by digit (2.1) |
| A distractor tile among the answer tiles (6, 6, 5, 5, 6) | Supported as designed | a row value `tiles` (§2.2) |
| Three "1" carry tiles, any of them in any carry zone (slides 8, 9) | Supported as designed | the script works out the carries (2.1) |
| Typed questions: each blank judged alone, the question right only when all are | Supported as designed | §3.2; script 2.2 |
| Accepted spellings: the thousands blank accepts "8" or "8,"; other blanks only the digit; nothing trimmed; pyramid answers exactly "58" | Supported as designed, by the script's own comparison | §3.2, §3.3 `writeNumber`. With `doesTypedNumberMatch` (§3.3) the game would accept more than the author did (" 8", "08", maybe "0," in any blank) |
| The answer is judged only when the player presses "Enviar" | Supported as designed | §2.1 `showCheckButton`, §4.4. The button's label is Bloom's Check label, not "Enviar" |
| "Incompleto / Lo siento, debes responder antes de continuar." for an answer not given; it uses no try | **Not supported** | §4.4: "A Check with nothing done counts as whatever the script answers", so an empty answer is wrong and uses a try. Change needed: let `isPlayersAnswerRight` answer "not finished", for which Bloom shows a message and counts no try |
| Tries per question: 3 (drag), 6 (typed sums), 1 (true or false), 5 (pyramids) | Supported as designed | §2.1 `allowTriesPerTask`, §2.2 `allowTries`, §4.6 (Proposal) |
| "Volver a intentarlo" hides the pop-up and keeps tiles, typed digits and choices | Supported as designed | §2.1 `tryAgainKeepsPlayersWork: true`, §4.7 (the default is Open, so each page states it). Bloom's Try Again label replaces "Volver a intentarlo" |
| Correct pop-up: "Correcto / Felicitaciones, su respuesta es correcta." with the waving-hands picture, and "Continuar" | Supported as designed | §4.5 elements with `drag-item-correct`; `goOnAfterCorrect: "whenPlayerPressesNext"`. Bloom's Next label replaces "Continuar" |
| Wrong pop-up while tries remain: "Incorrecto / Lo siento, su respuesta no es correcta." with its picture | Supported as designed | §4.6 elements with `drag-item-wrong` |
| No way to see the answer during play (no Show Answer button) | Supported as designed, if `offerShowAnswer` stays a setting | §2.1 `offerShowAnswer: false`. If the Open alternative "always offered" is chosen, the game gains a button its author did not give it |
| Tries used up: the same Incorrecto text with "Continuar"; the question counts wrong, its answer is not shown, the play goes on | Supported as designed | §4.9 with `showAnswerWhenTriesRunOut: false` (default) |
| After the last try the question cannot be changed | Supported as designed | §4.9, §4.15: moves ignored |
| The player cannot skip a question: a question slide has no Next, only the pop-up's Continuar | **Not supported** across pages; supported within a page | §4.14: "a reader may turn the page at any time". Change needed: a page setting that stops the page from turning until the page is finished |
| Explanation slides go on with "Continua" | Supported with a change | ordinary pages; the page turn replaces "Continua" |
| Start slide's "Inicio" and the arrows that leave the widget | Supported with a change | ordinary page; the page turn replaces them |
| One point per question | Supported as designed | §4.5 |
| One score over all 14 questions | Supported as designed (Proposal) | §2.1 `addScoreTo`, §4.13 |
| Report slide: "Correcto: n /14", "Puntuación: n", "Porcentaje: p", "Resultado: aprobado" or "fallido" at 80% | **Not supported** | §4.13: "has no report page, pass mark or review", and §3.3 has no function that reads a score, so a scripted page could not show it either. Change needed: a report that shows tasks right out of tasks, points, the percentage, and passed or not against a pass mark the author sets |
| "Revisar Curso": the quiz again with every right answer shown, with "Previo" and "Siguiente" | **Not supported** | §4.13. `showRightAnswer` (§3.2) exists per task, but nothing steps through the rows in a review. Change needed: a review that plays each row with `showRightAnswer` called and moves ignored |
| "Finalización" goes to the end slide | Supported with a change | the page turn |
| End slide "Gracias por su visita mi perfil" | Supported as designed | ordinary page |
| End slide's button that restarts the whole quiz | **Not supported** | the design has no restart of a page or of a score shared by pages (§4.11 says only that playing a page again later starts it from its first task) |
| On return, "Resume Presentation / Would you like to resume…?" with two buttons both labelled "Reiniciar" (resume, restart) | Supported with a change | §4.1 resumes without asking (Open). The untranslated English pop-up, with its mislabelled buttons, goes, and so does the choice to restart |
| Resume puts back the answers and tries of a question left half done | Supported with a change | §4.12: a task left half played starts again; the tries it had used are not in `SavedPageProgress`, so leaving the page gives them back |
| Progress kept in the browser, per device | Supported as designed | §4.12 (Proposal) |
| Resume returns to the last slide seen | Not in the design | which page the book opens at is not in `design.md`; §4.1 resumes within a page |
| A LESSA clip on each question, playing as the slide opens | Supported as designed (Proposal) | §2.3 `showElements`, §4.2 step 3 |
| One clip shared by consecutive questions, starting again on each | Supported as designed | §2.3: several rows may name an element; each row names it, so §4.2 restarts it |
| Play, pause and replay buttons under every video | Not in the design | §2.3 and §4.2 say only that Bloom starts the video. *Assumption:* Bloom's own video controls serve |
| Explanation slides: a 113 s and an 87 s ESMATE video beside a LESSA clip, each with its controls | Not in the design | ordinary pages with two videos; whether they start by themselves and what controls they have is Bloom's ordinary video behavior, outside `design.md` |
| No sound on Correct, Wrong, or on moves | Supported with a change | §4.5, §4.6 show the screens "with its sound", and §4.3 names `data-correct-sound` or Bloom's defaults; nothing lets a page have no sound. Change needed: a page may say that its result screens are silent |
| Thousands comma in the sentence ("8,041 + 1,925 =") | Supported as designed | §2.4 slots: `Intl.NumberFormat("es-SV")` writes "8,041" (checked with Node 24). With the tag `es` it would write "8041" (Spanish groups only from five digits) |
| Thousands comma inside the vertical sum ("4," in the thousands cell), none in the drag pages' sum row, a comma in the true-or-false sum row | Supported with awkwardness | §3.3 `writeNumber` gives a whole string; the script cuts it into columns (2.1) |
| Column letters "UM C D U" | Supported as designed | they are words in the instruction sentence, ordinary text |
| Pictures that carry the values (the pyramids) and the worked-example picture | Supported as designed, awkwardly | §2.3 row elements; the blanks' places are numbers in the row (section 1, page 15) |
| Tiles in the author's order | Supported as designed | row value `tiles` |
| Questions that ask "¿por qué?" and nothing collects | Supported as designed | it is page text |
| The animated pictures on the pop-ups | Supported as designed | pictures on the Correct and Wrong tabs. *Assumption:* an animated GIF plays in a Bloom picture |
| "Hecho" and "Tiempo acabado" pop-ups | Not needed | no question here raises them |
| Translation: every text is Spanish typed into the slides; the pop-ups and resume message are fixed | Supported as designed, and better | §2.2 rows hold no text; page text is in `bloom-editable`s; Bloom translates its own buttons. Videos have no language in the design, so another sign language means replacing the clips by hand |

## 4. Where `design.md` was unclear, silent, or forced an awkward plan

1. **§4.4, a Check on an unfinished answer.** The design treats it as right or wrong and uses a
   try. The original says "Incompleto" and uses no try. The plan cannot reproduce this.
2. **§4.13, no report, pass mark or review.** The report slide and "Revisar Curso" are dropped. And
   §3.3 offers no function to read the score that `addScoreTo` keeps, so an author cannot even
   build a report page with a script.
3. **§4.13 and §4.11, what the shared score counts.** The design does not say whether the score knows
   how many tasks all its pages hold (the original's "/14"), whether a page that was skipped counts,
   or what replaying one page (§4.11, "a new score") does to the shared total.
4. **§4.14, no way to stop skipping.** The original does not let the player leave a question
   unanswered; the design always lets the reader turn the page.
5. **No restart.** Nothing in §3.3 or §4 restarts a set of pages and their shared score, so the end
   slide's restart button is dropped.
6. **§4.1 and §4.12, resume.** Resume without asking is Open. Tries used in a half-played task are
   not saved, so a player can get fresh tries by leaving the page and coming back.
7. **§4.3, §4.5, §4.6, sound.** There is no way for a page to have silent result screens; this game
   has no sound at all.
8. **Button labels.** The design never says where the words on Check, Try Again, Next and Show
   Answer come from. The plan assumes Bloom's own translated labels, so "Enviar", "Continuar" and
   "Volver a intentarlo" change.
9. **§4.5 and §4.6, result screens per page.** The author's Correct and Wrong content must be copied
   onto all seven game pages; the design has no result screen for the whole book or for the pages
   that share a score.
10. **§1.3, what a script draws is not seen outside Play.** On the Edit tab, in thumbnails and in
    PDF, pages 8, 9, 11, 12, 13 and 14 show empty boxes where the sums go, because the scripts
    draw the grids. An author editing the page cannot see the sum the row describes.
11. **§2.3, later rows' elements in the editor (Open).** Page 15 holds three pictures, three
    instruction texts, three clips and the example picture on top of each other, and the design does
    not say how an author reaches rows 2 and 3 to edit theirs.
12. **§3.1 `ValueKind`, what a row can hold.** There is no kind for a list of element ids, a cell of
    a grid or a position on a picture. The plan writes blank cells as place values (1000, 100, 10,
    1) and pyramid blanks as percentages in parallel lists, which no author could type in the
    editor; §2.2 does not say how an author edits rows at all.
13. **`data-game-role`.** The worked example (§5) uses it to find the bowl and the beans, but §2
    does not define it. The plan relies on it on every game page.
14. **§3.3 `writeNumber` gives only whole numbers as text.** A vertical sum needs one digit per
    column, with the grouping separator attached to the thousands digit; the script cuts the string
    itself and assumes the separator is one character. §2.4's "Latin digits always" is Open.
15. **§2.4, the language tag decides grouping.** `es-SV` writes "4,763" but `es` writes "4763", so
    whether this book shows its commas depends on the exact tag of its text language, which the
    design does not mention.
16. **§3.3 `doesTypedNumberMatch`.** It is unclear whether "8," matches 8 (a trailing grouping
    separator), and it accepts more than this author did (" 8", "08"). There is no helper for an
    exact comparison against a list, so the plan's script compares by itself.
17. **§2.3 and §4.2, videos.** The design says Bloom starts a row's videos; it says nothing about
    play, pause and replay controls, nor about videos on ordinary pages between game pages, nor
    about an element that no row names (it would not be restarted, which forces every row to name
    the page's one clip).
18. **§3.4, symbols drawn by a script.** "It holds no words" does not say whether "+" and "=" count;
    the plan assumes they do not.
19. **§2.1 `offerShowAnswer` (Open).** If it stops being a setting, every page of this game gains a
    Show Answer button that the author did not give it.
20. **§1.2, one script per page.** Following the original order needs seven game pages for 14
    questions, three of them using the same script (pages 8, 11, 13), each with its own copy of the
    settings and result screens.
21. **Sign-language videos and translation.** A clip belongs to a row (§2.3), but nothing ties a
    video to a language, so a translation into another sign language has no place for its clips.
