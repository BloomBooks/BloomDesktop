# Where the buttons of a game page stand

Check, Try Again, Show Answer, Next and Play again are one row. In Bloom the person drags it on the page, on the tab **Correct**, on **Start** if the page has Check, and on **Wrong** if the page shows a result for a wrong answer. Without a move it stands at the lower right.

To move it in the file, change two things together:

1. On the `bloom-page`: `data-game-buttons="right 4.5% bottom 2%"`. That is the side (`left`, `right`, or `center` for the middle of the row) and its distance, then `top` or `bottom` and its distance, in percent of the page.
   `data-game-buttons-wrong` and `data-game-buttons-correct` give the row another place after a wrong or a right answer. The last also holds for Next between the rounds of a script with `"showResultScreens": false`. Best is one place for all: a button that jumps is hard to follow.
2. The `style` of the three `<button>`s, because older readers know only that. Each names all four sides with `!important`, the unused ones `auto`. With `x` and `y` for the two distances:

| Side | `check-button` | `try-again-button`, `show-correct-button` | `try-again-button` with `"offerShowAnswer": false` |
| --- | --- | --- | --- |
| `left` | `left: x` | `left: x`, `left: calc(x + 60px)` | `left: x` |
| `right` | `right: x` | `right: calc(x + 60px)`, `right: x` | `right: x` |
| `center` | `left: calc(x - 25px)` | `left: calc(x - 55px)`, `left: calc(x + 5px)` | `left: calc(x - 25px)` |

`style="left: auto !important; right: 4.5% !important; top: auto !important; bottom: 2% !important"` is Check for the example above. The other two follow `data-game-buttons-wrong`, if the page has it.

**Keep free** 50 × 36 px for Check, and about 250 × 36 px for Play again and Next, which grow away from their side when the words are longer in another language. Nothing that the reader must read, tap or drag may be under them, nor a message after an answer.

The older choosing pages and quizzes do not have such a row. A page whose script judges nothing has no buttons: write `judges-nothing` in its `data-game-script-uses`.
