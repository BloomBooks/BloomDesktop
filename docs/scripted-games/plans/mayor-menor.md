# Plan: "Juego divertido de Matemática: Mayor que, menor que e igual que" against `design.md`

The game is by Luis Reyes (San Miguel, El Salvador; Spanish `es-SV` with LESSA video), Bloom Library
https://bloomlibrary.org/book/M3Xtl85XIP. Today it is one widget page holding an ActivePresenter quiz
(`activities/Trabajo de Enero 2024/`). This plan rebuilds it as Bloom game pages, as `design.md`
describes them, and says where that design cannot carry what the author built. Parts of `design.md` are
cited as §n.n.

## 0. Sources, and what I found that differs from the survey

I read `design.md`, the survey section and "What all five share" in `teacher-games.md`, the decoded
`.compact.txt`, `.txt` and `.json`, the book's `.htm`, the slide thumbnails and the pictures named
below. I did not run the game, and I did not play any video.

Three facts in the data differ from the survey or from the brief, and the plan follows the data:

- **Video is on five of the ten questions, not on each.** Only slides 6 to 10 have a `video1`
  (`res_10080_c_39.mp4` 7.3 s, `res_10081_c_40.mp4` 6.5 s, `res_10082_c_41.mp4` 6.8 s,
  `res_10083_c_42.mp4` 7.6 s, `res_10096_c_43.mp4` 14.9 s). Slides 2, 3, 4, 5 and 11 have none.
- **The crocodile pictures are mirrored in the slides.** `res_10057.png` and `res_10059.png` both show a
  ">" crocodile, and `res_10004.png` and `res_10005.png` both show "<". The slide objects carry a flag
  (`"fh": 1`) that mirrors the picture. So slide 3's three tiles are "<", ">" and "=" (the survey says
  ">", the same, "="), and slide 11's row is ">, <, =, >, <" (the survey says ">, >, =, >, >"). Its key,
  "=", fits the pattern ">, <, =" repeated.
- **Result sounds play on seven questions, not all.** The Correct and Incorrect handlers of slides 3,
  6, 7, 8, 9, 10 and 11 run `playAudio [139, 2006]` and `playAudio [143, 2503]` (`res_139.m4a`,
  `res_143.m4a`). Slides 2, 4 and 5 show the same pop-ups with no sound.

Things I could not settle from the data, written as assumptions where the plan uses them:

- How the runtime decides that a drag answer is incomplete. I assume: some drop target is empty, or
  for true/false, no option is chosen.
- Whether an incomplete answer uses a try. The decoded handler only hides the pop-up
  (`hideFeedback "300_5"`); I assume it uses none.
- How a tile behaves when dropped outside a target or onto a full one. I assume it goes back to where
  it started, and a tile already in the target goes back to its start.
- How the sequence question is played. `rlplayer.js` calls `shuffleAnswers` when a sequence question
  (`mu === 5`) is cleared, so the five labels start in a random order, and the order is kept in the
  saved state. I assume the player drags a label onto another place to swap the two.

## 1. The pages of the book

The book stays `Device16x9Landscape`, with Spanish (`es-SV`) text and LESSA (`esn`) video. The one
widget page becomes the pages below. Pages 7 to 13 are game pages; the others are ordinary Bloom
pages.

| # | Page | From | Kind |
|---|---|---|---|
| 1 | Front cover | as now | ordinary |
| 2 | Inside front cover | as now | ordinary |
| 3 | Title page (credits: "Signante de Lengua de Señas Salvadoreña - LESSA: Luis Reyes ...") | as now | ordinary |
| 4 | Credits page | as now | ordinary |
| 5 | Greeting video (`video/f1fe033e-b503-4ddc-9350-2af5ebd0db16.mp4`) | as now | ordinary |
| 6 | Start page | slide 1 | ordinary |
| 7 | "Coloca el signo adecuado" | slide 2 | game, `arrastrar.js`, 1 row |
| 8 | "Selecciona el signo matemático" | slide 3 | game, `arrastrar.js`, 1 row |
| 9 | "-8 es menor que -7?" | slide 4 | game, `verdaderoFalso.js`, 1 row |
| 10 | "Traslada la frase correcta" | slide 5 | game, `arrastrar.js`, 1 row |
| 11 | MAYOR, MENOR, IGUAL, NÚMERO | slides 6 to 9 | game, `arrastrar.js`, 4 rows |
| 12 | Put the labels in order | slide 10 | game, `ordenar.js`, 1 row |
| 13 | "¿Qué viene después?" | slide 11 | game, `arrastrar.js`, 1 row |
| 14 | Report | slide 12 | **cannot be built as designed** (§4.13); see the table in part 3 |
| 15 | End page | slide 13 | ordinary |
| 16 | Inside back cover | as now | ordinary |
| 17 | Outside back cover | as now | ordinary |

**Why seven game pages.** §1.2 says that a quiz of several kinds of question is several game pages
adding to one score. Slides 6 to 9 are a run of tasks of one kind, so they share one page with four
rows (§2.2). The other questions each get a page, for two reasons: the order of the quiz puts a
different kind between them (slide 4 between slides 3 and 5, slide 10 between slides 9 and 11), and
slides 2, 4 and 5 have no result sound while their neighbours have one, and the sound belongs to the
page (part 1.3). Slides 2 and 3 could share a page if the sound could differ per row.

### 1.1 The start page (ordinary page 6)

From slide 1: the title "Juego divertido de matemáticas de mayor que, menor que e igual que" in a box,
"San Miguel", the pictures `res_10037.png`, `res_10044.jpg`, `res_10045.jpg` and the background
`res_10042.png`. The slide's INICIAR button and its two arrows (which posted `navigate-to-previous-page`
and `navigate-to-next-page` to Bloom) have no counterpart: the player turns the page with
bloom-player's own arrows. See part 3, "Start".

### 1.2 The end page (ordinary page 15)

From slide 13: "Gracias por su visita a mi perfil" and the picture `res_10009.png`, which on the slide
was the restart button. The picture can stay as a picture; it cannot restart the quiz (part 3,
"Restart").

### 1.3 What every game page carries

- `data-game-script` and `data-game-settings` on the page div (§2.1), and `data-game-tasks` (§2.2).
- The slide background `res_10042.png` as a full-page picture that no row names, so it always shows
  (§2.3).
- **The Correct screen**, on the Correct tab: a title "Correcto", the text "Felicitaciones, su respuesta
  es correcta." and the picture `res_10038.gif`, each carrying `drag-item-correct` (§4.5).
- **The Wrong screen**, on the Wrong tab: a title "Incorrecto", the text "Lo siento, su respuesta no es
  correcta." and the picture `res_10092.gif`, each carrying `drag-item-wrong` (§4.6). The original has
  a second Incorrect pop-up for the last try with `res_10091.gif`; its first frame is the same face, so
  one Wrong screen serves both.
- **Result sounds**, on pages 8, 11, 12 and 13 only: `data-correct-sound="audio/res_139.m4a"` and
  `data-wrong-sound="audio/res_143.m4a"` on the page div. Assumption: §4.5 and §4.6 say the screens play
  "its sound" and §4.3 names these two attributes for moves; I assume the result screens use the same
  attributes. Pages 7, 9 and 10 must play no sound, and the design gives no way to say so (part 4).
- These elements and attributes are repeated on all seven pages. Nothing in the design lets the pages
  share them (part 4).

**Settings common to every game page** (§2.1). A page names only what differs from the default, but
`tryAgainKeepsPlayersWork` is named because its default is [Open], and `offerShowAnswer` because the
author offers no Show Answer:

```json
{
  "showCheckButton": true,
  "tryAgainKeepsPlayersWork": true,
  "offerShowAnswer": false,
  "allowTriesPerTask": 2,
  "addScoreTo": "mayorMenorIgual"
}
```

Defaults that the game relies on: `showAnswerWhenTriesRunOut` false (no answer is shown when the tries
run out), `shuffleTasks` false (the author's order), `goOnAfterCorrect` "whenPlayerPressesNext" (the
Correct pop-up's Continuar), `showResultScreens` true, `takeTasksFrom` "rows". Only
`allowTriesPerTask` changes from page to page.

**Shared data.** The game uses none (§2.5): no element carries `data-game-kind`, and no script calls
`host.findThings`. Every value lives on its own page, in its row or on its elements ("Data for one page
lives on that page", §2.5).

**Where the answer key lives on drag pages.** The rows cannot hold it (part 4, first item), so it lives
on the elements, with the two attributes that Bloom's own drag games already use
(`src/BloomBrowserUI/bookEdit/toolbox/games/GameTool.tsx`): each tile carries
`data-draggable-id="<id>"`, and each drop target carries `data-target-of="<id of the tile that belongs
in it>"`. A tile with no target is a distractor. This is outside `design.md`; it rests on §3.4 ("It holds
no words ... those come from the page") in the way §5's script reads `data-game-role`.

**Mirrored pictures.** The "<" tiles and pictures are mirrored copies on the slides. I do not know
whether a Bloom picture can be mirrored on the page, so the plan uses mirrored files:
`croc-menor.png` (a mirrored copy of `res_10059.png`, showing "<") and `croc-mayor.png` (a mirrored copy
of `res_10005.png`, showing ">"). These are new picture files, not design terms.

### 1.4 Page 7: "Coloca el signo adecuado" (slide 2)

- `data-game-script="arrastrar.js"`; settings as in 1.3 with `"allowTriesPerTask": 2`; no result
  sounds.
- `data-game-tasks='[{"values": {}}]'`.

| Row | Values | Target, and the tile that belongs in it | Tries | Sound |
|---|---|---|---|---|
| 1 | none | the blank cell of "5 _ 9" takes "<"; of "17 _ 7" takes ">"; of "19 _ 19" takes "=" | 2 | none |

Elements (all part of the page; with one row, no element needs `data-game-element-id`):

- Title text box "Coloca el signo adecuado".
- Three pictures down the left: `res_10046.png` ("5 | | 9"), `res_10047.png` ("17 | | 7"),
  `res_10048.png` ("19 | | 19"). The numbers are inside the pictures, as the author drew them.
- Three empty drop targets, one over the blank middle cell of each picture:
  `data-target-of="menor"` over "5 _ 9", `data-target-of="mayor"` over "17 _ 7",
  `data-target-of="igual"` over "19 _ 19".
- Three tiles in a column on the right, top to bottom: `res_10006.png` ("=", `data-draggable-id="igual"`),
  `croc-mayor.png` (">", `data-draggable-id="mayor"`), `res_10004.png` ("<",
  `data-draggable-id="menor"`).
- The slide's Enviar button becomes Bloom's Check button.

### 1.5 Page 8: "Selecciona el signo matemático" (slide 3)

- `arrastrar.js`; `"allowTriesPerTask": 1`; result sounds on.
- `data-game-tasks='[{"values": {}}]'`.

| Row | Values | Target, and the tile that belongs in it | Distractors | Tries | Sound |
|---|---|---|---|---|---|
| 1 | none | the "?" box between three apples and three apples takes "=" | "<", ">" | 1 | yes |

Elements: the instruction text box; `res_10078.jpg` (three apples) on the left, a drop target holding the
text "?" in the middle (`data-target-of="igual"`), `res_10079.jpg` (three apples) on the right; below a
line, three tiles left to right: `croc-menor.png` ("<", `data-draggable-id="menor"`), `res_10059.png`
(">", `data-draggable-id="mayor"`), `res_10060.jpg` ("=", `data-draggable-id="igual"`); the calculator
picture `res_10035.png` at the bottom left. The slide's ACEPTAR button becomes the Check button.

### 1.6 Page 9: "-8 es menor que -7?" (slide 4)

- `data-game-script="verdaderoFalso.js"`; `"allowTriesPerTask": 1`; no result sounds.
- `data-game-tasks='[{"values": {"isStatementTrue": true}}]'`.

| Row | Values | Right choice | Tries | Sound |
|---|---|---|---|---|
| 1 | `isStatementTrue`: true | Verdadero | 1 | none |

Elements: the statement text box "-8 es menor que -7?", as the author typed it (no opening "¿"). The
numbers stay plain text: with one row nothing changes, so no slot (§2.4) is needed. Two choice text
boxes, "Verdadero" with `data-game-role="trueChoice"` and "Falso" with `data-game-role="falseChoice"`,
each drawn with an empty circle before it; the picture `res_10041.png` (a head with gears) on the right.
Enviar becomes the Check button.

### 1.7 Page 10: "Traslada la frase correcta" (slide 5)

- `arrastrar.js`; `"allowTriesPerTask": 2`; no result sounds.
- `data-game-tasks='[{"values": {}}]'`.

| Row | Values | Target, and the tile that belongs in it | Tries | Sound |
|---|---|---|---|---|
| 1 | none | beside "5 > 0" takes MAYOR QUE; beside "5 < 7" takes MENOR QUE; beside "9 = 9" takes IGUAL QUE | 2 | none |

Elements: the background `res_10050.jpg` under `res_10042.png`; the title; three word tiles in a column
on the left, top to bottom, text boxes "IGUAL QUE" (`data-draggable-id="igual-que"`), "MENOR QUE"
(`"menor-que"`), "MAYOR QUE" (`"mayor-que"`); three pictures in a column on the right, top to bottom,
`res_10053.png` ("5 > 0"), `res_10054.png` ("5 < 7"), `res_10052.png` ("9 = 9"); three empty targets in
the middle column, each level with a picture: `data-target-of="mayor-que"` level with "5 > 0",
`"menor-que"` level with "5 < 7", `"igual-que"` level with "9 = 9".

### 1.8 Page 11: the four words (slides 6 to 9)

- `arrastrar.js`; `"allowTriesPerTask": 3`; result sounds on.
- Four rows; each row shows its own instruction, symbol picture, video, letter tiles and targets
  (§2.3).

| Row | Word | Instruction | Tiles as the author placed them (top row / second row) | Targets left to right take | Symbol picture | Video | Tries |
|---|---|---|---|---|---|---|---|
| 1 | MAYOR | "¿Cómo se llama el símbolo?" | O Y / R A M | M A Y O R | `res_10057.png` (">") | `res_10080_c_39.mp4`, 7.3 s | 3 |
| 2 | MENOR | "¿Cómo se llama el símbolo?" | M O / R N E | M E N O R | `croc-menor.png` ("<") | `res_10081_c_40.mp4`, 6.5 s | 3 |
| 3 | IGUAL | "¿Cómo se llama el símbolo?" | A G / L I U | I G U A L | `res_10058.jpg` ("=") | `res_10082_c_41.mp4`, 6.8 s | 3 |
| 4 | NÚMERO | "Ordene las letras para formar una palabra" | E N O / R M Ú | N Ú M E R O | `res_10076.gif` (a small picture under the video, not a symbol) | `res_10083_c_42.mp4`, 7.6 s | 3 |

Each letter is a text box tile; each target is a box holding "?". No letter repeats within a word, so
each target takes exactly one tile.

Element ids (`data-game-element-id`; for tiles the same string is also the `data-draggable-id`):

- Instructions: `instr-simbolo` (rows 1 to 3 name it; §2.3 allows several rows to name one element),
  `instr-ordene` (row 4).
- Videos: `video-mayor`, `video-menor`, `video-igual`, `video-numero`, all at the same place, top right.
- Symbol pictures: `simbolo-mayor`, `simbolo-menor`, `simbolo-igual`, `dibujo-numero`.
- Tiles, e.g. row 1: `mayor-M`, `mayor-A`, `mayor-Y`, `mayor-O`, `mayor-R`; row 4: `numero-N`,
  `numero-U` (the tile showing "Ú"), `numero-M`, `numero-E`, `numero-R`, `numero-O`.
- Targets, e.g. row 1: `mayor-casilla-1` (`data-target-of="mayor-M"`) to `mayor-casilla-5`
  (`data-target-of="mayor-R"`); row 4: `numero-casilla-1` (`"numero-N"`) to `numero-casilla-6`
  (`"numero-O"`).

Elements that no row names, so they always show: the background, and three buttons below the video,
the pictures `res_10087.svg` (pause, `data-game-role="pauseVideo"`), `res_10085.svg` (play,
`"playVideo"`) and `res_10089.svg` (replay, `"replayVideo"`).

```json
[
  {"values": {}, "showElements": ["instr-simbolo", "simbolo-mayor", "video-mayor",
    "mayor-M", "mayor-A", "mayor-Y", "mayor-O", "mayor-R",
    "mayor-casilla-1", "mayor-casilla-2", "mayor-casilla-3", "mayor-casilla-4", "mayor-casilla-5"]},
  {"values": {}, "showElements": ["instr-simbolo", "simbolo-menor", "video-menor",
    "menor-M", "menor-E", "menor-N", "menor-O", "menor-R",
    "menor-casilla-1", "menor-casilla-2", "menor-casilla-3", "menor-casilla-4", "menor-casilla-5"]},
  {"values": {}, "showElements": ["instr-simbolo", "simbolo-igual", "video-igual",
    "igual-I", "igual-G", "igual-U", "igual-A", "igual-L",
    "igual-casilla-1", "igual-casilla-2", "igual-casilla-3", "igual-casilla-4", "igual-casilla-5"]},
  {"values": {}, "showElements": ["instr-ordene", "dibujo-numero", "video-numero",
    "numero-N", "numero-U", "numero-M", "numero-E", "numero-R", "numero-O",
    "numero-casilla-1", "numero-casilla-2", "numero-casilla-3", "numero-casilla-4",
    "numero-casilla-5", "numero-casilla-6"]}
]
```

Each video starts from its beginning when its row starts (§2.3, §4.2 step 3), as the slide's video
played on load.

### 1.9 Page 12: put the labels in order (slide 10)

- `data-game-script="ordenar.js"`; `"allowTriesPerTask": 3`; result sounds on.
- The slide has no instruction text: the video gives it, and the label row stands under it.

```json
[{"values": {"labelInPlace1": "etiqueta-mayor-que", "labelInPlace2": "etiqueta-coma",
             "labelInPlace3": "etiqueta-menor-que", "labelInPlace4": "etiqueta-e",
             "labelInPlace5": "etiqueta-igual-que"},
  "showElements": ["video-secuencia"]}]
```

| Row | Right order | Tries | Video | Sound |
|---|---|---|---|---|
| 1 | "Mayor que" "," "menor que" "e" "igual que" | 3 | `res_10096_c_43.mp4`, 14.9 s | yes |

Elements: five label text boxes in a row across the lower part of the page, with ids
`etiqueta-mayor-que` ("Mayor que"), `etiqueta-coma` (","), `etiqueta-menor-que` ("menor que"),
`etiqueta-e` ("e"), `etiqueta-igual-que` ("igual que"); the video `video-secuencia` top left with the
three video buttons below it (as on page 11); the dice picture `res_10026.gif` top right. The video is a
row element only so that Bloom starts it (§4.2 step 3 starts "the row's videos"; I assume a video that
no row names is not started).

### 1.10 Page 13: "¿Qué viene después?" (slide 11)

- `arrastrar.js`; `"allowTriesPerTask": 2`; result sounds on.
- `data-game-tasks='[{"values": {}}]'`.

| Row | Values | Target, and the tile that belongs in it | Distractors | Tries | Sound |
|---|---|---|---|---|---|
| 1 | none | the "?" box after ">, <, =, >, <" takes "=" | "<", ">" | 2 | yes |

Elements: the instruction; a row of five pictures, left to right, `res_10059.png` (">"),
`croc-menor.png` ("<"), `res_10060.jpg` ("="), `res_10059.png` (">"), `croc-menor.png` ("<"); a target
holding "?" at the end of the row (`data-target-of="igual"`); below a line, three tiles left to right:
`croc-menor.png` ("<", `data-draggable-id="menor"`), `res_10060.jpg` ("=", `"igual"`), `res_10059.png`
(">", `"mayor"`); the calculator `res_10035.png` at the bottom left.

## 2. The scripts

Three scripts. None holds a word or a file name (§3.4): every word, picture, video and key is on the
page.

### 2.1 `arrastrar.js` (pages 7, 8, 10, 11, 13)

- `declareWhatGameNeeds()` returns `{ expectTaskValues: {}, canPlayWithCheckButton: true,
  canPlayWithoutCheckButton: false }` (§3.1). Assumption: a declaration with no task values is allowed;
  §3.1 does not say. The page's rows then carry only `showElements` and tries.
- `startGame(page, host, task)` (§3.1, §4.2):
  - Finds the tiles (`[data-draggable-id]`) and targets (`[data-target-of]`) of the current task: on
    pages with one row, all of them; on page 11, only those that Bloom is showing. Assumption: the
    script can tell a shown element from one that Bloom hid for another row, by its computed style.
    §2.3 and §4.2 do not say how Bloom hides them (part 4).
  - Records where each tile starts, and sets up dragging. A tile dropped on a target sits in it; a tile
    already there goes back to its start; a tile dropped anywhere else goes back to its start
    (assumption, part 0). Moves are not reported: the author gives no feedback per move, so the script
    never calls `playerMovedRight` or `playerMovedWrong` (§3.3, §4.3).
  - Wires the elements with `data-game-role` "playVideo", "pauseVideo" and "replayVideo", where the
    page has them, to the video that is showing: play, pause, and set `currentTime` to 0 then play. This
    is the script changing the page as it likes during a task (§3.4).
  - Returns the functions below (§3.2).
- `isPlayersAnswerRight()` (§3.2, §4.4): true when every target holds the tile whose
  `data-draggable-id` equals its `data-target-of`. A distractor can only be wrong by sitting in a
  target, so this covers it. An empty target makes the answer false (part 3, "Incompleto").
- `showRightAnswer()` (§3.2): puts each tile in its target and the distractors back at their starts.
  Nothing in this book calls it, because `offerShowAnswer` and `showAnswerWhenTriesRunOut` are false
  (§4.8, §4.9). It is kept so that a review (part 3) could use it.
- `removeWhatCheckShowed`: not returned; the check draws nothing (§3.2).
- `stopGame()` (§3.2, §4.10, §4.14): removes the drag and button listeners and pauses the video.
  Bloom puts the tiles back (§4.10).
- Try Again keeps the tiles where the player left them (§4.7 with `tryAgainKeepsPlayersWork` true),
  and the script goes on taking moves (§3.4).

### 2.2 `verdaderoFalso.js` (page 9)

- `declareWhatGameNeeds()` returns `{ expectTaskValues: { isStatementTrue: "boolean" },
  canPlayWithCheckButton: true, canPlayWithoutCheckButton: false }` (§3.1).
- `startGame(page, host, task)`: finds the elements with `data-game-role` "trueChoice" and
  "falseChoice"; a press on one marks it chosen (fills its circle) and unmarks the other.
- `isPlayersAnswerRight()`: true when the chosen element is "trueChoice" and `task.isStatementTrue`, or
  "falseChoice" and not. With nothing chosen it must answer false, which uses this page's only try
  (part 3, "Incompleto").
- `showRightAnswer()`: marks the right choice. Not called in this book, as above.
- `stopGame()`: removes the listeners.

### 2.3 `ordenar.js` (page 12)

- `declareWhatGameNeeds()` returns `{ expectTaskValues: { labelInPlace1: "elementId", labelInPlace2:
  "elementId", labelInPlace3: "elementId", labelInPlace4: "elementId", labelInPlace5: "elementId" },
  canPlayWithCheckButton: true, canPlayWithoutCheckButton: false }` (§3.1). Five fixed columns,
  because no kind of value is a list of element ids (part 4).
- `startGame(page, host, task)`: finds the five labels by the ids in the row (§2.2, value kind
  "elementId"); takes the five places where the author put them; puts the labels in those places in a
  random order, as the runtime's `shuffleAnswers` does; lets the player drag a label onto another place,
  which swaps the two (assumption, part 0). Wires the video buttons as `arrastrar.js` does.
- `isPlayersAnswerRight()`: true when the labels, left to right, are `labelInPlace1` to
  `labelInPlace5`.
- `showRightAnswer()`: puts them in that order. Not called in this book.
- `stopGame()`: removes the listeners and pauses the video.
- On Try Again the labels stay where the player left them (§4.7). On a fresh `startGame` (a resume,
  §4.12) they are shuffled again; the original kept its shuffled order across a resume.

The video-button code appears in two scripts. The design does not say whether one script can import
code from another file in the book (part 4).

## 3. Every behavior a player or an author would notice

"Supported as designed" cites the part that carries it. "Supported with a change" states the change.
"Not supported" means this plan cannot reproduce it.

| Behavior of the original | Verdict |
|---|---|
| **Judging, drag tiles to targets** (slides 2, 3, 5, 6 to 9, 11): right when every target holds its own tile; distractors belong nowhere | Supported with a change: the key lives on the elements in Bloom's drag attributes `data-draggable-id` and `data-target-of` (1.3), which `design.md` does not mention. The change: the design says where a drag key lives, either these attributes or a value kind that holds a list of element ids (§3.1). Judging itself is §3.2 `isPlayersAnswerRight`. |
| **Judging, true or false** (slide 4) | Supported as designed: a "boolean" task value (§3.1) and `isPlayersAnswerRight` (§3.2). |
| **Judging, letters into a word** (slides 6 to 9), one row per word | Supported with the same change as drag tiles, plus the script must tell which tiles belong to the current row: the design should say how Bloom hides other rows' elements, or hand the script the row's element ids (§2.3, §3.1). |
| **Judging, labels in order** (slide 10) | Supported as designed, awkwardly: five "elementId" columns (§3.1); the script shuffles and judges (§3.2, §3.4). |
| **Judging, what comes next** (slide 11) | Supported, as drag tiles. |
| **Tries per question**: 2, 1, 1, 2, 3, 3, 3, 3, 3, 2 | Supported as designed: `allowTriesPerTask` per page (§2.1); `allowTries` per row is available (§2.2). |
| **Try Again keeps the player's work** ("Volver a intentarlo" only hides the pop-up) | Supported as designed: `tryAgainKeepsPlayersWork` true (§2.1, §4.7). |
| **Wrong pop-up while tries remain**: "Incorrecto / Lo siento, su respuesta no es correcta.", a face picture | Supported as designed: Wrong screen elements carrying `drag-item-wrong` (§4.6). |
| **The Wrong pop-up's button says "Volver a intentarlo"** | Not supported: the button is Bloom's Try Again, in Bloom's wording and the reader's interface language (§4.6). The design is silent on the wording of Bloom's buttons. |
| **Correct pop-up**: "Correcto / Felicitaciones, su respuesta es correcta.", a picture, a Continuar button that goes to the next question | Supported as designed (§4.5, `goOnAfterCorrect` "whenPlayerPressesNext"; §4.10, §4.11). The button says Bloom's Next, not "Continuar" (as above). |
| **Tries run out**: "Incorrecto / Lo siento, su respuesta no es correcta. / Continuar"; the question counts wrong; the game goes on; the right answer is not shown | Supported as designed (§4.9, `showAnswerWhenTriesRunOut` false by default). The button wording is Bloom's. |
| **No Show Answer button** anywhere | Supported as designed if `offerShowAnswer` stays a setting (§2.1, set false). It is [Open]; its alternative, "always offered", would add a button the author does not have. |
| **"Incompleto / Lo siento, debes responder antes de continuar."** when Enviar is pressed with the answer unfinished; Continuar hides it and no try is used (assumption, part 0) | Not supported. §4.4 treats every Check as a finished answer, right or wrong, so an unfinished answer uses a try. On pages 8 and 9, which allow one try, an early press ends the question as wrong. The change: `isPlayersAnswerRight` may answer that the answer is unfinished, and Bloom then shows a third screen (authored like the Correct and Wrong screens) with a button that takes it away, using no try. |
| "Hecho" and "Tiempo acabado" pop-ups | Never shown in this game; nothing to build. |
| **No skipping within the quiz**: a question slide has no Next button | Supported within a page (§4.15: while a task plays, only the Check button shows). Not supported across pages: the reader may turn the page at any time and skip a question or several (§4.14). The change: a page setting that keeps the reader on a game page until it is finished. |
| **No going back to an answered question** | Not supported: the reader can turn back to a finished game page and play it again (§4.11, §4.14). |
| **The submit button says "Enviar"** (slides 2, 4, 5) **or "ACEPTAR"** (the rest) | Not supported: Bloom's Check button has Bloom's wording (§2.1 `showCheckButton`; the design is silent on its label). |
| **One score over all ten questions**, one point each, no penalty (`apScoreSubtract` 0) | Supported as designed: every game page has `addScoreTo` "mayorMenorIgual" (§2.1, §4.13 [Proposal]); one point per task right (§4.5). The original shows no score during play; §4.13 has Bloom show it in its progress display, which the author did not have. |
| **Report slide**: "Reporte", "Correcto:" (questions right), "Puntuación:" (points), "Porcentaje:", "Resultado:" "aprobado" or "fallido" at an 80% pass mark | Not supported: §4.13 says Bloom has no report page and no pass mark, and no `host` function reads the score of another page, so a script on page 14 could not build one either (§3.3 `readSavedRecord` reads only its own page). The change: a report that Bloom fills from the score named in `addScoreTo`, with a pass mark as a setting, and with the percentage taken over all the questions of the named score, not over the tasks played (a skipped page would otherwise raise it). |
| **Report's "Finalización" button** goes to the end slide | Supported with a change: the player turns the page to page 15. |
| **"Revisar Curso"**: replays the quiz with every slide showing its right answer, with Previo and Siguiente buttons | Not supported: §4.13 has no review. The change: a review that steps through the pages of a named score and calls each task's `showRightAnswer` (§3.2) with moves ignored. The scripts already supply `showRightAnswer`. |
| **Resume**: the state (answers, tries, slide) is kept in the browser; the next start asks "Resume Presentation / Would you like to resume ..." with two buttons both labelled "Reiniciar" (the first resumes) | Supported with a change: §4.1 resumes a game page without asking ([Open]) and §4.12 keeps progress per page and device. Differences: the question pop-up does not appear (its English text and its two "Reiniciar" buttons were a slip, not a design); which page the book reopens at is not in `design.md`; a task left half played starts again with its tries back at 0, where the original kept the tries used; page 12's labels are shuffled again. |
| **Restart** from the end slide's picture: clears every answer and the score and goes to slide 1 | Not supported: no `host` function restarts the pages of a named score, and §4.11 and §4.13 do not say what happens to the shared score when one finished page is played again. |
| **Start slide**: INICIAR goes to the first question; two arrows leave the widget page | Supported with a change: page 6 is an ordinary page and the reader turns the page. An INICIAR button could only be made by turning page 6 into a game page with an empty task whose script calls `host.goToNextPage()` (§3.3), which the design does not mean a game page for; `host` has no previous-page function for the left arrow. |
| **Sign language video plays when the question opens** (slides 6 to 10) | Supported as designed: row elements, started from the beginning at each task (§2.3, §4.2 step 3). On page 12 the video is named by the row only to make this happen. |
| **Video play, pause and replay buttons** | Supported as designed, by the scripts wiring the author's button pictures (§3.4). The design says nothing about video controls (part 4). |
| **Sound on Correct and Incorrect** (slides 3, 6 to 11) | Supported as designed, assuming `data-correct-sound` and `data-wrong-sound` (§4.3) also serve the result screens (§4.5, §4.6). |
| **No sound on Correct and Incorrect** (slides 2, 4, 5) | Supported with a change: a page needs a way to have no result sound; the design names only "Bloom's defaults" when the attributes are absent (§4.3). |
| **No feedback per move** | Supported as designed: the scripts report no moves (§4.3). |
| **The order of the questions** is the author's, the same every time | Supported as designed: `shuffleTasks` false (§2.1) and the order of the pages. |
| **The sequence labels start in a random order** | Supported as designed: the script shuffles (§3.4). |
| **Numbers to compare are inside pictures** ("5 _ 9", "17 _ 7", "19 _ 19", "5 > 0", "5 < 7", "9 = 9") | Supported as designed: pictures on the page (§2.3); no value needed. |
| **"-8" and "-7" typed in the sentence** | Supported as designed: plain text. A slot (§2.4) is not needed for one row; if one were used, `Intl.NumberFormat` might write the minus sign differently from the author's hyphen. |
| **Spanish words spelled letter by letter** (slides 6 to 9), and the Spanish words on slides 5 and 10 | The letters: not supported for translation, as in the original. A translator cannot turn MAYOR into another word: each letter is its own tile and target, the key is on the elements, and rows hold no text (§2.2). Another language needs new tiles, targets and rows. The word tiles of page 10 and the labels of page 12 are ordinary text boxes and translate, and their keys stay right; but page 12's right order is in the row, which is the same for every language, so a language that orders the phrase differently cannot have its own order. |
| **Pop-up text in Spanish only** | Supported as designed, and translatable: the Correct and Wrong screens are text boxes on each page (§4.5, §4.6). |
| **LESSA video for every instruction**; another sign language would need new videos | Supported for LESSA. The design is silent on a video per sign language. |
| **Mirrored "<" pictures** | Supported with mirrored picture files (1.3); not a design matter. |

## 4. Where `design.md` was unclear, silent or forced an awkward plan

1. **§3.1, value kinds; §2.2, the table of tasks.** A drag task needs a key of the form "this target
   takes this tile", with three, one, five or six targets per task. No kind of value holds a list of
   element ids or pairs of them, and every row must supply every declared column, so a row cannot hold
   the key. The plan puts it on the elements with Bloom's `data-draggable-id` and `data-target-of`,
   which the design never mentions. Page 12 needs five fixed "elementId" columns for one ordered list.
2. **§2.3 and §4.2: which elements belong to the current task.** Bloom shows the row's elements and
   hides the others, but `startGame` receives only the row's values, not its `showElements`, and the
   design does not say how hidden elements are hidden. On page 11 the script must pick the shown tiles
   by their computed style, which is a guess.
3. **§3.1: a row with no values.** On every drag page `expectTaskValues` is empty and the rows differ
   only in elements and tries. The design does not say whether that is allowed.
4. **§4.4: no unfinished answer.** "A Check with nothing done counts as whatever the script answers."
   The author's "Incompleto" pop-up, which uses no try, has no place. With one try, it changes the
   outcome of the question.
5. **§4.13: no report, pass mark or review, and no way for a script to read the shared score.** The
   author's report slide and "Revisar Curso" cannot be built, even by a script, because `host` reads
   only this page's record (§3.3). The design also does not say what a percentage would be over when
   a page was skipped.
6. **§4.14: skipping.** The author made skipping impossible; the design lets the reader turn any page.
   §1.2's advice to make a quiz of several kinds into several pages turns every boundary between
   kinds into a place where the player can skip. The alternative, one page whose script plays every
   kind according to a column of the row, would keep the quiz on one page, but every row would have to
   carry every kind's columns (§3.1), and §1.2 steers against it.
7. **§4.5, §4.6, §4.3: result sounds.** The design says the screens play "its sound", names the page
   attributes only for moves, and gives no way to have none. The sound cannot differ per row, which
   kept slides 2 and 3 on separate pages.
8. **§4.6, §4.15: wording of Bloom's buttons.** The author's "Enviar", "ACEPTAR", "Volver a intentarlo"
   and "Continuar" become Bloom's Check, Try Again and Next. The design does not say whether a page can
   word them.
9. **§4.5, §4.6, §2.5: result screens repeated.** The same Correct and Wrong screens, pictures and sound
   attributes must be copied onto seven pages. Shared data (§2.5) is for things a script asks for, not
   for result screens.
10. **§2.3 [Open]: editing later rows.** Page 11 stacks four instructions, four videos, four symbol
    pictures, 21 letter tiles and 21 targets on one page, most at the same places. The design does not
    say how an author reaches rows 2 to 4 in the editor.
11. **§4.2, §2.3: video.** Bloom starts "the row's videos"; the design does not say whether a video that
    no row names starts, whether Bloom pauses a video when a result screen shows or the task stops, or
    whether Bloom gives a game page's video any controls. The plan names page 12's video in its row and
    builds the controls in two scripts.
12. **§3.1: shared script code.** The video buttons are the same code in `arrastrar.js` and
    `ordenar.js`; the design does not say whether a script may import another file of the book.
13. **§4.12, §4.1: resume.** Tries used on a half-played task are not saved, so leaving and coming back
    gives a player fresh tries. Which page the book reopens at is not designed. A script's own state
    for a half-played task (page 12's shuffled order) is lost.
14. **§4.11 with §4.13: playing a finished page again.** §4.11 starts the page with a new score; §4.13
    sums pages into one score. The design does not say whether the replay replaces the page's share of
    the total or adds to it, nor how the whole named score starts again (the author's restart).
15. **§1.1 with §4.13: the shared score in the editor.** In the Play tab only one page is loaded and
    nothing is kept; the design does not say what an author sees of a score that spans seven pages.
16. **§3.3: page turning.** `host` has `goToNextPage` and `goToContentsPage` but no previous page, and
    an ordinary page cannot have a button that turns the page, so the author's INICIAR button and
    arrows are lost.
17. **`design.md` and Bloom's own drag games.** The plan uses the attributes that
    `GameTool.tsx` acts on. The design does not say whether Bloom's own drag-game code stays off a page
    that has `data-game-script`; if it does not, both would handle the same tiles.
18. **§2.1 [Open] `offerShowAnswer`; §4.1 [Open] resume without asking.** This game depends on the first
    staying a setting. The second matches what the author's game did in effect, though his asked.
19. **§2.2: rows hold no translatable text, and §2.4 slots hold numbers only.** A word puzzle has no
    way to vary by language. That matches the original, but it means the design gives no help to a
    translator of this game, and page 12's right order cannot differ by language.
