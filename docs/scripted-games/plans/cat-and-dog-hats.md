# Plan: the activity of "Cat and Dog and the Hats", against design.md

The game is the ActivePresenter activity at the end of Education for Life's Cat and Dog reader
"04 - Cat and Dog and the Hats" (2025 series, English and Tok Pisin),
https://bloomlibrary.org/book/rtOOF9ET1T, compared with its Adzera translation "Tupum da Iyam da Kep
Iru'run" by susan_howard, https://bloomlibrary.org/book/3lrWWWsDAQ, and with the older English
episode "03 - Cat and Dog and the Hats", https://bloomlibrary.org/book/WYrD499Mav, whose widget five
other translations carry unchanged. The activity has five questions: drag the right hats onto Cat's
and Dog's heads, then four questions drawn in a random order (two multiple choice, one true or false,
one "drag the words into the blanks"). Every question's picture is a picture of the story, and one
question's sentences are a story page's sentences.

**Verdict.** The design can play this activity as three game pages (two with a drag script, one with
a choose-an-option script) between two ordinary pages, with one shared score (§4.13), and the
pictures can be the story's own picture files. What is lost: the random order of the four drawn
questions across kinds (the drag-words question always comes at the same place, because
`shuffleTasks` works within one page, §2.1); the rule that Cat's head accepts only Cat's hats; the
two different wrong screens and sounds (decided by John, §4.9); the translated button words (decided,
§4.15); the "Incomplete" message (decided, §4.4); the clickable decorations and the Replay button.
The bigger gap is the one this game was chosen to test. The design lets a game page show the story's
pictures (the same files) and play a story page's whole recording (§2.5, `findThings` and
`playRecordingOf`), but it gives no way to take a story sentence, cut words out of it, and leave
gaps that each translator places for their language: §2.4 slots hold numbers only, and a row may
hold no text (§2.2). So the translator still retypes the question sentences on the game page, as the
Adzera translator did inside ActivePresenter, though now in Bloom's ordinary text boxes. The Adzera
copy shows why this matters: its activity sentences are a fresh translation of the English activity
and do not match the Adzera story's own sentences.

## 0. Sources, and what I could not check

**Read.** `design.md`; the section "How this was read" in `widget-survey/teacher-games.md`; the
group 3 rows of `widget-survey/inventory.md`; `work/files.json` for the eight books of group 3.

**Downloaded** (to `D:\bloom-game-experiments\widget-survey\downloads\catdog-hats\`, from S3 listings
of each book's prefix, which also gave every file's size and ETag):

- `en2025\`: the `.htm`, `meta.json`, the widget's `rlprez.js`, `player/rlplayer.js` (to settle the
  flag that shuffles answers and the rule that draws pool slides), every `resources/res_*` file, and
  the story pictures (`Cover22.jpg`, `Page 3 Picture 1.jpg` to `Page 9 Picture 2.jpg`,
  `cat and dog-hat.jpg`).
- `adz\`, `en-old\`, `so\` (the Somali book "04 - Bisad iyo eyga iyo koofiyadihii", SD1m3FG2lz): the
  `.htm`, `meta.json` and `rlprez.js`.

**Decoded** with `work\tojson.py` and `work\decode.py` (outputs `en2025.txt`, `adz.txt`,
`en-old.txt` in `scripts2\catdog-hats\`). `decode.py` names the right choice of a choice question
wrongly here (it prints a state name such as "Disabled Checked" for the object id), so I wrote
`dump.py`, which prints every object with its rectangle, text, picture, flags, drag data (`dd`) and
the question data (`e`) raw (`en2025.dump.txt`, `adz.dump.txt`, `en-old.dump.txt`), and `pages.py`,
which lists each book page's pictures, video, widget and text per language with its recording ids
(`pages-*.txt`). `sheet.py` made contact sheets of the pictures (`sheet-*.png`) so that I could match
widget pictures to story pictures by eye. All scripts are in
`D:\bloom-game-experiments\widget-survey\scripts2\catdog-hats\`.

**Settled from `rlplayer.js`.**

- `e.a` is the question's maximum tries and `e.m` its points, as in the earlier surveys.
- Bit 16 of a question's `e.f` shuffles the answers: the constructor runs
  `if (this.Qs.e && this.Qs.e.f & Nt || ...) this.$u = !0, this.Ku()` with `Nt=16`, and
  `shuffleAnswers` moves the options of a multiple choice (type 1) or true/false (type 3) question,
  and the drag sources of a drag-and-drop question (type 6). `f: 17` therefore shuffles; `f: 1` does
  not.
- A slide with `lp` and `rd: true` takes a slide of that pool at random. The runtime makes one random
  order of the pool (`ks(w.length, ...)`), removes the slides already drawn, and gives each drawing
  slide the next one, saving the choice. So the four drawing slides show the four pool slides once
  each, in a random order.

**Not settled, and assumed.**

- The ninth entry of a matching shape's `dd` (`[37, 46, 50]` on the zone over Cat's head) lists the
  drag sources that the zone accepts. I assume a zone takes only those, so a Dog hat dropped on Cat's
  head goes back. I did not find this in `rlplayer.js`.
- What happens when a second hat is dropped on a head that already has one. I assume the first goes
  back.
- Whether Replay (`restart 0`) draws a new order of the pool. I assume it does, because a restart
  clears the saved data.
- The feedback sounds `res_10051`, `10053`, `10054`, `10055` (0.8 to 2.5 s). I did not listen to them.
  Their spectrograms show steady tones with harmonics and no speech, so I take them to be musical
  sounds, the same in every language. They are byte-identical in the English and Adzera widgets.
- What the two animations on the Start slide do (`startTimelineWait 1` and `2` when the player taps a
  hat). They are decorations; I did not decode the timelines.
- What the video on page 2 of the book shows. It is not part of the activity.

## 1. The game as the author built it: facts

### 1.1 The 2025 English widget (`2025 CD Hats v1.2`, 48 files)

Slides in play order (`#` is the slide id):

| Slide | What it is |
|---|---|
| Slide 5 (#64) | Start. Background `res_10071`. "Cat and Dog and the Hats", "Activity", a button "Start" (plays click `res_10041`, goes to Slide 6), two hat pictures that animate when tapped, a sun that plays an effect, "VERSION 1.2 - AP10", and two red arrows that post `navigate-to-previous-page` and `navigate-to-next-page` to Bloom. |
| Slide 6 (#123) | The hats question. |
| Slides 7 to 10 (#73, #170, #75, #76) | Each draws one slide of pool 1 at random (`lp: 1, rd: true`); the four pool slides come once each in a random order. |
| Slide 11 (#65) | End. "The End", a Replay button and caption that `restart 0`, two hat pictures and a sun as on the Start slide. No arrows. |

Every question slide has an X button (`res_10082`) at the top right that goes back to Slide 5, and a
"Check" button that plays the click `res_10041` and submits. No question slide has a Next button: the
player goes on only from a feedback pop-up.

**Slide 6, the hats.** Background `res_10072` (Cat and Dog standing, no hats; the drawing of book page
3, `Page 3 Picture 1.jpg`). Instruction "Drag the correct hats on Cat and Dog's heads." Question group
`Drag-n-Drop Question_28`: `e = {"m": 1, "s": -2, "f": 1, "a": 1}`, so one try, one point, no
shuffle. Two zones and six hat pictures:

| Object | Picture | Note |
|---|---|---|
| `Matching Shape_30` | (zone over Cat's head) | `dd[8] = [37, 46, 50]`, the three Cat hats; right answer `e.v = [46]` |
| `Matching Shape_32` | (zone over Dog's head) | `dd[8] = [36, 44, 48]`, the three Dog hats; right answer `e.v = [36]` |
| `Drag Source_Cat Green` #46 | `res_10019`, green cap with "c" | right for Cat |
| `Drop Target_Dog Green` #36 | `res_10016`, green cap with "d" | right for Dog (a drag source despite its name) |
| `Drag Source_Cat Red` #37, `Drag Source_Cat Blue` #50 | `res_10017`, `res_10021`, "c" | wrong |
| `Drag Source_Dog red` #48, `Drag Source_Dog Blue` #44 | `res_10020`, `res_10018`, "d" | wrong |

The hats are new drawings, not cut from the story: flat caps in green, red and blue, each with the
English initial of its owner ("c", "d") drawn in the picture. The right colour comes from book page
4: "The hats are new. The hats are green." Handlers: correct shows Correct Feedback, incorrect shows
Incorrect Feedback (the "no more chances" pop-up, since there is only one try). The English slide
has no handler for an incomplete answer.

**Pool slide 1 (#70), multiple choice.** Background `res_10079` (the hats in the water and Elephant
coming; book page 9's `Page 7 Picture 12.jpg`). Question "How does Elephant help Cat and Dog get
their hats from the water?" Options, top to bottom before shuffling: "He gets on a boat.", "He
swims.", "He uses a net.", "He drinks all the water." Right: `Radio Button_7`, "He drinks all the
water." (`e.v = [7]`). `e = {"m": 1, "f": 17, "a": 3}`: three tries, one point, options shuffled.

**Pool slide 2 (#169), true or false.** Background `res_10073` (Cat and Dog with hats on the log by
the water; book page 7's `Page 5 Picture 12.jpg`). Statement "The wind blows Cat and Dog's hats into
the water." Options "True", "False"; right "True" (`e.v = [4]`); three tries, shuffled.

**Pool slide 3 (#77), multiple choice.** Background `res_10078` (Dog, Cat with hats, and Elephant
looking unwell; book page 13's `cat and dog-hat.jpg`). Question "Look at the picture. What was wrong
with Elephant?" Options before shuffling: "He wanted to laugh.", "He was sad.", "He had to go to the
toilet.", "He was cold." Right: "He had to go to the toilet." (`e.v = [5]`); three tries, shuffled.

**Pool slide 4 (#72), drag words into blanks.** Background `res_10075` (Cat and Dog walking past the
hut; book page 6's `Page 4 Picture 22.jpg`, with a pale blue panel added). Instruction "Drag the
correct words in the blanks to complete the sentences." Three text captions whose gaps are runs of
spaces: "Cat and Dog go out for a ⎵.", "Cat and Dog walk to the ⎵.", "They walk to the water with
their ⎵ on their ⎵." Four drop targets placed by position over the gaps; four word tiles "walk",
"water", "hats", "heads", shuffled (`f: 17`); three tries, one point. Key: `Drop Target_7` (first
sentence) ← "walk", `Drop Target_5` ← "water", `Drop Target_9` ← "hats", `Drop Target_11` ←
"heads". These are book page 6's three sentences word for word.

**Feedback pop-ups** (the same for every question):

| Pop-up | When | Text | Picture | Sound |
|---|---|---|---|---|
| Correct Feedback | right | "Correct!" / "Good job, your answer is correct." / Next | `res_10070`, Dog cheering | `res_10051` |
| Try Again Feedback | wrong, tries left (`cond3 != [-1]`) | "Incorrect" / "Sorry, your answer is not correct." / Try Again | `res_10037`, Cat | `res_10054` |
| Incorrect Feedback | wrong, tries used up (`[0, 3, 3, [-1]]`) | "Incorrect" / "Sorry, no more chances to answer." / Next | `res_10076`, Cat and Dog crying | `res_10053` |
| Incomplete Feedback | Check with no answer | "Incomplete" / "Sorry, you must answer first." / Try Again | `res_10038`, Dog | `res_10055` |

Try Again only hides the pop-up (`hideFeedback`), so the player's choice or tiles stay. Next and Try
Again play the click `res_10052`. Every question is worth 1 point (`e.m`), five in all, but no slide
shows a score. The widget's pictures `res_10037` and `res_10038` are the Cat and Dog of the book's
`Page 3 Picture 1.jpg`, cut out; `res_10070` and `res_10076` are drawings that the book does not
contain; `res_10071` is the cover scene (`Cover22.jpg`) without the hats, also not in the book.

The book page that holds the widget has `data-player-options="{'hideNavigation':true}"`, so
bloom-player hides its own page-turn buttons and the widget's arrows turn the page.

### 1.2 What the Adzera translator changed inside the widget (`2025 CD Hat v1.3 adz12`, 62 files)

Compared file by file (MD5 from `files.json`) and object by object (`adz.dump.txt` against
`en2025.dump.txt`):

- **Text: retyped, every visible string.** Title "Tupum da Iyam da Kep Iru'run", "Activity" →
  "Gum", "Start" → "Wapaip in", "Check" → "Watsuar" (five times, once per question slide), the hats
  instruction "Wayu kep sangꞌa ruan da warim wayab Tupum da Iyam gudzun.", the two questions, eight
  options, "True"/"False" → "Nan Nidzun"/"Nan Umpur", the statement, the drag-words instruction and
  three sentences, the four tiles ("mpui", "yungan", "kepan", "gudzun"), "The End" → "Intsup",
  "Replay" → "Watip wapaip in", and all four feedback pop-ups ("Irururung!", "U nang bini! Nan igi
  irururung.", "Anungꞌ irururung u.", "Aiyu, u wasangꞌ i rungꞌ tipa piriangꞌa nan mangan u.",
  "Watip waintsaꞌ!", "Wafa mangan" for Next, and so on). Not translated: the "Resume Presentation"
  dialog and "VERSION 1.2 - AP10".
- **Layout: redone by hand.** Check buttons widened (156 → 190 px and similar), the hats instruction
  widened from 732 to 1124 px, option boxes widened (443 → 465), the Start and Replay buttons
  enlarged, the third sentence's font cut from 40 to 38 px, and every drop target of the
  drag-words question widened (149 → 162 px) and moved to sit over the new gaps (for example
  `Drop Target_11` from x 495 to x 623).
- **Answers, tries, points, shuffling: unchanged.** Every `e.v`, `e.a`, `e.m` and `e.f` is the same.
- **Pictures and sounds: unchanged.** Every `res_*.png`, `.jpg` and `.m4a` is byte-identical,
  including the hats with the English initials "c" and "d" (Cat is "Tupum" and Dog is "Iyam" in
  Adzera).
- **Added:** an "Incomplete" handler on the hats question, and the two page-turn arrows on the End
  slide (the English End slide has none).
- **Rebuilt:** the translator exported with a newer ActivePresenter (`rlplayer.js` 755,023 bytes
  against 736,151, a new `player/smartart/` folder, new fonts), so a translator needs the
  ActivePresenter project (the credits page links a Google Drive folder) and the program.

The Adzera activity text is not the Adzera story's text. The story's page 6 (recorded sentence by
sentence) reads "Tupum da Iyam iyung ifan. Ribarangan iyung ifa mpui. Ribarangan iyung ifa mpui
impru' da gan kepan iru' igi." The activity's gapped sentences read "Tupum da Iyam iwaꞌ i ⎵.",
"Tupum da Iyam iyung ifa ⎵.", "Ribarangan iyung ifa mpui ruta gan ⎵ mingꞌ yaba ⎵." Two of the four
answer words ("yungan", "gudzun") do not occur on story page 6, and the activity writes the glottal
stop as ꞌ (U+A78C) where the story writes '. Likewise the true-or-false statement ("Manis igufi Tupum
da Iyam kepan iruꞌ mpui wasaꞌ.") is not the story's sentence ("Manis iyu kep iru' igi da iyu ifa mpui
wasa'."). In English the drag-words sentences are the story's; the other questions paraphrase it.

### 1.3 The older English variant (`CD and the Hat2`, 80 files) and the five books that carry it

- Same slides, same questions, same answers and pictures. The differences: the hats question allows
  three tries and shuffles the hats (`e = {"m": 1, "f": 17, "a": 3}`); every question slide has an
  English recording that plays on load (audio objects `S1T` to `S5T`, `k: 3`, with `mi` the file),
  and tapping the instruction or question plays it again; the true-or-false slide has an extra line
  "True or False: Click the correct answer."; each word tile says its word when the player starts to
  drag it (`ON 36` plays `res_10104` to `res_10107`); "The End" and "Replay" have recordings; the
  audio is mp3; an older player; and a third font (536 KB).
- The inventory says the Somali, Seychelles Creole, Tongan, Omwunra-Toqura and Telugu-script books
  carry the same widget. `files.json` confirms it for all five: every one of their 80 activity files
  has the same path, size and MD5 as in "03 - Cat and Dog and the Hats". I checked the Somali book's
  `.htm` too: its story pages have Somali text (not recorded) beside the recorded English, and its
  activity page points at `activities/CD and the Hat2/index.html`. So a reader of any of those five
  books meets an English activity, with English recordings that start by themselves, after a story
  in their own language.

### 1.4 What the activity takes from the story

No widget file is byte-identical to any book file (MD5 compared for all three books), so every reuse
is a copy made in ActivePresenter. By looking:

| Widget file | Used on | Story source |
|---|---|---|
| `res_10072.jpg` | hats question | `Page 3 Picture 1.jpg` (book page 3, "This is Cat. This is Dog.") |
| `res_10079.png` | "How does Elephant help..." | `Page 7 Picture 12.jpg` (page 9, "Cat and Dog cry. Then Elephant comes by.") |
| `res_10073.jpg` | true or false | `Page 5 Picture 12.jpg` (page 7, "Cat and Dog sit down at the water...") |
| `res_10078.png` | "What was wrong with Elephant?" | `cat and dog-hat.jpg` (page 13, "...Cat and Dog are happy. They smile.") |
| `res_10075.jpg` | drag words | `Page 4 Picture 22.jpg` (page 6, the three sentences) plus a blue panel |
| `res_10037.png`, `res_10038.png` | Try Again, Incomplete | Cat and Dog cut out of `Page 3 Picture 1.jpg` |
| `res_10058`, `10044`, `10048` | Start and End decorations | hats cut out of a story drawing |
| `res_10070`, `res_10076`, `res_10071`, the six hats, sun, arrows, X, Replay icon | | new to the activity |

Sentences: the drag-words question uses page 6's three English sentences exactly. The answers of
the other questions restate page 4 ("The hats are green"), page 8 ("The wind blows the hats into the
water!"), page 11 ("Elephant drinks all the water!") and page 14 ("Elephant has to go to the
toilet!") in other words.

Recordings: the 2025 activity plays none of the story's recordings and has no narration of its own.
The older activity's narration is new recordings of the questions and of the gapped sentences. In the
2025 English book every story text box is recorded whole (`data-audiorecordingmode="TextBox"`, page
6 is one 13.3 s recording); in the Adzera book most boxes are recorded sentence by sentence
(`mode=Sentence`, page 6 has three recordings of 3.4, 3.2 and 5.4 s).

## 2. The pages of the book

The English 2025 book as it is, and as planned. Pages 1 to 15 and 17 to 21 do not change.

| # | Now | Planned |
|---|---|---|
| 1 | Front cover | same |
| 2 | Page with a video (`video/4435a828....mp4`) | same |
| 3 to 15 | Story: picture and text (en, tpi), each text box recorded; page 15 has a video | same, with the additions of §3.5 on pages 6 and 8 if the optional story recordings are wanted |
| 16 | Widget page (`activities/2025 CD Hats v1.2/index.html`) | replaced by pages 16a to 16e |
| 16a | | Ordinary page from Slide 5: picture `Cover22.jpg` (or the hatless scene as a new picture), "Cat and Dog and the Hats", "Activity" |
| 16b | | Game page "hats" from Slide 6 (§3.1) |
| 16c | | Game page "questions" from pool slides 1, 2 and 3 (§3.2) |
| 16d | | Game page "words" from pool slide 4 (§3.3) |
| 16e | | Ordinary page from Slide 11: "The End" with the scene picture |
| 17 to 21 | Title page (back matter), credits, inside and outside covers | same |

The Start button becomes a page turn, and Replay is dropped (§5). The order of the three game pages
is fixed; the original draws pool slides 1 to 4 in a random order.

## 3. The game pages

All three game pages share these page-div attributes: `data-correct-sound="hats-correct.m4a"`
(`res_10051`, copied into `audio/`); `data-wrong-sound` as given per page; and `addScoreTo`.

### 3.1 Page 16b, "hats" (Slide 6)

```html
<div class="bloom-page ..." data-game-script="dragTilesToTargets.js"
     data-correct-sound="hats-correct.m4a" data-wrong-sound="hats-no-more-tries.m4a"
     data-game-settings='{"allowTriesPerTask": 1, "offerShowAnswer": false,
                          "addScoreTo": "cat-and-dog-hats", "setGame": {"shuffleTiles": false}}'
     data-game-tasks='[{"values": {}}]'>
```

`hats-no-more-tries.m4a` is `res_10053`. The page has one row with no values (§2.2).

Elements (none carries `data-game-element-id`, because there is one row):

- Picture `Page 3 Picture 1.jpg`, the same file as story page 3, laid out as the widget lays it.
- Text box "Drag the correct hats on Cat and Dog's heads." (en; tpi and other languages in their own
  `bloom-editable`).
- Two drop targets, `data-game-role="target"`: over Cat's head `data-target-of="cat-hat"`, over Dog's
  head `data-target-of="dog-hat"` (§2.7).
- Six hat pictures, `data-game-role="tile"`: green "c" `data-draggable-id="cat-hat"`, green "d"
  `data-draggable-id="dog-hat"`, and red "c", blue "c", red "d", blue "d" with
  `data-draggable-id` values `cat-red`, `cat-blue`, `dog-red`, `dog-blue`, which no target names, so
  they are always wrong. To spare translators the English initials, the plan uses hat pictures
  without letters and a small text box on each hat holding the initial (or the owner's name) in each
  language; the author who wants the original may keep the pictures.

Correct tab (`drag-item-correct`): picture `hats-dog-cheering.jpg` (`res_10070`), text boxes
"Correct!" and "Good job, your answer is correct." Wrong tab (`drag-item-wrong`): picture
`hats-cat-and-dog-crying.jpg` (`res_10076`), text boxes "Incorrect" and "Sorry, no more chances to
answer." With one try, the Wrong screen always comes with Next (§4.9).

### 3.2 Page 16c, "questions" (pool slides 1, 2 and 3)

```html
<div class="bloom-page ..." data-game-script="chooseOneOption.js"
     data-correct-sound="hats-correct.m4a" data-wrong-sound="hats-try-again.m4a"
     data-game-settings='{"allowTriesPerTask": 3, "tryAgainKeepsPlayersWork": true,
                          "offerShowAnswer": false, "shuffleTasks": true,
                          "addScoreTo": "cat-and-dog-hats",
                          "setGame": {"shuffleOptions": true}}'
     data-game-tasks='[
       {"values": {"rightOption": "help-drinks"},
        "showElements": ["help-picture", "help-question",
                         "help-boat", "help-swims", "help-net", "help-drinks"]},
       {"values": {"rightOption": "wind-true"},
        "showElements": ["wind-picture", "wind-statement", "wind-true", "wind-false"]},
       {"values": {"rightOption": "unwell-toilet"},
        "showElements": ["unwell-picture", "unwell-question",
                         "unwell-laugh", "unwell-sad", "unwell-toilet", "unwell-cold"]}]'>
```

`hats-try-again.m4a` is `res_10054`. These are every row of the data: the three choice questions,
with their right options (`Radio Button_7`, `Radio Button_4`, `Radio Button_5`).

Elements, each with `data-game-element-id` (§2.3); the options also carry
`data-game-role="option"` (§2.6):

| Row | Id | Element |
|---|---|---|
| 1 | `help-picture` | picture `Page 7 Picture 12.jpg` (story page 9's file) |
| 1 | `help-question` | text "How does Elephant help Cat and Dog get their hats from the water?" |
| 1 | `help-boat`, `help-swims`, `help-net`, `help-drinks` | option text boxes "He gets on a boat.", "He swims.", "He uses a net.", "He drinks all the water." |
| 2 | `wind-picture` | picture `Page 5 Picture 12.jpg` (story page 7's file) |
| 2 | `wind-statement` | text "The wind blows Cat and Dog's hats into the water." |
| 2 | `wind-true`, `wind-false` | option text boxes "True", "False" |
| 3 | `unwell-picture` | picture `cat and dog-hat.jpg` (story page 13's file) |
| 3 | `unwell-question` | text "Look at the picture. What was wrong with Elephant?" |
| 3 | `unwell-laugh`, `unwell-sad`, `unwell-toilet`, `unwell-cold` | "He wanted to laugh.", "He was sad.", "He had to go to the toilet.", "He was cold." |

The rows' elements sit at the same places, one row showing at a time. Correct tab as on page 16b.
Wrong tab: picture `hats-cat.png` (`res_10037`), "Incorrect", "Sorry, your answer is not correct."
The same Wrong screen shows when the third try fails, with Next (§4.9).

### 3.3 Page 16d, "words" (pool slide 4)

```html
<div class="bloom-page ..." data-game-script="dragTilesToTargets.js"
     data-correct-sound="hats-correct.m4a" data-wrong-sound="hats-try-again.m4a"
     data-game-settings='{"allowTriesPerTask": 3, "tryAgainKeepsPlayersWork": true,
                          "offerShowAnswer": false, "addScoreTo": "cat-and-dog-hats",
                          "setGame": {"shuffleTiles": true}}'
     data-game-tasks='[{"values": {}}]'>
```

Elements:

- Picture `Page 4 Picture 22.jpg` (story page 6's file).
- Text box "Drag the correct words in the blanks to complete the sentences."
- Three sentence text boxes, each with its gaps as drop targets inside the text. As the design
  stands, a drop target is a separate element placed by position over a run of spaces, as in the
  widget; the translator then moves each target over the gap in their sentence, as the Adzera
  translator did. With the change proposed in §6.1, each language's `bloom-editable` holds an inline
  target, for example English `Cat and Dog walk to the <span data-target-of="water"
  data-game-role="target"></span>.` and Adzera `Tupum da Iyam iyung ifa <span data-target-of="water"
  data-game-role="target"></span>.`
- Four tiles, text boxes with `data-game-role="tile"`: "walk" (`data-draggable-id="walk"`), "water"
  (`water`), "hats" (`hats`), "heads" (`heads`). The ids are names for the key, not shown text.
- Targets: first sentence `walk`; second `water`; third `hats`, then `heads`.

Correct and Wrong tabs as on page 16c.

### 3.4 Shared data pages

None is needed for the game as built. §3.5 adds kinds to two story pages for the optional story
recordings.

### 3.5 Taking the story's pictures, words and recordings (where the design allows it)

- **Pictures: allowed, as elements on the page.** Each game page shows the story's own picture file
  (`Page 3 Picture 1.jpg` and the others). Nothing is copied, a translator does nothing, and a
  picture replaced under the same file name changes in both places. The design does not say whether
  Bloom's picture chooser lets an author pick a file that another page already uses, or whether a
  replaced picture under a new name leaves the game page on the old one (§6.4).
- **Whole recordings of a story page: allowed, through §2.5.** Story page 6's text box carries
  `data-game-kind="storyText" data-game-value="6"`. The words page gets a "listen" picture with
  `data-game-role="listen"`, and `dragTilesToTargets.js` with `setGame.playKindOfThing: "storyText"`
  and a row value `storyPage: 6` (kind `thingValue`) calls
  `host.playRecordingOf(host.findThings("storyText")[...].textBox)` when the player taps it. That
  plays all three sentences in the player's language: one 13.3 s recording in English, three
  sentence recordings in Adzera (assuming `playRecordingOf` plays a sentence-recorded box through).
  The original 2025 activity has no such button; the older one had new English recordings instead.
  The value 6 is a page number used as an id, which is not what §2.5's numeric value was meant for
  (§6.3).
- **The story's sentences as the question's text: not allowed.** A script cannot take page 6's
  sentences, cut out "walk", "water", "hats" and "heads", and leave gaps, because a row holds no text
  (§2.2), a slot holds a number (§2.4), and a `Thing` gives a whole text box, not a sentence or a
  word (§3.3). Marking each answer word in the story's text with a span of a kind (one per language,
  placed by each translator) would let `findThings` reach the words, but the design does not say
  what a `Thing` of spans inside a text box is, and the script would then build sentences from the
  story's text, which §3.4 does not foresee. So the question sentences are retyped on page 16d in
  each language, and a translator may, as the Adzera one did, write sentences that differ from the
  story.
- **One sentence of a story recording: not allowed.** `playRecordingOf` takes a text box; there is
  no way to play the second sentence of page 6 alone, even in the Adzera book, which has it as its
  own recording.

## 4. The scripts

### 4.1 `dragTilesToTargets.js` (pages 16b and 16d)

`declareWhatGameNeeds()` returns:

```ts
{
    expectTaskValues: {},
    expectGameSettings: { shuffleTiles: "boolean" },
    useRoles: ["tile", "target", "listen"],
    useKindsOfThing: [],             // "storyText" only when §3.5's listen button is used
    canPlayWithCheckButton: true,
    canPlayWithoutCheckButton: false,
}
```

`startGame(page, host, task, elementsOfTask)` (§3.1):

- Finds tiles and targets by `data-game-role` (§2.6); the key is in their `data-draggable-id` and
  `data-target-of` (§2.7). Records each tile's starting place.
- If `host.readGameSettings().shuffleTiles`, swaps the tiles' places at random. Bloom puts them back
  between tasks and on a fresh start (§4.7, §4.10).
- Sets up dragging. A tile dropped on a target sits in it; a tile already there goes back to its
  place; a tile dropped elsewhere goes back. Every target accepts every tile (the original's rule that
  Cat's head takes only Cat's hats is not kept, §5).
- Calls `host.enableCheckButton(true)` when every target holds a tile, and `false` when one is
  emptied (§3.3, §4.4).
- Returns:
  - `isPlayersAnswerRight()`: true when every target holds a tile whose `data-draggable-id` equals
    the target's `data-target-of` (§3.2).
  - `showRightAnswer()`: moves a matching tile onto each target. Bloom never calls it on these pages,
    because `offerShowAnswer` and `showAnswerWhenTriesRunOut` are false; it is there for authors who
    turn them on.
  - `stopGame()`: removes listeners.
  - No `removeWhatCheckShowed`: the check draws nothing.

### 4.2 `chooseOneOption.js` (page 16c)

`declareWhatGameNeeds()` returns:

```ts
{
    expectTaskValues: { rightOption: "elementId" },
    expectGameSettings: { shuffleOptions: "boolean" },
    useRoles: ["option"],
    canPlayWithCheckButton: true,
    canPlayWithoutCheckButton: false,
}
```

`startGame(page, host, task, elementsOfTask)`:

- Takes the options among `elementsOfTask` that carry `data-game-role="option"` (§3.1, §2.6).
- If `shuffleOptions`, swaps the options' places at random.
- A tap on an option marks it chosen and unmarks the others, then calls
  `host.enableCheckButton(true)` (§4.4). With `tryAgainKeepsPlayersWork` true, the choice stays
  after a wrong answer and the player may change it (§4.7, §3.4).
- Returns `isPlayersAnswerRight()`: whether the chosen option's `data-game-element-id` equals
  `task.rightOption`; `showRightAnswer()`: marks the right option; `stopGame()`.

## 5. Every behavior a player or an author would notice

| Behavior of the original | Status in the plan |
|---|---|
| Start slide with title, "Activity" and a Start button | Supported with a change: an ordinary page (16a); the player turns the page instead of pressing Start. |
| Tapping the hats or the sun on the Start and End slides plays an animation | Not supported: an ordinary page runs no script, and a game page for decoration alone would be a game with no task. |
| "VERSION 1.2 - AP10" on the Start slide | Dropped; the cover already shows "v1.2". |
| Arrows on the Start slide turn Bloom's page; bloom-player's own buttons hidden | Supported with a change: bloom-player's page turning, which the game pages do not hide (`keepPlayerOnPageUntilFinished` false, §4.14). |
| X on every question goes back to the Start slide | Supported with a change: the reader turns back. A task left half played starts again on return (§4.12). |
| Hats: drag one of six hats onto each head, then Check | Supported (§2.7, §3.2, §4.4). |
| Hats: Cat's head takes only Cat's hats, Dog's only Dog's | Not supported: §2.7 has no way to say which tiles a target accepts as against which is right. Any hat may go on either head, and a wrong one makes the answer wrong. |
| Hats: one try; a wrong answer shows "Sorry, no more chances to answer." and Next | Supported: `allowTriesPerTask: 1` (§2.1, §4.9). |
| Hats: not shuffled (2025); shuffled with three tries (older variant) | Supported: `setGame.shuffleTiles`, `allowTriesPerTask`. |
| Check pressed with nothing chosen shows "Incomplete / Sorry, you must answer first." (Adzera hats, every pool question) | Supported with a change (decided, §4.4): Check is disabled until the answer is complete; no message. |
| Four pool questions come once each, in a random order, after the hats | Supported with a change: the three choice questions are shuffled within page 16c (`shuffleTasks`); the drag-words question is always on page 16d after them. A page plays one script (§1.2), and `shuffleTasks` does not reach across pages. |
| Options of the choice and true/false questions, and the word tiles, shuffled each time | Supported: `setGame.shuffleOptions`, `setGame.shuffleTiles` in the scripts (§3.4 lets the script move elements). |
| Three tries on each pool question | Supported: `allowTriesPerTask: 3`. |
| Try Again keeps the player's choice or tiles | Supported: `tryAgainKeepsPlayersWork: true` (§4.7). |
| No Show Answer anywhere | Supported: `offerShowAnswer: false`. |
| Correct pop-up: "Correct!", "Good job, your answer is correct.", cheering Dog, a sound, Next | Supported: Correct tab elements and `data-correct-sound`; Next is Bloom's (§4.5). |
| Two wrong pop-ups: "Sorry, your answer is not correct." with Cat and one sound while tries remain; "Sorry, no more chances to answer." with crying Cat and Dog and another sound when they run out | Supported with a change (decided, §4.9): one Wrong screen and one wrong sound per page. Page 16b uses the "no more chances" text, the others the "not correct" text. |
| A click sound on Check, Next and Try Again | Not supported: Bloom's buttons play no sound of the page's choosing. |
| Button words translated by the translator ("Watsuar", "Watip waintsa'!", "Wafa mangan") | Supported with a change (decided, §4.15): Bloom's words in the reader's interface language; Bloom has no Adzera interface, so an Adzera reader sees them in Tok Pisin or English. |
| One point per question; no score shown | Supported: one point per task, `addScoreTo` sums the three pages, no report (§4.13). |
| End slide "The End" | Supported: ordinary page 16e. |
| Replay restarts the whole activity with a new order | Not supported: an ordinary page has no button that goes to a page. The reader turns back to page 16b; a finished page starts again from its first task with a new score (§4.11), and page 16c shuffles again. |
| "Resume Presentation?" when the reader comes back | Supported with a change: Bloom resumes without asking (§4.1, Open). |
| The questions' pictures are the story's pictures | Supported: the same files as elements on the game pages (§3.5). |
| The drag-words sentences are the story's sentences | Supported with a change: retyped on the game page; not linked to the story page (§3.5, §6.1, §6.2). |
| Older variant: each question read aloud on arrival, again on a tap, and each word tile says its word when dragged | Supported with a change: the text boxes on the game pages are recorded with Bloom's Talking Book tool, and a script plays a recording with `host.playRecordingOf` when a tile is picked up or a text box tapped. Playing the question on arrival needs the script to call it in `startGame`. |
| Optional: play the story page's own recording from the words page | Supported through §2.5 (§3.5), as a whole box only. |
| Translator: retype every string in ActivePresenter, widen boxes, move drop targets over the new gaps, re-export, re-insert the widget | Supported with a change: the translator types into Bloom's text boxes on the game pages like any other page, in Bloom's own translation work, and each language's text is in the book (a Tok Pisin reader of the English 2025 book also gets Tok Pisin, which the widget never offered). With inline targets (§6.1) nothing is moved by hand; without them the translator still moves the targets. The rows (§2.2) do not change. |
| Translator: the hats carry English initials drawn in the pictures | Supported with a change: text boxes over plain hat pictures, translated like any text. |
| Translator: the feedback text is translated once per activity | Supported with a change: the Correct and Wrong tabs of each of the three game pages hold their own copy, so the translator translates each line three times, and again in each of the series' other episodes (§6.5). |
| Translator of the older widget (Somali and four other books) could not change it, so readers got an English activity | Supported: the game pages are ordinary Bloom text and recordings, so a translation that does not translate them still shows the source language, and one that does shows its own. |
| An author reaching rows 2 and 3 of page 16c to edit or translate their question and options | Not designed (§2.3, Open). |

## 6. Where the design was unclear or silent, or forced an awkward plan

### 6.1 No gap for a word inside a sentence

The words question needs, in each language's text, a place where a tile is dropped. §2.4 gives a
sentence a slot for a number only, and §2.7 puts drop targets on separate elements. A separate
element is placed by position, so its place is wrong as soon as a translator's sentence is longer or
in another order, which is what the Adzera translator fixed by hand in ActivePresenter (every target
widened and moved). I assumed separate targets placed by position. Change: let an inline element in
a `bloom-editable` be a drop target (`<span data-target-of="water" data-game-role="target">`), placed
per language by the translator as a §2.4 slot is, with the same open question of how the translator
places it. The same need will come from any "fill the gap" game.

### 6.2 A game page cannot take its text from a story page

The question was chosen to test this, and the design does not allow it. A row holds no translated
text (§2.2); a `Thing` is found by a numeric value and gives a whole text box (§2.5, §3.3); a script
finds nothing by text (§2.6) and holds no words (§3.4). So a script cannot show "Cat and Dog walk to
the ⎵." from story page 6's own sentence. I assumed the sentences are retyped on the game page.
Two changes would remove it, and the choice between them is John's: (a) a kind of thing whose
elements are spans inside a story page's text, one per language, giving the script the word and the
sentence around it (each translator marks the answer words in their own story text); or (b) a value
kind that names a text box of another page by an id, so that the game page shows a live copy of
that box with the marked words replaced by targets. Either way the Adzera copy shows the price of
the current plan: its activity sentences differ from its story, which a reader would notice.

### 6.3 §2.5 values are numbers, which fits coins and not pages

To play story page 6's recording I gave its text box `data-game-kind="storyText"
data-game-value="6"`, using a page number as an id. It works but the number means nothing to the
author and breaks when pages move. Change: let a thing's value be a name (a string) for kinds that
are not quantities, and let a row's `thingValue` hold that name.

### 6.4 Pictures shared with a story page by file name

The design does not mention it. I assumed a game page's picture element may use the same file as a
story page, which is what lets the activity follow the story's pictures without copies. Unclear:
whether the picture chooser lets an author pick an existing file of the book, and what happens to
the game page when a translator replaces the story's picture with a file of another name. Change:
say in §2.5 that a picture element may name a picture of the book, and that Bloom keeps the file
while any page uses it (already true for unused-file removal, as §2.5 says of hidden pages).

### 6.5 Result screens are per page

The Correct and Wrong tabs belong to each game page (§4.5, §4.6). An activity of three game pages
repeats the same pictures and sentences three times, and a series of twelve episodes thirty-six
times, and a translator translates each copy. Change: let the Correct and Wrong content come from a
shared data page (§2.5), named in the page settings, with a page's own tabs overriding it.

### 6.6 Shuffling across the pages of one quiz

The original draws four questions of three kinds in a random order. §1.2 makes each kind a page, and
`shuffleTasks` (§2.1) shuffles only within a page. I assumed a fixed order of pages. Change, if
wanted: a setting on the pages of one `addScoreTo` score that bloom-player visits them in a random
order (the reverse of `goToPageWhenFinished`); or accept the loss.

### 6.7 Which tiles a target accepts

§2.7 says which tile is right for a target, not which tiles a target takes at all. The hats question
lets a Cat hat sit only on Cat's head, so a Dog hat never lands there. I assumed every target accepts
every tile. Change: an optional attribute on a target, such as the list of `data-draggable-id`
values it accepts, read by the script.

### 6.8 One wrong sound, one Wrong screen

The original has a different sound and picture for "try again" and "no more chances". §4.9 (decided)
keeps one Wrong screen; the plan follows it. §2.1 allows only one `data-wrong-sound`, so the "no more
chances" sound is lost on pages with three tries. If the decision is revisited, a second attribute
for the sound when the tries run out would restore it.

### 6.9 Recording of one sentence

`host.playRecordingOf` takes a text box (§3.3). A story recorded sentence by sentence, as the Adzera
one is, cannot have one sentence played. And the design does not say whether a box recorded by
sentence plays all its sentences in turn; I assumed it does. Change: accept a sentence's element
(the `audio-sentence` span) as well as a box, and state that a box plays all its recordings.

### 6.10 Editing and translating later rows

Page 16c's rows 2 and 3 hold their own question, options and picture, shown only while that row
plays. §2.3 leaves open how an author reaches them in the editor, and the question is sharper for a
translator, who must find and translate every row's text. I assumed a row chooser in the Game tool,
the alternative §2.3 names. Without it, a translator cannot see the text of two of the three
questions on page 16c.

### 6.11 Pages with no task

The Start and End slides have a button each (Start, Replay) and decorations that animate when
tapped. The design has game pages with tasks and ordinary pages with none, so neither the Replay
button nor the animations have a home. I assumed ordinary pages and dropped both. Change, if
wanted: a page script that runs with no rows and no result screens, for buttons such as
`host.goToPage` and small animations.

### 6.12 Button sounds

The original plays a click on Check, Next and Try Again. §2.1 has result sounds only. I dropped the
click. A setting for a press sound on Bloom's buttons would restore it; it matters little.
