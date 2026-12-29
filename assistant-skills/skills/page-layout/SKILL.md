---
name: page-layout
description: "Change how a page of a Bloom book is divided: picture above or beside the text, more room for one of them, split a page or take a part away, center text up and down. This is what Bloom calls Change Layout. Not for the paper or screen size (page-size), nor for blank strips in many books (remove-empty-panes)."
---

# Origami: how a page is divided into panes

A page's `.marginBox` holds either one area, or a **split** into two panes. A pane can hold another split, and so on. In
each area there is a picture, a text group, a video, a table, an activity, or nothing.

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
- **The three sizes are one number: how much the second pane takes.** The first pane gets the rest. In the example, the
  bottom pane takes 40% and the top pane 60%. Change all three together. When none of the three is there, Bloom chooses.
- A pane holds **one** thing: a `.split-pane-component-inner`, or another `.split-pane`.
- `min-height`, `min-width` and `title` attributes, and `style="position: relative;"` on an inner, are Bloom's own.
  Leave them.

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
becomes the margin box's child. Do not move the class or the size of the removed pane to the margin box or to the outer
pane. Bloom's own "remove" button once did that to margin boxes, and later versions of Bloom repair it.

When an inner wraps a nested split (the first older form), do the same one level at a time, from the inside out.

`withoutPanes` in `tools/lib/panes.mjs` makes this edit.

## Empty panes

A pane that looks empty may hold a text box that waits for a translation or an answer, text in a language that does not
show, a placeholder for a missing picture, or nothing. `readAreas` in `tools/lib/panes.mjs` tells these apart, and says
where each pane is on the page. Older books have many panes that hold nothing, because that was once the only way to put
space between things. With the theme `legacy-5-6` they still are the space, and at the edge of the page they can be the
only margin that a text has. To clear them from many books, use
the skill [remove-empty-panes](../remove-empty-panes/SKILL.md).

## The space between a picture and text

With `legacy-5-6` there is none. With the other themes, Bloom's page stylesheet (`basePage.css`) gives a text box
padding of its own towards the pane beside it, and it goes by **the exact place of the pane in the tree**, not by what
is beside it. With 1em, that is about 4 to 7 mm at the usual sizes.

| Place of the text | Space towards the picture |
| --- | --- |
| One of the two panes of the first split, the one directly in the margin box. So also the lowest of three when the upper pane is the one that is divided again | yes |
| The lowest of three panes when the lower pane is the one that is divided again | yes, above it |
| Text above a picture that is above something else; text below a picture in the left or right half of a page | only in some forms of the markup |
| Anywhere deeper, or **the middle one of three**, such as a heading between the picture and a paragraph | **no** |

So removing an empty pane does two things: its own space is gone, and the panes that stay move up in the tree and may
gain or lose padding. In a trial, seven pages had a heading between the strip and a paragraph. Without the strip the
heading stood 3 to 6 mm from the picture, against 13 to 17 before, and the gap between the heading and its paragraph
grew. `hasOwnSpace` and `pathWithout` in `tools/lib/panes.mjs` tell whether a pane has the padding, and `check-fit.mjs
--before` reports such pages as MUCH CLOSER.

After any change to panes, the pictures and speech bubbles on canvases must be laid out again, which only Bloom can do: `bloom.mjs finish`.

## Changing the layout

- **Move a divider**: `shareEdits(page, path, percent, html)` in `tools/lib/panes.mjs` changes the three numbers
  together. Add `layoutAgainEdit`, because the picture gets another size.
- **Swap two panes**: exchange what the panes hold, and leave the panes, their classes and their sizes.
- **Turn side by side into top and bottom**: change all the classes and the names of the three sizes, as in the table.
  On a tall page, a picture above text suits better than a picture beside it.
- **Turn top and bottom into side by side**, for a landscape page: the same table, the other way. Give the picture about
  half of the width or more, and add `layoutAgainEdit`.
- **Center text up and down in its pane**: the class `bloom-vertical-align-center` on the text group (or
  `bloom-vertical-align-bottom`).

`origami-layout-mode` on a margin box, and any element with the classes `origami-ui` or `bloom-ui`, are parts of Bloom's
editor that got saved. They do no harm.
