# Games, quizzes and widgets

A game is a page of its own that readers play in Bloom Reader, on bloomlibrary.org or in an app. On paper it is only a
picture. It needs a Pro subscription; without one Bloom leaves the page out when it publishes, except in a translation. For questions on paper, make a page of
text: the skill [add-or-remove-pages](../skills/add-or-remove-pages/SKILL.md).

**Open another page only for these**: [game-colors.md](game-colors.md) for the colors of a game, [game-scripts.md](game-scripts.md) for a game with rules of its own,
and [modernize-game](../skills/modernize-game/SKILL.md) to turn an older quiz or choosing game into the new kind, for which there is a tool.

**Start from Bloom's own page**, because a game has buttons, sounds and hidden parts: `node <package>/tools/pages/add-page.mjs "<book>"
"Comprehension Quiz" --count 3 --write`. The tool fits the game to the size of the book's pages. Then fill the page as below, run
`node <package>/tools/validate/validate-book.mjs "<book>"`, whose `game/…` rules find what would make it impossible to win, and
`node <package>/tools/bloom/bloom.mjs finish "<book>"`. Tell the person
to try each outcome. For a canvas game, use **Play** above the page in the Edit tab and the BloomPUB preview in Publish.
For a Comprehension Quiz or a legacy choice page, use the BloomPUB preview. **Never send the person to the Edit tab to try a quiz**: there, a click on
an answer changes which answers are right, and Bloom does not say so.

**Words**: the page has only boxes with `lang="z"`. Put beside each one a box in the book's language with the same `-style`
class: `<div class="bloom-editable ButtonText-style" lang="tpi" contenteditable="true"><p>Dok</p></div>`. **Pictures**: change the `src`
of the placeholder. The line at the top (`GameHeader-style`) is for the instruction. Bloom shows one of its own there in the Edit tab, and
readers see only what is written.

**Words in another language than the book's first**, such as a French quiz in a Soninke book: set `data-default-languages`
on every group that you write in, or readers get empty boxes. `N1` shows the collection's second language, `N2` the third, and
a code such as `fr` that language. Bloom's own pages have `auto` or `L1` there, which hide it. The validator finds this. The
language must be chosen for publishing too: the skill [text-and-languages](../skills/text-and-languages/SKILL.md), "Text in a language that the book does not show".

| Page | `data-activity` | What makes an answer right |
| --- | --- | --- |
| Comprehension Quiz | `simple-checkbox-quiz` | the class `correct-answer` on a `.checkbox-and-textbox-choice`. One question to a page, up to six answers, one or more right. Empty ones do not show |
| Multiple Choice with Text or Pictures, Choose Word from Image, Choose Image from Word | `multiple-choice` | Mark each answer with `game-choice` and each right one with `game-choice-correct`. Set `data-choice-mode="multiple"` when several must be selected. Test in **Play**. |
| Older Choose Word from Image and Choose Image from Word pages | `simple-dom-choice` | `data-activityRole="correct-answer"` on one `.player-button`, `wrong-answer` on the others. Bloom mixes them |
| Match Word with Image, Drag Images to Targets, Words or Shadows, Drag Sound to Word, Drag Sounds to Words, Custom Game | `drag-image-to-target` | see "Things to drag" |
| Order Words | `drag-sort-sentence` | the words of the sentence in the `.drag-item-order-sentence`, in the order in which you write them. Bloom mixes them |

**Without a Check button**, on a `multiple-choice` or `drag-image-to-target` page: `data-game-settings='{"showCheckButton":false}'`. Each tap, or each
piece dropped in a place, says at once if it is right, and a wrong piece goes back. Add `"allowTriesPerTask":1` when the first wrong answer ends the page.

## A quiz

Put the right answer in another place on each page, because Bloom does not mix the answers of a quiz. A question and two of the
six answers, the second one right:

```html
<div class="bloom-translationGroup QuizQuestion-style" data-default-languages="auto" data-hint="…">
  <div class="bloom-editable" lang="z" contenteditable="true"></div>
  <div class="bloom-editable QuizQuestion-style" lang="en" contenteditable="true"><p>Where did the cat sleep?</p></div>
</div>
<div class="checkbox-and-textbox-choice">
  <input class="styled-check-box" type="checkbox" name="Correct"/>
  <div class="bloom-translationGroup QuizAnswer-style" data-default-languages="auto" data-hint="…">
    <div class="bloom-editable" lang="z" contenteditable="true"></div>
    <div class="bloom-editable QuizAnswer-style" lang="en" contenteditable="true"><p>In the tree</p></div>
  </div>
  <div class="placeToPutVariableCircle"></div>
</div>
<div class="checkbox-and-textbox-choice correct-answer">
  … the same, with <p>On the mat</p>
</div>
```

A quiz has no "Check" button: a tap on an answer shows at once whether it is right.

## Things to drag

- **A thing to drag** is a `.bloom-canvas-element` with a `data-draggable-id`, a short word that identifies the kind of piece. Its place is
  where it starts.
- **Its target** is `<div data-target-of="<that id>" tabindex="0" style="left: 40px; top: 300px; width: 120px; height: 50px"></div>` in
  the same `.bloom-canvas`. Each ordinary target needs a piece with its id.
- **Interchangeable pieces** share an id. To let a child put two apples in either of two spots, give both pictures
  `data-draggable-id="apple"` and both spots `data-target-of="apple"`. Place the spots separately. Each ordinary spot
  needs one matching piece, and spare pieces can stay unused. Try the page twice in **Play**, swapping the apples.
- **A thing without a target** is a wrong answer to choose from.
- **The template's targets have an empty `data-target-of`. Join each one to a thing yourself, and take the class
  `draggables-need-shuffling` off the page**, or Bloom joins them at random when the person opens the Game Tool there. Join them in
  another order than the things stand in, so that the places do not give the answer away. Empty the inside of the
  targets: Bloom fills it.
- **To add one**, copy a thing and its target, put the copies after the others, and give them another place and the next `level`. Use a new id for a distinct answer, or keep the id for an interchangeable pair. To take one out, take both.
- **A sound to drag**: `data-sound="dog.mp3"` on the thing, with the file in `audio/`.
- A picture with a white background makes a black box as a shadow, so "Drag Images to Shadows" needs pictures with a transparent
  one. "Drag Images to Targets" needs a main picture on the canvas to put the targets on.

**Hidden parts**: an element with the class `drag-item-correct` shows only after a right answer, and one with `drag-item-wrong` after a
wrong one. (The person sees them under the tabs **Correct** and **Wrong** above the page.) Change or add such elements like any other.

**On the page** can stand `data-show-targets-during-play="false"` (no dashed boxes) and `data-show-answers-in-targets="true"` (a pale
copy of the answer in each target).

## Sounds

`data-correct-sound` and `data-wrong-sound` on the page name files in `audio/`; `none` is silence. Bloom's own are in the folder
`browser\sounds` of its program folder: copy the file. The quiz and the two choosing games play a standard sound when they have none.

## A widget: an activity from another program

Unpack it (a `.wdgt` or `.zip` file) into `activities/<name>/`. On a "Widget Page", take `bloom-noWidgetSelected` off the
`.bloom-widgetContainer`, put `<iframe src="activities/<name>/index.html"></iframe>` in it, and set `data-activity="iframe"` on the page.

## See also

The skills [picture-bubbles-and-buttons](../skills/picture-bubbles-and-buttons/SKILL.md) and [recordings](../skills/recordings/SKILL.md).

## Which skill to open

| The job is about | Skill |
| --- | --- |
| rules of its own, a score, rounds or levels | [advanced-games](../skills/advanced-games/SKILL.md) |
| making an older game like the new ones | [modernize-game](../skills/modernize-game/SKILL.md) |
| the colors of a game | [choosing-colors](../skills/choosing-colors/SKILL.md) |
