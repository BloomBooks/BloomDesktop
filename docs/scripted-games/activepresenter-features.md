# What ActivePresenter offers that the scripted-games design lacks

243 of the 247 HTML5 activity books on Bloom Library were made with ActivePresenter, by Atomi
Systems. The surveys so far read what particular authors built with it. This file looks at the
tool itself: what it offers an author of interactive content, whether `design.md` and
`requirements.md` cover each feature, and which missing features matter for Bloom's books. Nothing
here is decided. Written 19 December 2026.

## How this was found, and what is evidence

- **What ActivePresenter offers** comes from Atomi Systems' own tutorial and feature pages, read on
  19 December 2026. Each row of the table cites its page. The current release is
  ActivePresenter 10.7.0 (18 November 2026, https://atomisystems.com/download/). The 10.7 user
  manual (https://cdn.atomisystems.com/apdownloads/ActivePresenter10_UserManual_en.pdf) was too
  large to fetch, so the full lists of system variables, events and JavaScript calls were not
  read. A few facts came only from search-result text of a page; the table marks them "(snippet)".
- **How many Bloom Library books use a feature** is counted from the books themselves. I
  downloaded the `rlprez.js` of every widget folder of the 243 ActivePresenter books (542
  folders, 462 distinct files), converted each with `widget-survey/work/tojson.py`, and counted
  the objects, question types, actions, events and timeline effects in them, decoding the codes
  from `player/rlplayer.js` 10.1. A book counts as using a feature when any of its widgets does.
  The exports are from ActivePresenter 7 (1 book), 8 (77), 9 (118) and 10 (58); a book can hold
  several.
- **Two limits on the counts.** First, a feature that a template carries counts even if the
  player never sees it: the Timeout feedback layer is in 141 books, yet no question in any book
  has a time limit. Second, the counts say what was built, not what readers needed.
- **What is my judgment:** every "Importance" cell and the choice and order of the important
  features below. Bloom's setting, as the brief gives it: books for new readers in minority
  languages, translated by others, played in bloom-player on phones and offline, and made by
  authors with an AI's help.

## The important features that the design lacks

Seven features, most important first by my judgment.

### 1. Drag and drop that Bloom carries out for a script

**What ActivePresenter offers.** Dragging is built into the tool, not written per activity. In
a Drag-n-Drop Question, each object is a Drag Source or a Drop Target. A target's Accept List
says which sources it takes and which of them are correct. "Accepts" limits how many sources a
target holds; when it is full, it rejects the next source or replaces the last one. Snap Behavior
places a dropped source (Absolute or Tile, with a Direction), and a source dropped outside any
target goes back (Revert). Targets have On Accept, On Reject and On Drag Out events
(https://atomisystems.com/tutorials/activepresenter-10/how-to-create-drag-n-drop-questions-in-activepresenter-10/,
https://atomisystems.com/tutorials/activepresenter-10/how-to-work-with-drop-area-objects-in-activepresenter-10/).

**Evidence.** Dragging is the most used interaction on Bloom Library: 177 of 243 books have
drag objects, and 157 have a Drag-n-Drop Question. 70 books use On Accept, 19 On Reject and 11
On Drag Out.

**What the design has.** §2.7 puts a drag question's key on the page (`data-draggable-id`,
`data-target-of`) and says that "Bloom's own drag-game code does not run on a page with
`data-game-script`; the script does the dragging". So every script that drags writes its own
dragging, dropping, snapping and sending back. The table of what authors built has one part of
this ("A target that accepts only some tiles"). Nobody has raised the dragging itself.

**Correction (19 December 2026).** The paragraph above describes the design, not Bloom. Bloom
already has drag and drop that it carries out itself: the Game tool's drag page types (Drag
Images to Targets, Drag Images to Words, Drag Sound to Word, Drag Letters to Targets, Order
Words, Custom Game) are played by bloom-player's `dragActivityRuntime.ts`, with no script. An
author makes an element draggable and gives it a target from the canvas element menu; in play a
piece follows the pointer or a finger, snaps to a target within 50 page pixels, goes back when let
go elsewhere, sends back a piece already on that target, and plays its recording when grabbed;
Check compares positions; Order Words cuts a sentence into words that the player reorders. Even
the hook on this branch already runs that code on a scripted page, before the script starts. What
Bloom lacks against ActivePresenter is a target that holds several pieces, an accept list, a drop
event that other code can hear, and a piece that stays where it is dropped. `design.md` §2.7 now
proposes building on Bloom's code with those as marked elements, so this gap is smaller than item
1 says.

**Why it matters here (judgment).** Dragging on a phone is where hand-written code goes wrong:
touch and mouse events, a page that bloom-player scales, a tile dropped half on a target, two
tiles in one target. An AI that writes each game afresh will get these wrong in different ways in
different books, and nobody reads a book's script (`requirements.md`, Principles). Bloom already
has this code for its drag games (`dragActivityRuntime.ts` in bloom-player).

**Smallest addition.** A host call that makes the elements of a role draggable onto the
elements of another role, carried out by Bloom's drag code: snapping into the target, sending a
tile back when it lands on no target, how many tiles a target holds, and which tiles it accepts
at all. The script is told of each drop and still judges the answer.

### 2. Results that reach Bloom's analytics

**What ActivePresenter offers.** Results leave the device: SCORM 1.2 and 2004, xAPI and cmi5
packages report to a learning management system, and the HTML5 export's Reporting tab sends the
results as XML or JSON to an HTTP address. Each question has a Report ID
(https://atomisystems.com/tutorials/activepresenter-10/export-projects-to-scorm-packages-in-activepresenter-10/,
https://atomisystems.com/tutorials/activepresenter-10/how-to-set-scores-and-report-for-questions-in-activepresenter-10/).

**Evidence.** No Bloom Library export reports to a learning management system (`options.lms` is
false in all 462). Three exports have a report method other than the default; I did not decode
which. ActivePresenter's own reporting therefore does not reach Bloom's readers at all.

**What the design has.** §4.12 keeps progress on the device and §4.13 sums a score across
pages, but neither sends anything off the device. The design never mentions analytics.

**Why it matters here (judgment).** Bloom already has the channel that ActivePresenter's
reporting stands for. bloom-player's activities call `reportScoreForCurrentPage` with possible
points, actual points and an `analyticsCategory`, group pages with `pagesToGroupForAnalytics`,
and post `sendAnalytics` to the host (Bloom Reader), which is how projects learn whether readers
answered the comprehension questions. A scripted game that does not report the same way is
invisible to the programs that pay for the books. Nobody has noticed this gap.

**Smallest addition.** Bloom reports each finished game page to bloom-player's analytics as its
built-in activities do: tasks played, tasks right and points, with an analytics category that
the page names, and pages that share an `addScoreTo` reported as one group. The script does
nothing new.

### 3. Accessibility: keyboard, screen readers and focus

**What ActivePresenter offers.** Tab Order (Focusable Only, Auto, Specific Value, None), an
accessibility text on each object that screen readers read, activation by Tab and Enter as by
a click, and an "Enable Visual Focus Indicator" export option
(https://cdn.atomisystems.com/tutorials/activepresenter-10/how-to-use-tab-order-in-activepresenter-10/).

**Evidence.** One export of 462 turns on the focus indicator. I did not count accessibility
texts. The surveyed authors did not ask for this.

**What the design has.** Nothing. The design never mentions the keyboard, screen readers or
focus, and nobody has raised it.

**Why it matters here (judgment).** The evidence of demand is thin, so this rests on Bloom's
own commitments: Bloom checks books for accessibility and publishes accessible ePUBs, and
bloom-player is used by players who cannot see the page or cannot drag. Bloom's own Check, Try
Again, Show Answer, Next and Play again buttons are Bloom's to make accessible; the script's
tiles and targets are not, and an AI will not add it unasked.

**Smallest addition.** A requirement that Bloom's buttons and result screens can be reached
and read without a pointer; that the drag service of item 1 offers a keyboard way to move a tile;
and that the make-bloom-game skill tells the AI to give the elements a script makes a role and a
label. Whether a game page tells the player's screen reader that an answer was right or wrong
is a question to settle.

### 4. Ready-made scripts for the common kinds of question

**What ActivePresenter offers.** 13 question types that need no code: True/False, Multiple
Choice, Multiple Response, Fill in Text Entry, Fill in Text Entries, Fill in Blanks, Essay,
Sequence, Drag-n-Drop, Hotspot, Select in Dropdown, Select in Dropdowns and Rating Scale (Likert).
Each has Shuffle Answers, Attempts and Points as settings
(https://cdn.atomisystems.com/tutorials/activepresenter-10/overview-of-13-question-types-in-activepresenter-10/).

**Evidence.** 188 of 243 books have questions. By type: Drag-n-Drop 157, Multiple Choice 97,
True/False 72, Sequence 44, Hotspot Question 15, Multiple Response 11, Fill in Text Entries 4,
Fill in Blanks 2, Select in Dropdowns 1, and Essay and Rating Scale none. 152 books shuffle the
answers of some question.

**What the design has.** Every game page has a script. `requirements.md` ("Games grounded in
the book's own content") says that a script with no content can serve every book and ship with
Bloom, and asks how Bloom's older game pages give their results. Shuffling the options within a
task is left to each script (`findings-2.md`, smaller gaps). So the idea is noticed for word
games, and not planned for the plain question kinds that most books use.

**Why it matters here (judgment).** Five kinds (drag to targets, choose one, true or false, put in
order, tap the spot) cover nearly every question on Bloom Library. If an AI writes a new script for
each book, each book carries its own untested copy of the same game, and a fix reaches no book
already made.

**Smallest addition.** Bloom ships scripts for those five kinds, with whether to shuffle the
options as a page setting that Bloom passes in, so that a fresh start shuffles again and a resume
shows the same order. The make-bloom-game skill uses one of them when the game fits, and writes a
new script only when none does.

### 5. Feedback that depends on what the player answered

**What ActivePresenter offers.** Feedback messages attached to an object: Correct, Incorrect,
Incomplete, Timeout, Hint (on hover), Accept and Reject. Feedback layers for the whole slide can
be chosen by a variable, so a wrong answer can show a layer written for that answer
(https://atomisystems.com/tutorials/activepresenter-10/how-to-add-and-customize-feedback-messages-in-activepresenter-10/,
https://atomisystems.com/tutorials/activepresenter-10/how-to-work-with-feedback-layers-in-activepresenter-10/).

**Evidence.** 44 books have a Custom Feedback layer besides the template's Correct, Incorrect and
Try Again layers. I did not count per-object messages or hints. The Mouse game (one of the two
books built under the hook) shows a response written for the bed the player chose.

**What the design has.** One Wrong screen per page (§4.6, §4.9, decided by John for the screen
after the last try). How a script shows a response that depends on the wrong answer is not
designed: the Wrong tab's content is fixed, and `requirements.md` leaves open whether such a
script reports a wrong move or a wrong finished answer.

**Why it matters here (judgment).** A new reader who chose wrong learns more from "That is a
goat" than from a cross. Such responses are words, so they must live in text boxes that
translators reach, which rules out a script drawing them.

**Smallest addition.** Elements on the Wrong tab can carry a name, and `playerAnsweredWrong`
can take that name; Bloom then shows those elements of the Wrong screen and not the others. A hint
is left out: it needs hover or an extra button, and phones have no hover.

### 6. Values that last across the pages of a book

**What ActivePresenter offers.** User variables (Text, Number, True/False) that every slide
can read and set with Adjust Variable, test in conditions, and show inside text as `%VarName%`
(https://atomisystems.com/tutorials/activepresenter-10/what-is-variable-in-activepresenter-10/).

**Evidence.** 56 books have user variables and 40 books set them with Adjust Variable. Many are
the state of one question (the currency books' money on the table). Others carry a choice from one
slide to the rest: `LangChoice` and `Level` in the 15 currency books.

**What the design has.** `keepAcrossTasks` lives on one page while it is open. `readSavedRecord`
and `saveRecord` take a key, but §3.3 says the record is "for this page", so it is unclear whether
two pages can share one. A choice of language inside the game is in the table of what authors
built, as "Partly".

**Why it matters here (judgment).** A level, a language or a player's name chosen on one page
and used on the next is common in games and costs the design one sentence.

**Smallest addition.** A saved record with a key is shared by every page of the book that uses
that key.

### 7. A script that can read the score, and go to a page because of it

**What ActivePresenter offers.** System variables such as `apQuizScore`, `apQuizPassBool` and
`apReviewMode`, which conditions can test, and Go to Slide on any event, so a project can send a
player who failed back to the teaching slides
(https://atomisystems.com/tutorials/activepresenter-10/how-to-set-pass-fail-conditions-for-a-test-in-activepresenter-10/).
10.6 added a Scenario Editor for such branches, and 10.7 added a pass condition per section
(https://atomisystems.com/elearning/whats-new-in-activepresenter-10-6/,
https://atomisystems.com/tutorials/whats-new-in-activepresenter-10-7-features-updates/).

**Evidence.** 127 books use Go to Slide, mostly for menus and Next buttons; I did not separate the
ones that branch on a result. 26 books have a Report Item, and 12 use Review Presentation.

**What the design has.** `host.goToPage` and `goToPageWhenFinished` (decided by John), but no
call that reads a page's score or a shared score. `findings.md` (item 2) found this when it
asked for a report. The report, the pass mark and the review are in the table of what authors
built, and John decided against a report in the first version.

**Why it matters here (judgment).** This is the one call that would let a script, rather than
Bloom, build the report and the "go back and read again" that authors made, without Bloom
designing either.

**Smallest addition.** `host.readScore(scoreName?)` returns tasks played, tasks right and points
for this page or for a named shared score.

## The full table

"Books" is the number of the 243 ActivePresenter books on Bloom Library that use the feature, or
"–" where I did not count it. "Where the design stands" names the section of `design.md` (§) or
the part of `requirements.md`; "table" means a row of "What authors built on purpose that the
model does not cover yet". "Lacks, not noticed" means that no file of this design mentions it.

### Question types

| ActivePresenter feature | Source | Books | Where the design stands | Importance (judgment) |
|---|---|---|---|---|
| Drag-n-Drop Question | [overview][q13] | 157 | Covered by a script (§2.7); Bloom's dragging is not offered | High; see item 1 |
| Multiple Choice Question | [overview][q13] | 97 | Covered by a script; no ready-made one | High; see item 4 |
| True/False Question | [overview][q13] | 72 | Covered by a script | Medium; see item 4 |
| Sequence Question | [overview][q13] | 44 | Covered by a script; "put words in order" needs `cutText` (§2.8) | Medium; see item 4 |
| Hotspot Question (Oval, Rectangle, Touch Limit) | [hotspot][hot] | 15 | Covered by a script | Medium |
| Multiple Response Question | [overview][q13] | 11 | Covered by a script | Low |
| Fill in Text Entry / Text Entries | [text entry][te] | 4 | Covered: `doesTypedTextMatch`, `doesTypedNumberMatch` (§3.3, proposal) | Low: typing in a minority language on a phone is hard |
| Fill in Blanks (text entry, dropdown or drag-drop blanks) | [10.6][n106] | 2 | Covered: a gap in a sentence as a drop target (§2.8) | Medium for word games |
| Select in Dropdown(s) | [overview][q13] | 1 | Covered by a script | Low |
| Essay | [overview][q13] | 0 | Lacks, not noticed | Low: nobody reads it |
| Rating Scale (Likert), and Survey mode for any question | [scores][score] | 0 | Partly: a page that judges nothing (§4.17) records only a visit, not the answer | Low |
| Tracing Interaction and Tracing Question (10.5) | [what's new][new10] | 0 (newer than the books) | Covered by a script; nothing in the design | Medium: forming letters suits new readers, judgment only |
| Questions from CSV or GIFT files | [overview][q13] | – | Covered another way: an AI fills the rows | Low |

### Question settings

| ActivePresenter feature | Source | Books | Where the design stands | Importance (judgment) |
|---|---|---|---|---|
| Attempts per question | [scores][score] | 187 limit some question; 52 allow one try | Covered: `allowTriesPerTask` and a row's `allowTries` (§2.1, §2.2, decided) | High; done |
| Points per question | [scores][score] | 1 book gives more than 1 point | Covered: one point plus `addPoints` (§3.3) | Low |
| Partial scoring, and a penalty as negative points | [AP8 scores][score8] | – | Covered: `addPoints` may be negative (§3.3) | Low |
| Shuffle Answers | [scores][score] | 152 | Left to each script (`findings-2.md`, smaller gaps) | Medium; see item 4 |
| Timeout per question, and Total Max Time for a test | [scores][score], [pass/fail][pass] | 0 (no question has a time limit; Total Max Time is 0 in every export) | Lacks, not noticed | Low: a time limit works against new readers |
| What happens when attempts run out: objects disabled, Incorrect layer instead of Try Again | [layers][layers] | (all that limit tries) | Covered: §4.9; John decided one Wrong screen | Done |
| Report ID per question | [scores][score] | – | Lacks: Bloom records counts, not each answer | Low alone; see item 2 |

### Interaction objects

| ActivePresenter feature | Source | Books | Where the design stands | Importance (judgment) |
|---|---|---|---|---|
| Drag Source, Drop Target, Drop Area: Accept List, Accepts count, Reject or Replace the Last, Snap Behavior, Revert | [drag][dnd], [drop area][drop] | 177 drag; 70 On Accept | Script does it (§2.7); "a target that accepts only some tiles" is in the table | High; item 1 |
| Button | [interactions][inter] | (all) | Bloom's own buttons (§4.15); a script's buttons are DOM | Done |
| Radio Button, Checkbox | [interactions][inter] | 125 radio, 11 check box | Covered by a script | Low |
| Mouse Click, Key Stroke | [interactions][inter] | hotspot 15, key stroke 2 | Covered by a script | Low |
| Text Entry (Case Sensitive, list of Correct Values, Text or Numeric, Value Range) | [text entry][te] | 5 | Covered in part: §3.3 compares one right text, ignoring capitals and accents; no range | Low |
| Dropdown | [interactions][inter] | 10 | Covered by a script | Low |
| Slider (Min, Max, Step, a variable) | [slider][slider] | 2 | Covered by a script | Low |
| Animated Timer (up or down, digits or bar; Start/Pause/Stop Timer) | [timer][timer] | 5 (the Kreung "Stopwatch") | Covered by a script | Low |
| Web Object, Zoom-n-Pan | [interactions][inter] | YouTube 1 | Lacks, not noticed | Low: offline |

### Events, actions, conditions, variables and states

| ActivePresenter feature | Source | Books | Where the design stands | Importance (judgment) |
|---|---|---|---|---|
| Events: On Click, On Correct, On Incorrect, On Incomplete, On Accept, On Reject, On Drag Out, On Timeout, On Change, On Load | [events][ev8], [drop area][drop] | click all; correct/incorrect 186; incomplete 180 | Covered another way: the script handles DOM events; Bloom's reports (§4.0 to §4.6) stand for On Correct and On Incorrect | Done |
| Actions without code: Show/Hide, Go to Slide, Play Audio, Adjust Variable, Change Object State, Submit, Clear User Input, Start/Pause Timeline | [advanced actions][adv] | Play Audio 195, Go to Slide 127, Change Object State 38, Clear User Input 19 | Covered another way: the script does these with the DOM and `host` | Done; the AI writes the code an author clicked together |
| Conditions with And/Or; IF/THEN/ELSE (10.6) | [10.6][n106] | 229 (the template's resume check is one) | Covered by script code | Done |
| Advanced Actions (named, with parameters) | [advanced actions][adv] | 28 | Covered by script code | Done |
| User variables (Text, Number, True/False) and `%VarName%` in text | [variables][vars] | 56 have variables; 40 set them | Values in text: slots (§2.4). Values across pages: unclear | Medium; item 6 |
| System variables (`apQuizScore`, `apQuizPassBool`, `apReviewMode`, `apLastSessionIncomplete`) | [pass/fail][pass], [review][review] | – | No call reads the score (`findings.md` item 2) | Medium; item 7 |
| Object states (Normal, Hover, Pressed, Disabled, custom states; Retain State) | [states][states] | 38 change a state by action | Covered by the script's DOM; a page is put back after each task (§4.10) | Low |
| Execute JavaScript, and the `prez` API (`prez.variable`, `prez.object`) | [JavaScript][js] | 226; in 212 the code only asks bloom-player to turn the page; 23 use `prez.variable`; 17 use `Math.random` | The whole design is a script; turning pages is `goToNextPage` (§3.3) | Done |

### Pools, reports, review and modes

| ActivePresenter feature | Source | Books | Where the design stands | Importance (judgment) |
|---|---|---|---|---|
| Slide Pools and Random Slides | [random][random] | 59 | Covered: rows with `shuffleTasks` and `stopAfterTasks` (§2.1); across kinds of question: table | Done |
| Report Slide, Report Items | [pass/fail][pass] | 26 | Table: "A report at the end"; John decided none in the first version | Medium; item 7 lets a script build one |
| Pass Condition (percent, points, answers, slides viewed); grading scales (10.6); Section Reports (10.7) | [pass/fail][pass], [10.7][n107] | – (80% is the default in every export) | Table: "A pass mark" | Low to medium |
| Review Presentation, Show Responses, Review feedback layer | [review][review] | 12 Review; 2 Show Responses | Table: "A review at the end" | Medium |
| Restart Presentation | [pass/fail][pass] | 224 (the template's Resume layer) | Covered: Play again (§4.11, decided) | Done |
| Resume layer ("Resume", "Restart") when the last session was not finished | [layers][layers] | 144 have the layer | Table: "An offer to resume"; §4.1 resumes without asking | Low |
| Feedback layers: Correct, Incorrect, Try Again, Complete, Incomplete, Timeout, Resume, Review, Blank, custom; Hide After; Blocking | [layers][layers] | Custom Feedback 44 | Correct and Wrong screens (§4.5, §4.6); no screen per answer | Medium; item 5 |
| Feedback messages on objects, and Hint | [messages][msgs] | – | Lacks, not noticed | Medium for messages (item 5); low for hints (no hover on phones) |
| Operation modes: Demonstration, Tutorial, Practice, Test; Show in Mode | [modes][modes] | exported: Tutorial 205, Practice 52, Test 14, Demonstration 12 | Lacks; one way of playing | Low: the books export Tutorial because it is the default, not as a choice |
| Scenario Editor (10.6) | [10.6][n106] | 0 (newer than most books) | Covered by `goToPage` and script code | Low |

### Media, animation and layout

| ActivePresenter feature | Source | Books | Where the design stands | Importance (judgment) |
|---|---|---|---|---|
| Audio objects and Play Audio | [advanced actions][adv] | 103 audio objects; Play Audio 195 | Covered: `playRecordingOf`, `playRecordingAtTaskStart`, `data-sound` (§3.3, §4.18) | Done |
| Video, with play, pause and replay buttons | [features][feat] | 43 video; 21 control it with JavaScript | Elements of a task (§2.3); controls in the table | Medium; known |
| Closed captions, several caption languages, .srt and .vtt | [captions][cc] (snippet) | 7 | Lacks, not noticed | Low to medium: sign language videos serve the deaf players here, but a spoken instruction video has no captions |
| Text-to-speech (cloud and SAPI5 voices) | [TTS][tts] (snippet) | – | Covered another way: recordings made with the Talking Book tool | Low: few minority languages have voices, and play is offline |
| Timelines, interactive timelines, Pause and Continue Timeline | [timelines][tl] | 195 pause the timeline; 106 have extra timelines | Covered by the script | Low |
| Entrance, exit, emphasis and motion-path animations; slide transitions | [features][feat] | entrance 166, emphasis 158, exit 128, motion path 104; transitions 34 | Covered by the script; "Decorations that animate when tapped" is in the table | Medium: authors animate a great deal, and an author without an AI cannot add an animation |
| Themes and slide masters | [themes][themes] | – | Covered another way: Bloom's page templates and branding | Low |
| Responsive projects (Flex Box, Grid, Content Blocks) | [responsive][resp] (snippet) | 0 (`responsive` is false in all 462) | Covered another way: bloom-player scales the page | Low |
| Player settings: skins, table of contents, Player Language | [player][player] | – | Covered another way: bloom-player | Low |

### Translation, accessibility and reporting

| ActivePresenter feature | Source | Books | Where the design stands | Importance (judgment) |
|---|---|---|---|---|
| Export to XLIFF and Import From XLIFF | [localize][loc] | – (translators retyped text inside the widget, `findings-2.md`) | Covered another way, and better: the words stay in Bloom's text boxes (§2.8, §3.4) | Done |
| Project Auto-Translation (AI, 10.0) | [auto-translate][autotr] (snippet) | – | Covered another way: Bloom's translation of text boxes | Low |
| Right-to-left text | [forum][rtl] (snippet; not supported, by Atomi staff) | 0 exports have another text direction | Covered: `describePlayersLanguage` gives the direction (§3.3) | Medium; Bloom does better |
| Tab Order, accessibility text, keyboard activation, visual focus indicator | [tab order][tab] | 1 turns on the focus indicator | Lacks, not noticed | High; item 3 |
| SCORM 1.2 and 2004, xAPI, cmi5, report to an HTTP address | [SCORM][scorm], [HTML5 export][html5] | 0 to a learning management system; 3 exports have a non-default report method | Lacks, not noticed; bloom-player's analytics is the equivalent | High; item 2 |

[q13]: https://cdn.atomisystems.com/tutorials/activepresenter-10/overview-of-13-question-types-in-activepresenter-10/
[hot]: https://atomisystems.com/tutorials/activepresenter-10/how-to-create-a-hotspot-quiz-in-activepresenter-10/
[te]: https://atomisystems.com/tutorials/activepresenter-10/how-to-work-with-text-entry-objects-in-activepresenter-10/
[n106]: https://atomisystems.com/elearning/whats-new-in-activepresenter-10-6/
[n107]: https://atomisystems.com/tutorials/whats-new-in-activepresenter-10-7-features-updates/
[new10]: https://atomisystems.com/blog/whats-new-in-activepresenter-10/
[score]: https://atomisystems.com/tutorials/activepresenter-10/how-to-set-scores-and-report-for-questions-in-activepresenter-10/
[score8]: https://atomisystems.com/tutorials/ap8/define-score-and-report-for-interactive-questions-in-activepresenter-8/
[pass]: https://atomisystems.com/tutorials/activepresenter-10/how-to-set-pass-fail-conditions-for-a-test-in-activepresenter-10/
[layers]: https://atomisystems.com/tutorials/activepresenter-10/how-to-work-with-feedback-layers-in-activepresenter-10/
[msgs]: https://atomisystems.com/tutorials/activepresenter-10/how-to-add-and-customize-feedback-messages-in-activepresenter-10/
[dnd]: https://atomisystems.com/tutorials/activepresenter-10/how-to-create-drag-n-drop-questions-in-activepresenter-10/
[drop]: https://atomisystems.com/tutorials/activepresenter-10/how-to-work-with-drop-area-objects-in-activepresenter-10/
[inter]: https://atomisystems.com/tutorials/activepresenter-10/overview-of-interaction-objects-in-activepresenter-10/
[slider]: https://atomisystems.com/tutorials/activepresenter-10/how-to-work-with-sliders-in-activepresenter-10/
[timer]: https://atomisystems.com/tutorials/ap9/use-animated-timers-activepresenter-9/
[ev8]: https://atomisystems.com/tutorials/ap8/work-with-events-actions-in-activepresenter-8/
[adv]: https://atomisystems.com/tutorials/activepresenter-10/how-to-use-advanced-actions-in-activepresenter-10/
[vars]: https://atomisystems.com/tutorials/activepresenter-10/what-is-variable-in-activepresenter-10/
[states]: https://atomisystems.com/tutorials/activepresenter-10/how-to-change-states-of-objects-in-activepresenter-10/
[js]: https://atomisystems.com/tutorials/activepresenter-10/how-to-execute-custom-javascript-in-activepresenter-10/
[random]: https://atomisystems.com/tutorials/activepresenter-10/how-to-generate-random-questions-with-activepresenter-10/
[review]: https://atomisystems.com/tutorials/activepresenter-10/how-to-review-a-course-in-activepresenter-10/
[modes]: https://atomisystems.com/tutorials/activepresenter-10/four-operation-modes-in-activepresenter-10/
[feat]: https://atomisystems.com/activepresenter/features/
[cc]: https://atomisystems.com/tutorials/activepresenter-10/how-to-add-cc-closed-caption-to-projects-in-activepresenter-10/
[tts]: https://atomisystems.com/tutorials/activepresenter-10/how-to-convert-text-to-speech-in-activepresenter-10/
[tl]: https://atomisystems.com/tutorials/activepresenter-10/how-to-work-with-interactive-timelines-in-activepresenter-10/
[themes]: https://atomisystems.com/tutorials/activepresenter-10/how-to-work-with-themes-in-activepresenter-10/
[resp]: https://atomisystems.com/tutorials/activepresenter-10/how-to-create-a-responsive-project-in-activepresenter-10/
[player]: https://atomisystems.com/tutorials/activepresenter-10/how-to-customize-html5-player-settings-in-activepresenter-10/
[loc]: https://atomisystems.com/tutorials/activepresenter-10/how-to-do-project-localization-in-activepresenter-10/
[autotr]: https://atomisystems.com/tutorials/activepresenter-10/project-auto-translation-activepresenter-10/
[rtl]: https://talk.atomisystems.com/t/right-to-left-languages-arabic-persian/8533
[tab]: https://cdn.atomisystems.com/tutorials/activepresenter-10/how-to-use-tab-order-in-activepresenter-10/
[scorm]: https://atomisystems.com/tutorials/activepresenter-10/export-projects-to-scorm-packages-in-activepresenter-10/
[html5]: https://atomisystems.com/tutorials/activepresenter-10/how-to-export-projects-to-html5-files-in-activepresenter-10/

## How to repeat the counts

The scripts are in `%TEMP%\apsurvey\scripts` on the machine that wrote this file and are not
kept: `fetchall.py` downloads each distinct `rlprez.js` listed in
`widget-survey\work\files.json`, `tojson.py` (from `widget-survey\work`) converts each, and
`count.py`, `tl.py`, `q2.py` and `js.py` count. The codes for question types (`t` on a question
group: 1 Multiple Choice, 2 Multiple Response, 3 True/False, 4 Fill in Text Entries, 5 Sequence,
6 Drag-n-Drop, 7 Likert, 8 Select in Dropdowns), object kinds, events and the timeline's
TIME_OUT effect (1001) come from `player\rlplayer.js` version 10.1.0.
