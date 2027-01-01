---
name: games
description: "Make, change or repair a game or a quiz in a Bloom book. It has what all games share, and names the skill for each kind: quizzes, dragging, own rules, colors, older games, widgets."
---

# Games

A game is a page of its own that readers play in Bloom Reader, on bloomlibrary.org or in an app. On paper it is only a picture. It needs a
Pro subscription: without one, Bloom leaves the page out when it publishes, except in a translation. For questions on paper, make a
page of text: the skill [add-or-remove-pages](../add-or-remove-pages/SKILL.md).

## Which skill to open

Read this page to its end, and then the one skill for your job.

| The job is about | Skill |
| --- | --- |
| a quiz, or choosing among answers or pictures | [games-quiz](../games-quiz/SKILL.md) |
| dragging pieces to places, or putting words in order | [games-drag](../games-drag/SKILL.md) |
| rules of its own, a score, several rounds, other images in each round, a menu of levels | [games-scripted](../games-scripted/SKILL.md) |
| the colors of a game | [games-colors](../games-colors/SKILL.md) |
| an older quiz or choosing game that should be like the new ones, or on which something cannot be changed | [games-modernize](../games-modernize/SKILL.md) |
| turning a game from another program (a widget) into Bloom's own games, or changing or translating what is in it | [games-from-widget](../games-from-widget/SKILL.md) |
| putting a game from another program into a page | [games-widget](../games-widget/SKILL.md) |

## A game that others will translate

**When the book is in a language that others translate from**, such as English, Spanish or French, or is meant to be translated, read [translating.md](translating.md) before you make or change a game: some
hold only in one language. Tell the person once, and offer another way. It is their choice. For a book in a small language of its own, say nothing.

**For non-readers**: [few-words.md](few-words.md).

## Making a game page

1. **Start from Bloom's own page**, because a game has buttons, sounds and hidden parts: `node <package>/tools/pages/add-page.mjs "<book>"
   "Comprehension Quiz" --count 3 --write`. `--list` names the pages.
2. **Fill in the words.** The page has only boxes with `lang="z"`. Put beside each one a box in the book's language with the same `-style`
   class: `<div class="bloom-editable ButtonText-style" lang="tpi" contenteditable="true"><p>Dok</p></div>`. The line at the top
   (`GameHeader-style`) is for the instruction. Bloom shows one of its own in the Edit tab, which readers do not see.
   For words in another language than the book's first, set `data-default-languages` on every group that you write in, or readers get empty boxes: the
   skill [add-or-remove-pages](../add-or-remove-pages/SKILL.md), "Text in a language that the book does not show".
3. **Fill in the pictures**: change the `src` of the placeholder.
4. Run the validator, whose `game/…` rules find what would make it impossible to win, and `node <package>/tools/bloom/bloom.mjs finish "<book>"`.
5. **Ask the person to try each outcome**, under **Play** above the page in the Edit tab and in the BloomPUB preview in the Publish tab.

**Everything that a game uses must be on the page**: each picture in an element of the page, and each sound in an attribute such as `data-sound`. Bloom copies and
keeps only what the page mentions.

## Settings of a game page

They stand together in `data-game-settings` on the page, such as `data-game-settings='{"allowTriesPerTask":2,"offerShowAnswer":false}'`. Name only what differs.

| Setting | What it does |
| --- | --- |
| `"showCheckButton": false` | there is no Check: each answer is judged at once. That is a tap, or a piece dropped in a place, where a wrong one goes back |
| `"allowTriesPerTask": 1` | how many wrong answers end the page. With 1 and no Check, the first answer is the end |
| `"shuffleOptions": true` | answers or pieces start in another order each time |
| `"offerShowAnswer": false` | no Show Answer after a wrong answer |
| `"tryAgainKeepsPlayersWork": true` | Try Again leaves the answer as it was |
| `"keepPlayerOnPageUntilFinished": true` | keeps the reader. An X (52 px), upper left |
| `"addScoreTo": "<name>"` | pages with the same name share a score |
| `"goToPageWhenFinished": "<page id>"` | where Next goes |

A Comprehension Quiz and the older choosing games do not have these settings. Order Words always has Check.

**The buttons** (Check, Try Again, Next and so on) are one row at the lower right, which the person can drag elsewhere. Lay out the page with room for it: 50 × 36 px for Check, and 250 × 36 px at the end. To move it in the file, read [buttons.md](buttons.md).

**The reader does not see what to do**: `data-get-attention` on a canvas element invites them in play until they touch it. `gentle-pulse` suits a play button, `strong-pulse` or `wiggle` one that readers miss,
`tapping-hand` readers who cannot read the instruction, and `dragging-hand` a first page with dragging, on one of the pieces. **Only one thing on a page**, or none stands out.

**Hidden parts**: an element with the class `drag-item-correct` shows only after a right answer, and one with `drag-item-wrong` after a wrong one. (The
person sees them under **Correct** and **Wrong** above the page.)

## Sounds

`data-correct-sound` and `data-wrong-sound` on the page name files in `audio/`; `none` is silence. Bloom's own are in the folder
`browser\sounds` of its program folder: copy the file. Quizzes and choosing games play a standard sound when they have none.
