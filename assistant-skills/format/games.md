# Games, quizzes and widgets

A game is a page of its own that readers play in Bloom Reader, on bloomlibrary.org or in an app. On paper it is only a
picture. It needs a Pro subscription; without one Bloom leaves the page out when it publishes, except in a translation
([why](../core/shared-books-and-uploading.md#why-bloom-leaves-a-page-out)). For questions on paper, make a page of
text: [adding-a-page.md](adding-a-page.md).

**Start from Bloom's own page**, because a game has buttons, sounds and hidden parts: `node <package>/tools/pages/add-page.mjs "<book>"
"Comprehension Quiz" --count 3 --write`. The tool fits the game to the size of the book's pages. Then fill the page as below, run the
validator, whose `game/…` rules find what would make it impossible to win, and have Bloom finish the book. Tell the person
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
language must be chosen for publishing too: [adding-a-page.md](adding-a-page.md), "Text in a language that the book does not show".

| Page | `data-activity` | What makes an answer right |
| --- | --- | --- |
| Comprehension Quiz | `simple-checkbox-quiz` | the class `correct-answer` on a `.checkbox-and-textbox-choice`. One question to a page, up to six answers, one or more right. Empty ones do not show |
| Multiple Choice with Text or Pictures, Choose Word from Image, Choose Image from Word | `multiple-choice` | Mark each answer with `game-choice` and each right one with `game-choice-correct`. Set `data-choice-mode="multiple"` when several must be selected. Test in **Play**. |
| Older Choose Word from Image and Choose Image from Word pages | `simple-dom-choice` | `data-activityRole="correct-answer"` on one `.player-button`, `wrong-answer` on the others. Bloom mixes them |
| Match Word with Image, Drag Images to Targets, Words or Shadows, Drag Sound to Word, Drag Sounds to Words, Custom Game | `drag-image-to-target` | see "Things to drag" |
| Order Words | `drag-sort-sentence` | the words of the sentence in the `.drag-item-order-sentence`, in the order in which you write them. Bloom mixes them |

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

## A Custom Game with a script

For counted drops, multiple rounds, score groups and choosing the script's judging mode, see [advanced games](../skills/advanced-games/SKILL.md).

Use the Custom Game template when the page needs its own rule, such as remembering earlier moves. Add it with
`node <package>/tools/pages/add-page.mjs "<book>" "Custom Game" --write`. Keep the template's canvas and result
controls. Put the instruction and pieces on the canvas so they are visible on the Start tab and on paper.
Give each piece the script needs a `data-game-role` on its canvas element. Its words can then change in translation.
Bloom lets nobody delete or duplicate an element with a role, and lets people do both with one that has none. So give a
role to everything that the script would miss, and to nothing else. People can move and resize every element, and add
pictures, text and videos of their own, so find elements by role and read their places when play starts.

On a scripted page the Game Tool hides the theme and the play options, because the script may ignore them. Name the ones that
do work in `data-game-script-uses` on the page div, with spaces between: `theme` when the game takes its colors from the
page's theme, as a new game should (["Sounds and colors"](#sounds-and-colors)), and the names of settings, such as `data-game-script-uses="theme allowTriesPerTask"`. The settings that the tool
can show are `allowTriesPerTask`, `shuffleOptions`, `tryAgainKeepsPlayersWork`, `offerShowAnswer`,
`keepPlayerOnPageUntilFinished`, `addScoreTo` and `goToPageWhenFinished`.

The page div's `data-game-script="activity.js"` names an **ES module beside the book's .htm file**. Give the files that you make
yourself (scripts, pictures, sounds) simple names of a-z, 0-9 and hyphens. Leave the names of files that are there already. The player
loads it when play starts. For a game that judges a tap immediately, set `data-game-settings='{"showCheckButton":false,"offerShowAnswer":false}'`
on the same page. This example finishes when the reader taps a piece marked with the role "finish":

```js
export function declareWhatGameNeeds() {
    return {
        expectTaskValues: {},
        canPlayWithCheckButton: false,
        canPlayWithoutCheckButton: true,
    };
}

export function startGame(page, host) {
    const piece = page.querySelector('[data-game-role="finish"]');
    function tapped(event) {
        if (piece.contains(event.target)) host.playerAnsweredRight();
    }
    page.addEventListener("click", tapped, true);
    return {
        stopGame() {
            page.removeEventListener("click", tapped, true);
        },
    };
}
```

**Everything that the game uses must be on the page**: each picture on a canvas element, and each sound in `data-sound` on one. The script takes
them from there. It must not name or load a file by itself, nor import another script, because Bloom copies and keeps only what the page
mentions: a sound that only the script knows is missing when somebody copies the page into another book, and Bloom deletes such a picture.

Keep counters and other state inside `startGame`, which runs again on replay. Capture clicks on the page because
clicks in the editor's Play tab can stop bubbling before they reach it. Report a completed answer with
`host.playerAnsweredRight()` or `host.playerAnsweredWrong()` so Bloom shows the result. Bloom adds the
Play again control when the page finishes. Test the starting state, an intermediate move, the result and a second round in
**Play** and in the **BloomPUB preview**. A validator pass alone cannot tell whether the script actually ran.

## Sounds and colors

- **Sounds**: `data-correct-sound` and `data-wrong-sound` on the page name files in `audio/`; `none` is silence. Bloom's own are in the folder
  `browser\sounds` of its program folder: copy the file. The quiz and the two choosing games play a standard sound when they have none.
- **Colors** come from the page's theme, its one class `game-theme-…`. The person can choose another theme in the Theme menu of the
  Game Tool. A page with a script shows that menu only when `data-game-script-uses` lists `theme`.

**Which colors?** Ones that suit the book. A tool measures the colors of its pictures, so do not guess them: [choosing-colors](../skills/choosing-colors/SKILL.md).

**Take a theme of Bloom's own when one fits**: `blue-on-white` (the usual one), `red-on-white`, `white-and-orange-on-blue`,
`arctic-dawn` (white on dark blue, with pink), `cherry-blossom`, `coral-reef` (white on teal), `garden-path`, `pollinator`. Take the old class off, and the attribute `data-missing-game-theme` if the page has it.

**Otherwise make a theme for the game.** The person can then change its colors with the pencil beside the Theme menu. Put one rule in
`customBookStyles2.css` in the book folder, after what is there (make the file if there is none), and the class
`game-theme-night-sky` on the page:

```css
.bloom-page.game-theme-night-sky {
    --game-primary-color: #fff6cf;
    --game-secondary-color: #16264f;
    --game-control-button-bg-color: #4a68ad;
    --game-button-correct-bg-color: #4a68ad;
    --game-button-correct-color: #ffffff;
}
```

- **The name** is short, plain English, of a-z, 0-9 and hyphens. The menu shows this one as "Night Sky". Do not use the name of one of Bloom's themes.
- **In the rule**, write only lines like these: no comments, no braces and no `!important`, or the pencil cannot change it.
- **A book with the look `legacy-5-6`** does not use this file, so take one of Bloom's themes there.

Always set the first two variables. The others follow them, so set one only to make it differ:

| Variable | What it colors | What follows it |
| --- | --- | --- |
| `--game-primary-color` | nothing by itself | `--game-text-color` (words on the page, and the page number), `--game-header-bg-color`, `--game-draggable-bg-color` (pieces to drag, and through it `--game-draggable-target-outline-color`), `--game-button-text-color` and `--game-button-outline-color` (answers to choose), `--game-control-button-bg-color` (Check, Try Again, Show Answer, Next, Play again), `--game-button-correct-bg-color` (a right answer) |
| `--game-secondary-color` | nothing by itself | `--game-page-bg-color`, `--game-header-color` (words in the header), `--game-draggable-color` (words on a piece), `--game-button-bg-color`, `--game-button-correct-color` (words on a right answer, and on Next and Play again) |

**A theme is not finished until `node <package>/tools/pictures/check-theme.mjs "<book>"` finds nothing.** Run it after you make or change
a theme. It checks the contrast that Bloom's own Game Theme Editor checks: 4.5 to 1 for small words (the page number and the words beside
a checkbox), and 3 to 1 for the other words, and for the header, buttons, pieces and targets against the page. For a color that fails, it names one of the same
hue that passes. It does not look at pictures, nor at Next and Play again. The pictures on Check, Try Again and Show Answer are always white, but the words on Next and Play again
follow the theme. So a theme with a pale primary color needs all three button lines above:
a darker color behind both kinds of button, and white words.

**Words follow the theme only when their style does.** Bloom's own styles do: `GameHeader-style`, `GameText…-style` and
`GameAnswer-style`. Words in any other style are black on every theme. So give a style of your own its color from the theme:
`.MoonTitle-style { color: var(--game-text-color) !important; }` in `userModifiedStyles`. Leave the color out of a style for words on a piece
to drag (`draggable-text`): they take the right one by themselves. Do the same for each part that you color with CSS, also
in a script: `background-color: var(--game-button-bg-color)`. Do not write a fixed color for these, because the Theme menu could not change it.
**A fixed color is right only where a theme cannot reach**, such as inside a picture, also an SVG file.

**A picture that covers the page hides the theme's background.** For a sky with stars, draw only the stars, on a transparent ground, and let the
theme color the sky.

## A widget: an activity from another program

Unpack it (a `.wdgt` or `.zip` file) into `activities/<name>/`. On a "Widget Page", take `bloom-noWidgetSelected` off the
`.bloom-widgetContainer`, put `<iframe src="activities/<name>/index.html"></iframe>` in it, and set `data-activity="iframe"` on the page.

## See also

[canvas.md](canvas.md), [talking-books.md](talking-books.md).
