---
name: games-quiz
description: "Make or change a quiz or a choosing game in a Bloom book: comprehension questions, multiple choice with words or pictures, choose the word for a picture, choose the picture for a word. Not for dragging (games-drag)."
---

# Quizzes and choosing games

Read [`games`](../games/SKILL.md) first, if you have not already.

| Page to add | `data-activity` | What makes an answer right |
| --- | --- | --- |
| Multiple Choice with Text or Pictures, Choose Word from Image, Choose Image from Word | `multiple-choice` | each answer has the class `game-choice`, and each right one also `game-choice-correct` |
| Comprehension Quiz | `simple-checkbox-quiz` | the class `correct-answer` on a `.checkbox-and-textbox-choice` |
| Older Choose Word from Image and Choose Image from Word | `simple-dom-choice` | `data-activityRole="correct-answer"` on one `.player-button`, and `wrong-answer` on the others. Bloom mixes them |

**For a new page, take one of the first row.** The person can move and resize everything there, and it has the settings in the skill `games`. When a page
of the other two rows cannot do what the person wants, the skill [games-modernize](../games-modernize/SKILL.md) turns it into the new kind.

## Multiple choice

- Each answer is a `.bloom-canvas-element` with `game-choice`. Keep decorations out of the answers.
- Set `data-choice-mode="multiple"` on the page when several answers must be selected. The answers then have boxes to tick in place of circles.
- `data-show-choice-markers="false"` on the page hides the circles or boxes, and each answer looks like a card.
- To add an answer, copy one, give it another place and new words, and check which ones are right.
- Set `"shuffleOptions": true`, or put the right answer in another place on each page.

## A Comprehension Quiz

One question to a page, and up to six answers, one or more of them right. Empty ones do not show. Put the right answer in another place on each page, because Bloom does not
mix them. A question and two of the six answers, the second one right:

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

It has no Check button: a tap on an answer shows at once whether it is right. **Send the person to the BloomPUB preview to try it, and never to the
Edit tab**: there, a click on an answer changes which answers are right, and Bloom does not say so. The same holds for the older choosing games.
