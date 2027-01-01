# The buttons of a game page: where they stand

Check, Try Again, Show Answer, Next and Play again are one row, which the author can move in Bloom. It holds whichever of them apply at the moment. This is what is saved when the author has moved it.
bloom-player's `src/shared/gameButtonsPlace.ts` has the rules, for the player and for Bloom.

**A page whose author never moved them has none of the attributes below.** Its buttons stand where their own `style` says (`right: 10px`, `130px` and `70px`, all `bottom: 10px`), and Next and Play again stand
where Check was. Opening such a page in Bloom changes nothing.

## The place

Attributes of the `bloom-page`:

| Attribute | What it places |
|---|---|
| `data-game-buttons` | the row in every state of the page, unless one of the next two says otherwise |
| `data-game-buttons-wrong` | the row after a wrong answer or Show Answer: Try Again and Show Answer, or Play again and Next when the page is finished |
| `data-game-buttons-correct` | the row after a right answer: Play again and Next. Also Next between the tasks of a script, and Play again and Next at its end, when the script shows neither the Correct nor the Wrong screen |

In Bloom, each tab shows the row that a reader gets there: Start shows Check, and a page without Check has no row in Start. A script with `"showResultScreens": false` has none in Wrong, because no Try Again comes there. Its author moves the buttons on Correct and Wrong, and each move is saved for that state. On a page with Check, a move
on Start is for every state that has no place of its own.

The value is `<side> <distance>% <edge> <distance>%`, such as `right 1.5% bottom 2.65%`. The percentages are of the page's `marginBox`, so the row stays on the page when the page gets another size.

- **Side:** `left` or `right`, with the distance of the row from that side of the page, or `center`, with the distance of the row's **middle** from the left. The row grows away from its side when its words are longer: from the
  right to the left, from the left to the right, from the middle both ways.
- **Edge:** `top` or `bottom`, with the distance of the row from it.

In Bloom, a row whose middle is in the left third of the page is `left`, in the right third `right`, and else `center`, and it is `top` in the upper half and `bottom` in the lower one. Leave room for the words: Play again and Next can be
some 200 px wide, and half as long again in another language.

## The buttons themselves

The three buttons stay in the HTML of the page. bloom-player places them from the attributes. Older players know only their `style`, so write that too. With `x` and `y` for the two distances, and `Try` for Try Again:

| Side | Check | Try, Show Answer | Try, when the page offers no Show Answer |
|---|---|---|---|
| `left` | `left: x` | `left: x`, `left: calc(x + 60px)` | `left: x` |
| `right` | `right: x` | `right: calc(x + 60px)`, `right: x` | `right: x` |
| `center` | `left: calc(x - 25px)` | `left: calc(x - 55px)`, `left: calc(x + 5px)` | `left: calc(x - 25px)` |

Each has all four sides, with `!important`, the unused ones `auto`. For example, for `data-game-buttons="right 2% top 3%"`:

```html
<button class="check-button page-content game-button"
    style="left: auto !important; right: 2% !important; top: 3% !important; bottom: auto !important">
```

Check goes by `data-game-buttons`; Try Again and Show Answer go by `data-game-buttons-wrong`, or else by `data-game-buttons`. In play, a page that reads from right to left has Try Again at the right of Show Answer. That is not saved.
An older player puts Next and Play again where Check was, whatever `data-game-buttons-wrong` and `-correct` say.

## Which buttons there are

The page's settings decide (`data-game-settings`), not this. A page whose script judges no answers has no buttons. So that Bloom's editor knows, write `judges-nothing` among the names in `data-game-script-uses`.

## Next asks for attention

`data-next-button-animation` on the `bloom-page` makes Next move when it is the next thing to press: `gentle-pulse`, `strong-pulse` or `wiggle`, as for `data-get-attention` ([get-attention.md](get-attention.md)). Without it, nothing moves.
The author's way is "Animate until touched" in the Game Tool, on the Correct or Wrong tab, while the row of buttons with Next is selected.

- It starts when the page is finished (a right answer, Show Answer, the last try, or `finishPage()` of a script) and everything that then plays has ended: a sound, narration, a video. Music that repeats does not count. A sound that a script plays
  with an `Audio` that is not in the page can't be seen, so such a script calls `finishPage()` after it.
- Where the book has no page after this one, and the page names none to go to, Play again moves instead. Never both.
- Nothing moves while a try or a task is left, nor on a page whose script judges nothing.
- It stops when the button is pressed. With "reduce motion", the button glows and stands still.

## Which pages take part

Every page with a `check-button` that is also a `game-button`: the drag games, Order Words, Multiple Choice and the pages with a script. The older choosing pages and quizzes (`simple-dom-choice`, `simple-checkbox-quiz`) do not. A
button with a picture of the author's own keeps it.

## For a validator

- One of the three attributes with a value that is not as above, or with a percentage over 100.
- The attributes on a page without a `check-button game-button`.
- The attributes with buttons whose `style` says something else than the table: an older player would show them there.
- Buttons with a `style` that puts them off the page, or over something that the reader must see or touch. A warning.
- `data-next-button-animation` with another value, or on a page that never shows Next.
- Elements with the class `game-buttons-object` or `game-finished-buttons`, or `data-pressed`, in the saved HTML.
