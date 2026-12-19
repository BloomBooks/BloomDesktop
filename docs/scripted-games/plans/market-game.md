# Plan: "Market Game" (Education for Life) under the scripted-games design

"Market Game" is a Bloom book by SIL Education for Life (Papua New Guinea), uploaded in 2025, in
English only: https://bloomlibrary.org/book/TO6HT6Nj4A. Its one game is an ActivePresenter
widget in the folder `AP Market Girls v1.8` (ActivePresenter project name "LinguaBits", author
"efl-manager", ActivePresenter 9.3.0). The book's summary in `meta.json` says what it is: "Read the
word and find the correct picture. An interactive game."

**Verdict.** The design can play this game as its author wrote it, with changes. It was chosen to
test a math game that draws its tasks at random, and it is neither: it is a reading game with no
numbers, no prices, no money and nothing random. A word shows; the player taps the one of seven
pictures that matches it; the produce then appears on a market table and stays there while the
player does the next words. Each of its two game slides becomes a game page with five rows, in
the author's fixed order (§2.2), played without a Check button (§4.0) and without result screens
(§2.1 `showResultScreens`). What the design cannot do as written is keep the results of earlier
tasks on screen: it puts the page back after every task (§4.10) and tells the script nothing about
the tasks already played (§3.1), so the table of earlier produce has to be rebuilt by the script
from memory it keeps itself, and the script cannot tell for sure when a new run of the page has
begun. Lost or changed: the quit button that restarts the whole game, the "start again" button on
the end slide, the choice to begin each word with a Play press after the last word (Bloom's Next
replaces it), and a fresh start every time (Bloom resumes a page left unfinished, §4.1).

## 0. Sources, and what I could not check

- Downloaded into `D:\bloom-game-experiments\widget-survey\downloads\market\` with
  `scripts2\market\fetch.py`: the book's `Market Game v1.8.htm`, `meta.json`, the six slide
  thumbnails, the backgrounds of the two game slides (`res_10197.jpg`, `res_10273.png`), the 14
  picture boxes, the 10 table pictures, the Play and Menu buttons, and eight sound files. The
  `rlprez.js` and `player/rlplayer.js` were already in `downloads\mathsearch\TO6HT6Nj4A\`; I read
  them there and changed nothing in that folder.
- Decoded with `work\tojson.py` into `scripts2\market\rlprez.json` and `work\decode.py` into
  `scripts2\market\decode.txt`. Because `decode.py` prints no positions, states or picture
  fills, I printed those from the JSON with small scripts (`scripts2\market\slide3.txt`) and made
  contact sheets of the boxes and table pictures (`scripts2\market\boxes.png`, `table.png`).
- **Randomness: none.** `rlprez.js` contains no `Math.random`. The `pools` array is empty, so the
  runtime's random slide pools never run. The runtime's shuffle function `_s(t,i)` is used for
  slide pools and for shuffling the answer options of question objects; this game has no question
  objects at all (the object kinds are 34 shapes, 31 pictures, 7 buttons, 7 groups and 2 audio
  objects). So `_s` is never called and a player sees the same words in the same order, with the
  same seven pictures in the same places, every time.
- **No arithmetic.** The project declares the number variables `value1` to `value5`, `numberWord`,
  `myVar` and `apScoreSubtract`, and `playWord` and `CorrectAnswer`, but no handler reads or writes
  any of them (zero references outside the variable list). Only `Fruit` (a string) and
  `WordPlayed` (a counter) are used. The inventory's placement of this book among the EFL math
  games, and the brief's expectation of prices and change, do not match the data; I followed the
  data.
- I did not listen to any recording. The sound after a right pick (for example `res_10228.m4a`
  for Banana, 3.3 s; `res_10294.m4a` for Cabbage, 7.6 s) is longer than one spoken word, so it may
  be a sentence; the title page says "Audio by TTS OpenAI". I assumed it says the word, perhaps in
  a short sentence, and planned it as the recording of the word's text box. `res_10243.m4a` (2.5 s)
  plays on every Play press and on slide load: I assumed it is a sound effect, since the same file
  plays for every word. `res_10244.m4a` (1.5 s) plays on a right pick and `res_143.m4a` (3.0 s) on
  a wrong one; I assumed they are a "right" and a "wrong" sound.
- I could not settle exactly how the row of seven boxes lays out. It is an ActivePresenter flex
  box (`box_group`, kind 21, `"b": [0, false, 4, 0, 2]`: a row, no wrapping) 1086 px wide holding
  seven boxes of 200 × 130 px that the runtime makes `flexGrow 1, flexShrink 0`, so the row is
  wider than its box; the thumbnails show the end boxes partly cut off. I assumed all seven are
  meant to be seen and tapped.
- I assumed the slide property `"a": false` on the game slides means the slide does not advance on
  its own when its 20-second timeline ends, since nothing on those slides pauses the timeline.
- I did not run the game.

## 1. The game as the author built it: facts

**Book.** Bloom pages, in order: front cover ("Market Game"); one widget page
(`custom-widget-page`, `data-player-options="{'hideNavigation':true}"`, iframe
`activities/AP Market Girls v1.8/index.html`); a page with a picture and the text 'This activity
was made with a "Click and Learn" template. If you are interested in translating or editing it,
contact us at: educationforlife@sil.org'; then title page ("Game Design by SIL Education for Life,
Illustrations by Petra den Hartogh, Audio by TTS OpenAI"), credits (CC BY-NC-SA), and three
end pages. Language: English only. Tags: `topic:Business`, `bookshelf:EFL-Activity-Language`.

**Slides** (1280 × 720):

| Slide | Id | What it is |
|---|---|---|
| 1 | 815 | Title "Market Activity", "VERSION 1.8", a START button (`nextSlides 1`), a group of seven produce pictures, and two arrows that post `navigate-to-previous-page` / `navigate-to-next-page` to Bloom. |
| 2 | 966 | Mira and her basket (background `res_10250.png`), the speech bubble "Hi there, my name is Mira. I would like to sell fruits at the market. Can you help me?", the audio object "Emma-Hi there, Mira" (`res_10290.m4a`, 4752 ms) playing from 0 ms, and NEXT (`pauseTimeline`, `nextSlides 1`). |
| 3 | 915 | The fruit game. |
| 4 | 967 | Lina (background `res_10253.png`), "Hello, I am Lina. You were amazing, helping Mira with putting the fruit on her market table. Now, can you help me with my vegetables? Thank you – you're a star! Okay, let's go!", the audio object "Lina" (`res_10283.m4a`, 10692 ms), and NEXT, which also sets `$Fruit = 'Press Play Button'` and `$WordPlayed = '1'`. |
| 5 | 964 | The vegetable game. |
| 6 | 816 | "The End", a group (`Group Object_9`, picture `res_10138`) whose click is `restart`, produce pictures, and the two arrows to the previous and next Bloom page. |

**A game slide** (3 and 5 are built alike; 5 was made from a copy of 3: its table pictures keep
the names `BananasOnTable`, `CoconutsOnTable` and so on while showing vegetables).

- Background: Mira behind an empty market table (`res_10197.jpg` on 3, `res_10273.png` on 5).
- At the top, a gradient box `BackgroundBox` and over it the text box `FruitTextOnly`, whose text
  is the variable `%Fruit%`, 48 px Open Sans. `Fruit` starts as `'Press Play Button'`, so the
  slide opens with the words "Press Play Button" there.
- Along the bottom, the flex row `box_group` of seven picture boxes `box_1` to `box_7`, each with
  states "Normal" and "Disabled" (the Disabled state has `"o": 150`, a faded look, and `"p": 8`).
- Five table pictures, hidden at the start and placed on the table, for example on slide 3
  `PineapplesOnTable` at [992, 271, 172, 179] and `BananasOnTable` at [555, 343, 170, 117].
- `Play button` (`res_10181.png`) at the bottom right [1151, 596, 105, 108], which enters over
  1.5 s and then pulses (timeline effects 202 then 601). `Menu button` (`res_10271.png`) at the
  bottom left, which shows the group `SureToQuit`: "Are you sure you want to quit this game?",
  YES (`restart`: back to slide 1 with every variable reset) and NO (hides the group).
- On load: plays `res_10243`.

**The Play button's handler** (slide 3; slide 5 is the same with its own words):

```
HIDE Play button
playAudio res_10243
HIDE FruitTextOnly (exit effect 403, 2000 ms)
$Fruit = 'Banana'     IF $WordPlayed == '1'
$Fruit = 'Pineapple'  IF $WordPlayed == '2'
$Fruit = 'Mango'      IF $WordPlayed == '3'
$Fruit = 'Coconut'    IF $WordPlayed == '4'
$Fruit = 'Watermelon' IF $WordPlayed == '5'
nextSlides 1          IF $WordPlayed == '6'
SHOW FruitTextOnly (entrance effect 203, 2000 ms)
playAudio res_10243
```

**A box's handler** (`box_1` on slide 3; the right box for each word has this form):

```
playAudio res_10244              IF $Fruit == 'Banana'
playAudio res_143                IF $Fruit != 'Banana'
setState box_1 -> Disabled       IF $Fruit == 'Banana'
$WordPlayed += 1                 IF $Fruit == 'Banana'
SHOW BananasOnTable (effect 202, 1000 ms) IF $Fruit == 'Banana'
playAudio res_10228              IF $Fruit == 'Banana'
SHOW Play button (effect 202, 500 ms)
```

The two boxes that are no word's answer have only `playAudio res_143`.

**The words, boxes, table pictures and recordings**, in the order the Play button gives them:

| Slide | Order | Word (`$Fruit`) | Right box (picture) | Table picture shown | Recording after a right pick |
|---|---|---|---|---|---|
| 3 | 1 | Banana | `box_1` (`res_10215`, banana) | `BananasOnTable` (`res_10198`) | `res_10228`, 2873 ms |
| 3 | 2 | Pineapple | `box_5` (`res_10210`, pineapple) | `PineapplesOnTable` (`res_10178`) | `res_10229`, 2638 ms |
| 3 | 3 | Mango | `box_3` (`res_10268`, mango) | `MangoOnTable` (`res_10269`) | `res_10296`, 2808 ms |
| 3 | 4 | Coconut | `box_6` (`res_10214`, coconut) | `CoconutsOnTable` (`res_10183`) | `res_10232`, 3161 ms |
| 3 | 5 | Watermelon | `box_4` (`res_10209`, watermelon) | `WatermelonsOnTable` (`res_10202`) | `res_10230`, 2795 ms |
| 5 | 1 | Pepper | `box_7` (`res_10265`, red pepper) | `CoconutsOnTable` (`res_10260`, peppers) | `res_10295`, 4068 ms |
| 5 | 2 | Spring Onion | `box_2` (`res_10263`, spring onion) | `WatermelonsOnTable` (`res_10254`) | `res_10292`, 2592 ms |
| 5 | 3 | Eggplant | `box_3` (`res_10262`, eggplant) | `CornOnTable` (`res_10255`, eggplants) | `res_10293`, 3024 ms |
| 5 | 4 | Carrot | `box_1` (`res_10261`, carrot) | `BananasOnTable` (`res_10256`, carrots) | `res_10291`, 2196 ms |
| 5 | 5 | Cabbage | `box_5` (`res_10264`, cabbage) | `PineapplesOnTable` (`res_10259`) | `res_10294`, 7164 ms |

The boxes that answer no word: on slide 3 `box_2` (papaya, `res_10270`) and `box_7` (lemon,
`res_10213`); on slide 5 `box_4` (potato, `res_10267`) and `box_6` (cucumber, `res_10266`).

**What a player meets, from the data.**

- The slide opens with "Press Play Button" at the top and the Play button pulsing. Tapping a box
  now plays the wrong sound, because `Fruit` matches no box.
- Play hides itself, the word slides in at the top, and the effect sound plays twice.
- A wrong box plays the wrong sound. Nothing else happens: no count, no limit, no screen.
- The right box plays the right sound, fades out and stops answering taps, its produce appears on
  the table, the recording plays, and the Play button returns. The table keeps every produce
  placed so far, and the boxes of words already done stay faded. The word stays at the top until
  the next Play press.
- After the fifth word, the next Play press goes to the next slide.
- Nothing is scored. The project has no question objects, so the feedback screens of the
  ActivePresenter template (Correct, Incorrect, Try Again and the others in `feedbacks`) never
  show. The named action `correctWord` (plays `res_140`) is defined and never called.
- The word on screen is also the key: each box compares `$Fruit` with its own English string,
  and the Play button assigns that string. One word's text appears in seven places on its slide
  (one assignment and six handler lines in its box).

## 2. The pages of the book

| # | Page | From |
|---|---|---|
| 1 | Front cover (as now) | Bloom page |
| 2 | Ordinary page: "Market Activity", the seven produce pictures | slide 1 (the START button and the arrows go: bloom-player turns the page) |
| 3 | Ordinary page: Mira picture, text box with her words, its recording `res_10290` | slide 2 |
| 4 | Game page: fruits | slide 3 |
| 5 | Ordinary page: Lina picture, text box with her words, its recording `res_10283` | slide 4 |
| 6 | Game page: vegetables | slide 5 |
| 7 | Ordinary page: "The End" and the produce pictures | slide 6 (its restart button goes; see §5) |
| 8 | The "Click and Learn" note page (as now) | Bloom page |
| 9 to 14 | Title page, credits, the three end pages, back cover (as now) | Bloom pages |

Pages 3 and 5 are talking-book pages: bloom-player plays a text box's recording when the page
opens, as slides 2 and 4 play their audio from 0 ms.

## 3. The game pages

Both game pages use one script, `findThePicture.js`, and have the same settings, elements and
roles. Only the pictures, the words, the recordings and the row values differ.

### 3.1 Settings

```json
{
  "showCheckButton": false,
  "showResultScreens": false,
  "goOnAfterCorrect": "afterPause",
  "offerShowAnswer": false,
  "keepPlayerOnPageUntilFinished": true,
  "setGame": {
    "soundWhenWordShows": "audio/word-shows.m4a",
    "pageToGoToOnQuit": "<id of page 2>"
  }
}
```

- No Check button (§2.1, §4.0): the answer is one tap and the script can tell when it is finished.
- `showResultScreens` false: the original shows no Correct or Wrong screen, only sounds.
- No `allowTriesPerTask`: a wrong tap is a wrong move (§4.3), which uses no try, as the original
  sets no limit and counts nothing.
- `keepPlayerOnPageUntilFinished` true: the widget page hides bloom-player's navigation, so in the
  original the player cannot leave a game slide except by the quit button (§4.14).
- `shuffleTasks` stays false: the original's order is fixed.
- Page div attributes: `data-correct-sound="right.m4a"` (a copy of `res_10244.m4a`) and
  `data-wrong-sound="wrong.m4a"` (a copy of `res_143.m4a`), both in the book's `audio` folder
  (§2.1). `audio/word-shows.m4a` is a copy of `res_10243.m4a`.

### 3.2 Rows

Each row names the word's text box in `showElements` (§2.3), and names the right box and the
table picture in two values of kind `elementId` (§3.1). A row holds no text (§2.2).

Fruit page:

```json
[
  {"values": {"rightChoice": "box-banana",     "pictureOnTable": "table-bananas"},     "showElements": ["word-banana"]},
  {"values": {"rightChoice": "box-pineapple",  "pictureOnTable": "table-pineapples"},  "showElements": ["word-pineapple"]},
  {"values": {"rightChoice": "box-mango",      "pictureOnTable": "table-mangoes"},     "showElements": ["word-mango"]},
  {"values": {"rightChoice": "box-coconut",    "pictureOnTable": "table-coconuts"},    "showElements": ["word-coconut"]},
  {"values": {"rightChoice": "box-watermelon", "pictureOnTable": "table-watermelons"}, "showElements": ["word-watermelon"]}
]
```

Vegetable page:

```json
[
  {"values": {"rightChoice": "box-pepper",       "pictureOnTable": "table-peppers"},       "showElements": ["word-pepper"]},
  {"values": {"rightChoice": "box-spring-onion", "pictureOnTable": "table-spring-onions"}, "showElements": ["word-spring-onion"]},
  {"values": {"rightChoice": "box-eggplant",     "pictureOnTable": "table-eggplants"},     "showElements": ["word-eggplant"]},
  {"values": {"rightChoice": "box-carrot",       "pictureOnTable": "table-carrots"},       "showElements": ["word-carrot"]},
  {"values": {"rightChoice": "box-cabbage",      "pictureOnTable": "table-cabbage"},       "showElements": ["word-cabbage"]}
]
```

### 3.3 Elements

| Element | Attributes | Notes |
|---|---|---|
| Background picture: Mira and the table | none | `res_10197.jpg` / `res_10273.png` |
| The box behind the word | none | a shape or picture, always shown |
| "Press Play Button" | `data-game-role="press-play"` | a text box at the top; the script shows it only before the first word of a run |
| Five word text boxes, one per row, at the same place at the top | `data-game-role="word"`, `data-game-element-id="word-banana"` and so on | the English word, and its recording (`res_10228` for Banana and so on, as in the table in §1) |
| Seven picture boxes in a row at the bottom | `data-game-role="choice"`, `data-game-element-id="box-banana"`, `"box-papaya"`, `"box-mango"`, `"box-watermelon"`, `"box-pineapple"`, `"box-coconut"`, `"box-lemon"` (vegetables: `box-carrot`, `box-spring-onion`, `box-eggplant`, `box-potato`, `box-cabbage`, `box-cucumber`, `box-pepper`), in the original's order | no row names them in `showElements`, so they always show |
| Five table pictures at their places on the table | `data-game-role="on-table"`, `data-game-element-id="table-bananas"` and so on | the author lays them out visible; the script hides those not yet earned |
| Play button | `data-game-role="play-button"` | picture `res_10181.png` |
| Quit button | `data-game-role="quit-button"` | picture `res_10271.png` |
| The quit question: a text box "Are you sure you want to quit this game?" and two text boxes YES and NO | `data-game-role` `quit-question`, `quit-yes`, `quit-no` | hidden by the script until the quit button is pressed |

The Correct and Wrong tabs are empty: no result screen shows on this page.

On every tab other than Play, the page shows as laid out (§1.3): the first row's word, all seven
boxes, all five table pictures, the Play button and the quit question. The author sees the table
full; the player never does until the end.

## 4. The script `findThePicture.js`

**`declareWhatGameNeeds()`** returns:

```ts
{
    expectTaskValues: { rightChoice: "elementId", pictureOnTable: "elementId" },
    // Both are file or page names. ValueKind has no kind for them; see §6.
    expectGameSettings: { soundWhenWordShows: /* no kind fits */, pageToGoToOnQuit: /* no kind fits */ },
    useRoles: ["press-play", "word", "choice", "on-table", "play-button",
               "quit-button", "quit-question", "quit-yes", "quit-no"],
    canPlayWithCheckButton: false,
    canPlayWithoutCheckButton: true,
}
```

**`startGame(page, host, task, elementsOfTask)`**, outline:

1. Earlier tasks of this run. `memory = host.keepAcrossTasks()` (§3.3). If `memory.done` is
   absent (the page has just opened, or the player came back to it), read it from
   `host.readSavedRecord()` (§3.3, §4.12), or start with an empty list. `memory.done` is a list of
   `{rightChoice, pictureOnTable}` of the rows answered right in this run. If it already holds
   `task.rightChoice`, a new run has begun (§4.11 "playing the page again later starts from the
   first task"), so empty it. This works only because no two rows share a right box; §6 explains
   why the script has to guess.
2. Rebuild the screen that earlier tasks left, because Bloom put the page back after the last task
   (§4.10): show each table picture in `memory.done` and hide the other `on-table` elements; fade
   each box in `memory.done` and ignore taps on it.
3. Hide this row's word (found by role `word` among `elementsOfTask`, §3.1). Show `press-play` if
   `memory.done` is empty, otherwise hide it. Show the Play button with its entrance and pulse
   (CSS animation; §3.4 lets the script change the page).
4. Play press: hide the Play button and `press-play`, play `soundWhenWordShows` (from
   `host.urlOfBookFile`), show the word with its entrance, play the sound again, and from now on
   treat taps on boxes as answers.
5. A tap on a box:
   - before the Play press, or on a box that is not `task.rightChoice`: `host.playerMovedWrong()`
     (§4.3), which plays the wrong sound and uses no try;
   - on a faded box: nothing;
   - on `task.rightChoice`: fade the box, show `task.pictureOnTable` with a 1-second fade-in, add
     the pair to `memory.done` and `host.saveRecord({done: memory.done})`, start
     `host.playRecordingOf(word)` (§3.3), and call `host.playerAnsweredRight()` (§4.5). Bloom plays
     the right sound, records the task and, after its pause, goes to the next task (§4.10).
6. Quit button: show the quit question. NO hides it. YES calls `host.saveRecord({done: []})` and
   `host.goToPage(settings.pageToGoToOnQuit)` (§3.3).

**Functions returned:**

- `isPlayersAnswerRight`: none (no Check button).
- `showRightAnswer`: none. `offerShowAnswer` is false and no wrong finished answer is ever
  reported, so Bloom never calls it.
- `removeWhatCheckShowed`: none.
- `stopGame()`: removes the listeners and stops the animations. It does not empty `memory.done`.

The script never enables Check, because the page has none.

## 5. Every behavior a player or an author would notice

| Behavior of the original | Under the design |
|---|---|
| Title slide with START, and arrows to the Bloom pages before and after | Supported with a change: an ordinary page; bloom-player's own page turning replaces START and the arrows. |
| Mira's and Lina's introductions, with their speech played on arrival and NEXT | Supported: ordinary talking-book pages (§1.2 allows ordinary pages between game pages); bloom-player's page turn replaces NEXT. |
| Two game slides, five words each, one after the other with an introduction between | Supported: two game pages with five rows each (§1.2, §2.2). |
| Same words in the same order every time; nothing random | Supported: rows in the author's order, `shuffleTasks` false (§2.1, §4.1). |
| "Press Play Button" before the first word | Supported, by the script (§4 step 3). It shows it only when its own list of earlier tasks is empty, since Bloom does not say which task this is (§6). |
| Each word appears only after the player presses Play, with a sound and an entrance | Supported: the script holds the word back (§3.4). Bloom shows the row's word before `startGame` (§4.2 step 3) and the script hides it at once (§6). |
| The word is shown as text and must be read; no recording plays before the pick | Supported: the word is the row's text box (§2.3). |
| Wrong box: wrong sound, nothing else, no limit | Supported: `playerMovedWrong` (§4.3), no try used. Bloom counts the wrong moves in the saved record, which the original did not keep. |
| A tap on a box before Play gives the wrong sound | Supported: reported as a wrong move. This may be an accident of the original's data (`Fruit` is "Press Play Button" then); the plan keeps it. |
| Right box: right sound, the box fades and stops answering, the produce appears on the table, a recording plays | Supported with a change: Bloom plays the right sound if it plays it with no result screen (§6); the script does the rest. Bloom's pause before the next task is fixed and may cut across the recording (2.2 to 7.2 s; §6). |
| Produce placed earlier stays on the table, and boxes already used stay faded, through the later words | Supported with a change: Bloom restores the page after every task (§4.10), so the script redraws them from `keepAcrossTasks` and its saved record. The design should give the script the tasks already played (§6). |
| The word stays on screen until the next Play press | Supported with a change: the word belongs to its row and goes when the next task starts (§2.3); the next task opens with the Play button and no word. |
| After the fifth word, one more Play press goes on | Supported with a change: the page is finished (§4.11) and Bloom shows its Next button, in Bloom's words (§4.15). |
| No score, no report | Supported: Bloom records a score but shows no report (§4.11, §4.13). |
| The player cannot leave the game slides except by the quit button (Bloom's navigation is hidden) | Supported: `keepPlayerOnPageUntilFinished` (§4.14). |
| Quit button, "Are you sure you want to quit this game?", YES restarts the whole game from the title, NO closes the question | Supported with a change, if `host.goToPage` works while `keepPlayerOnPageUntilFinished` holds (§6): YES goes to the title page and clears the script's record. The fruit page's own progress is still resumed by Bloom when the player returns (§4.1), unless the script's record and Bloom's agree that the run restarts; they do not (§6). |
| Coming back to a game slide always starts it from the beginning | Not supported as written: Bloom resumes at the first task not played (§4.1, §4.12). The script redraws the table from its saved record so that the resumed screen is right. |
| End slide with a button that restarts the whole game | Not supported: an ordinary page has no script, so no button on it can go to a page. The player turns back with bloom-player. |
| Effects: the row of boxes slides in at the start, the Play button pulses, the word leaves and enters over 2 s, the produce fades in from a side | Supported: CSS animation by the script (§3.4). The row's entrance at page start needs no script if Bloom's page has one; I planned it in the script. |
| Seven boxes in one row along the bottom, two of them answering no word | Supported: seven `choice` elements; the two extra boxes are ordinary choices that no row names. |
| A translator changes the words | Supported, and simpler than the original: each word is one text box with its recording (§2.3), the key is the element id and not the text, and rows hold no text. In the original a translator edits each word in seven handler strings. |
| A translator records the words and the introductions | Supported: recordings of text boxes (§3.3 `playRecordingOf`, talking-book pages). |
| A translator changes "Press Play Button", the quit question, YES and NO | Supported: text boxes on the page. |
| An author makes a new copy with other produce (as slide 5 was made from slide 3) | Supported: copy the game page, change the pictures, words and recordings, and edit the rows' ids. Choosing which box answers which word is editing `rightChoice` in the rows, which an author does in the page's JSON or through the AI that sets the game up (§2.6); the Game tool has no control for it. |
| The text on Bloom's Next button | Bloom's words in the reader's interface language (§4.15); the original had no such button. |

## 6. Where the design was unclear or silent, or forced an awkward plan

1. **A screen that keeps the results of earlier tasks.** The produce placed on the table in tasks 1
   to 4 must stay in task 5. Bloom puts the page back as the author made it at every next task
   (§4.10), and the script "knows nothing about the sequence of tasks" (§3.1). So the script keeps
   its own list in `keepAcrossTasks`, which is lost when the page is left, and in `saveRecord`,
   which outlives a finished run. It then cannot tell a new run from a resumed one: it guesses
   that a run restarted when the current row is already in its list, which fails for any game
   whose rows can repeat. Bloom holds the facts (`rowOrder`, `tasksPlayed`, §4.12). Change: pass
   `startGame` the values of the rows already played in this run, in order (or the task's index
   in the run and the run's rows), so that a script can draw what earlier tasks left without
   keeping a record. A setting that tells Bloom not to put the page back between tasks would cover
   play straight through but not a resumed page, so it is not enough on its own.

2. **What happens on a page with `showResultScreens` false.** §2.1 says a reported answer is "only
   recorded". It does not say whether Bloom still plays the right and wrong sounds (§4.5 ties the
   sound to the screen), what `goOnAfterCorrect` "whenPlayerPressesNext" does with no screen (is
   there a Next button on the bare page?), or what shows when the page is finished (§4.11 "leaves
   the last result screen showing"). I assumed: the sound plays, "afterPause" goes on after two
   seconds, and at the end Bloom shows its Next button over the page. Change: state these three
   things for a page without result screens.

3. **The pause after a right answer is fixed, and nothing waits for what the script plays.** After
   a right pick the original plays a recording of 2.2 to 7.2 s. §4.5 "afterPause" moves on after
   two seconds and §4.10 calls `stopGame`; the design does not say whether a recording started by
   `playRecordingOf` stops then. Change: let `playerAnsweredRight` take a promise (as
   `isPlayersAnswerRight` may return one) that Bloom waits for before the pause or the Next
   button, and say that moving to the next task stops any recording.

4. **No value kind for a file name or a page id in `setGame`.** §2.1 types `setGame` values as
   `number | number[] | boolean | string`, but `ValueKind` (§3.1) has no kind for a string, so a
   script cannot declare `soundWhenWordShows` (a file) or `pageToGoToOnQuit` (a page id). §3.4
   says file names come from the settings. Change: add kinds `"fileName"` and `"pageId"`, which
   Bloom can check (the file exists in the book, the page exists).

5. **A script's own sounds.** The design offers `playRecordingOf` for text boxes and the page's
   right and wrong sounds; a sound that the game plays at its own moment (the sound when a word
   appears) has no call. I planned `new Audio(host.urlOfBookFile(...))`. Change: add
   `host.playSound(fileName): Promise<void>`, so that Bloom's mute and its one-sound-at-a-time
   rule apply to it.

6. **Does `keepPlayerOnPageUntilFinished` stop `host.goToPage`?** §4.14 says bloom-player does not
   turn away "by swipe or by its page-turn buttons" until the page is finished. The quit button
   needs the script to leave an unfinished page. I assumed a script's `goToPage` is allowed.
   Change: say so, and say what Bloom records for a page left this way.

7. **Leaving a page on purpose to start it over.** The original's quit restarts the game from the
   beginning; Bloom resumes a page left unfinished (§4.1, already Open). A script has no call to
   say "this run is abandoned". Change: `host.finishPage()` could take a flag meaning "not
   finished; start from the first task next time", or a `host.restartPage()`.

8. **A value of kind `elementId` that names an always-shown element.** §2.3 says "an element that
   no row names is part of the page and always shows". The boxes and table pictures are named in
   row values but in no row's `showElements`. I assumed only `showElements` decides what Bloom
   hides. Change: say "no row names in `showElements`".

9. **A row element that the script must hold back.** Bloom shows the row's word before calling
   `startGame` (§4.2 step 3), and the script hides it until the Play press. If a frame is painted
   between the two, the word flashes. Change: say that Bloom shows the row's elements and calls
   `startGame` without a paint between them, or let `startGame` run before the elements show.

10. **The author cannot see the page as the player meets it.** On other tabs the page shows the
    first row's word and all five table pictures (§1.3), because they must be laid out somewhere.
    The table looks full in the editor and empty in play. This is not wrong, but the Game tool's
    way of reaching later rows' elements is not designed (§2.3, Open).

11. **Buttons on ordinary pages.** The end slide's restart button, and the title slide's START, have
    no home on an ordinary page. bloom-player's page turning covers START; a "play again" button
    that goes back to a chosen page has no way to exist without a game page. Change, if wanted: let
    an ordinary page carry a link to a page id (a Bloom feature, not a game one).

12. **The book is not what the survey list said.** The inventory groups this book with EFL math
    games and the brief expected prices and change. The data has no arithmetic and no
    randomness, so this plan does not exercise `takeTasksFrom` "script" or `chooseNextTask`
    (§2.1, §3.1). Nothing in the design was tested for random tasks by this game.
