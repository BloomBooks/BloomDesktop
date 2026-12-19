# Plan: the Ethiopian Money Game as scripted game pages

This plan rebuilds the Ethiopian Money Game (https://bloomlibrary.org/book/ZVv1PUGcT5, ActivePresenter
export "AP Ethiopia Money Game v1.0") as Bloom game pages, against `design.md` only. Parts of the
design are cited by number (§2.4). Nobody will build it; the plan shows where the design carries the
game as its author wrote it and where it does not.

**Verdict.** The design carries both kinds of task (make an amount, count the pile), the Amharic
sentence with the amount in the middle, the English sentence, the badge, the shuffled targets and
the two tries. It does not carry the game as written in five places that a player sees: the
different words after the last wrong answer ("Incorrect" against "Try again"), Check pressed with no
amount chosen ("Incomplete", which does not use a try), the amounts written without digit grouping
("1350", where §2.4 writes "1,350"), the level menu and the return to it after each level, and the
sentence pop-up that holds back the Check button until the player taps OK.

## 0. Sources, and what I could not check

- The survey `currency-games.md`, and its decode of this book: `work/Ethiopian Money Game.txt`,
  `.summary.txt`, `.json`, and `work/reach.txt`. `Ethiopian Money Game.facts.txt` is empty (0 bytes).
- The downloaded book: its `.htm` (cover, one widget page with `data-player-options="{'hideNavigation':true}"`,
  a text page about the "Click & Learn" template, back matter) and the export under `activities/`.
- I read `player/rlplayer.js` only to settle two points: the resume prompt (it shows when
  `localStorage` holds data from an unfinished session) and the Level 1 question draw (the player
  picks the three pool slides once, when the presentation loads, without repeats, and keeps that
  order for the session).
- I did not play the game and did not listen to the sounds. Which sound plays where comes from the
  decode (`playAudio` actions and media objects).
- Not established: whether ActivePresenter shuffles the Level 1 options (I assume it keeps the
  author's order); whether "Incomplete" uses one of the two attempts (I assume it does not, as is
  usual for ActivePresenter questions); what a Level 1 question does when the player returns to it
  in the same session after answering it.

## 1. The original game, in short

One widget page holds the whole game. Its screens, in order:

1. **Language screen** (slide 4): buttons "አማርኛ" and "English", a Next button, "VERSION 1.0", and two
   arrows that post `navigate-to-previous-page` / `navigate-to-next-page` to bloom-player (the widget
   page hides bloom-player's own navigation).
2. **Start screen** (slide 5): a picture and a START button ("ጀምር").
3. **Level menu** (slide 6): title "ዋና ምናሌ" / "Main Menu", four buttons "ደረጃ 1".."ደረጃ 4" /
   "Level 1".."Level 4", and a menu icon that opens "Language" / "Quit?".
4. **Level 1, count the pile**: three question slides, drawn from a pool of three.
5. **Levels 2 to 4, make an amount**: one slide each, played six times with targets from a shuffled
   list of six; then back to the level menu.
6. **Pop-ups**: Correct, Try again, Incorrect, Incomplete, and the menus.

## 2. The pages of the book, in order

| # | Page | Kind | Holds |
|---|---|---|---|
| 1 | Front cover | xmatter, as in the book | title, cover picture `Game Cover 1280px.jpg` |
| 2 | Start | ordinary page | the start screen's picture (`res_10290.jpg` from the export) and the title "የኢትዮጵያ ገንዘብ ጨዋታ" / "Ethiopian Money Game". Turning the page takes the place of START. |
| 3 | Level menu | ordinary page | title "ዋና ምናሌ" / "Main Menu"; four buttons "ደረጃ 1".."ደረጃ 4" / "Level 1".."Level 4", each a link to pages 4 to 7. **Assumption:** these are Bloom's existing canvas buttons that link to a page of the book. They are outside `design.md`, which has no way to go to a chosen page (see §5, item 4). |
| 4 | Level 1: how much? | game page, `countThePile.js` | §2.3 |
| 5 | Level 2: 5, 10, 50 birr, 4 of each | game page, `makeAnAmount.js` | §2.4 |
| 6 | Level 3: 10, 50, 100 birr, 3 of each | game page, `makeAnAmount.js` | §2.4 |
| 7 | Level 4: 50, 100, 200 birr, 5 of each | game page, `makeAnAmount.js` | §2.4 |
| 8 | Money | data page, class `bloom-game-data-page` (§2.5) | the five notes, §2.2 |
| 9 | "Click & Learn" text page | ordinary page, as in the book | kept as the author made it. Its text says the activity is an ActivePresenter template, which would no longer be true; whether to keep it is the author's decision. |
| 10+ | Back matter | xmatter, as in the book | |

The language screen (slide 4) has no page: the player's language comes from the book's languages
(§8 below). The order of pages 4 to 7 is the order of the levels, so a player who turns pages plays
the levels in order.

### 2.1 Every page's background

The original puts the same board with an Ethiopian pattern border (`res_10292.jpg`, 1280×720) behind
the menu and every level. Each game page and the menu page use it as a full-page picture with no
`data-game-element-id`, so it is part of the page and always shows (§2.3).

### 2.2 Shared data: the money (page 8)

Data for several pages goes on an ordinary page with class `bloom-game-data-page` (§2.5). Page 8
holds five pictures, each with `data-game-kind="money"` and `data-game-value`:

| `data-game-value` | Picture (file in the export) | Used on levels |
|---|---|---|
| 5 | 5 birr note (`res_10293.jpg`) | 2 |
| 10 | 10 birr note (`res_10294.jpg`) | 2, 3 |
| 50 | 50 birr note (`res_10295.jpg`) | 2, 3, 4 |
| 100 | 100 birr note (`res_10296.jpg`) | 3, 4 |
| 200 | 200 birr note (`res_10299.jpg`) | 4 |

The values come from the drag actions (`MoneyType`) of each level's pocket pictures, which name the
picture they belong to. Each value is one thing (§2.5, §3.3 `Thing`), found with
`host.findThings("money")`. The original has no recordings of the notes' names, so no text box
belongs to a thing. The kind is "money" rather than "birr" so that the script serves any currency.

### 2.3 Page 4, Level 1: count the pile and choose the total

**Settings** (`data-game-settings`, §2.1). Defaults are written out so that the reader sees every
choice; a page could leave them out.

```json
{
  "showCheckButton": true,
  "tryAgainKeepsPlayersWork": true,
  "allowTriesPerTask": 2,
  "offerShowAnswer": false,
  "showAnswerWhenTriesRunOut": false,
  "shuffleTasks": true,
  "goOnAfterCorrect": "whenPlayerPressesNext",
  "showResultScreens": true,
  "takeTasksFrom": "rows"
}
```

- `allowTriesPerTask` 2: each question has `attempts=2` in the export.
- `offerShowAnswer` false and `showAnswerWhenTriesRunOut` false: the original never shows the answer.
- `shuffleTasks` true: the three slots draw the three pool slides in a random order.

**Table of tasks** (`data-game-tasks`, §2.2). One row per question slide of the pool. The options
are numbers, one value per option, because a slot shows one value (§2.4) and each option is its own
text box. The piles were checked against the pictures: row 1 is five 10s and four 5s (70), row 2
three 10s and five 5s (55), row 3 three 50s and four 10s (190); each is the option marked correct in
the export.

```json
[
  {"values": {"option1": 70, "option2": 60, "option3": 55, "option4": 75, "option5": 80, "rightAmount": 70},
   "showElements": ["pile1-1","pile1-2","pile1-3","pile1-4","pile1-5","pile1-6","pile1-7","pile1-8","pile1-9"]},
  {"values": {"option1": 70, "option2": 60, "option3": 55, "option4": 75, "option5": 80, "rightAmount": 55},
   "showElements": ["pile2-1","pile2-2","pile2-3","pile2-4","pile2-5","pile2-6","pile2-7","pile2-8"]},
  {"values": {"option1": 180, "option2": 140, "option3": 190, "option4": 200, "option5": 160, "rightAmount": 190},
   "showElements": ["pile3-1","pile3-2","pile3-3","pile3-4","pile3-5","pile3-6","pile3-7"]}
]
```

**Elements on the page**

| Element | Marked with | Belongs to | Content |
|---|---|---|---|
| Board picture | none | the page | `res_10292.jpg` |
| Title text box | none | the page | "ስንት ነው፣ ምን ያህል፧" (am), "How much? Organize then Count." (en) |
| Pile pictures, row 1 | `data-game-element-id` `pile1-1`..`pile1-9`, `data-game-role="pile-note"` | row 1 | 10 birr ×5, 5 birr ×4, placed by hand where the export places them (positions are in the `.json`, pool slide 2300) |
| Pile pictures, row 2 | `pile2-1`..`pile2-8`, `data-game-role="pile-note"` | row 2 | 10 birr ×3, 5 birr ×5 (pool slide 2452) |
| Pile pictures, row 3 | `pile3-1`..`pile3-7`, `data-game-role="pile-note"` | row 3 | 50 birr ×3, 10 birr ×4 (pool slide 2453) |
| Option text boxes, five | `data-game-role="option-1"`..`"option-5"` | the page | in each language: "ብር " then a slot `data-game-value="option1"` (..`option5`), `data-game-decimals` absent (0) |
| Back-to-menu picture | `data-game-role="back-to-menu"` | the page | the menu icon `res_10223.png`; see §5, item 4 |
| Correct tab | `drag-item-correct` (§4.5) | | "ትክክል" / "Correct!", thumbs-up `res_10170.png`, balloon and spark pictures |
| Wrong tab | `drag-item-wrong` (§4.6) | | "እንደገና ይሞክሩ" / "Try again", thumbs-down `res_10173.png`. "ትክክል አይደለም" / "Incorrect" has no place: §5, item 1 |

Each pile picture has its own `data-game-element-id`, because §2.3 does not say whether several
elements may share one id. The three piles overlap the same area of the page; the author edits
rows 2 and 3 through whatever §2.3 leaves open ("how an author reaches the elements of later rows in
the editor is not designed").

`data-game-role` is used as the worked example uses it (§5); `design.md` does not define it.

Sounds: the page's `data-correct-sound` is the Correct pop-up's sound (`res_10171.m4a`, 5.1 s) and
`data-wrong-sound` the Try again / Incorrect sound (`res_10174.m4a`, 1.8 s). **Assumption:** §4.5 and
§4.6 say "the Correct screen with its sound" without naming where the sound comes from; I assume the
same attributes as §4.3.

### 2.4 Pages 5 to 7, Levels 2 to 4: make an amount

**Settings.** The same on all three pages apart from `setGame`.

```json
{
  "showCheckButton": true,
  "tryAgainKeepsPlayersWork": true,
  "allowTriesPerTask": 2,
  "offerShowAnswer": false,
  "showAnswerWhenTriesRunOut": false,
  "shuffleTasks": true,
  "goOnAfterCorrect": "whenPlayerPressesNext",
  "showResultScreens": true,
  "takeTasksFrom": "rows",
  "setGame": {"putInPocket": [5, 10, 50], "putHowManyOfEachInPocket": 4}
}
```

| Page | `setGame` |
|---|---|
| 5, Level 2 | `{"putInPocket": [5, 10, 50], "putHowManyOfEachInPocket": 4}` |
| 6, Level 3 | `{"putInPocket": [10, 50, 100], "putHowManyOfEachInPocket": 3}` |
| 7, Level 4 | `{"putInPocket": [50, 100, 200], "putHowManyOfEachInPocket": 5}` |

- `tryAgainKeepsPlayersWork` true: closing "Try again" leaves the table as it was.
- `shuffleTasks` true: each level shuffles its list of six (Fisher–Yates) when the player picks it.
- `putHowManyOfEachInPocket` is also the number of places in each column of the table, as in the
  original.

**Tables of tasks.** One value per row, `target`, from the JavaScript lists `f[8]`, `f[7]` and `f[6]`
in the export. Every target can be made from its pocket (`reach.txt`: 1 to 9 ways each).

Page 5, Level 2:

```json
[{"values":{"target":185}},{"values":{"target":145}},{"values":{"target":235}},
 {"values":{"target":170}},{"values":{"target":95}},{"values":{"target":165}}]
```

Page 6, Level 3:

```json
[{"values":{"target":360}},{"values":{"target":270}},{"values":{"target":180}},
 {"values":{"target":310}},{"values":{"target":280}},{"values":{"target":430}}]
```

Page 7, Level 4:

```json
[{"values":{"target":1350}},{"values":{"target":850}},{"values":{"target":750}},
 {"values":{"target":900}},{"values":{"target":1100}},{"values":{"target":1650}}]
```

No row has `showElements`: only the target changes from task to task.

**Elements on each page.** All belong to the page (no `data-game-element-id`).

| Element | Marked with | Content |
|---|---|---|
| Board picture | none | `res_10292.jpg` |
| Badge (round, top left) | `data-game-role="badge"` | in each language: "ብር " then a slot `data-game-value="target"` (§2.4). The original shows "ብር" in English too. |
| Sentence box (the pop-up) | `data-game-role="sentence"` | am: "ጠረጴዛው ላይ " slot " ብር አስቀምጡ." · en: "Put " slot " birr on the table." (§2.4) |
| OK button | `data-game-role="close-sentence"` | a text box: "እሺ" / "OK" |
| Table area | `data-game-role="table"` | an empty shape over the board; drop target, and the script draws the columns in it |
| Pocket area | `data-game-role="pocket"` | an empty shape along the bottom; the script fills it |
| Back-to-menu picture | `data-game-role="back-to-menu"` | `res_10223.png` |
| Correct tab, Wrong tab | as on page 4 | as on page 4 |

Sounds as on page 4.

## 3. The scripts

Both scripts hold no words and no file names (§3.4): words are in the page's text boxes, numbers in
the rows and settings, pictures on the data page or on the page.

### 3.1 `makeAnAmount.js` (pages 5 to 7)

- `declareWhatGameNeeds()` (§3.1) returns
  `{ expectTaskValues: { target: "number" }, expectGameSettings: { putInPocket: "numbers", putHowManyOfEachInPocket: "number" }, useKindsOfThing: ["money"], canPlayWithCheckButton: true, canPlayWithoutCheckButton: false }`.
  Bloom refuses a page that lacks `target` or a setting (§3.1, §4.1).
- `startGame(page, host, task)` (§3.1, called at §4.2 step 5):
  1. reads `putInPocket` and `putHowManyOfEachInPocket` with `host.readGameSettings()` (§3.3);
  2. finds the notes with `host.findThings("money")` (§2.5, §3.3) and keeps those whose `value` is in
     `putInPocket`, in that order; throws if one is missing (fail fast);
  3. in the pocket area, puts one picture per note, made from `thing.pictureUrl` (or a clone of its
     picture element, as §3.3 asks), with a count of `putHowManyOfEachInPocket` kept in the script;
  4. in the table area, lays out one column per note with `putHowManyOfEachInPocket` places;
  5. hides the badge, the pocket and the back-to-menu picture, and shows the sentence box. Tapping
     the OK text box hides the sentence box and shows the others, as the original's OK does. It
     cannot hide the Check button (§3.4, §4.2 step 4): see §5, item 5;
  6. drag: a pocket picture dragged and dropped anywhere on the table area adds one note of that
     value to the next free place of its column, adds its value to a total the player does not see,
     and takes one from the pocket's count; at 0 the pocket picture hides. A drop outside the table
     does nothing. Drops report nothing to Bloom (no `playerMovedRight`, §4.3), because the original
     plays no sound on a drop;
  7. removal: only the top note of each column shows a ✕ (drawn by the script, a red circle as in
     the original). Tapping it removes that note, takes its value off the total, adds one to the
     pocket's count and shows the pocket picture again;
  8. returns the functions below.
- `isPlayersAnswerRight()` (§3.2, §4.4): returns `total === task.target`. An empty table returns
  false, so it uses a try, as in this book. Any combination with the right total is right.
- `removeWhatCheckShowed`: not returned; Check draws nothing (§3.2).
- `showRightAnswer`: not returned; the original never shows the answer, and the settings never ask
  for it (§2.1, §4.8, §4.9).
- `stopGame()` (§3.2): removes the listeners. Bloom puts the page back (§4.10), which empties the
  table and refills nothing; the next `startGame` builds the pocket again.

Every move after a wrong result is accepted (§3.4): the table stays editable after Try Again
(§4.7).

### 3.2 `countThePile.js` (page 4)

- `declareWhatGameNeeds()` returns
  `{ expectTaskValues: { option1: "number", option2: "number", option3: "number", option4: "number", option5: "number", rightAmount: "number" }, canPlayWithCheckButton: true, canPlayWithoutCheckButton: false }`.
- `startGame(page, host, task)`:
  1. finds the pile pictures (`data-game-role="pile-note"`) that Bloom shows for this row (§2.3,
     §4.2 step 3) and lets the player drag each anywhere on the page. Dragging reports nothing and
     does not change the answer;
  2. finds the option boxes `option-1`..`option-5`; a tap selects one (a selected look, the others
     lose theirs), as a radio button does; the script remembers `task["option" + n]` for the
     selected box;
  3. returns the functions below.
- `isPlayersAnswerRight()`: no option selected returns false (see §5, item 2: the original shows
  "Incomplete" and uses no try); otherwise returns `selectedAmount === task.rightAmount`.
- No `removeWhatCheckShowed`, no `showRightAnswer`. `stopGame()` removes listeners; Bloom puts the
  piles back where the author placed them (§4.10).

### 3.3 The back-to-menu picture (both scripts)

The original has a menu icon on every task screen that opens "Language" / "Menu". The plan keeps
the icon and makes a tap call `host.goToContentsPage()` (§3.3). This works only if the level menu
(page 3) is "the book's contents page", which `design.md` does not define (§5, item 4). The Language
button is dropped (§8).

## 4. Every behavior a player or author would notice

"Supported" means the plan reproduces it with the design as written.

| # | Behavior of the original | In the plan |
|---|---|---|
| 1 | Make an amount: only the total counts; any combination is right | Supported: `isPlayersAnswerRight` (§3.2, §4.4) |
| 2 | Check on an empty table counts as a wrong try | Supported: §4.4 ("counts as whatever the script answers") |
| 3 | The pocket holds 3, 4 or 5 of each note; a pocket picture disappears at 0 and comes back when a note returns | Supported in the script (§3.4) |
| 4 | Drop anywhere on the table; the note lands in its own column; columns have as many places as the pocket | Supported in the script (§3.4) |
| 5 | Only the top note of a column has a ✕; tapping it puts the note back | Supported in the script (§3.4) |
| 6 | No sound and no judgment on a drop | Supported: the script reports no moves (§4.3) |
| 7 | The total on the table is not shown | Supported |
| 8 | Each task opens with the sentence in a pop-up with OK; badge, pocket, Check and menu icon appear only after OK | Supported with a change: the script holds back the badge, pocket and icon, but Bloom shows Check at once (§4.2 step 4) and the script may not touch it (§3.4). A Check pressed before OK is a wrong try on an empty table. Design change needed: §5, item 5 |
| 9 | Badge "ብር 185" top left, in both languages | Supported: a slot in a text box (§2.4) |
| 10 | Two tries per task, on every level | Supported: `allowTriesPerTask` 2 (§2.1, §4.6) |
| 11 | First wrong answer: "Try again" pop-up, thumbs-down, sound; closing it leaves the table or the chosen option as it was | Supported: Wrong screen (§4.6) and Try Again with `tryAgainKeepsPlayersWork` true (§4.7) |
| 12 | Second wrong answer: a different pop-up, "Incorrect" / "ትክክል አይደለም", same thumbs-down and sound, with Next to the next task | Supported with a change: §4.9 shows the same Wrong screen with Next, so the player reads "Try again" where the author wrote "Incorrect". Design change needed: §5, item 1 |
| 13 | The right answer is never shown, and there is no Show Answer | Supported: `offerShowAnswer` false, `showAnswerWhenTriesRunOut` false (§2.1) |
| 14 | Right answer: "Correct!" / "ትክክል" pop-up with balloons, sparks, thumbs-up and a 5-second sound; Next goes on | Supported: Correct screen and Next (§4.5). The balloons and sparks move in the original; the design says nothing about moving pictures, so I assume animated picture files or still pictures |
| 15 | A click sound (`res_10168.m4a`) when a pop-up's button is tapped | Not supported: the design gives Bloom's buttons no sound |
| 16 | Between tasks, after the pop-up's Next, a blank screen with a second Next button | Not supported: §4.10 goes straight to the next task. This is how the template restarts its slide, and I recommend not reproducing it, but a player would notice that it is gone |
| 17 | The level's targets are shuffled each time the player picks the level | Supported: `shuffleTasks` (§2.1, §4.1). **Assumption:** a new play after a finished page shuffles again; §4.1 says only that the order is saved for a resume |
| 18 | Six tasks, then back to the level menu | Supported with a change: six rows, then §4.11 leaves the last result screen with a Next that turns to the next page, which is the next level, not the menu. Design change needed: §5, item 4 |
| 19 | Level menu with four level buttons, in two languages | Supported with a change, outside the design: page 3 uses Bloom's link-to-page buttons (assumption, not in `design.md`) |
| 20 | Menu icon on every task: "Language" or "Menu" (back to the level menu) | Supported with a change: the icon calls `host.goToContentsPage()` (§3.3), which reaches the menu only if the menu is the contents page (undefined). The Language choice is dropped from the page (row 22) |
| 21 | Menu icon on the level menu: "Language" or "Quit?" → "Quit this Game?" Yes/No → back to the language screen | Not supported: there is no quit; the player leaves by turning the page (§4.14) |
| 22 | Language screen first: Amharic or English; every word of the game changes | Supported with a change: every word is in each language's `bloom-editable`, so the book shows the player's language. How the player picks it is not in the design (§5, item 6) |
| 23 | Start screen with START | Supported with a change: an ordinary page (page 2); turning the page takes START's place |
| 24 | The widget page hides bloom-player's navigation; arrows on the language screen go to the previous or next page | Supported with a change: bloom-player's navigation shows on every page and a player may turn the page at any time, also in the middle of a level (§4.14) |
| 25 | Count the pile: the player may drag the pile's notes anywhere to sort them; it changes nothing | Supported in the script (§3.4); Bloom puts them back after the task (§4.10) |
| 26 | Count the pile: pick one of five amounts, press Check | Supported: script and §4.4 |
| 27 | Check with no amount picked: "Incomplete" pop-up (in English, also for Amharic players); no try used (assumption, §0) | Not supported: `isPlayersAnswerRight` can only answer right or wrong (§3.2, §4.4), so the plan counts a wrong try. Design change needed: §5, item 2. The English word in the Amharic game is an error of the original and is not to be reproduced |
| 28 | Count the pile: three questions in a random order from three; the order stays the same for the rest of the session | Supported with a change: `shuffleTasks` (§2.1); the plan shuffles at each play (row 17), the original once per session |
| 29 | After the third question: blank screen with Next, then the level menu | As rows 16 and 18 |
| 30 | No score is counted or shown | Unclear: Bloom records a score for every page (§4.11, §4.12) and shows scores in a progress display that is not designed (§4.13). Supported only if Bloom shows nothing for a page without `addScoreTo` (§5, item 7) |
| 31 | No report at the end | Supported: §4.11 shows no report |
| 32 | No review of answers | Supported: §4.13 has no review |
| 33 | Resume: on reopening after an unfinished session, a "Resume Presentation" prompt (in English) with Resume / Restart, which goes back to the last screen viewed | Supported with a change: §4.1 resumes without asking at the first task of the page not yet played. The prompt is dropped ([Open] in §4.1). The English-only prompt is an error of the original |
| 34 | Progress is kept on the device | Supported: §4.12, per device until player profiles |
| 35 | Amounts in Latin digits | Supported: §2.4 writes Latin digits |
| 36 | Amounts with no digit grouping: "1350", "1100", "1650" on Level 4 | Not supported: §2.4 writes the number with `Intl.NumberFormat`, which gives "1,350" for both `am` and `en` (checked in Node). Design change needed: §5, item 3 |
| 37 | Whole birr, no decimals | Supported: `data-game-decimals` absent, 0 (§2.4). Level 2's internal `toFixed(2)` comparison is not visible and is not reproduced |
| 38 | Amharic sentence with the amount in the middle: "ጠረጴዛው ላይ 185 ብር አስቀምጡ." | Supported: a slot in the Amharic `bloom-editable` (§2.4) |
| 39 | English sentence "Put 185 birr on the table." | Supported: a slot in the English `bloom-editable` (§2.4) |
| 40 | Options "ብር 70", "ብር 60" … in both languages | Supported: one slot per option box (§2.4) |
| 41 | The game's own words on Check ("ይፈትሹ" / "CHECK") and Next ("ቀጥሎ" / "Next"); Try Again is an icon | Unclear: these are Bloom's buttons (§4.2, §4.5 to §4.9). The design does not say in which language Bloom labels them or where the words come from (§5, item 6) |
| 42 | Level titles and menu words in each language | Supported: ordinary text on pages 3 and 4 |
| 43 | Changing language in the middle of a task | Supported with a change: Bloom fills every language's slot (§4.2 step 2), so a change of language shows the sentence in the new language at once. In the original the sentence stays in the old language until the next task |
| 44 | A debug panel ("X" button) shows the game's variables | Not reproduced: an error of the original (survey) |
| 45 | Video | None in this game: the "videoplayback" object in the pop-ups is a sound |

### 4.1 Errors of the original that the plan does not reproduce

- The Amharic sentence has no space before or after the amount: `"ጠረጴዛው ላይ" + currency + "ብር አስቀምጡ."`
  shows "ጠረጴዛው ላይ185ብር አስቀምጡ.". The plan writes "ጠረጴዛው ላይ ⟨target⟩ ብር አስቀምጡ.". The full
  stop "." is kept as the author wrote it; an Amharic translator may prefer "።".
- "Incomplete" and the resume prompt are in English for Amharic players.
- The debug panel.
- Leftovers not seen by a player: `GameTitle` "PNG Money Game" in English, `L5`/`L6` in Amharic set
  to Nepali "स्तर ५"/"स्तर ६" (no buttons show them), `Money4_in_pocket = 4` on Level 2, and pile
  pictures `res_10297`/`res_10298` that are copies of the 10 and 50 birr pictures (same byte size).

## 5. Where `design.md` was unclear, silent, or forced an awkward plan

1. **One Wrong screen for two different moments** (§4.6, §4.9, §4.15). The original shows "Try
   again" while a try remains and "Incorrect" when the tries are used up, with different words and
   a different button. The design has one Wrong screen and changes only its buttons. A script could
   count its own tries and swap two text boxes before it answers false, but that copies Bloom's try
   count into the script and comes close to touching the result classes (§3.4). Proposed change: a
   class for elements that show only when the tries are used up (§4.9), beside `drag-item-wrong`,
   and an editor tab for it.
2. **No "not finished" answer to Check** (§3.2, §4.4). `isPlayersAnswerRight` returns right or
   wrong; the original has a third result, "Incomplete", that uses no try. Proposed change: let
   `isPlayersAnswerRight` return a third value that shows an author-made screen (or none) and keeps
   the try. The Thai and PNG builds, which ignore Check on an empty table, need the same.
3. **Digit grouping is forced** (§2.4). §2.4 fixes `Intl.NumberFormat` with the language tag, so
   "1350" becomes "1,350". All fifteen books in the survey write amounts without grouping. Proposed
   change: a slot attribute or a per-language setting for grouping (and `host.writeNumber` to
   follow it). §2.4's [Open] about digits is the place for it.
4. **Levels, a level menu, and going back to it** (§1.2, §3.3, §4.11). The design has no way for a
   page or a script to go to a chosen page: `goToNextPage` and `goToContentsPage` only, and "the
   book's contents page" is not defined. §4.11's Next always turns to the next page. The plan needs
   Bloom's link-to-page buttons (outside the design) for the menu, and cannot return to the menu
   after a level. Proposed change: a page setting for where the finished page's Next goes, and
   `host.goToPage(pageId)` or a defined contents page.
5. **The Check button cannot wait** (§4.2 step 4, §3.4). Bloom shows Check as each task starts, and
   the script may not touch it. A game that opens a task with something to read and dismiss (the
   sentence pop-up and its OK) cannot hold Check back. Proposed change: a host function that shows
   or hides Check, or a page setting under which Bloom shows Check only when the script asks.
6. **The player's language and Bloom's button words** (§3.3 `describePlayersLanguage`,
   "[Discussed, not decided]"). The design speaks of "the player's language" but does not say how a
   player picks it, whether it can change mid-page, or in which language Bloom writes Check, Try
   Again, Show Answer and Next. The original's author chose those words in both languages
   ("ይፈትሹ", "ቀጥሎ"); Bloom may have no Amharic for its own buttons.
7. **Is a score shown?** (§4.11, §4.13). Every page records a score, and §4.13 says Bloom shows
   scores in a progress display that is not designed. Whether a page without `addScoreTo` shows
   anything is not said. The original shows no score; an author needs a way to say "no score shown".
8. **Where the result screens' sounds come from** (§4.5, §4.6 against §4.3). §4.3 names
   `data-correct-sound` and `data-wrong-sound` for moves; §4.5 and §4.6 say only "its sound". The
   plan assumes the same attributes. Sounds on Bloom's buttons (the original's click) are not
   mentioned.
9. **`data-game-role` is never defined** (§5 uses it; §2.3 and §3.4 do not mention it). Both
   scripts find their elements by it. The design should say that a script finds page elements by
   this attribute, and whether the editor lets an author set it.
10. **Elements of later rows in the editor, and several elements under one id** (§2.3). Level 1's
    three piles (24 pictures) overlap the same area; the author has to place rows 2 and 3 in an
    editor that shows only the first row ([Open] in §2.3). §2.3 also does not say whether several
    elements may carry one `data-game-element-id`; the plan gives each picture its own id, so a row
    lists up to nine ids.
11. **A list cannot fill several slots** (§2.4). Five options in five text boxes need five values
    `option1`..`option5`, where a `numbers` value `options` would say it once. A slot attribute
    naming an index into a list would allow it.
12. **Reshuffle on a new play** (§4.1, §4.11). §4.1 saves the shuffled order for a resume; whether
    a new play after a finished page shuffles again is not said. The plan assumes it does.
13. **What a missing slot does** (§2.4, §4.1). §4.1 checks settings and rows against the
    declaration but not the slots. If a translator's sentence has no slot, the player reads a
    sentence with no amount and nothing warns the author. How a translator inserts a slot is
    [Open] in §2.4.
14. **Hiding a text box that holds a slot** (§3.4). The script hides the badge and sentence until
    OK; §3.4 forbids touching slots but does not say whether hiding the box around one is allowed.
    The plan assumes it is.
15. **Checking the rows against the pocket** (§3.1). `declareWhatGameNeeds` lets Bloom check that
    values exist, not that a target can be made from the pocket. The survey asks for that check;
    the design gives a script no place to report a bad row to the author.
16. **Moving pictures on result screens.** The Correct pop-up's balloons and sparks move; the
    design says nothing about animation on the Correct and Wrong tabs.

## 6. Hard-coded values and where they went

| In the export | In the plan |
|---|---|
| `var numbers = [...]` in `f[6]`, `f[7]`, `f[8]` | rows of pages 7, 6, 5 |
| `ValueMoney1..3`, `MoneyType`, `MoneyN_in_pocket` per level slide | `setGame.putInPocket`, `setGame.putHowManyOfEachInPocket` |
| note pictures `res_10293..10299` | things of kind "money" on page 8 |
| `"Put " + currency + " birr on the table."` and the Amharic `f[2]` etc. | the sentence text box, one slot per language |
| `"ብር %curr%"` badge | the badge text box with a slot |
| radio button texts "ብር 70" … | option text boxes with slots; values in rows |
| `English_UI`, `Amharic_UI`, the language screen's strings | text boxes on the pages and result tabs, per language; Check / Next / Try Again words are Bloom's (§5, item 6) |
| pile pictures on pool slides 2300, 2452, 2453 | pictures on page 4 with row element ids |

## 7. What a second language (the book's English) changes

The Bloom Library book's own language list is English only (`meta.json`), with the game itself
offering Amharic and English inside the widget. In the plan the book has two languages, Amharic and
English, and every text box has a `bloom-editable` for each.

**What a translator does**, for English, on these pages:

- Page 2: the title.
- Page 3: "Main Menu", "Level 1" to "Level 4".
- Page 4: the title "How much? Organize then Count."; each option box ("ብር " + slot, copied to keep
  the original, which shows "ብር 70" to English players too); "Correct!" and "Try again" on the
  result tabs (and "Incorrect", if §5 item 1 is adopted).
- Pages 5 to 7: the sentence "Put ⟨target⟩ birr on the table.", placing the slot after "Put "; the
  OK box; the badge ("ብር " + slot, copied as above); the result tabs' words.
- Nothing in the rows, settings or scripts: rows hold numbers only (§2.2) and scripts hold no words
  (§3.4).

**What differs between the languages**

| | Amharic | English | Handled by the design? |
|---|---|---|---|
| Where the amount sits in the sentence | middle: "ጠረጴዛው ላይ ⟨target⟩ ብር አስቀምጡ." (verb last) | after the verb: "Put ⟨target⟩ birr on the table." | Yes: each language has its own slot (§2.4) |
| The unit | "ብር" after the number in the sentence, before it on the badge and options | "birr" after the number in the sentence; the badge and options keep "ብር X" | Yes: the unit is ordinary text of each language (§2.4). A translator who wants "185 birr" on the English badge can write it; the original did not |
| Digits | Latin | Latin | Yes: §2.4 writes Latin digits ([Open] for other digits) |
| Grouping | original: none ("1350") | original: none | No: §2.4 writes "1,350" in both (§5, item 3) |
| Decimal mark | none needed | none needed | Yes |
| Words on Bloom's buttons | original: "ይፈትሹ", "ቀጥሎ", "እሺ" | "CHECK", "Next", "OK" | OK is a page text box: yes. Check and Next are Bloom's: not said (§5, item 6) |
| Choosing the language | language screen in the game | the same | Not designed (§5, item 6) |

**How well the design handles the second language.** The part that most needs the design, the
amount's position, works: each language's text box has its own slot, and the translator puts it where
the language needs it. Three things are left: how a translator inserts a slot in the editor
([Open] in §2.4), what happens when a language's text has no slot (§5, item 13), and where the
words on Bloom's own buttons come from (§5, item 6). Grouping is the same problem in both languages
(§5, item 3).
