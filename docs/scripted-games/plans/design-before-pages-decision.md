# Scripted games: a design to plan games against

This turns `requirements.md` into a design concrete enough to plan a real game against. Nothing in
it is built. The hook as built (`src/BloomBrowserUI/bookEdit/toolbox/games/gamePlayMode.ts`) has
the API from before the design conversation; this document replaces that API.

The first three plans (`plans/currency.md`, `plans/suma.md`, `plans/mayor-menor.md`) and
`plans/findings.md` were written against an earlier version of this file. That version is kept as
`plans/design-as-first-tested.md`, and the section numbers that those plans cite refer to it.

The five plans of the second round (`plans/kreung-read-decodable-words.md`,
`plans/match-audio-and-word.md`, `plans/unscramble-the-sentence.md`, `plans/cat-and-dog-hats.md`,
`plans/market-game.md`) and `plans/findings-2.md` were written against the version kept as
`plans/design-as-second-tested.md`. This version keeps its section numbers and adds §2.8, §4.17
and §4.18.

## 0. How to read this

Each part says where it comes from:

- **[Agreed]**: John agreed to it.
- **[Decided by John]**: John chose it on 19 December 2026, from the first round of plans or from
  the form of eight questions about the second round (`requirements.md`, "Five more plans").
- **[First round]**: a change from the first round of plans (`plans/findings.md`), not decided by
  John. These are changes that John's answers do not contradict and that needed no decision from
  him.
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
(§2.2). A quiz of several kinds of question is several game pages, each with one script, that add
to one score (§4.13), with ordinary pages between them for teaching. [Agreed for many tasks;
Decided by John for a quiz of several kinds of question.]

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
    // script reports each finished answer itself (§4.5). Default true. This is the only thing
    // the page says about how the player answers (§4.0). Ignored on a page whose script judges
    // nothing (§4.17). [Decided by John]
    showCheckButton?: boolean;
    // What Try Again does (§4.7). false: Bloom puts the page back as it was at the start of the
    // task and calls startGame again with the same values (a fresh start). true: Bloom takes the
    // Wrong screen away and the player goes on from where they were. Default false. [Agreed as a
    // setting that Bloom carries out; Decided by John that the default is a fresh start.]
    tryAgainKeepsPlayersWork?: boolean;
    // How many wrong finished answers a task allows before Bloom counts it wrong and moves on
    // (§4.9). Bloom counts the tries and carries out the limit; the script does not. A row can
    // replace it (§2.2). Absent: no limit. [Decided by John]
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
    // Absent: the page keeps its own score. [Decided by John that the pages of a quiz add to one
    // score; Open: the setting's form.]
    addScoreTo?: string;
    // Whether bloom-player keeps the reader on this page until the page is finished (§4.14).
    // Default false. [Decided by John]
    keepPlayerOnPageUntilFinished?: boolean;
    // Where the Next button of the finished page goes (§4.11): the id of a page of the book, such
    // as a level menu. Absent: the next page of the book. [Decided by John that a page can say
    // where its Next goes; Open: a page id as the way to name it.]
    goToPageWhenFinished?: string;
    // The data-game-role (§2.6) of the text box whose recording Bloom plays when each task starts
    // (§4.18). When several elements have that role, Bloom plays the one that shows in this task.
    // Absent: Bloom plays nothing at the start of a task. [Decided by John that a page can name
    // such an instruction; Open: a role as the way to name it. Alternative: a
    // data-game-element-id, one per row.]
    playRecordingAtTaskStart?: string;
    // The script's own settings, as it declares them (§3.1), such as how many of each note a
    // pocket holds. [Proposal]
    setGame?: Record<string, number | number[] | boolean | string>;
};
```

The result sounds are attributes of the page div, as Bloom's game pages have them now:
`data-correct-sound` and `data-wrong-sound` name a file in the book's `audio` folder. Absent, Bloom
plays its default sounds. The value `none` means silence, for a game or a page whose author put no
result sound. [First round]

2.2. **The table of tasks.** The page div carries `data-game-tasks`, a JSON array with one row per
task, in the author's order. A row's `values` has one entry for each task value that the script
declares (§3.1). [Agreed: a table whose columns are the script's task values. Open: JSON in a
page attribute; alternative: an HTML table on a hidden part of the page.]

```ts
type TaskRow = {
    // The task's values, by the names the script declares. A value is a number, a list of
    // numbers, true or false, the id of a page element, a list of such ids, or a thing's value
    // (§2.5). A row holds no text that a translator would translate. [Agreed in outline]
    // A row may have no values at all, when the script declares none and the rows differ only
    // in their elements and tries: values is then {} or left out. [First round]
    values?: Record<string, number | number[] | boolean | string | string[]>;
    // The ids (data-game-element-id) of page elements that show only while this row plays
    // (§2.3). [Proposal]
    showElements?: string[];
    // Replaces the page's allowTriesPerTask for this row. [Decided by John]
    allowTries?: number;
};
```

2.3. **Elements that belong to a task.** [Proposal] Any element on the page (a picture, a video, a
text box, a tile, a drop target) can carry `data-game-element-id="<id>"`. Rows name those ids in
`showElements`. Bloom shows such an element only while a row that names it plays, and hides it
during other rows by setting `display: none` on it, so a hidden element takes no space and
receives no moves. Several rows may name the same element. An element that no row names is part
of the page and always shows. On the Start, Correct and Wrong tabs the editor shows the first
row's elements. [Open: whether a row names its elements, or each element names its task, or
some other way; `plans/elements-of-a-task.md` lays out the ways. Open: how an author reaches the
elements of later rows in the editor; `plans/later-rows-mockups.html` sketches the ways.] When a task starts, Bloom starts each video
element of the row from its beginning (§4.2). `startGame` receives the row's elements (§3.1).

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

2.6. **How a script finds an element of the page.** [First round] An element that the script
must find carries `data-game-role="<role>"`, a name that the script declares (§3.1,
`useRoles`): the bowl, a bean, the pocket, a drop target. Several elements may share a role (twelve
beans). The author, or the AI that sets the game up, sets the attribute by editing the page; the
Game tool has no control for it. A script finds elements only by `data-game-role`,
`data-game-element-id` (§2.3) and `data-game-kind` (§2.5), and never by position, class or text.

2.7. **Where a drag question's key lives.** [First round] A drag question's key ("this target
takes this tile") is on the page, in the attributes that Bloom's own drag games use: a tile carries
`data-draggable-id="<id>"`, and the target that accepts it carries `data-target-of="<id>"`. Several
tiles may carry the same id, when any of them is right for that target. When the key changes
from row to row, each row's tiles and targets are elements of that row (§2.3). Bloom's own
drag-game code does not run on a page with `data-game-script`; the script does the dragging and
reads the key from these attributes. A row may also name elements in a value of kind `elementIds`
(§3.1), for a key that the script works out from the row (the digits of a sum).

2.8. **The words of the page.** [Decided by John: a script may read the words of the page; the
words stay in Bloom's text boxes, so a translator translates them as any other text.]

- *Reading a text box.* `host.readTextOf(textBox)` (§3.3) returns the text of a text box in the
  language that the page shows to the player, as plain text. A script that builds tiles from a
  sentence (Unscramble the Sentence), or that compares typed text with a word (Market Game), reads
  the sentence or the word this way and holds no words of its own (§3.4).
- *Cutting a text into pieces.* `host.cutText(text)` (§3.3) returns the pieces of a text by one
  rule that Bloom owns, so that every game cuts a language's text the same way. [Decided by John
  that there is one rule; Open: the rule. Bloom's Order Words game today cuts a sentence at each
  space (`prepareOrderSentenceActivity` in bloom-player's `src/shared/dragActivityRuntime.ts`,
  `content.split(" ")`), which fails for languages written without spaces and for punctuation
  that sticks to a word.]
- *A gap in a sentence that is a drop target.* A slot (§2.4) can be a drop target in place of a
  value: it carries `data-target-of="<id>"` (§2.7) and no `data-game-value`. Each language's
  `bloom-editable` has its own, so each translator places the gap where that language puts the
  missing word: English `Cat and Dog walk to the <span class="bloom-game-slot"
  data-target-of="water"></span>.`, and Adzera `Tupum da Iyam iyung ifa <span
  class="bloom-game-slot" data-target-of="water"></span>.` (`plans/cat-and-dog-hats.md`). Bloom gives the slot a width so that a tile can
  land in it, and empties it when play ends. A tile that the script makes from cut text gets
  its `data-draggable-id` from the script. [Decided by John that a translator can place such a
  gap; Open how, as for every slot (§2.4).]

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
    // startGame(page, host)] The fourth argument holds the elements that the row names in
    // showElements, by their data-game-element-id, so that the script works only with this
    // row's tiles and pictures. [First round]
    startGame(
        page: HTMLElement,
        host: GameHost,
        task: TaskValues,
        elementsOfTask: Record<string, HTMLElement>
    ): PlayingTask;
    // On a page with takeTasksFrom "script", Bloom calls this before each task instead of reading
    // a row. It returns the next task's values, or undefined when the page is finished.
    // [Agreed that values chosen at run time are required; Open how]
    chooseNextTask?(host: GameHost): TaskValues | undefined;
}

// The values of one task, by the names the script declared.
type TaskValues = Record<string, number | number[] | boolean | string | string[]>;

// "elementIds" is a list of data-game-element-id values. [First round]
type ValueKind = "number" | "numbers" | "boolean" | "elementId" | "elementIds" | "thingValue";

type WhatGameNeeds = {
    // The columns of the page's table of tasks: each value's name and kind. {} for a script
    // whose rows carry no values (§2.2).
    expectTaskValues: Record<string, ValueKind>;
    // The script's own page settings (setGame in §2.1): each name and kind.
    expectGameSettings?: Record<string, ValueKind>;
    // The kinds of thing the script asks for with host.findThings (§2.5).
    useKindsOfThing?: string[];
    // The data-game-role names the script looks for (§2.6). [First round]
    useRoles?: string[];
    // Which of the two ways of answering the script can play (§4.0). Bloom refuses a page
    // whose showCheckButton the script cannot play. [Decided by John] Both are false for a
    // script that judges nothing.
    canPlayWithCheckButton: boolean;
    canPlayWithoutCheckButton: boolean;
    // false: the script judges no answers (flash cards, a word grid to tap and hear, a start
    // page with buttons). Bloom then plays the page as §4.17 says. Default true. [Decided by
    // John that the script says so; Open: this field as the way it says so.]
    judgesAnswers?: boolean;
};
```

3.2. **What `startGame` returns.**

```ts
type PlayingTask = {
    // On a page with a Check button: Bloom calls this when the player presses Check, which the
    // player can do only while the script has enabled it (§4.4). It answers whether the player's
    // finished answer is right. It may return a promise, so the game can show its working first
    // (the bean game counts its beans). Required when canPlayWithCheckButton.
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

    // --- The Check button (§4.4) [Decided by John that Check is disabled while the player has
    // plainly not done the task; the call is designed here] ---
    // Enables or disables Check. Check starts every task disabled; the script enables it once the
    // answer can be checked (an option chosen, every blank filled, at least one bean in the bowl)
    // and disables it again if the player undoes that. A script that holds back the answer until
    // the player has read and dismissed something enables Check only after that.
    enableCheckButton(isEnabled: boolean): void;

    // --- Reports (§4.3 to §4.6) [Decided by John: a move is reported apart from the finished
    // answer, see §4.0] A script that judges nothing (§4.17) calls none of these. ---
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
    // Turns to the page of the book with this id, such as a level menu. [Decided by John that a
    // game can send the player to a chosen page; Open: a page id as the way to name it.]
    goToPage(pageId: string): void;

    // --- Data ---
    // Every thing of a kind, from every page of the book, ordered by value (§2.5). [Agreed]
    findThings(kind: string): Thing[];
    // The URL of a file in the book's folder, e.g. urlOfBookFile("audio/tick.mp3"). [As built]
    urlOfBookFile(fileName: string): string;
    // Plays the recording of a text box in the player's language; resolves when it ends. Only one
    // recording plays at a time: a new one stops the last. This and playRecordingAtTaskStart
    // (§2.1) are the only ways a recording plays on a game page (§4.18). [Agreed; Decided by John
    // that only the script plays recordings]
    playRecordingOf(textBox: HTMLElement): Promise<void>;

    // --- Text that the game writes or reads ---
    // The text of a text box in the language that the page shows to the player, as plain text
    // (§2.8). [Decided by John]
    readTextOf(textBox: HTMLElement): string;
    // The pieces of a text, cut by Bloom's one rule for the player's language (§2.8). [Decided by
    // John that Bloom has one rule; Open: the rule, and whether it cuts into words only or also
    // into letters.]
    cutText(text: string): string[];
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
Check, Try Again, Show Answer or Next buttons, the result classes on the page, or the slots; it
enables and disables Check only through `host.enableCheckButton`. It holds no words and no file
names: those come from the page, its settings and its rows, and it reads the words of a text box
with `host.readTextOf` (§2.8). Every script accepts more moves after
a wrong result, because a page may keep the player's work. [Agreed]

## 4. What Bloom does in each state of play

4.0. **Two ways of answering.** [Decided by John: a script reports a move apart from the finished
answer, as the proposal in `requirements.md`, "Two ways of answering", has it, and the page says
only whether it has a Check button (`showCheckButton`, §2.1).] Two questions are kept apart:

- *Who says that the answer is finished.* On a page with a Check button, the player does, by
  pressing Check (§4.4), because only the player knows (three beans in a bowl that needs six may
  be an unfinished answer). On a page without one, the script does, because it can tell: the
  answer is one move (Mouse dropped on a bed), or the last of several moves completes it (the
  last piece of a puzzle, the last pair matched). It then calls `playerAnsweredRight` or
  `playerAnsweredWrong`.
- *Whether moves on the way are judged.* A script may report a single move as right or wrong
  (`playerMovedRight`, `playerMovedWrong`, §4.3) before the answer is finished, on a page with a
  Check button or without one.

The Try Again setting and the limit on tries apply to every wrong finished answer, however the
answer came to be finished, and never to a wrong move. Whether a script whose answer is one move
reports a wrong one as a wrong move or as a wrong finished answer is the script's choice [Open].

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
4. shows the Check button, disabled, if `showCheckButton`, and no other button;
5. calls `startGame(page, host, values, elementsOfTask)`;
6. plays the recording named by `playRecordingAtTaskStart`, if the page names one (§4.18).

On a page whose script judges nothing (§4.17), step 4 shows no button.

4.3. **A move reported right or wrong** (`playerMovedRight`, `playerMovedWrong`). Bloom plays a
short sound (the page's `data-correct-sound` or `data-wrong-sound`, Bloom's defaults when absent,
nothing when `none`) and adds one to the task's right or wrong moves in the saved record. No screen
shows. A wrong move uses no try. [Decided by John, with §4.0]

4.4. **Check** (a page with a Check button). The player can press Check only while the script has
enabled it with `host.enableCheckButton(true)`. Check starts each task disabled, so a press on an
answer that is plainly not done cannot happen and uses no try; there is no "not finished" answer
and no "Incomplete" message. [Decided by John] When the player presses it, Bloom stops passing the
player's moves to the page (it covers the page with a clear layer), calls `isPlayersAnswerRight`,
waits for the answer, and treats it as a finished answer, right or wrong (§4.5, §4.6).

4.5. **A finished answer reported right** (by Check, or by `playerAnsweredRight` on a page
without one). Bloom keeps ignoring moves, shows the Correct screen with its sound (elements
carrying `drag-item-correct`; the sound as in §4.3), and records the task as right: one point,
plus any `addPoints`. Then:

- `goOnAfterCorrect` "whenPlayerPressesNext": a Next button shows; pressing it goes to §4.10.
- "afterPause": after two seconds Bloom goes to §4.10.

4.6. **A finished answer reported wrong.** Bloom adds one to the task's tries used.

- If tries remain (or there is no limit): Bloom shows the Wrong screen with its sound (elements
  carrying `drag-item-wrong`), a Try Again button, and a Show Answer button if `offerShowAnswer`.
  Moves are ignored.
- If that was the last try: §4.9.

4.7. **Try Again.** Bloom takes the Wrong screen away. Then:

- `tryAgainKeepsPlayersWork` false (the default): Bloom calls `stopGame`, puts the page back as it
  was at the start of this task (it records the DOM in §4.2 after step 3), and calls `startGame`
  again with the same values. Check is disabled again. Tries used are kept.
- true: Bloom calls `removeWhatCheckShowed` if the script returned it, shows the Check button again
  (if any), enabled as it was when the player pressed it, and passes moves to the page again. The
  page is as the player left it.

A wrong move (§4.3) never brings up Try Again. [Agreed: the setting applies to every wrong
finished answer, however it came to be finished; Decided by John: the default]

4.8. **Show Answer.** Bloom takes the Wrong screen away, calls `showRightAnswer`, and records the
task as wrong. Moves stay ignored. A Next button shows; pressing it goes to §4.10.

4.9. **Tries used up.** Bloom records the task as wrong and shows the one Wrong screen, with its
sound and the same words and pictures as after any wrong answer, with a Next button in place of
Try Again and Show Answer. If `showAnswerWhenTriesRunOut`, it also calls `showRightAnswer`.
Pressing Next goes to §4.10. [Decided by John: one Wrong screen, with Next in place of Try Again;
the limit on tries is a page setting that Bloom carries out and a row can replace, and the task
counts as wrong when the tries run out]

4.10. **Next task.** Bloom calls `stopGame`, takes away any result screen, and puts the page
back as it was recorded in §4.1 (the author's page). It saves the record (§4.12). If rows remain
and `stopAfterTasks` is not reached, it goes to §4.2; otherwise to §4.11.

4.11. **Page finished** (rows run out, `stopAfterTasks` reached, or `host.finishPage()`). Bloom
records the page as finished, with its score, and leaves the last result screen showing with two
buttons, Next and Play again. Bloom shows no report. [Decided by John: no report in the first
version; a page can say where its Next goes; a finished page offers Play again.] [Open: when a page
is finished, for `stopAfterTasks`.]

- *Next* goes to the page named by `goToPageWhenFinished`, or else turns to the next page of the
  book.
- *Play again* starts the page again from its first task, with no tries used and a new score: Bloom
  calls `stopGame`, puts the page back as recorded in §4.1, clears the page's saved progress
  (§4.12) and goes to §4.1, shuffling the rows again if `shuffleTasks`. When the page names an
  `addScoreTo`, every page that names the same score starts again with it: Bloom clears their saved
  progress and the shared score (§4.13). [Decided by John] [Open: which page the player then sees.
  Here: the first page of the book that names that score. Alternative: this page, the others
  starting again when the player reaches them.]

Coming back to a finished page later, by turning pages, shows it from its first task with a new
score, as Play again does, but leaves the other pages of a shared score as they are.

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

4.13. **Score across pages.** [Decided by John that a quiz of several kinds of question is several
pages adding to one score, and that the first version has no report.] Pages whose settings name the
same `addScoreTo` add to one score: tasks played, tasks right and points, summed over those pages,
kept per person. There is no report page, pass mark or review. [Open: where that score shows. The
alternatives are a score shown in bloom-player's own controls while a page of that score is open
(not designed), or nowhere in the first version, the score being only kept.]

4.14. **Leaving the page or the Play tab, mid-task or between tasks.** Bloom calls `stopGame`,
saves the record (§4.12), empties the slots, and puts the page back as the author made it. A
reader may turn the page at any time, unless the page sets `keepPlayerOnPageUntilFinished`: then
bloom-player does not turn away from the page, by swipe or by its page-turn buttons, until the page
is finished (§4.11). In the editor the author can always leave. [Decided by John: the setting, off
by default]

4.15. **The words on Bloom's buttons.** Check, Try Again, Show Answer, Next and Play again always
show Bloom's words, in the reader's interface language. A page cannot give its own. [Decided by
John]

4.16. **What the player sees, in short.**

| Moment | Buttons | Screen | Moves |
|---|---|---|---|
| Playing a task | Check (if the page has one), disabled until the script enables it | none | passed to the script |
| After a right answer | Next (or none, with a pause) | Correct | ignored |
| After a wrong answer, tries left | Try Again, Show Answer (if offered) | Wrong | ignored |
| After Show Answer | Next | none; the game shows the answer | ignored |
| Tries used up | Next | the same Wrong screen (+ answer if set) | ignored |
| Page finished | Next (to `goToPageWhenFinished`, or the next page), Play again | the last one | ignored |
| A page that judges nothing (§4.17) | none | none | passed to the script |

4.17. **A page that judges nothing.** [Decided by John] A script whose `declareWhatGameNeeds`
returns `judgesAnswers: false` plays a page where no answer is right or wrong: the Kreung lessons'
word cards that the player taps to hear, a grid of words, a start page whose buttons choose a
level. On such a page Bloom:

- shows no Check, Try Again, Show Answer, Next or Play again button, and no Correct or Wrong
  screen, on any task;
- keeps passing every move to the script, so the player can tap the same card as often as they
  like;
- records the page as visited when it opens (`SavedPageProgress.isPageFinished` true, no tasks
  right), so the page adds nothing to a shared score;
- ignores `showCheckButton`, `allowTriesPerTask`, `offerShowAnswer`, `showAnswerWhenTriesRunOut`,
  `goOnAfterCorrect`, `showResultScreens` and `keepPlayerOnPageUntilFinished`.

The script may still call `host.goToPage`, `goToNextPage` and `goToContentsPage` (a level menu) and
`playRecordingOf`. Its tasks still change only when the script calls `host.finishPage()` or the
player leaves; a page of word cards is one task whose row shows every card. [Open: whether such a
page has rows at all. Alternative: always one task, with no table.]

Bloom's Game tool today has no such page. Every page type of the Games template (Drag Images to
Targets, Order Words, Custom Game and the rest) carries a Check button as fixed page content, not
a canvas element that the author can delete (`src/content/templates/template books/Games/Games.html`,
for example lines 571 to 576), and `Games2027.less` shows it in Play (`.drag-activity-play
.check-button { display: block }`, near line 240). The nearest that Bloom comes is the canvas
element menu's "Part of the right answer" (`togglePartOfRightAnswer` in
`src/BloomBrowserUI/bookEdit/toolbox/canvas/canvasControlRegistry.ts`, lines 382 and 1473), whose
English help reads "If you want to have more items than targets, turn this off for some of them."
It removes a draggable's target, and bloom-player's `checkDraggables`
(`src/shared/dragActivityRuntime.ts`, lines 1015 to 1027) skips a draggable with no target. A page
where the author turns it off for every draggable therefore lets the player drag freely, but Check
still shows, always answers Correct, and reports one task right (`performCheck`, line 801).
A page that only plays sounds when tapped is possible today as an ordinary page, outside the Game
tool: bloom-player plays the sound of any element with `data-sound` on any page
(`bloom-player-core.tsx`, lines 2469 to 2474), and the canvas element menu sets that attribute
(`canvasControlRegistry.ts`, lines 437 to 499).

4.18. **Recordings on a game page.** [Decided by John] bloom-player does not narrate a game page
by itself: on a page with `data-game-script`, its Talking Book reading of the page's recorded text,
which it does on an ordinary page when the page opens, does not run, and neither does turning the
page when that reading ends. Only the script plays recordings, with `host.playRecordingOf`. The one
exception is the page setting `playRecordingAtTaskStart` (§2.1): when each task starts (§4.2, step
6), Bloom plays the recording of the text box with that role that shows in the task, such as the
instruction "Drag the correct words in the blanks to complete the sentences." A new recording, from
the script or from this setting, stops the one playing. A tap on an element with `data-sound`
plays its sound as on any page. [Open: whether the player can replay the instruction without a
script, by tapping its text box.]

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

The bean game must say `tryAgainKeepsPlayersWork`, because a page that does not say gets a fresh
start (§4.7).

On the page: the sentence's text box, whose English text is `Put <span class="bloom-game-slot"
data-game-value="count"></span> beans in the bowl.`; the bowl (`data-game-role="bowl"`, §2.6);
twelve beans (`data-game-role="bean"`); three numeral pictures cut from the book's pictures, with
`data-game-element-id` `numeral-3`, `numeral-6` and `numeral-9`, at the same place. The Correct and
Wrong tabs hold the template's result elements and the line "Count again." The page has no
`data-game-count`: the count is the row's.

Script outline:

- `declareWhatGameNeeds()` returns `{ expectTaskValues: { count: "number" }, useRoles: ["bowl",
  "bean"], canPlayWithCheckButton: true, canPlayWithoutCheckButton: false }`.
- `startGame(page, host, task, elementsOfTask)` finds the bowl and beans by `data-game-role`, sets
  up dragging, and returns the four functions below. It uses `task.count` where the code today
  reads `data-game-count`. It calls `host.enableCheckButton(true)` when the first bean lands in the
  bowl, and `host.enableCheckButton(false)` if the bowl is emptied again.
- `isPlayersAnswerRight()` counts the beans in the bowl one by one, lighting each, and resolves to
  whether there are `task.count`.
- `removeWhatCheckShowed()` takes the lights off.
- `showRightAnswer()` fills the bowl from the heap to `task.count` and counts.
- `stopGame()` clears timers and listeners.

Play: Bloom starts row 1: the slot reads "3", `numeral-3` shows, and the Check button shows,
disabled. The player puts two beans in, which enables Check, and presses it; the script counts two
and answers false; Bloom shows the Wrong screen with Try Again and Show Answer (§4.6). Try Again
keeps the two beans, and Bloom calls `removeWhatCheckShowed` (§4.7). The player adds one and
presses Check; Correct shows with a Next button (§4.5). Next calls `stopGame`, puts every bean back
in the heap (§4.10), and starts row 2: "6", `numeral-6`. After row 3, the page is finished (§4.11):
3 tasks played, the number answered right recorded. Next turns the page, and Play again starts row 1 again with a new score.
