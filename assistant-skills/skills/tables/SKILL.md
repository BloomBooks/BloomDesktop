---
name: tables
description: "Make or change a table in a Bloom book: rows, columns, merged cells, lines, colors of cells."
---

# Tables

Bloom 6.6 can put a table in a pane or on a canvas. It is an experimental feature: the person turns it on first, under Settings >
Experimental > Tables, or they can change only the words in it. It needs a Pro subscription.

```html
<div class="bloom-table bloom-leadingElement" data-column-widths="fill,fill,60px" data-row-heights="hug,fill">
  <div class="bloom-cell" data-content-type="text" data-span-x="2" data-bg="#RRGGBB" data-align="center">
    <div class="bloom-translationGroup bloom-trailingElement normal-style" data-default-languages="CL1">
      <div class="bloom-editable normal-style" lang="tpi" contenteditable="true"><p>Dok</p></div>
    </div>
  </div>
  <div class="bloom-cell bloom-skip" data-content-type="text">…</div>
  …
</div>
```

It goes into the `.split-pane-component-inner` in place of the text group, or into a `.bloom-canvas-element` with style `none` and
the class `bloom-noAutoHeight`. **Write only these attributes, and have Bloom finish the book.** Bloom makes the `style` of the table and its cells from
them each time, also when the person opens the book after you left the note `pageLayoutUpdateLevel`.

- **The cells stand row by row, and there is one for every place**: columns times rows, also those that a merged cell covers.
  So to add, move or delete a row or a column, change the cells and the list of heights or widths together.
- **Sizes**: `fill` takes a share of the space, `hug` is as large as the content, or `60px`.
- **Merged cells**: `data-span-x` and `data-span-y` on the first cell, and the class `bloom-skip` on each cell that it covers.
- **A cell**: `data-bg` (color), `data-align` (`start`, `center`, `end`), `data-valign` (`top`, `center`, `bottom`), `data-pad` (space
  inside, such as `4px`). `data-bg` can stand on the table too.
- **Lines**: `data-border-default='{"weight":3,"style":"dashed","color":"#RRGGBB"}'` on the table is for all of them. Styles are `solid`, `dashed`,
  `dotted`, `double` and `none`. For single lines, `data-edges-h` has a list for each line across, from the top edge to the bottom one,
  with an object for each column: `{}`, or `{"south":{"weight":6,"style":"solid","color":"#RRGGBB"}}`. `data-edges-v` has a list for each row,
  with an object for each line down, from the left edge to the right one, and `east` in place of `south`.
- **Rounded corners**: `data-corners='{"radius":12}'` on the table.
- **A picture in a cell**: `data-content-type="image"`, and in it a `.bloom-canvas` with its main picture, as in the skill [pictures](../pictures/SKILL.md).
