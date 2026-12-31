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
`plans/design-as-second-tested.md`. That version's section numbers still hold; §2.8, §4.17 and
§4.18 were added after it.

John's decision after the mockups (`plans/later-rows-mockups.html`), that a task with its own
pictures or text is a page of its own, removed the parts by which a row had elements of its own.
The design as it was before that decision is kept as `plans/design-before-pages-decision.md`.
§2.3 and §4.19 are rewritten or new for it; other section numbers are unchanged. Later the same
day, §2.7 was rewritten to build on Bloom's own drag code, and the first principle (in §0),
§4.20 to §4.22 and §6 to §8 were added for John's scope from `activepresenter-features.md`.

## 0. How to read this

Each part says where it comes from:

- **[Agreed]**: John agreed to it.
- **[Decided by John]**: John chose it on 19 December 2026, from the first round of plans or from
  the form of eight questions about the second round (`requirements.md`, "Five more plans"), or
  from a later form or message of his that the part names.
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

**The first principle: a page without a script.** [Decided by John, 19 December 2026] "A game
without a script is better than a game with a script. Scripts are there for things that either we
have decided to not support directly or that are not reasonably going to be part of our standard
model of interactions. The goal is to make a declarative system that a human can put together by
dragging and dropping and clicking things." So every part of this design first asks whether the
Game tool can do it with a page setting or a marked element that a person sets by clicking, and
gives it to a script only when not. The table below goes through what the design gives a script
and says whether it could be a setting or a marked element instead. [Proposal, for each row]

| What the design gives a script | Could be a setting or a marked element? |
|---|---|
| Judging a finished answer (`isPlayersAnswerRight`) | Yes for pieces on targets, a choice marked right, words in order, a count on a target (§2.7, §6). No for a sum, a computed answer, or a grid drawn from numbers. |
| Showing the right answer (`showRightAnswer`) | Yes wherever Bloom judges: Bloom moves pieces to targets and marks the right choice, as Show Answer does today. |
| When Check is enabled (`host.enableCheckButton`) | Mostly: a setting "Check is enabled when a piece has been moved / a choice is selected / every target holds a piece". A script only for a rule outside those. |
| Judging each move at once (`playerMovedRight`, `playerMovedWrong`) | Yes for drops: a setting by which Bloom judges each drop by the key (§2.7). |
| An answer that is one move, on a page without Check (`playerAnsweredRight`, `playerAnsweredWrong`) | Yes: a setting "the first choice or drop is the answer" on a page without a Check button. |
| A limit on tries, Try Again, a shared score, where Next goes | Already settings (§2.1). They apply to the Game tool's own pages too, with controls in a collapsed "Advanced" part of the Game tool (§2.7, item 1; decided by John). |
| Extra points (`host.addPoints`) | No; a script's. |
| Going to a chosen page (`host.goToPage`) | Yes: Bloom's canvas elements already take a link to a page (`data-href`). |
| Playing a recording (`host.playRecordingOf`) | Mostly: `data-sound`, a text box played when tapped (drag pages already do this), and `playRecordingAtTaskStart`. |
| Numbers in a sentence (`host.writeNumber`) | Yes: slots (§2.4). |
| Reading and cutting the page's words (`readTextOf`, `cutText`) | Yes for putting words in order (Order Words) and for gaps that are targets (§2.8). A script's for anything else. |
| A typed answer (`doesTypedTextMatch`, `doesTypedNumberMatch`) | Yes: a box to type in, marked with its right answer, judged by Bloom. Not designed. |
| Things from a page of shared data (`host.findThings`) | Partly: a slot could show a thing's value; laying out a thing's pictures is a script's. |
| Tasks chosen while playing (`chooseNextTask`) | No; a script's. |
| Drawing from values (a sum's grid, a pile of notes) | No; a script's. |
| Memory across tasks and pages (`keepAcrossTasks`, saved records) | Partly: records shared by key can be set by a marked button and read by marked elements (§4.21). |
| Dragging of its own (`doesOwnDragging`) | No; for what is outside the model (§2.7, item 4; decided by John). |
| A judging-nothing page (`judgesAnswers: false`) | Yes: a page setting "this page has no answer", so a page of words to tap needs no script (§4.17). |

## 1. Where a game runs

1.1. A game page runs in the editor's Play tab and in bloom-player, with the same behavior.
In the editor only the page being edited is loaded, so Bloom fetches shared data (§2.5) from the
book's other pages; bloom-player has the whole book. [Agreed that scripts must run in
bloom-player; how is not designed.]

1.2. One page runs one script, which plays one task at a time. A page can hold many tasks
(§2.2), but only tasks that differ in their values, mostly numbers: the page's pictures, text,
recordings and video are the same in every task. A task that has its own pictures, text,
recordings or video is a page of its own, and such pages add to one score (§4.13, §4.19). A quiz
of several kinds of question is likewise several game pages, each with one script, that add to
one score, with ordinary pages between them for teaching. [Agreed for many tasks; Decided by John
for a quiz of several kinds of question, and, after the mockups, that a task with its own
pictures or text is its own page.]

1.3. On every tab other than Play, and wherever the script does not run (PDF, thumbnail), the page
shows as the author laid it out, with the first row's values in the slots (§2.4). Every element of
the page shows on the Start tab, so an author and a translator see everything that the page holds.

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
    // (§4.18). Absent: Bloom plays nothing at the start of a task. [Decided by John that a page
    // can name such an instruction; Open: a role as the way to name it.]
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

The table is for values, mostly numbers: the sums of an addition game, the amounts of a money
game. A row names no elements of the page that show only in its task, and Bloom has no way to
show one row's elements at a time. A task that needs its own pictures, text, recordings or video
is a page of its own (§1.2, §4.19). John: "The rows, the table of parameters that we are
allowing, is mostly for math. I'm not ruling it out for word work, but [...] once you start trying
to use that mechanism for things that involve pictures and text, then you get all wrapped up in
how will the user translate or record and so forth." [Decided by John]

```ts
type TaskRow = {
    // The task's values, by the names the script declares. A value is a number, a list of
    // numbers, true or false, the id of a page element, a list of such ids, or a thing's value
    // (§2.5). A row holds no text that a translator would translate. [Agreed in outline]
    // A page of one task whose script declares no values has one row with no values: values
    // is then {} or left out. [First round]
    values?: Record<string, number | number[] | boolean | string | string[]>;
    // Replaces the page's allowTriesPerTask for this row. [Decided by John]
    allowTries?: number;
    // The row stays in the author's table, unchecked, and is not played. [Decided by John]
    skip?: boolean;
};
```

The author edits the rows with "Edit Rounds..." in the Game tool, on a page whose
`data-game-script-uses` has `rounds` (`EditRoundsDialog.tsx`). On the screen a row is a **round**, a word
that fits every game, where "question" does not fit filling a bowl or paying an amount. The script's
optional export `describeRounds()` gives the headings of the columns, the limits of the numbers and the
choices (`RoundsDescription` in `gameRounds.ts`). A value for the whole page, such as
the notes in a pocket, is no part of a row and has no place in this dialog. [Agreed in outline]

2.3. **Naming an element of the page.** [Proposal] An element that a value or the script must
name (the right option, a label in a sequence) carries `data-game-element-id="<id>"`, unique on its
page. A value of kind `elementId` or `elementIds` (§3.1) holds such ids. The id decides nothing
about whether the element shows: every element of the page shows in every task. When a task
starts, Bloom starts each video element of the page from its beginning (§4.2). [Decided by John,
after the mockups: a row names no elements that show only in its task. The earlier proposal, by
which a row listed such elements in `showElements`, is in `plans/design-before-pages-decision.md`.]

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

2.7. **Drag and drop.** [Decided by John, 19 December 2026, on the decision form about this
section: items 1 to 4 below, with the controls of items 1 and 3 in a collapsed "Advanced" part of
the Game tool. The section replaces the earlier sentence "Bloom's own
drag-game code does not run on a page with `data-game-script`; the script does the dragging", which
nobody asked John about and which all eight plans assumed; that text is kept in
`plans/design-before-pages-decision.md`.] Bloom's Game tool has had drag games for about a year,
and their code is bloom-player's `src/shared/dragActivityRuntime.ts`. Bloom uses the copy in the
bloom-player package it installs (`src/BloomBrowserUI/node_modules/bloom-player`, version
2.23.0-alpha.9 in this worktree), imported from `"bloom-player"`. A drag question should get as
much as it can from that code and from settings and marked elements, and use a script only where
those cannot do it (the first principle in `requirements.md`).

*What a drag game page gets today, with no script.* On a page whose `data-activity` starts with
`drag-` (Drag Images to Targets, Drag Images to Words, Drag Sound to Word, Drag Letters to
Targets, Order Words, Custom Game), `prepareActivity` makes play work:

- **The key.** A piece carries `data-draggable-id="<id>"`, and its target carries
  `data-target-of="<id>"`. The author sets both without seeing them: the canvas element menu's
  "Draggable" command gives the element a new id and makes a target for it beside it
  (`toggleDraggability` and `makeTargetForDraggable`), and "Part of the right answer" removes or
  adds the target (`togglePartOfRightAnswer`). A piece without a target is a distractor.
- **Following the pointer.** Pointer events with pointer capture, scaled to the page's zoom, so a
  mouse and a finger both work; `touch-action: none` on each piece. A piece plays its own recording
  when it is grabbed. Images on the page are made not draggable by the browser.
- **Snapping and going back.** A piece let go within 50 page pixels of any target's centre snaps
  to that target's centre (to any target, not only its own) and gets `bloom-draggedToTarget`. Let
  go anywhere else, it goes back to where the author put it. A piece dropped on a target that
  already holds one sends the earlier piece back, so a target holds one piece.
- **What Check compares.** Every piece that has a target must sit centred on it, within 0.6
  pixels, or another text piece with the same visible text must sit there. Pieces without a target
  are not checked. Order Words compares the order of the words with the sentence. Check reports
  one task, right or wrong, to bloom-player's score.
- **Order Words.** A text box marked `drag-item-order-sentence` is cut at each space, the words are
  shuffled into a row of tiles, and the player drags a word to a new place in the row, where the
  words between move aside (an insert, animated).
- **Try Again and Show Answer.** Try Again puts every piece back where the author put it. Show
  Answer moves each piece that has a target onto it and writes each sentence in order.
- **Sounds and settings.** `data-correct-sound` and `data-wrong-sound` (or `none`), `data-sound`
  on any element (played when it is tapped), "Show targets during play"
  (`data-show-targets-during-play`), "Show answers in targets"
  (`data-show-answers-in-targets`, which copies each piece's content into its target as a shadow)
  and "Targets the same size" (`data-same-size`).
- **What it does not do.** A target never holds more than one piece. Two picture pieces with the
  same id cannot both be right: the second has nowhere to go. Check compares positions only, never
  a count or a sum. Every target takes every piece. A piece cannot stay where it is dropped away
  from a target. Nothing tells other code that a piece was dropped, so no move can be judged at
  once. Pieces that code adds after `prepareActivity` has run are not draggable.

*What holds on a scripted page today.* The hook (`gamePlayMode.ts`, `preparePageForPlay`) calls
`prepareActivity` on every game page before it starts the script, so every element with
`data-draggable-id` on a scripted page is already dragged by Bloom's code. The hook then takes
over the Check, Try Again and Show Answer buttons (`handleScriptedGameButtonClick`, listening in
the capture phase so that `performCheck` never runs). The two example scripts
(`example-fillTheBowl.js`, `example-findMouseABed.js` in `.claude/skills/make-bloom-game`) give
their pieces `data-game-role` and no `data-draggable-id`, so Bloom's code leaves them alone, and
they handle the pointer themselves. Neither their comments, `SKILL.md`, nor the two sessions that
wrote them give a reason. What the code shows is that Bloom's dragging could not have done either
game: the bowl takes up to ten beans and is judged by their number, and Mouse is judged the moment
it is dropped on one of several places.

*What John decided.*

1. **With no script.** [Decided by John] Every page setting of §2.1 that is not about a script
   (`allowTriesPerTask`, `tryAgainKeepsPlayersWork`, `addScoreTo`, `keepPlayerOnPageUntilFinished`,
   `goToPageWhenFinished`, `offerShowAnswer`) applies to the Game tool's own pages too, its drag
   pages and its Multiple Choice pages, with a control in the Game tool. The controls sit in a new
   "Advanced" part of the Game tool that is collapsed until the author opens it. [Decided by John
   again on the form of four questions (`requirements.md`, "Five more plans"): one set of page
   settings serves every game page of the Game tool, with or without a script, and a game page of a
   book that exists today, which sets none of them, keeps playing as it does today. The project is
   therefore a design for the Game tool, in which a script is one part.] A drag question that
   today's page types can play then needs no script.
   The additions in 3 below are marked elements and settings, so that they too need no script.
2. **On a scripted page, Bloom's dragging runs as on any drag game page.** [Decided by John] The script's pieces and
   targets carry `data-draggable-id` and `data-target-of`, and Bloom drags, snaps, sends back,
   shows the answer and resets them as above. What a script adds:
   - *Pieces and targets it makes.* A script that draws tiles or drop places from the row's values
     (the digits of a sum) gives them the two attributes and then calls `host.prepareDraggables()`,
     which makes Bloom read the page's pieces and targets again. bloom-player: `prepareActivity`'s
     part that records targets and pieces and adds the pointer listeners becomes a function that can
     be called again.
   - *Hearing about a drop.* `PlayingTask` (§3.2) may have `pieceWasDropped(piece, target)`. Bloom
     calls it when a drop has settled, with the target the piece snapped to, or `undefined` when it
     went back; for Order Words, with the word and its sentence. The script can judge the move at
     once (`playerMovedRight`, `playerMovedWrong`, or `playerAnsweredRight` and `playerAnsweredWrong`
     on a page without Check, §4.0). If it returns `false`, Bloom sends the piece back. bloom-player:
     `stopDrag` and `stopDragWordInSentence` call a listener that the host sets, as `setReportScore`
     already lets the host set where scores go.
   - *Judging.* A script that gives no `isPlayersAnswerRight` on a page with a Check button gets
     Bloom's own check (the pieces on their targets, the sentences in order).
     `host.findPiecesOn(target)` returns the pieces that sit on a target, for a script that judges
     a drop or a count itself.
3. **What Bloom's code does not do today, as marked elements.** [Decided by John] Each is an
   attribute that the Game tool sets from a control, so it needs no script; a script may set it
   too, and bloom-player's drag code carries it out. [Decided by John again on the form of four
   questions.] The controls sit in the collapsed "Advanced" part of the Game tool (item 1). [Open: John
   may decide to hide these controls altogether, leaving the attributes for scripts to set.]
   - *A target that holds several pieces:* `data-target-holds="<n>"` (or `any`). A piece dropped
     on it goes to the next free place inside it, in rows, and sends no earlier piece back.
     bloom-player: `elementDrag` snaps to a free place inside such a target rather than its centre,
     and `stopDrag` does not send the earlier piece back from it.
   - *A count in place of a position:* on such a target, `data-target-count="<n>"` makes Check
     compare the number of pieces whose `data-draggable-id` matches its `data-target-of` with n
     (the bean game: the bowl takes "bean", and the count comes from the row through a slot-like
     rule, `data-game-value="count"` on the target). A sum (the money game) is the script's to
     judge with `host.findPiecesOn`. bloom-player: `checkDraggables` counts for such a target
     instead of calling `rightPosition`.
   - *Which pieces a target accepts:* `data-target-accepts="<id> <id> ..."`. A piece snaps only to
     a target that accepts its id (the hats question: only Cat's hats onto Cat's head). bloom-player:
     `elementDrag` skips targets that do not accept the piece.
   - *A piece that stays where it is dropped:* `data-drop-anywhere` on the piece, for sorting a pile
     with no targets (the money game's level 1). bloom-player: `stopDrag` leaves such a piece where
     it is let go.
4. **A script that wants all of the dragging to itself** [Decided by John] gives its pieces no `data-draggable-id`,
   as the two examples do, and declares `doesOwnDragging: true` in `declareWhatGameNeeds`. Bloom
   then refuses to play the page if any element carries `data-draggable-id`, so that an author who
   turns on "Draggable" for an element is told rather than seeing two kinds of dragging fight.
   This is for interactions outside the model, such as Mouse, which travels to a place that is
   tapped and wiggles until first moved.

A row may still name pieces in a value of kind `elementIds` (§3.1), for a key that the script
works out from the row.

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
    // Bloom calls this at the start of every task (§4.2), after it has filled the slots. The
    // script plays this one task; it knows nothing about the sequence of tasks. It returns the
    // functions Bloom calls during the task. [Proposal, from the code's startGame(page, host)]
    // It has no argument for a row's elements, because a row has none (§2.2). [Decided by John,
    // after the mockups]
    startGame(page: HTMLElement, host: GameHost, task: TaskValues): PlayingTask;
    // On a page with takeTasksFrom "script", Bloom calls this before each task instead of reading
    // a row. It returns the next task's values, or undefined when the page is finished.
    // [Agreed that values chosen at run time are required; Open how]
    chooseNextTask?(host: GameHost): TaskValues | undefined;
}

// The values of one task, by the names the script declared.
type TaskValues = Record<string, number | number[] | boolean | string | string[]>;

// "elementIds" is a list of data-game-element-id values. [First round]
// "choice" is one of the choices that describeRounds offers (§2.2), and "choices" is a list of them.
type ValueKind =
    | "number" | "numbers" | "boolean" | "elementId" | "elementIds" | "choice" | "choices" | "thingValue";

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
    // true: the script drags its own pieces, and no element of the page may carry
    // data-draggable-id (§2.7, item 4). Default false. [Decided by John]
    doesOwnDragging?: boolean;
};
```

3.2. **What `startGame` returns.**

```ts
type PlayingTask = {
    // On a page with a Check button: Bloom calls this when the player presses Check, which the
    // player can do only while the script has enabled it (§4.4). It answers whether the player's
    // finished answer is right. It may return a promise, so the game can show its working first
    // (the bean game counts its beans). Required when canPlayWithCheckButton.
    // A wrong answer may be given as { isRight: false, wrongAnswer: "<id>" } to say which wrong
    // answer it was (§4.22).
    isPlayersAnswerRight?: () =>
        | boolean
        | { isRight: boolean; wrongAnswer?: string }
        | Promise<boolean | { isRight: boolean; wrongAnswer?: string }>;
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
    // Bloom calls this when a drop by its own dragging has settled (§2.7): the piece, and the
    // target it snapped to, or undefined when it went back. Returning false sends the piece back.
    // [Decided by John]
    pieceWasDropped?: (piece: HTMLElement, target: HTMLElement | undefined) => boolean | void;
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
    // `wrongAnswer`, if given, says which wrong answer the player gave: the data-game-element-id
    // or data-draggable-id of the choice or piece. Bloom then shows only the Wrong tab elements
    // marked for that answer, beside the unmarked ones (§4.22). [In scope by John's decision; the
    // design is proposed]
    playerAnsweredWrong(wrongAnswer?: string): void;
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

    // --- Dragging (§2.7) [Decided by John] ---
    // Makes Bloom read the page's pieces (data-draggable-id) and targets (data-target-of) again,
    // after the script has added or changed some.
    prepareDraggables(): void;
    // The pieces that sit on a target now.
    findPiecesOn(target: HTMLElement): HTMLElement[];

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
    // A record that every page of the book shares under `key`, such as the level or the language
    // that the player chose once (§4.21). undefined until a page saves it. [In scope by John's
    // decision; the design is proposed]
    readBookRecord(key: string): string | number | boolean | undefined;
    saveBookRecord(key: string, value: string | number | boolean): void;

    // --- The score (§4.13, §4.20) [In scope by John's decision; the design is proposed] ---
    // The score that this page adds to (addScoreTo), or this page's own score when it names none,
    // as it stands now, for this person.
    readScore(): {
        tasksPlayed: number;
        tasksRight: number;
        points: number;
        pagesFinished: number; // of the pages of the score
        pagesOfScore: number;
    };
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
3. starts the page's videos from their beginning (§2.3);
4. shows the Check button, disabled, if `showCheckButton`, and no other button;
5. calls `startGame(page, host, values)`;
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
  progress and the shared score (§4.13). [Decided by John] Which pages of a score show Play
  again, and which page the player then sees, are proposed in §4.19.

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
kept per person. There is no report page, pass mark or review. Since a task with its own
pictures or text is a page of its own (§1.2), most quizzes are such a set of pages; §4.19 says
what the set needs. [Open: where that score shows; §4.19 proposes an answer.]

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
6), Bloom plays the recording of the text box with that role, such as the instruction "Drag the correct words in the blanks to complete the sentences." A new recording, from
the script or from this setting, stops the one playing. A tap on an element with `data-sound`
plays its sound as on any page. [Open: whether the player can replay the instruction without a
script, by tapping its text box.]

4.18b. **The game is a thing of its own, which pages refer to.** [Agreed with John, 30 December 2026] The book owns its
pages and its games. A page names its game (`data-game`). The game has its name, script, theme and settings, and owns its
levels; a level owns its rounds, and knows nothing of pages. A button names the level that it starts on a page, and a page names
the one that it plays when no button has. A game names its script and its theme, so two games
can share one. A game without pages goes when the book is next opened (not at once, because of Undo). Where this document says
that the page has the script, the table of tasks or one of those settings, that is how a page starts and how older books are:
Bloom moves them into a game when it reads the book (`GamesOfBook.cs`), and bloom-player reads both forms.
`assistant-skills/skills/games-scripted/game-record.md` has the format.

4.18a. **Scoring, and values that a page shows.** [Agreed with John, 30 December 2026]
- *What earns a point is a rule of the game*, the page setting `scoring`: a right answer on any try (the default, and
  what older games do), only on the first try, or fewer points for each try. A script can score by itself
  (`scoresItself`). It is on each page until a game has a place of its own for what its pages share.
- *The record is apart from the score.* `TaskRecord` holds what the player did in each round: wrong tries, wrong answers,
  time. The score is made from it to encourage the player. A report to a platform for results would be made from the record,
  and need not agree with the score. Each round has an `id` for that. Nothing is sent anywhere yet.
- *A value has a name, and a page shows it* as text, by its name in braces, or as a repeated picture (`data-repeat`,
  `data-repeat-of`). The names are the score's, the round's, those of the values in the table, and the script's own
  (`gameValues.ts` in bloom-player). A page after the game shows the score of the game played last.
- *Recordings:* a text would be recorded in pieces around its values, and each value would bring its own recording. Not built.

4.19. **Pages that add to one score.** [Decided by John: a task with its own pictures, text,
recordings or video is a page of its own, and the pages add to one score. Everything below in
this section is proposed, not decided.] The pages whose settings name one `addScoreTo` are the
*pages of that score*; in Cat and Dog and the Hats they are the hats page, the three question pages
and the words page. Ordinary pages may stand between them. Because each question is now a page,
what the first rows of a page did for its questions must now work across pages.

```ts
// Settings that belong to all the pages of one score. Each page of the score carries them in its
// data-game-settings, and Bloom keeps them the same on every page of the score (see "Keeping the
// pages the same" below), so that a page copied into another book still has them. [Proposal]
type SettingsOfScore = {
    // Play the game pages of the score in a random order. The pages are shuffled among their own
    // places in the book; ordinary pages between them stay where they are. Default false.
    shufflePagesOfScore?: boolean;
    // Play only this many of the score's game pages, the first ones in the order played (after
    // any shuffle), then go on past the last page of the score. Absent: play them all.
    stopAfterPagesOfScore?: number;
};

// What Bloom keeps per person for each score, beside each page's own SavedPageProgress (§4.12).
type SavedScoreProgress = {
    pageOrder: string[];   // the ids of the score's game pages, in the order they are played
    pagesFinished: number; // how many of them are finished
};
```

- **Shuffling the order of the pages.** The games that drew their questions at random (Cat and
  Dog's four pool slides, the Tables of Multiplication pools) now draw pages. When the player
  reaches the first page of the score in the book, Bloom draws an order of its game pages and
  saves it in `SavedScoreProgress.pageOrder`. From then on, turning forward from a page of the
  score (Next on a finished page, or bloom-player's page turn) goes to the next page in that
  order, and turning forward from the last goes to the page after the score's last page in the
  book. Turning back follows the same order backwards. The editor shows the pages in book order.
  [Open: whether a score can shuffle only some of its pages. Cat and Dog and the Hats keeps its
  hats page first and draws the other four questions in a random order.]
- **Stopping after N pages.** With `stopAfterPagesOfScore`, the order holds all the pages but the
  player plays only the first N; the rest are skipped by page turns and add nothing to the score.
  This replaces drawing N of M slides from a pool, when each slide has its own pictures or text.
  `stopAfterTasks` (§2.1) still stops within a page's rows.
- **What repeats on every page, and how an author keeps it the same.** Each page of the score
  carries the same script (one file in the book, named by each page's `data-game-script`), the
  same settings of the score, its own copy of the background or other shared pictures, of the
  instruction, and of the Correct and Wrong tabs with their sounds.
  - The settings of the score are shown in the Game tool on any page of the score, under the
    score's name, and changing one there changes it on every page of the score.
  - The Correct and Wrong tabs: when the author or a translator changes the Correct or Wrong tab of
    one page of the score and leaves the page, Bloom copies that tab's elements and the page's
    result sounds to every other page of the score, so a translator translates "Correct!" once.
    [Alternative: the result screens live on one page of the score, or on a page of shared data
    (`cat-and-dog-hats.md` §6.5), and the other pages show them.] [Open: John asked to discuss this
    first, with a mockup, and to consider whether a result screen is a page of its own in Bloom.
    `plans/result-screens.md` and `plans/result-screens-mockups.html` work through the courses.]
  - Text that several pages show, such as an instruction, carries one `data-book` key on every
    page, so that Bloom keeps the copies the same as it does for the book's title. [To check:
    whether `data-book` works for a key that a game page invents.]
  - Pictures such as a background are copied with the page and are not kept the same; an author
    who replaces one replaces it on each page.
- **Making the next page of the set.** The author duplicates a page of the score with Bloom's
  Duplicate Page. The copy keeps the script, the settings and `addScoreTo`, so it joins the score,
  and the author changes its question's pictures and text. The Game tool on a page of a score
  shows which page of how many it is ("Page 2 of 5 of the score cat-and-dog-hats") and a button
  that does the same as Duplicate Page and puts the copy after the score's last page. A page
  added from a template page joins a score only when the author names the score.
- **Play again across the set.** A page of the score that finishes before the last page in the
  order shows Next only. The page that finishes the score shows Next and Play again; Play again
  clears the saved progress of every page of the score and the shared score (§4.11), draws a new
  order if `shufflePagesOfScore`, and turns to the first page in that order.
- **Keeping the player on the page until finished, across the set.**
  `keepPlayerOnPageUntilFinished` is a setting of the score, the same on all its pages. It keeps
  the player on each page of the score until that page is finished, and on a finished page lets
  the player turn only forward in the order, so a score cannot be left half played by paging
  past it.
- **Memory across the pages of a score.** The object from `host.keepAcrossTasks()` (§3.3) is
  shared by all the pages of one score while the player stays among them, so a page can show what
  an earlier page earned (Market Game's produce on the table, one word per page).
- **Where the score shows.** While a page of the score is open, bloom-player shows in its own
  controls how far the player is ("3 of 5") and the score so far (tasks right of tasks played).
  On the page that finishes the score, the last result screen shows the same line. There is no
  report page (§4.13). [Alternative: the score is kept and shown nowhere in the first version.]

4.20. **Results in bloom-player's statistics.** [In scope by John's decision; the design is
proposed.] What bloom-player does today (`src/page-api.ts`, `src/activities/activityManager.ts`
and `src/externalContext.ts` in BloomBooks/bloom-player):

- Each activity page carries `data-analyticscategories`. The Games template sets `drag-game` on its
  drag pages and `multiple-choice` on its choice pages; Bloom's comprehension question pages carry
  `comprehension`, which is special for compatibility with older readers.
- When a book loads, bloom-player groups its pages by that category
  (`collectActivityContextForBook`). A page reports `(possiblePoints, actualPoints)` through
  `reportScoreForCurrentPage`; only the first report from each page counts, later tries are not
  sent. A drag or choice page reports 1 possible, 1 or 0 actual on Check.
- When every page of a category has reported, bloom-player sends one analytics event named by the
  category, with `possiblePoints`, `actualPoints` and `percentRight` summed over those pages
  (`reportAnalytics`): to its own analytics when it runs on its own, or as a `sendAnalytics`
  message to the program that hosts it (Bloom Reader, an app) otherwise. bloom-player also counts a
  book's comprehension pages (`questionCount`). This is the score for comprehension questions that
  customers see in Bloom's statistics.

For scripted pages and Game tool pages under this design:

- A game page reports once, when it is first finished (§4.11): `possiblePoints` the tasks played,
  `actualPoints` the tasks answered right on the first finish, with the points of `addPoints`
  sent beside them as `points`. Play again and later visits report nothing new, as bloom-player
  does today. A page that judges nothing (§4.17) carries no category and reports nothing. The
  editor's Play tab reports nothing.
- Pages that add to one score (§4.19) are reported together: bloom-player groups them by category
  and by `addScoreTo`, and sends one event when every page of the score that is played has
  reported (pages skipped by `stopAfterPagesOfScore` are not waited for), with the score's name
  as a property. bloom-player change: the grouping key becomes the category plus the score's
  name, and the wait skips pages that the score's order leaves out.
- The category of a game page stays the Game tool's (`drag-game`, `multiple-choice`) when it uses a
  page type, and is `game` on a page with a script. [Open: whether an author may mark a game page
  as `comprehension`, so that it counts with the book's comprehension questions.]

4.21. **Records that the pages of a book share.** [In scope by John's decision; the design is
proposed.] A record shared by key holds one small value (a string, a number, true or false) per
person and book, such as the level chosen on a menu page or the language chosen once.

- *Who writes it.* Any game page's script, with `host.saveBookRecord`; and, with no script, a
  canvas element marked `data-game-sets-record="<key>=<value>"`, which sets it when tapped (a
  level button that also links to its page). Elements marked `data-game-shows-when="<key>=<value>"`
  show only while the record has that value, on any page.
- *How long it lasts.* Like saved progress (§4.12): between sessions, per person (per device until
  bloom-player has profiles), until the book is deleted. Play again does not clear it. In the
  editor's Play tab it lasts until the book is closed.
- *How it differs.* `keepAcrossTasks` (§3.3) is an object in memory for one page, or one score's
  pages, while the player stays there, lost on leaving. `saveRecord` is per page. A book record
  is one value per key, saved, and seen by every page of the book.

4.22. **Wrong screen elements for one wrong answer.** [In scope by John's decision; the design is
proposed.] An element of the Wrong tab may carry `data-game-shows-for="<id>"`, the
`data-game-element-id` of a choice or the `data-draggable-id` of a piece. When the answer is wrong,
Bloom shows the Wrong tab's unmarked elements and those marked for the wrong answer given. With no
script, Bloom knows that answer: on a choice page, the choice selected; on a drag page, each piece
that sits on a target that is not its own. A script says it with `playerAnsweredWrong(wrongAnswer)`
or with `{ isRight: false, wrongAnswer }` from `isPlayersAnswerRight`. On the Wrong tab in the
editor every element shows, so each response should sit beside its choice (as `SKILL.md` of
make-bloom-game already advises for `data-game-place`, which this replaces).

## 5. Worked example: the bean game with three rows

The page "Put ⟨count⟩ beans in the bowl." with a bowl and a heap of twelve bean pictures, played
three times on one page. The three tasks differ only in a number, so they are rows of one page
(§2.2). If each task had its own picture (a numeral cut from the book's pictures, as an earlier
version of this example had), each would be a page of its own (§4.19).

Page div:

```html
<div class="bloom-page ..." data-game-script="fillTheBowl.js"
     data-game-settings='{"tryAgainKeepsPlayersWork": true}'
     data-game-tasks='[
        {"values": {"count": 3}},
        {"values": {"count": 6}},
        {"values": {"count": 9}}]'>
```

The bean game must say `tryAgainKeepsPlayersWork`, because a page that does not say gets a fresh
start (§4.7).

On the page: the sentence's text box, whose English text is `Put <span class="bloom-game-slot"
data-game-value="count"></span> beans in the bowl.`; the bowl (`data-game-role="bowl"`, §2.6);
twelve beans (`data-game-role="bean"`). The Correct and
Wrong tabs hold the template's result elements and the line "Count again." The page has no
`data-game-count`: the count is the row's.

Script outline:

- `declareWhatGameNeeds()` returns `{ expectTaskValues: { count: "number" }, useRoles: ["bowl",
  "bean"], canPlayWithCheckButton: true, canPlayWithoutCheckButton: false }`.
- `startGame(page, host, task)` finds the bowl and beans by `data-game-role`, sets
  up dragging, and returns the four functions below. It uses `task.count` where the code today
  reads `data-game-count`. It calls `host.enableCheckButton(true)` when the first bean lands in the
  bowl, and `host.enableCheckButton(false)` if the bowl is emptied again.
- `isPlayersAnswerRight()` counts the beans in the bowl one by one, lighting each, and resolves to
  whether there are `task.count`.
- `removeWhatCheckShowed()` takes the lights off.
- `showRightAnswer()` fills the bowl from the heap to `task.count` and counts.
- `stopGame()` clears timers and listeners.

Play: Bloom starts row 1: the slot reads "3", and the Check button shows,
disabled. The player puts two beans in, which enables Check, and presses it; the script counts two
and answers false; Bloom shows the Wrong screen with Try Again and Show Answer (§4.6). Try Again
keeps the two beans, and Bloom calls `removeWhatCheckShowed` (§4.7). The player adds one and
presses Check; Correct shows with a Next button (§4.5). Next calls `stopGame`, puts every bean back
in the heap (§4.10), and starts row 2: "6". After row 3, the page is finished (§4.11):
3 tasks played, the number answered right recorded. Next turns the page, and Play again starts row 1 again with a new score.

## 6. The common kinds of question as Game tool pages

[Decided by John, 19 December 2026, on the form of four questions (`requirements.md`, "Five more
plans"): the common kinds of question (drag to targets, choose one, true or false, put in order,
tap the spot) are page types and settings of the Game tool with no script, and shuffling the
options is a page setting. The table below and its details are proposed.] Counts of books are from the
ActivePresenter survey (`activepresenter-features.md`).

| Kind (books) | What the Game tool does today | What it lacks |
|---|---|---|
| Drag to targets (157) | Drag Images to Targets, Drag Images to Words, Drag Sound to Word, Drag Letters to Targets, Custom Game (§2.7) | A target that holds several, a count, which pieces a target accepts, a piece that stays where dropped (§2.7, item 3) |
| Choose one (97) | Multiple Choice with Text and with Pictures (on this branch only, from the BL-17472 prototype); on master, the older Choose Word from Image and Choose Image from Word, and the comprehension quiz page | Nothing for one right choice; choosing several is already a mode of Multiple Choice |
| True or false (72) | Multiple Choice with two text choices, "True" and "False", the author's words in each language | Nothing; a template page with the two choices ready would save typing |
| Put in order (44) | Order Words, for the words of one sentence | Putting pictures or separate boxes in order: today a drag page with targets in a row does it, one target per place; nothing more is needed |
| Tap the spot (15) | Multiple Choice, whose choices may be rectangles (`canBeGameChoice` in `buildCanvasElementControlRegistryContext.ts` lists them), placed over a picture | A rectangle that is invisible in play, so that the spot is not given away |

- **Shuffling the options** (152 books) becomes a Game tool setting, `shuffleOptions`: on a choice
  page, Bloom swaps the places of the choices at the start of each try of a task; on a drag page,
  it swaps the starting places of the pieces. Order Words already shuffles its words.
- **Where they live.** As today: the page types are pages of the Games template book
  (`src/content/templates/template books/Games/Games.html`), which the author adds with Add Page,
  and their settings are Game tool controls that write page attributes. A page uses one by being
  added from it; nothing names a script.
- **When a shipped script would be needed.** None of the five needs one. A kind would need one only
  if its judging cannot be said by marks on elements (a sum, a computed answer), and then it is not
  one of these five.

## 7. Accessibility (not designed)

[Tracked, not designed; John did not speak to it.] The design does not yet say how a player who
cannot see the page or cannot drag plays a game page: a keyboard way to choose and to move a piece,
what a screen reader reads for a piece and a target, and how the result is announced. Bloom's drag
code (§2.7) moves pieces with pointer events only. Because one copy of the drag code serves
every drag page, an addition there would serve them all.

## 8. Reporting to a learning management system (wanted, not designed)

[Wanted, by John: people would use it and do not only because Bloom does not offer it. Not
designed.] No surveyed book reports to a learning management system. What it would build on:

- the results of §4.20, which bloom-player already sends to the program that hosts it as
  `sendAnalytics` messages: a program that hosts bloom-player inside a course could pass them on,
  in the form that the course's system takes (SCORM and xAPI are the common standards);
- the score of §4.13 and §4.19 and the saved progress of §4.12, which give a result per person and
  per score;
- player profiles in bloom-player, which do not exist yet and which a learning management system
  would map to its own learners.

## 9. A game book in an older Bloom or an older bloom-player

9.1. **What Bloom does today for any feature.** `BookStorage.cs` keeps a list of features, each
with an XPath that finds it in a book and the first Bloom version and first bloom-player version
that support it (the drag games are there, needing bloom-player 2.0). When Bloom saves a book, it
writes the features it finds into the book's `FeatureRequirement` meta element. An older Bloom
refuses to open such a book ("requires a newer version"), and bloom-player refuses to show it
("This book uses the feature {feature} and requires a newer version of {host} to read it"). The
whole book is refused in both.

9.2. **In bloom-player, the book stays readable and only its games wait.** [Decided by John, 19
December 2026: he prefers that an older bloom-player lets the reader look at the book and either
not see its games at all, or see a message that the latest version of the app is needed to play
them.] So a game feature does not go into the book-wide `FeatureRequirement` for bloom-player.
[Proposal for how:]

- *Players already in use*, which know nothing of scripts or of the settings and marked elements of
  this design, behave as they do now and cannot be changed. A game page in such a player shows as
  the author laid it out (§1.3). So each game page carries a message, in a text box that Bloom puts
  on the page, saying that a newer version of the app is needed to play this game; it is visible
  unless the code that plays the page hides it. An old player shows it, a new one never does.
  [Open: whether the Check, Try Again and Show Answer buttons of such a page do anything in an old
  player, where the page also carries Bloom's drag attributes; not checked.] bloom-player's
  `skipActivities` option already leaves out pages with the class `bloom-interactive-page` when the
  program that hosts it asks, which a host could use to show no game pages at all.
- *From the first bloom-player that plays these games*, the requirement is per page: a game page
  says which level of the host's calls and which settings it needs (9.4), and a bloom-player that
  lacks one shows the message in place of the game. [Decided by John, 19 December 2026: the
  message, not leaving the page out.]

9.3. **Settings and marked elements need it as much as scripts.** An older bloom-player ignores an
attribute it does not know, and nothing fails: with `data-target-holds` ignored, the bean bowl
takes one bean and the page plays wrongly. So every new page setting and marked element of this
design (§2.1, §2.7 item 3, §4.21, §4.22) is listed with the version that first supports it, and a
test checks that every attribute the game code reads is on the list.

9.4. **A file beside each script.** [Proposal] An XPath can find that a page has a script, not which
host calls the script makes. So each script comes with a JSON file that Bloom reads without running
the script. It holds:

- the level of host calls the script needs, as one number, which Bloom maps to the first Bloom and
  bloom-player versions that have it (a script author cannot be expected to know Bloom's version
  numbers);
- what `declareWhatGameNeeds` returns today that matters before play: the values a page must
  supply, the roles, `doesOwnDragging`. The editor can then check a page, and the Game tool show
  what it needs, without running the script;
- the game's own version number. A book carries its own copy of the script, so books never
  disagree about what they play. The number is for Bloom offering a newer copy to a book, for a
  newer version reading records an older one saved for a person (§4.12, §4.21), and for two pages
  of one book that use different versions of one script. [Open: which of these the first version
  needs.]

9.5. **An older Bloom editor refuses the book.** [Decided by John, 19 December 2026] Game features
go into the book-wide `FeatureRequirement` for Bloom as for any other feature, so an older Bloom
refuses to open a game book that needs a newer one.

9.6. **Open.**

- Books made outside Bloom (the make-bloom-game skill): the requirements are written when Bloom
  saves the book. Whether such a book must be saved in Bloom before it is shared, or the skill
  writes them itself. [Set aside by John, 19 December 2026, as part of a larger question for
  another day: whether an AI that makes a game works alone from a specification and a validator,
  or works hand in hand with a running Bloom.]
