# "Animate until touched" on a game page

Something on a game page can invite the reader to tap or drag it. The author's way is the dropdown "Animate until touched" in the Game Tool, while the thing is selected. It is only how the thing looks. What a tap or a drag does is up to the page or its
script.

```html
<div class="bloom-canvas-element" data-get-attention="gentle-pulse" style="left: …; top: …; width: …; height: …">
    <div class="bloom-imageContainer"><img src="play.svg" /></div>
</div>
```

`data-get-attention` goes on the canvas element: a picture (a card too), a sound item, a text or a video. Leave it out for a thing that does nothing of this kind.

| Value | What the reader sees |
|---|---|
| `gentle-pulse` | it grows by 5% and shrinks again, once every two seconds |
| `strong-pulse` | it beats like a heart: twice quickly, by 15% and 10%, and then a rest |
| `wiggle` | a short shake, every three seconds |
| `tapping-hand` | a hand comes and taps it |
| `dragging-hand` | a hand moves a pale copy of it a little to and fro. Only on a thing that can be dragged: one with a `data-draggable-id`, or in a drawer whose items can be dragged. |

- It shows only in play. The editor, thumbnails, PDF and an older player show the thing at rest. A player that does not know a value shows nothing.
- It stops when the reader taps the thing, by finger, mouse or keyboard, or drags it. It starts again when the thing has been hidden and shows again (`display: none`, `visibility: hidden`, or the same on something around it), and when the page
  starts again: Try Again, Play again, or coming back to the page. A script needs to do nothing for that. One that hides it and shows it again must let the browser do something in between (an `await`).
- The hands come when the reader has touched nothing for two seconds, and go at any touch. They let taps and drags through to what is behind them.
- **The hand that shows by itself** on the first drag page of a book does not show on a page where anything has `data-get-attention`.
- Nothing of it is saved. `left`, `top`, `width` and `offsetWidth` of the thing do not change. `getBoundingClientRect()` does while it pulses or wiggles.
- With "reduce motion", a thing that would pulse or wiggle has a soft glow, and a hand stands still.

A new way is one more value and one more entry in `kWaysToGetAttention` (bloom-player's `src/shared/getAttention.ts`).

## For a validator

- A value that is not in the table.
- `dragging-hand` on a thing that can't be dragged: it does nothing.
- The attribute on anything but a `bloom-canvas-element`, on a drawer, on a target, or on a page that is not a game (no `data-activity`).
- More than two things of a page with it: then nothing stands out. A warning.
- An element with the class `game-hand` in the saved HTML.
- `data-pulse-until-tapped`, which an earlier version had. Nothing reads it.
