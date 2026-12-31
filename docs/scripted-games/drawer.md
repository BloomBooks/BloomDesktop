# Drawers and cards on a game page

A drawer is a tray on a game page that holds more things than fit in it. The things stand in a row, or, in a drawer that is taller than it is wide, in a
column, and the reader scrolls it. They can be the choices of a Multiple Choice page, pieces that go to targets, or whatever a script finds by role. The author
drags a Drawer from the Game Tool onto the page and drops things in it.

A card is a picture with a light background, a thick border and round corners. The pictures in a drawer are cards unless the author says otherwise, and any picture can be one.

Both need the bloom-player that comes with this Bloom. In an older one a drawer is a plain tray that shows the first things and does not scroll.

## The HTML

The drawer is a canvas element, and each thing in it stays an ordinary canvas element **beside** it, not inside it:

```html
<div class="bloom-canvas">
  ...
  <!-- the drawer -->
  <div class="bloom-canvas-element game-drawer" data-drawer-id="drawer1" data-drawer-controls="buttons"
       data-bubble="{`version`:`1.0`,`style`:`none`,`tails`:[],`level`:2,`backgroundColors`:[`transparent`],`shadowOffset`:0}"
       style="left: 26px; top: 250px; width: 500px; height: 112px;">
    <div tabindex="0" class="game-drawer-tray"></div>
  </div>
  <!-- the things in it -->
  <div class="bloom-canvas-element game-choice" data-in-drawer="drawer1" data-drawer-order="1"
       style="left: 83px; top: 266px; width: 100px; height: 80px;">...<img src="papaya.png" />...</div>
  <div class="bloom-canvas-element game-choice game-choice-correct" data-in-drawer="drawer1" data-drawer-order="2"
       style="left: 213px; top: 266px; width: 100px; height: 80px;">...<img src="banana.png" />...</div>
</div>
```

| Mark | Goes on | What it says |
|---|---|---|
| `game-drawer` (class) | a canvas element whose one child is `<div tabindex="0" class="game-drawer-tray"></div>` | This is a drawer. |
| `data-drawer-id` | the drawer | Its id, which is unique on its page. A copy of the page may have the same ids. |
| `data-in-drawer` | a canvas element beside the drawer | The id of the drawer that it is in. |
| `data-drawer-order` | the same canvas element | Its place in the row: a number, and the lowest comes first. Only the order of the numbers counts. A thing without a number comes after those that have one, in the order of the page's HTML. |

- **The drawer comes before its things** in the HTML, so that they are drawn on top of it.
- **Which way it scrolls follows its shape.** A drawer that is at least as wide as it is high holds a row; a higher one holds a column. A row starts at the left, or at the right on a page
  that reads from right to left.
- **Bloom works out where each thing stands**, at the size that it has, and writes that in the thing's `style` as it is before anyone scrolls. So a thing far along the row has a `left` past the
  edge of the drawer, or of the page. In HTML that you write yourself, any `left` and `top` will do: Bloom puts them right when the author opens the page, and bloom-player when play starts.
- **Leave these out of HTML that you write**, because Bloom works them out too: a `clip-path` or `z-index` in the `style` of a thing in a drawer, and the classes `game-card`, `game-drawer-card` and
  `game-drawer-card-back`.
- The scrolling is never saved: a page always opens with the start of the row showing. Nor are the buttons and the scrollbar.
- What the things are is said by the same marks as elsewhere: `game-choice`, `data-draggable-id` with a target (`data-target-of`) outside the drawer, `data-game-role`. Targets are never in a drawer.

## The options of a drawer

Attributes on the drawer. Each has a control in the Game Tool while the drawer is selected. Without the attribute, the default holds, and Bloom does not write a default.

| Attribute | Values | In the Game Tool |
|---|---|---|
| `data-drawer-controls` | `scrollbar` or `buttons`. Default: nothing shows, and a thing that is cut off at the end of the drawer says that there is more. | Scroll controls: None, Scrollbar, Buttons |
| `data-drawer-swipe` | `false`: a swipe does not scroll, and any drag takes a thing out. Default: it does. | Swipe to scroll |
| `data-drawer-ends` | `stack`: what is scrolled out of sight lies at that end like a stack of cards, of which three show. `leave`: it leaves the drawer. Default: `stack`, unless something in the drawer would not hide what it lies on: a text or a picture with neither a card nor a background color, or an answer with its radio button or checkbox beside it. Then the default is `leave`. | Items at the ends |
| `data-drawer-rows` | 2 to 6: how many rows, or columns in a drawer that stands up. They fill up across: in two rows, the first thing is above the second, and the third is beside the first. Default: 1. | Rows, or Columns |
| `data-drawer-use` | `tap` or `drag`: how the reader uses an item. Default: either. | Items can be |
| `data-drawer-used` | `stay`: an item that has been used stays in its place, faded. `leave`: the row closes up. Default: `leave` on a drag page, and `stay` on a Multiple Choice page or one with a script. | Used items |
| `data-drawer-cards` | `false`: its pictures are not cards. Default: they are. | Show pictures as cards |
| `data-drawer-background` | `none`: the drawer has no color and no border, so that only its things show, over a picture of a market stall for example. Its size, its edges where things are cut off, and its buttons or scrollbar stay the same. In Bloom's editor a dashed line shows the author where it is. Default: a tray in the theme's color. | Background |
| `data-drawer-stack-look` | **Temporary.** `blank`: the cards in a stack show their backs. Default: they show the things that they are. John will choose one of the two, and then this attribute goes. | none |

A drawer with `data-drawer-ends="leave"`, no controls and no swiping would leave a reader with a phone no way to scroll. Bloom and bloom-player give it buttons.

**Sizes.** The things stand 12 px apart, or a little more or less when that shows one cut off. Buttons take 40 px at each end. A scrollbar takes 26 px along the bottom, or at the side of a standing
drawer. A card takes 9 px more than its picture on each side. So make a drawer about 32 px higher than its highest picture, and 54 px with a scrollbar.

## Colors

A color theme can set these, as it sets its other colors: in its rule `.bloom-page.game-theme-<name>`, or in the theme editor. Any that it does not set follows from others.

| Color | What it colors | When the theme does not set it |
|---|---|---|
| `--game-card-bg-color` | the light background of a card | `--game-draggable-bg-color`, 30% with white |
| `--game-card-outline-color` | the thick border of a card | `--game-draggable-bg-color`, 75% with black |
| `--game-drawer-bg-color` | the tray | `--game-page-bg-color` with a little of `--game-control-button-bg-color`, letting 13% of a picture behind it through |
| `--game-drawer-outline-color` | the border of the tray | `--game-control-button-bg-color` |
| `--game-drawer-button-bg-color` | the arrow buttons, and the scrollbar | `--game-drawer-outline-color` |
| `--game-drawer-button-color` | the arrows on the buttons | `--game-control-button-color` |

An arrow or a stack shows that it is pressed, with a shade between the color of the buttons and that of their arrows, for at least 140 ms. An arrow with nothing more behind it is pale and does not.

The mark around a tapped or chosen item, and around the places that it can go to, is `--game-selected-checkbox-bg-color`. A used item is the item itself, paler. The striped backs of the temporary stack look have
the colors of the buttons and of the card. A color can be partly transparent, such as `#ffffff80`. `data-drawer-background="none"` wins over the two colors of the tray.

## Cards

`data-show-as-card="true"` on the canvas element of a picture makes it a card, in a drawer or anywhere on a game page, and `"false"` keeps it from being one. The picture's own mark wins over what its drawer says. Without
one, the drawer's option holds. The Card that the author drags from the Game Tool is an ordinary picture with this mark: a piece with a target on a drag page, a choice on a Multiple Choice page. The colors
are those of the theme (see Colors). The author's way is "Show as a card" in the Game Tool while the picture is selected.

The card is drawn around the picture's own box, whose `width` and `height` stay the picture's.

## In play

**Scrolling.** A finger, a pen and the mouse do the same. What is meant is decided when the pointer has moved 8 px (4 px for the mouse):

- Less than 35 degrees off the direction of the row scrolls. The row follows the pointer, glides on after a flick, and gives a little past its ends and springs back, also when everything fits.
- Anything steeper takes the item out. So does leaving the drawer across its long side in the middle of a swipe, and holding still on an item for 0.3 seconds.
- A touch that stops a gliding row is no tap.
- The wheel scrolls, and so do the arrow keys, Home and End while something in the drawer has the focus.
- A tap or a drag on a stack only brings new things.

**Using an item.**

- *A choice, or a thing that a script waits for*: tapping it, or taking it out and letting go anywhere but on the drawer, is choosing it. It goes back to its place.
- *A piece of a drag game* goes where it is dropped, as anywhere. A tapped one flies to its target when one free target could take it, or all the free ones have the same `data-target-of`. When there are different ones, the
  piece is marked and the reader taps one of them. The page never picks the right target for the reader. A tap on a piece that lies on a target sends it back.
- With `drag`, a tap only plays the item's sound. With `tap`, an item cannot be pulled out.
- Enter on an item does what a tap does, in all three.

`shuffleOptions` shuffles the order in the drawer, whatever the sizes of the things. Options outside the drawer are shuffled among themselves. While Correct or Wrong shows, a drawer that holds only pieces is hidden, as they are.

**In a script**, find the things by role as anywhere else. What `startGame` returns may have

```js
itemWasChosen(item) { ... }   // the reader chose this item, by a tap, a drag or the keyboard
```

for things that have no `data-draggable-id`. A script that has it gets no click for them. Without it, choosing an item is a click on it. `host.itemWasUsed(item)` fades the item, or takes it out of the row, as the drawer says, until the task ends;
to keep it so in the next task, call it again at its start. (Pieces with a `data-draggable-id` come to `pieceWasDropped`, whether they were dragged or tapped.) A script that wants a thing in a drawer to be draggable gives it a
`data-draggable-id`. A thing that the script hides (`display: none`) leaves no gap in the row. Do not set `left`, `top`, `translate`, `z-index` or `clip-path` of a thing in a drawer; to take it out, remove its `data-in-drawer` and then place it. A copy that a
script makes of a thing in a drawer is not in the drawer.

## What a validator should flag

- `data-in-drawer` that names no `data-drawer-id` on the same page. The thing is then an ordinary canvas element, and may lie outside the page.
- Two drawers on one page with the same `data-drawer-id`, or a `game-drawer` without one.
- A drawer that is not a child of a `.bloom-canvas`, or a thing in another canvas than its drawer, or a thing that is a child of the drawer.
- A drawer with nothing in it, or one that comes after one of its things in the HTML.
- A thing in a drawer that is itself a drawer, a target (`data-target-of`), the page's `bloom-backgroundImage`, its header (`bloom-passive-element`), an element of the Correct or Wrong screen (`drag-item-correct`,
  `drag-item-wrong`), the sentence of an Order Words page, or a text with a drawn speech bubble (a `style` other than `none` in `data-bubble`).
- A thing that is higher than its drawer (wider, in a column), counting its card: its edges are cut off.
- An option with a value that is not in the table above, or `data-drawer-swipe="false"` with `data-drawer-ends="leave"` and no controls.
- `data-drawer-ends="stack"` on a Multiple Choice page that shows radio buttons or checkboxes: they stand beside the cards, and are covered in a stack.
- `data-drawer-stack-look`, in a book that is to be published.
- `data-show-as-card` on something that is not a picture.
- Elements with the class `game-drawer-control` or `game-item-ghost` in the saved HTML. They are made anew each time the page is shown.
- A thing outside the page's edge is **not** a fault when it is in a drawer.
