# Scripted games: a design to plan games against

This turns `requirements.md` into a design concrete enough to plan a real game against. Nothing in
it is built. The hook as built (`src/BloomBrowserUI/bookEdit/toolbox/games/gamePlayMode.ts`) has
the API from before the design conversation; this document replaces that API.

## 0. How to read this

Each part says where it comes from:

- **[Agreed]**: John agreed to it.
- **[Proposal]**: assumes a proposal that John has not decided.
- **[Open]**: assumes an answer to an open question. The line names the alternative.

Parts are numbered so that a plan can cite them ("§3.2").

Naming: every function and every setting is a verb phrase. The fields of a record that Bloom
hands to a script (a thing, a task's values) are named for what they hold. `urlOfBookFile`,
`startGame`, `isPlayersAnswerRight`, `showRightAnswer` and `stopGame` keep their names from the
code.

## 1. Where a game runs

1.1. A game page runs in the editor's Play tab and in bloom-player, with the same behavior.
In the editor only the page being edited is loaded, so Bloom fetches shared data (§2.5) from the
book's other pages; bloom-player has the whole book. [Agreed that scripts must run in
bloom-player; how is not designed.]

1.2. One page runs one script, which plays one task at a time. A page can hold many tasks
(§2.2). A quiz of several kinds of question is several game pages that add to one score (§4.13),
with ordinary pages between them for teaching. [Agreed for many tasks; Proposal for the score
across pages.]

1.3. On every tab other than Play, and wherever the script does not run (PDF, thumbnail), the page
shows as the author laid it out, with the first row's elements (§2.3) and the first row's values
in the slots (§2.4).

## 2. What a game page holds in its HTML

2.1. **Settings.** The page div carries `data-game-script="<file>.js"` (as built) and
`data-game-settings`, a JSON object. It has Bloom's settings, below, and the script's own
settings under `setGame`. Both attributes are added to `attrsToCopy` in `HtmlDom.cs` so that
they are saved. [Open: settings as JSON in a page attribute. Alternative: a hidden element on
the page holding one attribute per setting.]

```ts
// Bloom's settings for one game page. Every one has a default, so a page names only what differs.
type PageSettings = {
    // Whether the page has a Check button. A page without one shows none on any tab, and the
    // script reports each finished answer itself (§4.5). Default true. [Agreed that the page
    // states it; Proposal for the two ways of answering.]
    showCheckButton?: boolean;
    // What Try Again does (§4.7). true: Bloom takes the Wrong screen away and the player goes on
    // from where they were. false: Bloom puts the page back as it was at the start of the task and
    // calls startGame again with the same values. [Agreed as a setting that Bloom carries out.]
    // Default true. [Open: the default. Alternative: false, a fresh start.]
    tryAgainKeepsPlayersWork?: boolean;
    // How many wrong finished answers a task allows before Bloom counts it wrong and moves on
    // (§4.9). A row can replace it (§2.2). Absent: no limit. [Proposal]
    allowTriesPerTask?: number;
    // Whether the Wrong screen offers a Show Answer button while tries remain. Default true, as
    // Bloom's games do today. [Open: whether this is a setting. Alternative: always offered.]
    offerShowAnswer?: boolean;
    // Whether Bloom calls showRightAnswer when the tries run out (§4.9). Default false. [Proposal]
    showAnswerWhenTriesRunOut?: boolean;
    // Play the rows in a random order rather than the author's. Default false. [Agreed]
    shuffleTasks?: boolean;
    // Stop after this many tasks, even if rows remain. Absent: play every row. [Open: when a page
    // is finished. Alternative: the script alone decides, by calling host.finishPage().]
    stopAfterTasks?: number;
    // What takes the player from a Correct screen to the next task. Default "whenPlayerPressesNext"
    // (a Next button on the result screen). [Open. Alternative: always a pause.]
    goOnAfterCorrect?: "whenPlayerPressesNext" | "afterPause";
    // Whether Bloom shows the Correct and Wrong screens at all. false: a reported answer is only
    // recorded, for a game that shows its own feedback (the Alpha Tiles web player).
    // Default true. [Agreed as the direction]
    showResultScreens?: boolean;
    // Where the tasks come from: the page's rows (§2.2), or chooseNextTask in the script (§3.1).
    // Default "rows". [Agreed that both are required; Open how a page says which.]
    takeTasksFrom?: "rows" | "script";
    // The name of a score that this page adds to, shared by every page that names it (§4.13).
    // Absent: the page keeps its own score. [Proposal]
    addScoreTo?: string;
    // The script's own settings, as it declares them (§3.1), such as how many of each note a
    // pocket holds. [Proposal]
    setGame?: Record<string, number | number[] | boolean | string>;
};
```

2.2. **The table of tasks.** The page div carries `data-game-tasks`, a JSON array with one row per
task, in the author's order. A row's `values` has one entry for each task value that the script
declares (§3.1). [Agreed: a table whose columns are the script's task values. Open: JSON in a
page attribute; alternative: an HTML table on a hidden part of the page.]

```ts
type TaskRow = {
    // The task's values, by the names the script declares. A value is a number, a list of
    // numbers, true or false, or the id of a page element or a thing's value (§2.5). A row
    // holds no text that a translator would translate. [Agreed in outline]
    values: Record<string, number | number[] | boolean | string>;
    // The ids (data-game-element-id) of page elements that show only while this row plays
    // (§2.3). [Proposal]
    showElements?: string[];
    // Replaces the page's allowTriesPerTask for this row. [Proposal]
    allowTries?: number;
};
```

2.3. **Elements that belong to a task.** [Proposal] Any element on the page (a picture, a video, a
text box) can carry `data-game-element-id="<id>"`. Rows name those ids in `showElements`. Bloom
shows such an element only while a row that names it plays, and hides it during other rows.
Several rows may name the same element. An element that no row names is part of the page and
always shows. On the Start, Correct and Wrong tabs the editor shows the first row's elements.
[Open: how an author reaches the elements of later rows in the editor is not designed.
Alternative: a row chooser in the Game tool.] When a task starts, Bloom starts each video
element of the row from its beginning (§4.2).

2.4. **A slot for a value inside a sentence.** [Proposal that a sentence can have one; Open how
a translator places it.] A text box can contain, in each language's `bloom-editable`, an inline
element:

```html
<span class="bloom-game-slot" data-game-value="target" data-game-decimals="2"></span>
```

- `data-game-value` names one of the row's values. Bloom fills every slot on the page when a
  task starts (§4.2), and empties it again when play ends, so the saved page has an empty slot.
- Each language's text has its own slot, so each translator puts it where the language needs it
  ("Put ⟨target⟩ birr on the table.", "ጠረጴዛው ላይ ⟨target⟩ ብር አስቀምጡ."). Words around the
  number, such as a currency's symbol or name, are ordinary text of that language.
- Bloom writes the number in the language of the `bloom-editable` that holds the slot, with that
  language's digit grouping and decimal mark (`Intl.NumberFormat` with the language tag), Latin
  digits, and `data-game-decimals` decimal places (default 0). [Open: Latin digits always.
  Alternative: a per-language choice of digits in the collection's settings.]
- A slot shows numbers only. A list of numbers in a slot is written with the language's list
  separator.

2.5. **Shared data, found by kind.** [Agreed: pages of the book as the source; things found by
kind.]

- An element on any page of the book can carry `data-game-kind="<kind>"` and
  `data-game-value="<number>"`. All elements of one kind with one value are one **thing**: a coin's
  picture and the text box with its recorded name arrive together (§3.3 `Thing`).
- Data for several pages goes on an ordinary page of the book. A page that the author does not want
  readers to see gets the class `bloom-game-data-page`: it ships in the published book, and
  bloom-player does not show it. Because a page uses the pictures and recordings, Bloom's removal
  of unused files keeps them. [Open: how hidden pages work. Alternative: publishing copies what
  the games need into the game pages.]
- Data for one page lives on that page: its settings, its rows and its elements.
- A row names a thing by its value (a column declared as `thingValue`, §3.1).
- External databases (the Alpha Tiles format and others) are required and not designed here.

## 3. What a script exports, and what `host` offers

3.1. **The module.**

```ts
// What the module named by data-game-script exports.
interface GameScriptModule {
    // Bloom calls this once, when it loads the module and before the first task, to learn what the
    // page must supply. Bloom refuses to play a page that lacks a declared value or setting, and
    // says which. [Proposal]
    declareWhatGameNeeds(): WhatGameNeeds;
    // Bloom calls this at the start of every task (§4.2), after it has filled the slots and shown
    // the row's elements. The script plays this one task; it knows nothing about the sequence of
    // tasks. It returns the functions Bloom calls during the task. [Proposal, from the code's
    // startGame(page, host)]
    startGame(page: HTMLElement, host: GameHost, task: TaskValues): PlayingTask;
    // On a page with takeTasksFrom "script", Bloom calls this before each task instead of reading
    // a row. It returns the next task's values, or undefined when the page is finished.
    // [Agreed that values chosen at run time are required; Open how]
    chooseNextTask?(host: GameHost): TaskValues | undefined;
}

// The values of one task, by the names the script declared.
type TaskValues = Record<string, number | number[] | boolean | string>;

type ValueKind = "number" | "numbers" | "boolean" | "elementId" | "thingValue";

type WhatGameNeeds = {
    // The columns of the page's table of tasks: each value's name and kind.
    expectTaskValues: Record<string, ValueKind>;
    // The script's own page settings (setGame in §2.1): each name and kind.
    expectGameSettings?: Record<string, ValueKind>;
    // The kinds of thing the script asks for with host.findThings (§2.5).
    useKindsOfThing?: string[];
    // Which of the two ways of answering the script can play (§4.4, §4.5). Bloom refuses a page
    // whose showCheckButton the script cannot play. [Proposal]
    canPlayWithCheckButton: boolean;
    canPlayWithoutCheckButton: boolean;
};
```

3.2. **What `startGame` returns.**

```ts
type PlayingTask = {
    // On a page with a Check button: Bloom calls this when the player presses Check. It answers
    // whether the player's finished answer is right. It may return a promise, so the game can show
    // its working first (the bean game counts its beans). Required when canPlayWithCheckButton.
    isPlayersAnswerRight?: () => boolean | Promise<boolean>;
    // Bloom calls this when the Wrong screen goes away and the player keeps their work
    // (tryAgainKeepsPlayersWork true), so the script can remove what its check drew (the bean
    // game's count lights). Optional. Whether it exists does not change what Try Again does.
    // [Agreed that there is such a function; the name is chosen here]
    removeWhatCheckShowed?: () => void;
    // Bloom calls this on Show Answer, or when the tries run out on a page with
    // showAnswerWhenTriesRunOut. The game shows the right answer.
    showRightAnswer?: () => void;
    // Bloom calls this when the task ends for any reason: the next task, a fresh start, the
    // player leaving the page or the Play tab. The game clears its timers and listeners.
    // Bloom then puts the page back as needed (§4.10).
    stopGame?: () => void;
};
```

3.3. **What `host` offers.**

```ts
interface GameHost {
    // The script's own settings from the page (setGame in §2.1).
    readGameSettings(): Record<string, number | number[] | boolean | string>;

    // --- Reports (§4.3 to §4.6) [Proposal: two kinds of report] ---
    // The player's finished answer is right, or wrong. Bloom shows the Correct or Wrong screen
    // (unless showResultScreens is false) and counts the try. On a page with a Check button the
    // script does not call these; Bloom asks isPlayersAnswerRight instead.
    playerAnsweredRight(): void;
    playerAnsweredWrong(): void;
    // One move on the way to an answer was right, or wrong. Bloom plays a short sound and counts
    // the move. No screen shows and the player goes on. Allowed with or without a Check button.
    playerMovedRight(): void;
    playerMovedWrong(): void;
    // Adds points to the score beyond the one point Bloom gives a task answered right. May be
    // negative. [Required]
    addPoints(points: number): void;

    // --- The page as a whole [Agreed as the direction] ---
    // Ends the page now, as if the rows had run out (§4.11).
    finishPage(): void;
    // Turns to the next page of the book, or to the book's contents page.
    goToNextPage(): void;
    goToContentsPage(): void;

    // --- Data ---
    // Every thing of a kind, from every page of the book, ordered by value (§2.5). [Agreed]
    findThings(kind: string): Thing[];
    // The URL of a file in the book's folder, e.g. urlOfBookFile("audio/tick.mp3"). [As built]
    urlOfBookFile(fileName: string): string;
    // Plays the recording of a text box in the player's language; resolves when it ends. Only one
    // recording plays at a time: a new one stops the last. [Agreed]
    playRecordingOf(textBox: HTMLElement): Promise<void>;

    // --- Text that the game writes or reads ---
    // Writes a number as a slot does (§2.4), in the language of `inLanguageOf` (default: the
    // book's first language).
    writeNumber(value: number, decimals?: number, inLanguageOf?: HTMLElement): string;
    // Compares what the player typed with the one right text, ignoring capitals, accents and
    // spaces around the text. [Proposal]
    doesTypedTextMatch(typed: string, rightText: string): boolean;
    // Reads what the player typed as a number, ignoring spaces, digit grouping and leading zeros,
    // and compares the value. [Proposal]
    doesTypedNumberMatch(typed: string, rightNumber: number): boolean;
    // The language, font and direction for text the script makes. [Discussed, not decided]
    describePlayersLanguage(): { languageTag: string; fontFamily: string; isRightToLeft: boolean };

    // --- Memory ---
    // An object that lives while the page is open, across its tasks and fresh starts: a script
    // keeps here what a later task needs (the last words used). Lost when the page is left.
    keepAcrossTasks(): Record<string, unknown>;
    // The saved record of this person for this page, or for `key` when the game keeps several
    // (one per Alpha Tiles menu entry). undefined the first time. [Proposal]
    readSavedRecord(key?: string): unknown;
    // Replaces that saved record. Bloom keeps it between sessions (§4.12).
    saveRecord(record: unknown, key?: string): void;
}

// All elements of one kind and value (§2.5). In the editor they are copies fetched from other
// pages; the script clones an element before putting it on the page.
type Thing = {
    kind: string;
    value: number;
    // Every element of the thing, from every page.
    elements: HTMLElement[];
    // The src of the first picture among them, if any.
    pictureUrl?: string;
    // The first text box among them that has text in the player's language, if any.
    textBox?: HTMLElement;
};
```

3.4. **What a script may and may not do.** It changes the page's DOM as it likes during a task:
Bloom recorded the page before the first task and puts it back (§4.10). It never touches the
Check, Try Again, Show Answer or Next buttons, the result classes on the page, or the slots. It
holds no words and no file names: those come from the page, its settings and its rows. Every
script accepts more moves after a wrong result, because a page may keep the player's work.
[Agreed]

## 4. What Bloom does in each state of play

4.1. **The page opens in play.** Bloom imports the script and calls `declareWhatGameNeeds`. It
reads the settings and rows and checks them against the declaration. It records the page's DOM
(as `recordDomState` does now). It reads the saved record (§4.12): if the page was left
unfinished, play resumes at the first task not yet played, with the score so far; otherwise it
starts at the first task. It orders the rows (shuffled if `shuffleTasks`; the order is saved so
that a resume plays the same order). [Open: resume without asking. Alternative: an offer to
resume or start again.]

4.2. **Start of a task.** Bloom:

1. takes the next row (or calls `chooseNextTask`), and sets the task's tries used to 0;
2. fills every slot from the row's values (§2.4);
3. shows the row's elements and hides every other row's elements (§2.3), and starts the row's
   videos;
4. shows the Check button if `showCheckButton`, and no other button;
5. calls `startGame(page, host, values)`.

4.3. **A move reported right or wrong** (`playerMovedRight`, `playerMovedWrong`). Bloom plays a
short sound (the page's `data-correct-sound` or `data-wrong-sound`, or Bloom's defaults) and adds
one to the task's right or wrong moves in the saved record. No screen shows. A wrong move uses no
try. [Proposal]

4.4. **Check** (a page with a Check button). Bloom stops passing the player's moves to the page
(it covers the page with a clear layer), calls `isPlayersAnswerRight`, waits for the answer, and
treats it as a finished answer, right or wrong (§4.5, §4.6). A Check with nothing done counts as
whatever the script answers.

4.5. **A finished answer reported right** (by Check, or by `playerAnsweredRight` on a page
without one). Bloom keeps ignoring moves, shows the Correct screen with its sound (elements
carrying `drag-item-correct`), and records the task as right: one point, plus any `addPoints`.
Then:

- `goOnAfterCorrect` "whenPlayerPressesNext": a Next button shows; pressing it goes to §4.10.
- "afterPause": after two seconds Bloom goes to §4.10.

4.6. **A finished answer reported wrong.** Bloom adds one to the task's tries used.

- If tries remain (or there is no limit): Bloom shows the Wrong screen with its sound (elements
  carrying `drag-item-wrong`), a Try Again button, and a Show Answer button if `offerShowAnswer`.
  Moves are ignored.
- If that was the last try: §4.9.

4.7. **Try Again.** Bloom takes the Wrong screen away. Then:

- `tryAgainKeepsPlayersWork` true: Bloom calls `removeWhatCheckShowed` if the script returned it,
  shows the Check button again (if any) and passes moves to the page again. The page is as the
  player left it.
- false: Bloom calls `stopGame`, puts the page back as it was at the start of this task (it
  records the DOM in §4.2 after step 3), and calls `startGame` again with the same values. Tries
  used are kept.

A wrong move (§4.3) never brings up Try Again. [Agreed: the setting applies to every wrong
finished answer, however it came to be finished]

4.8. **Show Answer.** Bloom takes the Wrong screen away, calls `showRightAnswer`, and records the
task as wrong. Moves stay ignored. A Next button shows; pressing it goes to §4.10.

4.9. **Tries used up.** Bloom records the task as wrong and shows the Wrong screen with its sound,
with a Next button in place of Try Again and Show Answer. If `showAnswerWhenTriesRunOut`, it also
calls `showRightAnswer`. Pressing Next goes to §4.10. [Proposal]

4.10. **Next task.** Bloom calls `stopGame`, takes away any result screen, and puts the page
back as it was recorded in §4.1 (the author's page). It saves the record (§4.12). If rows remain
and `stopAfterTasks` is not reached, it goes to §4.2; otherwise to §4.11.

4.11. **Page finished** (rows run out, `stopAfterTasks` reached, or `host.finishPage()`). Bloom
records the page as finished, with its score, and leaves the last result screen showing with a
Next button that turns to the next page of the book. Bloom shows no report. Playing the page
again later starts from the first task with a new score. [Open: when a page is finished.]

4.12. **Saved progress.** [Proposal] For each person (once bloom-player has player profiles;
until then, per device) and each page, Bloom keeps:

```ts
type SavedPageProgress = {
    isPageFinished: boolean;
    rowOrder: number[];        // the order of rows, after any shuffle
    tasksPlayed: number;
    tasksRight: number;
    points: number;            // tasks right plus addPoints
    movesRight: number;
    movesWrong: number;
    gameRecords: Record<string, unknown>; // what the script saved, by key ("" for none)
};
```

It saves after every finished task and when the page is left. A task left half played is played
again from its start on return. In the editor's Play tab nothing is kept after the tab is left.

4.13. **Score across pages.** [Proposal] Pages whose settings name the same `addScoreTo` add to
one score: tasks played, tasks right and points, summed over those pages, kept per person. Bloom
shows the score in its progress display (not designed) and has no report page, pass mark or
review.

4.14. **Leaving the page or the Play tab, mid-task or between tasks.** Bloom calls `stopGame`,
saves the record (§4.12), empties the slots, and puts the page back as the author made it. A
reader may turn the page at any time; Bloom does not prevent skipping a task.

4.15. **What the player sees, in short.**

| Moment | Buttons | Screen | Moves |
|---|---|---|---|
| Playing a task | Check (if the page has one) | none | passed to the script |
| After a right answer | Next (or none, with a pause) | Correct | ignored |
| After a wrong answer, tries left | Try Again, Show Answer (if offered) | Wrong | ignored |
| After Show Answer | Next | none; the game shows the answer | ignored |
| Tries used up | Next | Wrong (+ answer if set) | ignored |
| Page finished | Next (turns the page) | the last one | ignored |

## 5. Worked example: the bean game with three rows

The page "Put ⟨count⟩ beans in the bowl." with a bowl, a heap of twelve bean pictures, and a
numeral picture per task, played three times on one page.

Page div:

```html
<div class="bloom-page ..." data-game-script="fillTheBowl.js"
     data-game-settings='{"tryAgainKeepsPlayersWork": true}'
     data-game-tasks='[
        {"values": {"count": 3}, "showElements": ["numeral-3"]},
        {"values": {"count": 6}, "showElements": ["numeral-6"]},
        {"values": {"count": 9}, "showElements": ["numeral-9"]}]'>
```

On the page: the sentence's text box, whose English text is `Put <span class="bloom-game-slot"
data-game-value="count"></span> beans in the bowl.`; the bowl (`data-game-role="bowl"`); twelve
beans (`data-game-role="bean"`); three numeral pictures cut from the book's pictures, with
`data-game-element-id` `numeral-3`, `numeral-6` and `numeral-9`, at the same place. The Correct and
Wrong tabs hold the template's result elements and the line "Count again." The page has no
`data-game-count`: the count is the row's.

Script outline:

- `declareWhatGameNeeds()` returns `{ expectTaskValues: { count: "number" },
  canPlayWithCheckButton: true, canPlayWithoutCheckButton: false }`.
- `startGame(page, host, task)` finds the bowl and beans by `data-game-role`, sets up dragging,
  and returns the four functions below. It uses `task.count` where the code today reads
  `data-game-count`.
- `isPlayersAnswerRight()` counts the beans in the bowl one by one, lighting each, and resolves to
  whether there are `task.count`.
- `removeWhatCheckShowed()` takes the lights off.
- `showRightAnswer()` fills the bowl from the heap to `task.count` and counts.
- `stopGame()` clears timers and listeners.

Play: Bloom starts row 1: the slot reads "3", `numeral-3` shows, and the Check button shows. The
player puts two beans in and presses Check; the script counts two and answers false; Bloom shows
the Wrong screen with Try Again and Show Answer (§4.6). Try Again keeps the two beans, and Bloom
calls `removeWhatCheckShowed` (§4.7). The player adds one and presses Check; Correct shows with a
Next button (§4.5). Next calls `stopGame`, puts every bean back in the heap (§4.10), and starts row
2: "6", `numeral-6`. After row 3, the page is finished (§4.11): 3 tasks played, the number answered
right recorded, and Next turns the page.
