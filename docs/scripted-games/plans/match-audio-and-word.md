# Plan: Click & Learn "4: Match Audio and Word" and FUDIPES's "Las vocales"

This plan surveys two books from Bloom Library and plans them against `design.md`. The first is
Education for Life's Click & Learn template "4: Match Audio and Word"
(https://bloomlibrary.org/book/alohaoxPSI), an ActivePresenter widget in which the player drags
five speaker tiles, each of which says an English word when tapped, onto the boxes of the words
they say. The second is "Las vocales" by FUDIPES, the Salvadoran Deaf-led NGO, in Spanish and
Salvadoran Sign Language (LESSA, `esn`) (https://bloomlibrary.org/book/zTCUQpPDna). Its six
widgets teach the five vowels with LESSA sign videos, handshape pictures and word pictures. One
slide of one widget is the template's game, made over for vowels; the other questions come from
the same ActivePresenter project family but not from this template.

**Verdict.** The design can play every question in "Las vocales" as FUDIPES wrote it. Each
per-vowel widget becomes one game page whose five rows choose one of three options, with the
row's own sign video and pictures as the row's elements (§2.3, §4.2); the review widget becomes
three game pages that add to one score (§1.2, §4.13). Lost: the report slide (correct count,
score, percentage), the end slide's restart button, a page that the player may leave before
starting but not during play, and the difference in result sounds between two questions that
end up on one page. The template itself plays with one change that the design does not yet
allow: a tile that speaks its word when tapped needs a way to play a sound that belongs to a page
element, and a page of recorded word boxes risks having Bloom's narration read the answers
aloud. Authoring is the weakest part: a per-vowel page stacks about 23 row elements on top of
each other, and the editor has no way to reach the elements of rows 2 to 5 (§2.3, Open).

## 0. Sources, and what I could not check

- **Downloaded** (into `D:\bloom-game-experiments\widget-survey\downloads\match-audio-word\`):
  the template's `4 Match Audio and Word.htm`, its widget `C_L Template 7_v1.0` (`rlprez.js`,
  `resources/`, the language file); "Las vocales"'s `Los vocales.htm`, each of its six widgets'
  `rlprez.js`, pictures, sounds, slide thumbnails (`thumb_<slide id>.jpg`) and the 16 widget
  videos; and four of the book's own page videos (pages 9, 12, 37, 39) for single frames.
- **Decoded** with `work\tojson.py` and `work\decode.py`. Output and my scripts are in
  `D:\bloom-game-experiments\widget-survey\scripts2\match-audio-word\`: `template.txt`,
  `Las_vocalaes*.txt` (decode), `qgroup.py` (each object's rectangle, picture, media and answer
  key, which `decode.py` misattributes on drag questions: its "correct=" lines hang on the wrong
  objects), `summarize.py` and `pervowel.txt` (every per-vowel slide with picture checksums),
  `mckey.py` and `mckey.txt` (which picture sits beside the keyed radio button), `pages.py`
  (the Bloom pages), `img\` (thumbnail sheets, video frames, handshape sheet).
- **Key reading.** A drop target's `e.v` lists the draggables it accepts; a multiple-choice
  group's `e.v` is the right radio button; `e.a` tries, `e.m` points. I matched each radio button
  to the picture beside it by vertical position (`mckey.py`) and checked each against the slide
  thumbnail.
- **Pictures were named by looking at them.** The words I give to option pictures (bee, church,
  bear, fingernail and so on) are my reading of small thumbnails, checked against the words that
  page 7 of the book lists for each vowel. Bear ("oso") and elephant ("elefante", an e word used as
  a distractor) are not all in that list; "oso" is a keyed answer only in the o widget.
- **Not settled.** Whether a widget video starts by itself when its slide opens (it has no entry
  on the slide timeline, and the slide has Play, Pause and Replay buttons); whether
  ActivePresenter shuffles the sequence question's labels and the multiple-choice options (I assume
  labels yes, options no, because the authors put the right option at different heights); when
  ActivePresenter's drag question reports "Incomplete" (I assume: Submit with no tile placed); what
  the project's load handler does (`restart` when `apLastSessionIncomplete` is true) to the
  "Resume Presentation" pop-up. I did not listen to the sounds: that `res_10165` says "cat" comes
  from its tile's name and the template's layout. I did not run any game.
- **The inventory, corrected.** The template's widget folder is named `C_L Template 7_v1.0`, but
  its slides are this book's game ("Match Audio and Words" on the start slide). The other Click &
  Learn books' folder numbers do not match their book numbers either (book 6 has folder
  "Template 4", book 7 has "Template 6"). The derived book's six folders are right, and one name
  is misspelled by its author: "Las vocalaes".

## 1. The game as the authors built it: facts

### 1.1 The template, "4: Match Audio and Word" (EFL, 2023, widget updated 2025)

Bloom pages: front cover; a page explaining Click & Learn and ActivePresenter; the widget page
(`custom-widget-page`, iframe `activities/C_L%20Template%207_v1.0/index.html`); back matter. The
ActivePresenter project is named "LinguaBits", author "efl-manager", version 9.3.0.

Three slides:

- **Slide 1 (#964)**: "VERSION 1.0", "Match Audio and Words", a START button (`nextSlides 1`), a
  picture, and two arrow pictures that post `navigate-to-previous-page` and
  `navigate-to-next-page` to Bloom.
- **Slide 2 (#915), the game.** Title text "Match the audio with the correct words." (#24). An
  audio object named "Match Audio to Words" (#23, `res_10144.m4a`, 2.4 s) at time 0 of the
  timeline; I assume it plays when the slide opens. A restart picture (#25, `restart null`). Six
  word boxes ("Matching Shape"): "cat", "mat", "hat" in the left column and "fat", "bat", "rat" in
  the right. The question group "Drag-n-Drop Question_2" (maxAttempts 2, points 1) holds five tiles
  named `cat`, `hat`, `mat`, `rat`, `bat`, each the same speaker picture (`res_10160` to
  `res_10164` are one file) on a different colored fill, in a row along the bottom; and six drop
  targets, one beside each word box. A click on a tile plays its recording
  (`cat` plays `res_10165`, `hat` `res_10166`, `mat` `res_10167`, `rat` `res_10168`, `bat`
  `res_10169`). The key, from each target's `e.v`: the target beside "cat" takes `cat`, beside
  "mat" takes `mat`, beside "hat" takes `hat`, beside "bat" takes `bat`, beside "rat" takes
  `rat`; the target beside "fat" (#31) takes nothing. "SUBMIT" (#3) runs `submit`. The project's
  load handler also runs `AP.ClickMaxDistance = 50;` so that a tap on a tile that moves it a
  little still counts as a click.
- **Results**: Correct plays `res_139` and shows "Correct / Congratulations, your answer is
  correct. / Continue" (next slide). Wrong with a try left plays `res_143` and shows
  "Incorrect / Sorry, your answer is not correct. / Try Again", which only hides the pop-up, so the
  tiles stay where the player put them. Wrong on the second try shows the same words with
  "Continue" (next slide); the right answer is not shown. "Incomplete / Sorry, you must answer
  before continuing." hides itself.
- **Slide 3 (#965)**: "This activity was made with a 'Click & Learn' template. For more
  information visit www.mytalkingbooks.org or contact use at educationforlife@sil.org", the two
  arrows.

There is no report slide.

### 1.2 "Las vocales" (FUDIPES, 2024)

41 Bloom pages, Spanish text and LESSA videos. The credits name the signer and recorder Adela
Amaya. Page 7 ("Las vocales") is a menu: each vowel and each of its words is a link to its page
("a (abeja, aguacate y agua)", "e (estrella, escuela y elefante)", "i (iglesia, imán y isla)",
"o (oreja y ocho)", "u (uña, uva y uno)"). Each vowel then has a letter page with a picture and a
sign video, a page per word with a picture and a sign video (page 9, `abeja.jpg`, an 11.8 s
video), a "Sólo video" page (page 12, 10.4 s, in which the signer holds up a card with the letter
"a"), and a widget page. 18 pages carry an "Inicio" link back to the menu; page 15's "Inicio"
goes to page 8 instead. Every widget page has `data-player-options="{'hideNavigation':true}"`, so
bloom-player hides its page-turn controls there; the widgets' own arrows turn the page.

The six widgets are all ActivePresenter projects named "LinguaBits" by "efl-manager", version
9.1.5, so they began as copies of EFL's project, in Spanish ActivePresenter (object names such as
"Objetivo Para Soltar", "Forma coincidente", "Botón"). Five share one layout:

| Folder | Page | Slides in order |
|---|---|---|
| `Las vocalaes Va` | 13 | start, vowel picture, sign→picture, handshape→letter, sign→picture, letter→handshape, sign→picture, report, end |
| `Las vocalaes Ve2` | 19 | the same |
| `Las vocalaes Vi2` | 25 | the same |
| `Las vocalaes Vo2` | 30 | the same (third sign slide is #1114, vowel picture #1115) |
| `Las vocalaes Vu` | 36 | the same as Vo2 |
| `Las vocalaes` | 38 | start, puzzle, missing vowel, sequence, handshape→letter (the template's game), report, end |

### 1.3 The per-vowel widgets (pages 13, 19, 25, 30, 36)

- **Start** (#1054): the "VOCALES" picture (`res_10263`, the letters a e i o u with handshapes),
  "Inicio", the two arrows.
- **Vowel picture** (#1114 or #1115): one collage per vowel (for a: a water drop, the letter a,
  the A handshape, a bee, an avocado) and "Inicio" (`nextSlides 1`).
- **Sign → picture** (three per widget, #1065, #1111, and #1110 or #1114): the title
  "¿Cuál  es la seña correcta de la imagen?" (with two spaces), a video `video1` of the signer
  signing one word, Play, Pause and Replay buttons (`prez.object('video1').mediaPlayer().play()`
  and so on), three pictures in a column on the left with a radio button beside each, and
  "Siguiente" (`submit`). The video's file name (`res_10270.mp4` and so on) says nothing; the slide
  says which word it is, because the keyed picture is that word. The clips are silent,
  1280×720, 2.6 to 4.5 s, and each is a different file from the book's own page video for that word
  (page 9's abeja video is 11.8 s). Frames show the same signer as the book's pages making one
  sign. Each video belongs to its question, not to the page.
- **Handshape → letter** (#1112): a large handshape picture and three radio buttons labelled with
  letters as text.
- **Letter → handshape** (#1113): a large letter picture and three small handshape pictures with
  radio buttons.
- **Every question**: maxAttempts 1, points 1, no result sound. Correct shows "Correcto",
  `res_10266.gif` (an emoji raising both hands) and "Continúa"; wrong shows "Incorrecto", the
  picture `res_10265.svg` and "Continúa" (next slide). With one try, Try Again never shows.
  "Incompleto" shows on Siguiente with nothing chosen.
- **Report** (#1052): "REPORTE", "Correcto: %apQuizCorrectInteractions%",
  "Puntuación: %apQuizScore%", "Porcentaje: %apQuizScorePercentage%", "Fin". **End** (#816): the
  arrows, a restart picture (`restart`), and a button "Continúa jugando" that runs `submit` on a
  slide with no question (I assume it does nothing).

The rows, with the keyed option in bold (top, middle, bottom as on the slide):

| Vowel | Sign→picture 1 | Handshape→letter | Sign→picture 2 | Letter→handshape | Sign→picture 3 |
|---|---|---|---|---|---|
| a | `res_10270` 3.8 s: iglesia, **abeja**, estrella | A: u, **a**, e | `res_10272` 3.4 s: **agua**, isla, imán | a: E, I, **A** | `res_10273` 3.7 s: oso, uña, **aguacate** |
| e | `res_10291` 2.9 s: ocho, **escuela**, agua | E: u, a, **e** | `res_10292` 4.5 s: **estrella**, elefante, iglesia | e: **E**, I, A | `res_10287` 3.6 s: uno, uña, **elefante** |
| i | `res_10297` 3.8 s: abeja, **imán**, agua | I: **i**, o, a | `res_10296` 3.8 s: estrella, elefante, **iglesia** | i: E, **I**, A | `res_10299` 4.2 s: abeja, imán, **isla** |
| o | `res_10310` 2.6 s: **ocho**, oso, estrella | O: u, **o**, e | `res_10311` 3.1 s: iglesia, elefante, **oreja** | o: E, I, **O** | `res_10312` 3.1 s: **oso**, elefante, ocho |
| u | `res_10317` 3.3 s: estrella, oreja, **uno** | U: **u**, o, e | `res_10323` 3.8 s: **uña**, elefante, oso | u: A, **U**, E | `res_10325` 3.6 s: escuela, **uva**, abeja |

The same picture files recur across widgets: the elephant `res_10294` is an option in six rows,
the star/elephant/church set `res_10293`/`10294`/`10295` is row 3 of both the e and the i widget
with a different key, and the handshape pictures `res_10211` (A), `res_10213` (E), `res_10214`
(I), `res_10215` (O), `res_10216` (U) are shared by all six widgets.

**How the five copies differ from each other:** the vowel picture; the three videos; the nine
option pictures and which is keyed; the handshape and the three letter options of #1112
(the i widget offers i, o, a; the others u, a, e or u, o, e); the letter picture and the order of
the three handshapes of #1113; small moves of objects. Feedback, report, end slide, tries and
points are the same. The o and u widgets have a slide added and one removed (their third sign
slide is #1114 and their vowel picture #1115), so they were rebuilt rather than copied from a.

### 1.4 The review widget `Las vocalaes` (page 38)

- **Start** (#1054): "¿Cómo aprenden las vocales los niños sordos?", the VOCALES picture,
  "Inicio", arrows.
- **Puzzle** (#1007): a chalkboard background (`res_10217`); five wooden puzzle-top pictures
  (`res_10169`) each with a handshape, A E I O U (`res_10212` to `res_10216`); five letter tiles
  "a" "e" "i" "o" "u" in that order, each just under the target that takes it (the target under A
  takes the tile "a", and so on). Button "Siguente" (sic). maxAttempts 1, points 1, no result
  sound.
- **Missing vowel** (#1079): "Ordenar las siguientes vocales"; the handshapes A, E, I, O in a row
  and a "?" target; five tiles below: I (`res_10245`, a mirrored I), A, E, O and U (a shape filled
  with `res_10216`). The "?" target takes only the U tile; the other four are tiles that no
  target takes. Their object names come from a shapes game ("blue star", "yellow hexagon", "green
  cone", "orange triangle"). maxAttempts 2, points 1, sounds `res_139` and `res_143`. Its Try
  Again button reads "Repitir" (sic).
- **Sequence** (#1029, "Pregunta Secuencia"): a video (`res_10222`, 7.8 s, the signer, silent;
  I cannot tell what she signs) with Play, Pause and Replay buttons, and five labels "A" "E" "I"
  "O" "U". maxAttempts 2, points 1, sounds. No instruction text.
- **Handshape → letter** (#1051): the template's game, see 1.5.
- **Report** and **end** ("El fin", restart picture, arrows) as in 1.3.

### 1.5 What FUDIPES changed in the template's game (template #915 → `Las vocalaes` #1051)

The downloaded template is a later version (ActivePresenter 9.3.0, language file dated
2025-04-08) than the one FUDIPES copied (9.1.5, 2024-06-12), so slide and resource numbers differ;
I compared object by object.

| What | Template #915 | Las vocales #1051 |
|---|---|---|
| Word boxes | "cat", "mat", "hat" / "fat", "bat", "rat" (6) | "a", "o", "u" / "i", "e" (5); "fat" box and its backing shape removed; the right column moved up (y 206 and 341) |
| Drop targets | 6, the one beside "fat" takes nothing | 5; the "fat" target (#31) removed; two moved with their boxes |
| Tile pictures | the speaker icon on five colors | handshapes: tile `cat` = A, `hat` = U, `mat` = O, `rat` = E, `bat` = I |
| Tile names | `cat`, `hat`, `mat`, `rat`, `bat` | unchanged |
| The key (each target's `e.v`) | box→tile of the same word | **unchanged**: they put on each tile the handshape that belongs to the letter they typed into that tile's box |
| Tile click handler | plays the tile's recording | **unchanged**: tapping the A handshape plays `res_10184.m4a`, byte for byte the template's `cat` recording; all five English recordings are still there and still play |
| Instruction text #24 | "Match the audio with the correct words." | removed; the slide has no instruction at all |
| Instruction audio #23 | `res_10144`, plays at start | removed |
| Restart picture #25 | present | removed |
| Submit | "SUBMIT" | "Siguiente", wider and moved |
| Tries, points | 2, 1 | 2, 1 |
| Result sounds | `res_139`, `res_143` | the same files |
| Result pop-ups | English title, sentence, button | Spanish title only ("Correcto", "Incorrecto"), a picture (the emoji gif, the svg face), "Continúa" or "Repetir"; the sentence removed |
| Background color | 4280910013 | the same |
| Slides around it | start slide (English), credits slide | Spanish start, three other questions, report and end slides added |

**English left in all six widgets**: the "Resume Presentation / Would you like to resume the
presentation from the last slide viewed? / Resume / Restart" pop-up, which a returning player
sees; "Timeout / Sorry, the time to answer has expired." (no timer is set, so never seen); the
review buttons "Previous" and "Next" (no review button exists, so never seen); "Click to edit
Master title style" and "Button" in an unused pop-up; the tile names; and, audible, the five
English word recordings on the tiles of #1051.

## 2. The pages of the book

Pages 1 to 12, 14 to 18, 20 to 24, 26 to 29, 31 to 35, 37 and 39 to 41 stay as they are. Each
widget page becomes the pages below. "Start slide" and "end slide" are dropped: the book's own
pages, bloom-player's page turns and the finished page's Next (§4.11) do their work.

| Page | From | Kind |
|---|---|---|
| 13a | Va #1114 | ordinary page: the a collage picture |
| 13b | Va #1065, #1112, #1111, #1113, #1110 | game page, `chooseOne.js`, 5 rows (3.1) |
| 19a, 19b | Ve2, the same slides | as 13a, 13b |
| 25a, 25b | Vi2 | as 13a, 13b |
| 30a, 30b | Vo2 (#1115; #1065, #1112, #1111, #1113, #1114) | as 13a, 13b |
| 36a, 36b | Vu, as Vo2 | as 13a, 13b |
| 38a | `Las vocalaes` #1054 | ordinary page: "¿Cómo aprenden las vocales los niños sordos?" and the VOCALES picture |
| 38b | #1007, #1079 | game page, `matchTilesToTargets.js`, 2 rows (3.2) |
| 38c | #1029 | game page, `putInOrder.js`, 1 row (3.3) |
| 38d | #1051 | game page, `matchTilesToTargets.js`, 1 row (3.4) |

The report slides (#1052) and the end slides (#816) have no page: the design has no report
(§4.11, §4.13).

## 3. The game pages

### 3.1 Pages 13b, 19b, 25b, 30b, 36b: choose one of three

Page div of 13b:

```html
<div class="bloom-page ..." data-game-script="chooseOne.js"
     data-correct-sound="none" data-wrong-sound="none"
     data-game-settings='{"allowTriesPerTask": 1, "keepPlayerOnPageUntilFinished": true}'
     data-game-tasks='[
       {"values": {"rightChoice": "r1-abeja"},
        "showElements": ["q-sign", "r1-video", "r1-iglesia", "r1-abeja", "r1-estrella"]},
       {"values": {"rightChoice": "r2-a"},
        "showElements": ["r2-hand-a", "r2-u", "r2-a", "r2-e"]},
       {"values": {"rightChoice": "r3-agua"},
        "showElements": ["q-sign", "r3-video", "r3-agua", "r3-isla", "r3-iman"]},
       {"values": {"rightChoice": "r4-hand-a"},
        "showElements": ["r4-letter-a", "r4-hand-e", "r4-hand-i", "r4-hand-a"]},
       {"values": {"rightChoice": "r5-aguacate"},
        "showElements": ["q-sign", "r5-video", "r5-oso", "r5-una", "r5-aguacate"]}]'>
```

Settings: `allowTriesPerTask` 1 gives ActivePresenter's maxAttempts 1: a wrong answer uses the
only try, so Bloom shows the Wrong screen with Next and no Try Again (§4.9). `offerShowAnswer`
does not matter because no try remains; `showAnswerWhenTriesRunOut` stays false, as the original
shows no answer. The default `goOnAfterCorrect` gives a Next on the Correct screen, as
"Continúa" did. `keepPlayerOnPageUntilFinished` stands in for `hideNavigation` (see the table in
section 5). The result sounds are `none` because these questions had none (§2.1).

The other four pages have the same settings and these rows (element ids follow the same pattern:
`rN-video`, `rN-<word>`, `rN-hand-<vowel>`, `rN-letter-<vowel>`, `rN-<letter>`):

| Page | Row 1 rightChoice | Row 2 | Row 3 | Row 4 | Row 5 |
|---|---|---|---|---|---|
| 19b (e) | `r1-escuela` of ocho, escuela, agua | `r2-e` of u, a, e | `r3-estrella` of estrella, elefante, iglesia | `r4-hand-e` of E, I, A | `r5-elefante` of uno, uña, elefante |
| 25b (i) | `r1-iman` of abeja, imán, agua | `r2-i` of i, o, a | `r3-iglesia` of estrella, elefante, iglesia | `r4-hand-i` of E, I, A | `r5-isla` of abeja, imán, isla |
| 30b (o) | `r1-ocho` of ocho, oso, estrella | `r2-o` of u, o, e | `r3-oreja` of iglesia, elefante, oreja | `r4-hand-o` of E, I, O | `r5-oso` of oso, elefante, ocho |
| 36b (u) | `r1-uno` of estrella, oreja, uno | `r2-u` of u, o, e | `r3-una` of uña, elefante, oso | `r4-hand-u` of A, U, E | `r5-uva` of escuela, uva, abeja |

Rows 1, 3 and 5 name `q-sign` and their `rN-video`; rows 2 and 4 name their prompt picture and
options. The order of rows is the slides' order, which alternates sign rows with handshape rows.

**Elements of 13b** (all on the page, stacked at the places the slides had them):

- `q-sign`: a text box, Spanish "¿Cuál es la seña correcta de la imagen?", named by rows 1, 3 and 5
  (§2.3, several rows may name one element). Rows 2 and 4 had no instruction, so they show none.
- `r1-video`, `r3-video`, `r5-video`: video elements, the three sign clips, each in one row. Bloom
  starts each from its beginning when its row starts (§2.3, §4.2).
- Options: `r1-iglesia`, `r1-abeja`, `r1-estrella`, and so on, 9 pictures for the sign rows; for
  row 2 three text boxes holding "u", "a", "e"; for row 4 three handshape pictures. Each option
  carries `data-game-role="option"` (§2.6) and its own `data-game-element-id` (§2.3).
- Prompts: `r2-hand-a` (the A handshape, `res_10212`), `r4-letter-a` (the letter picture
  `res_10281`). No role: the script never touches them.
- The page's background picture (the blue gradient `res_10207` of the sign slides) is an element
  of no row, so it always shows. Rows 2 and 4 had a gray background in ActivePresenter; see 5.
- **Correct tab**: the emoji picture `res_10266.gif` and the word "Correcto". **Wrong tab**: the
  picture `res_10265.svg` and "Incorrecto". The buttons are Bloom's (§4.15).
- No `bloom-game-slot`, no shared data page, no `data-game-kind`.

13b has 23 elements that belong to rows (1 question text, 3 videos, 9 picture options, 3 letter
options, 4 handshape and letter pictures, 3 more handshape options), 4 or 5 showing at a time.

### 3.2 Page 38b: drag tiles to targets, two rows

```html
<div class="bloom-page ..." data-game-script="matchTilesToTargets.js"
     data-correct-sound="ap-correct.m4a" data-wrong-sound="ap-wrong.m4a"
     data-game-settings='{"tryAgainKeepsPlayersWork": true, "offerShowAnswer": false,
                          "addScoreTo": "repaso-vocales", "keepPlayerOnPageUntilFinished": true}'
     data-game-tasks='[
       {"allowTries": 1,
        "showElements": ["r1-chalkboard", "r1-hands", "r1-tile-a", "r1-tile-e", "r1-tile-i",
                         "r1-tile-o", "r1-tile-u", "r1-target-a", "r1-target-e", "r1-target-i",
                         "r1-target-o", "r1-target-u"]},
       {"allowTries": 2,
        "showElements": ["r2-instruction", "r2-hands", "r2-target", "r2-tile-i", "r2-tile-a",
                         "r2-tile-e", "r2-tile-o", "r2-tile-u"]}]'>
```

Rows carry no values (§2.2): the key is in the tiles' and targets' attributes (§2.7).

- Row 1 (puzzle): `r1-chalkboard` (the background picture, as an element of the row);
  `r1-hands` (the five puzzle tops with their handshapes, as one picture or five); five text tiles
  "a" to "u", each `data-game-role="tile"` and `data-draggable-id="a"` to `"u"`, placed under
  their targets as the author placed them; five targets, `data-game-role="target"` and
  `data-target-of="a"` to `"u"`.
- Row 2 (missing vowel): `r2-instruction` "Ordenar las siguientes vocales"; `r2-hands` (A, E, I, O
  and the "?"); `r2-target` with `data-target-of="u"`; five handshape tiles, of which `r2-tile-u`
  carries `data-draggable-id="u"` and the other four carry ids that no target names ("i", "a",
  "e", "o"). Row 1's targets are hidden during row 2 (§2.3), so row 2's "a" tile cannot land on
  them.
- The result sounds are ActivePresenter's `res_139.m4a` and `res_143.m4a` copied into the book's
  `audio` folder. Row 1 had no result sound in the original; on this page it gets them (see 5).
- Correct and Wrong tabs as in 3.1.

### 3.3 Page 38c: put the labels in order

```html
<div class="bloom-page ..." data-game-script="putInOrder.js"
     data-correct-sound="ap-correct.m4a" data-wrong-sound="ap-wrong.m4a"
     data-game-settings='{"allowTriesPerTask": 2, "tryAgainKeepsPlayersWork": true,
                          "offerShowAnswer": false, "addScoreTo": "repaso-vocales",
                          "keepPlayerOnPageUntilFinished": true}'
     data-game-tasks='[{"values": {"order": ["lab-a", "lab-e", "lab-i", "lab-o", "lab-u"]}}]'>
```

Elements: the video `res_10222` (an element of no row; with one row it shows always, and §4.2
starts it); five text boxes "A" "E" "I" "O" "U" with `data-game-role="label"` and
`data-game-element-id` `lab-a` to `lab-u`. The order is a value of kind `elementIds` (§3.1).

### 3.4 Page 38d: the template's game as FUDIPES made it

```html
<div class="bloom-page ..." data-game-script="matchTilesToTargets.js"
     data-correct-sound="ap-correct.m4a" data-wrong-sound="ap-wrong.m4a"
     data-game-settings='{"allowTriesPerTask": 2, "tryAgainKeepsPlayersWork": true,
                          "offerShowAnswer": false, "addScoreTo": "repaso-vocales",
                          "keepPlayerOnPageUntilFinished": true}'
     data-game-tasks='[{}]'>
```

Elements, none of them row elements because there is one row:

- Five letter text boxes "a", "o", "u" (left), "i", "e" (right), Spanish.
- Five targets, one beside each box: `data-game-role="target"`, `data-target-of` `"cat"` (beside
  "a"), `"mat"` (beside "o"), `"hat"` (beside "u"), `"bat"` (beside "i"), `"rat"` (beside "e"),
  keeping the template's ids as FUDIPES kept its key (1.5).
- Five tiles, the handshape pictures in the bottom row in the order A, U, O, E, I:
  `data-game-role="tile"`, `data-draggable-id` `"cat"` (A), `"hat"` (U), `"mat"` (O), `"rat"`
  (E), `"bat"` (I).
- No instruction (the original had none). No tile sound (see 3.5 for why this plan drops the
  English recordings).
- Correct and Wrong tabs as in 3.1.

### 3.5 The template as a page an author copies

Under the design, "4: Match Audio and Word" is a book whose game page is 38d's kind with English
content, and an author copies that page:

```html
<div class="bloom-page ..." data-game-script="matchTilesToTargets.js"
     data-correct-sound="ap-correct.m4a" data-wrong-sound="ap-wrong.m4a"
     data-game-settings='{"allowTriesPerTask": 2, "tryAgainKeepsPlayersWork": true,
                          "offerShowAnswer": false}'
     data-game-tasks='[{}]'>
```

- An instruction text box, English "Match the audio with the correct words.", recorded.
- Six word text boxes "cat", "mat", "hat", "fat", "bat", "rat", each recorded in each language.
- Six targets beside them. Five carry `data-target-of` `"cat"`, `"mat"`, `"hat"`, `"bat"`,
  `"rat"`; the one beside "fat" carries `data-game-role="target"` and no `data-target-of`, so it
  takes no tile.
- Five tiles, the speaker picture on five colors, `data-draggable-id` `"cat"`, `"hat"`, `"mat"`,
  `"rat"`, `"bat"`. Each also carries `data-game-role="tile"`.
- **The tile's sound.** The plan makes a tile say the word of the box whose target takes it: a tap
  on the `cat` tile plays the recording of the "cat" text box, through
  `host.playRecordingOf` (§3.3). So the sound comes from the page and is in the player's language,
  and a translator only translates and records the word boxes. This needs the script to find the
  word box that goes with a target, which the design does not provide (6, item 1). The other way,
  Bloom's canvas elements as built carry a `data-sound` file chosen in the editor, but the design
  has no call that plays it, and that file is the same for every language.
- The template's start slide and credits slide become ordinary pages (the book already has the
  credits page).

**What FUDIPES changed in ActivePresenter, against what they would change under the design:**

| FUDIPES's change | In ActivePresenter | Under the design |
|---|---|---|
| Words to letters | retyped 5 box texts, deleted the "fat" box and its target, moved two boxes and their targets | retype 5 text boxes, delete the "fat" box and its target, move two boxes and their targets |
| Speaker tiles to handshapes | changed the picture of 5 tiles | change the picture of 5 tiles |
| The key | left untouched, by choosing which tile got which handshape | the same: leave `data-draggable-id` and `data-target-of` alone, choose the pictures to fit |
| Tile sounds | left the English recordings on the tiles | nothing to remove: the tiles say the recordings of the boxes, and the letter boxes have none (but see 6, item 2) |
| Instruction | deleted text and audio | delete the text box (its recording goes with it) |
| Tries, sounds | left | left (settings untouched) |
| Result pop-ups | retyped titles and buttons, deleted the sentence, added a picture | edit the Correct and Wrong tabs: delete the sentence, add the picture; Bloom's buttons are already in the reader's language (§4.15) |
| Rows and settings | (no such thing) | none: one row with no values, settings unchanged |
| A new page next to it | copied slides from other projects into one widget | add pages; give them one `addScoreTo` |

So the design's model fits the work FUDIPES did exactly: every change is to elements on the page;
no row, value or setting changes. The design's §2.6 and §2.7 say that the Game tool has no control
for roles and that the key is in Bloom's drag attributes, but do not say how an author edits the
key in the editor; FUDIPES did not need to.

## 4. The scripts

### 4.1 `chooseOne.js` (pages 13b to 36b)

- `declareWhatGameNeeds()` returns `{ expectTaskValues: { rightChoice: "elementId" }, useRoles:
  ["option"], canPlayWithCheckButton: true, canPlayWithoutCheckButton: false }`.
- `startGame(page, host, task, elementsOfTask)`: takes the elements of the task that carry
  `data-game-role="option"` (§2.6, §3.1). A tap on an option marks it chosen (draws the radio
  dot or a ring; the original had radio buttons) and unmarks the others, then calls
  `host.enableCheckButton(true)` (§3.3, §4.4). Check starts disabled, which replaces "Incompleto".
  It does nothing with the video: Bloom shows and starts it (§4.2).
- `isPlayersAnswerRight()`: whether the chosen option's `data-game-element-id` equals
  `task.rightChoice`.
- `showRightAnswer()`: rings the right option. Bloom never calls it on these pages (one try,
  `showAnswerWhenTriesRunOut` false); written because Show Answer may be offered on a copy.
- `stopGame()`: removes the tap listeners and the marks.

### 4.2 `matchTilesToTargets.js` (pages 38b, 38d, and the template)

- `declareWhatGameNeeds()` returns `{ expectTaskValues: {}, useRoles: ["tile", "target"],
  canPlayWithCheckButton: true, canPlayWithoutCheckButton: false }`.
- `startGame(...)`: finds the tiles and targets among the task's elements and the page's
  elements of no row. Sets up dragging; a tile dropped on a target snaps to it, one tile per
  target; a tile dropped elsewhere goes back. A tap that moves a tile less than a small distance
  counts as a tap (the template's `AP.ClickMaxDistance = 50`) and plays the tile's word (3.5,
  depends on 6, item 1); no sound on 38d. It enables Check when every target that has a
  `data-target-of` holds a tile, and disables it when one is emptied. This rule does not tell the
  player which tiles or targets are distractors (the "fat" target, the four extra tiles of 38b row
  2). No move is judged (§4.3 is not used), as in ActivePresenter.
- `isPlayersAnswerRight()`: true when every target with a `data-target-of` holds a tile whose
  `data-draggable-id` is that value, and no target without one holds a tile.
- `showRightAnswer()`: moves each right tile to its target. Not called on these pages.
- `stopGame()`: removes listeners. Try Again keeps the tiles where they are
  (`tryAgainKeepsPlayersWork`, §4.7), as "Try Again" and "Repetir" only hid the pop-up.

### 4.3 `putInOrder.js` (page 38c)

- `declareWhatGameNeeds()` returns `{ expectTaskValues: { order: "elementIds" }, useRoles:
  ["label"], canPlayWithCheckButton: true, canPlayWithoutCheckButton: false }`.
- `startGame(...)`: shuffles the labels' places (assumed to be what ActivePresenter does), lets
  the player drag a label into a new place, the others moving aside, and enables Check at once,
  because any order is an answer.
- `isPlayersAnswerRight()`: the labels' ids, read left to right, equal `task.order`.
- `showRightAnswer()`: puts them in order. `stopGame()`: removes listeners.

## 5. Every behavior a player or an author would notice

| Behavior of the original | Under the design |
|---|---|
| Sign→picture: a sign video plays and the player picks the picture it names | Supported: the video is a row element and starts with its row (§2.3, §4.2); options and key as in 3.1 |
| The sign video has Play, Pause and Replay buttons on the slide | Not supported as written: the design says nothing about controls on a row's video during play (6, item 3). Assumed: Bloom's own video controls show |
| Whether the video starts by itself | Supported with a change if the original did not autoplay: §4.2 always starts it |
| Each question's video belongs to that question only | Supported (§2.3) |
| Handshape→letter and letter→handshape choices | Supported: rows of the same page, `rightChoice` an element id (§2.2, §3.1) |
| The right option at different heights per question, options not shuffled | Supported: the author places the elements; the script does not shuffle |
| Radio buttons; the player chooses, then presses Siguiente | Supported with a change: the script marks the choice; Bloom's Check replaces Siguiente and reads "Check" in the interface language (§4.4, §4.15) |
| Siguiente with nothing chosen shows "Incompleto" | Supported with a change: Check stays disabled until an option is chosen (§4.4) |
| One try per question; a wrong answer shows "Incorrecto" with a picture and Continúa | Supported: `allowTriesPerTask` 1, one Wrong screen with Next (§4.9) |
| Correct shows "Correcto", the hands-up emoji and Continúa | Supported: Correct tab, Next (§4.5) |
| No result sound on the per-vowel questions | Supported: `data-correct-sound="none"` (§2.1) |
| Review drag and sequence questions play `res_139` and `res_143` | Supported: the sounds copied into `audio` (§2.1) |
| Puzzle (no sounds, 1 try) and missing vowel (sounds, 2 tries) on one page | Supported with a change: tries per row (§2.2); sounds are per page, so the puzzle gains sounds or goes on its own page |
| A different background on each slide (gradient, gray, chalkboard, white) | Supported with a change: a background picture as an element of its row (§2.3); the page's own background is one for all rows |
| Drag a handshape to the box beside its letter, 2 tries, Try Again keeps the tiles | Supported (§2.7, §4.7, 3.4) |
| A target that takes no tile ("fat") and tiles that go nowhere (missing vowel) | Supported with an assumption: the design does not say how either is written (6, item 6) |
| Drag letter tiles into a puzzle under the handshapes | Supported (3.2 row 1) |
| Put A E I O U in order, with a video | Supported (3.3) |
| Tapping a tile plays its word (template) | Not supported as written: no host call plays a sound belonging to an element (6, item 1); with the proposed change, the tile plays the recording of its word's text box |
| Tapping a handshape tile in "Las vocales" plays an English word | Dropped in this plan; under the design FUDIPES's copy would have no recording to play |
| The instruction recording plays when the template's slide opens | Not supported: nothing plays a recording at the start of a task (6, item 2) |
| Each widget page hides bloom-player's page-turn controls; the player leaves only from the start or end slide | Supported with a change: `keepPlayerOnPageUntilFinished` keeps the player until the page is finished (§4.14), so the player cannot leave before starting, as the start slide's arrows allowed |
| Start slide with "Inicio" | Dropped: the game starts when the page opens (§4.1); the vowel picture becomes an ordinary page before the game page |
| One report per widget: number correct, score, percentage, "Fin" | Not supported: no report (§4.11, §4.13). The four review pages keep one score with `addScoreTo`, shown nowhere |
| End slide: restart picture, "Continúa jugando", arrows | Restart not supported: no button or host call plays the page again; arrows replaced by the finished page's Next (§4.11) |
| "Resume Presentation" pop-up in English on return | Supported with a change: Bloom resumes at the first task not played, without asking (§4.1, §4.12) |
| One point per question | Supported (§4.5) |
| A translator makes a version in another spoken language | Supported: the question text, the letters and the result words are text boxes; rows hold only ids (§2.2) |
| A translator makes a version in another sign language | Supported with work: every sign video must be replaced, element by element; videos have no per-language form (6, item 9) |
| An author makes the next vowel's widget from this one (what FUDIPES did 4 times) | Supported with difficulty: copy the page, replace 3 videos, 13 pictures, 3 letters and change 5 `rightChoice` ids; the elements of rows 2 to 5 sit under row 1's, and the editor has no way to reach them (§2.3, Open; 6, item 4) |
| An author copies the template and changes words, pictures and sounds (what FUDIPES did once) | Supported: 3.5; every change is to page elements |
| An author changes which tile goes to which target | Not described by the design (6, item 7) |

## 6. Where the design was unclear or silent, or forced an awkward plan

1. **A sound that belongs to a tile.** The template's game is a tile that speaks its word when
   tapped. `host.playRecordingOf` (§3.3) plays a text box's recording, but a tile here is a
   picture. Assumed: the tile says the recording of the text box that its target belongs to,
   which needs a way to find that text box from the target (the target being the text box, or an
   attribute that points from the target to the box). Change: either let `host.playRecordingOf`
   take any element and play, in the player's language, the recording of the text box that the
   element names with an attribute; or add a host call that plays an element's `data-sound`
   (as Bloom's canvas elements carry it now), and say that such a sound has no language. The first
   keeps translation to "record the words".
2. **Recordings on a game page.** The design does not say whether bloom-player's narration reads a
   game page's recorded text boxes when the page opens or when the reader presses play. On the
   template's page it would read "cat, mat, hat, fat, bat, rat" aloud and give the answer. It also
   has no way to play the instruction's recording when a task starts, which the template does.
   Assumed: narration does not run on a game page. Change: say so in §4.1, and add a page or row
   setting that names a text box whose recording Bloom plays at the start of each task.
3. **Controls on a row's video.** §4.2 starts the row's videos, but the design says nothing about
   whether the player can pause or replay them during the task, whether a tap on the video goes to
   the script, and whether a video stops when the Correct or Wrong screen shows. The original gave
   each sign video Play, Pause and Replay. For a sign question the player must be able to watch
   the sign again. Change: state in §2.3 that a video element of a row keeps Bloom's own video
   controls during play and that its taps do not reach the script; and in §4.5 and §4.6 that Bloom
   pauses the row's videos when a result screen shows.
4. **Reaching the elements of later rows** [Open in §2.3]. 13b stacks 23 row elements in the same
   few places; on every tab but Play the editor shows row 1's. Making the e widget from the a
   widget, as FUDIPES did, means replacing the pictures and videos of rows 2 to 5 that the author
   cannot see. This is the plan's worst burden. Change: the row chooser in the Game tool that §2.3
   names as the alternative, which shows one row's elements at a time on every tab.
5. **Things of many kinds, with a video** (§2.5). This book's natural data is words, each with a
   picture, a Spanish word and a sign video, reused across rows and pages (the elephant picture
   is an option in six rows). With things, a row could say "sign of word 7, options words 7, 12,
   3" and the 9 option pictures per page would be three option places filled by the script. The
   design does not fit: thing values are numbers, which is workable, but `Thing` hands the script
   `pictureUrl` and `textBox` and no video, and a list of thing values is not a value kind
   (`thingValue` is one value; `numbers` would have to carry them). I planned per-row elements
   instead, which is how the author built it. Change: add a video (the first video among the
   thing's elements) to `Thing`, and a value kind for a list of thing values.
6. **Distractor targets and tiles** (§2.7). The template has a target that takes no tile ("fat")
   and the missing-vowel question has four tiles that no target takes. The design says where the
   key lives but not how either is written. Assumed: a target is any element with
   `data-game-role="target"`, and one without `data-target-of` takes nothing; a tile whose
   `data-draggable-id` no target names belongs nowhere. Change: say so in §2.7, and say whether a
   drag script judges a tile left on a target that does not take it as wrong (assumed yes).
7. **How an author edits a drag key on a scripted page.** §2.6 says roles are set by editing the
   page, and §2.7 that the key uses Bloom's drag attributes, but not whether the Game tool's way of
   pairing a tile with its target works on a page with `data-game-script`. FUDIPES did not change
   the key; an author who replaces "cat" by "gato" and reorders the tiles would. Change: state that
   the Game tool's pairing of tiles and targets works on scripted pages.
8. **Two places for a key.** A drag question's key is in attributes (§2.7); a choose-one key could
   be an attribute on the right option or a row value. I used a row value (`rightChoice`, an
   element id). Change: say in §2.2 or §2.7 which is preferred for a choice question, so that
   scripts and the Game tool agree.
9. **Videos and languages.** A text box has one `bloom-editable` per language; a video element has
   one file. In a sign language book the videos are the language. The design does not say what a
   translator into another sign language does with row videos, or whether Bloom's Sign Language
   tool (which the book's other pages use, `data-tool-id="signLanguage"`) records into a row's
   video element. Change: say that a row's video is an ordinary video element of the page, made
   with the Sign Language tool, and that a version in another sign language replaces it.
10. **Result sounds per row.** 38b's two questions had different result sounds (none, and
    ActivePresenter's). Sounds are page attributes (§2.1), so the plan gives the puzzle sounds it
    did not have, or splits the page. A small loss; a row could carry its own
    `data-correct-sound` and `data-wrong-sound` if this matters.
11. **A background per row.** Each original slide has its own background; the plan makes each a
    picture element of its row, which works but puts a full-page picture under every row's
    elements in the editor. No change proposed beyond item 4.
12. **Playing the page again.** The end slide's restart picture let the player replay the quiz.
    §4.11 says a later visit starts fresh, but a player on the finished page has no way to start
    again without leaving it. Change: a "Play again" on the finished page's result screen, or a
    host call `restartPage()` that a page element could trigger.
13. **Leaving before playing.** The original kept the player in the widget during the questions
    but let them leave from the start and end slides. `keepPlayerOnPageUntilFinished` either keeps
    the player from the first moment or never. Assumed: true, as the closer of the two. No change
    proposed; noted because a reader who opens a game page by mistake cannot turn past it.
14. **A score with no report.** The four review pages keep one score (`addScoreTo`, §4.13), and
    each per-vowel page its own, but nothing shows them, where every widget had a report slide.
    Already open in §4.13.
