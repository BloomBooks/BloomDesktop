# Origami: how a page is divided into panes

A page's `.marginBox` holds either one area, or a **split** into two panes. A pane can hold another split, and so on.
In each area there is a picture, a text group, a video, a table, an activity, or nothing.

## One area

```html
<div class="marginBox">
  <div class="split-pane-component-inner">…a picture or a text group…</div>
</div>
```

## A split

```html
<div class="marginBox">
  <div class="split-pane horizontal-percent">
    <div class="split-pane-component position-top" style="bottom: 40%">
      <div class="split-pane-component-inner">…a picture…</div>
    </div>
    <div class="split-pane-divider horizontal-divider" style="bottom: 40%"></div>
    <div class="split-pane-component position-bottom" style="height: 40%">
      <div class="split-pane-component-inner">…a text group…</div>
    </div>
    <div class="split-pane-resize-shim"></div>
  </div>
</div>
```

| | Top and bottom | Side by side |
| --- | --- | --- |
| Class of the `.split-pane` | `horizontal-percent` | `vertical-percent` |
| First pane | `position-top` | `position-left` |
| Divider | `horizontal-divider` | `vertical-divider` |
| Second pane | `position-bottom` | `position-right` |
| Size on the first pane and on the divider | `bottom: N%` | `right: N%` |
| Size on the second pane | `height: N%` | `width: N%` |

The structure is strict:

- A `.split-pane` has exactly two `.split-pane-component` children with one `.split-pane-divider` between them. The
  `.split-pane-resize-shim` at the end is for dragging. Bloom adds and removes it, so it may be missing.
- **The three sizes are one number: how much the second pane takes.** The first pane gets the rest. In the example,
  the bottom pane takes 40% and the top pane 60%. Change all three together. When none of the three is there, Bloom
  chooses.
- A pane holds **one** thing: a `.split-pane-component-inner`, or another `.split-pane`.
- `min-height`, `min-width` and `title` attributes, and `style="position: relative;"` on an inner, are Bloom's own. Leave
  them.

Two older forms are also valid, and Bloom's own templates have the first. Do not change them just to tidy up:

- A nested `.split-pane` inside a pane's `.split-pane-component-inner`.
- A `.marginBox` that also has the class `split-pane-component`.

## Removing a pane

You cannot remove a pane by itself: half a split is broken, and the page keeps a hole there. **Replace the whole
`.split-pane` with what the other pane holds.**

Before, a spacer above a picture:

```html
<div class="split-pane-component position-top" style="bottom: 40%">      ← the pane around the split: stays
  <div class="split-pane horizontal-percent">                            ← the split: goes
    <div class="split-pane-component position-top" style="bottom: 92%">  ← the empty pane: goes
      <div class="split-pane-component-inner"></div>
    </div>
    <div class="split-pane-divider horizontal-divider" style="bottom: 92%"></div>
    <div class="split-pane-component position-bottom" style="height: 92%">  ← the other pane: goes
      <div class="split-pane-component-inner">…the picture…</div>           ← what it holds: stays
    </div>
  </div>
</div>
```

After:

```html
<div class="split-pane-component position-top" style="bottom: 40%">
  <div class="split-pane-component-inner">…the picture…</div>
</div>
```

The same holds when the split is directly in the `.marginBox`: what the other pane holds (an inner or a nested split)
becomes the margin box's child. Do not move the class or the size of the removed pane to the margin box or to the
outer pane. Bloom's own "remove" button once did that to margin boxes, and later versions of Bloom repair it.

When an inner wraps a nested split (the first older form), do the same one level at a time, from the inside out.

We tried this edit on 1,394 empty panes in 79 books from Bloom Library. The validator found no error in any of
them, and found every one of the panes that had been removed in a wrong way.

## Is an empty pane really empty?

The validator lists candidates: `node tools/validate/validate-book.mjs "<collection>" --only layout/empty-pane`. It counts a
pane as empty when it holds nothing, or only text boxes with no text in any language, or only the placeholder picture.
Those are three different things to the user:

- **Nothing**: a spacer, or an area where nobody has chosen what to put. This is the kind that people mean by "empty divs".
- **An empty text box**: perhaps a spacer, and perhaps a place that waits for a translation or for a student's answer.
- **A placeholder picture**: perhaps a picture that the book still needs.

Before you remove one, think about what it does. A thin pane between a picture and text was only space, and themes give that
space now ([appearance.md](appearance.md)). A large empty pane beside a small picture keeps the picture small: remove it, and
the picture grows. Books with the theme `legacy-5-6`, and books with no `appearance.json`, still need their spacers, since that
theme adds no space of its own. Say which kinds you mean to remove, and show the user a few pages first.

Removing panes changes the size of the areas that stay, so pictures and speech bubbles on canvases must be laid out again.
See "What only Bloom can do" in [canvas.md](canvas.md).

## Changing the layout

- **Swap two panes**: exchange what the panes hold, and leave the panes, their classes and their sizes.
- **Turn side by side into top and bottom**: change all the classes and the names of the three sizes, as in the table.
  On a tall page, a picture above text suits better than a picture beside it.
- **Center text up and down in its pane**: the class `bloom-vertical-align-center` on the text group (or
  `bloom-vertical-align-bottom`).

`origami-layout-mode` on a margin box, and any element with the classes `origami-ui` or `bloom-ui`, are parts of Bloom's
editor that got saved. They do no harm.

## See also

[pages.md](pages.md), [canvas.md](canvas.md), [translation-groups.md](translation-groups.md).

For maintainers: `src/BloomBrowserUI/bookEdit/js/origami.ts` (`closeClickHandler` removes a pane, and `setupLayoutMode` unwraps
an inner around a split), `src/BloomBrowserUI/lib/split-pane/`, `BookStorage.FixProblematicSplitPaneMarginBoxes`, and
`template books/standard-page-mixins.pug`.
