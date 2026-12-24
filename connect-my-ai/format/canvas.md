# Pictures and canvases

A picture on a page is on a **canvas**: an area that holds a background picture, and whatever the user has put over it,
such as speech bubbles, labels and more pictures.

## The structure in Bloom 6.2 and later (`maintenanceLevel` 7 or more)

```html
<div class="bloom-canvas bloom-has-canvas-element bloom-leadingElement" data-imgsizebasedon="469,539">
  <div class="bloom-canvas-element bloom-backgroundImage" style="width: 468.672px; height: 386.498px; left: 0px; top: 96.0244px;">
    <div class="bloom-imageContainer">
      <img src="lost%20dog.png" alt="" data-copyright="Copyright © 2024, …" data-creator="…" data-license="cc-by" />
    </div>
  </div>
  <div class="bloom-canvas-element" style="left: 50px; top: 100px; width: 200px; height: 60px;"
       data-bubble="{`version`:`1.0`,`style`:`caption`,…}">
    <div class="bloom-translationGroup" data-default-languages="V">
      <div class="bloom-editable Bubble-style" lang="en" contenteditable="true"><p>Help!</p></div>
    </div>
  </div>
  <svg class="comical-generated">…</svg>
</div>
```

- A `.bloom-canvas` directly contains one or more `.bloom-canvas-element`. The one with `bloom-backgroundImage` is the
  main picture. The others lie over it, in the order of the `level` in `data-bubble`.
- A canvas element directly contains one thing: an image container, a text group, a video, a rectangle, or another item
  from Bloom's Canvas tool.
- A `.bloom-imageContainer` has exactly one `<img>`.
- `style` on a canvas element is its place and size in pixels. New background pictures have `width:100%; height:100%`
  until Bloom lays the page out.
- `data-bubble` is JSON with backquotes in place of quotes. It says what bubble to draw, and its color and tails. The
  one change to make by hand is a color, and then in two places: the value here, and the `fill` in the drawing below.
  Leave shapes and places to Bloom.
- `svg.comical-generated` is the drawing of the bubbles, which Bloom makes from `data-bubble`. Do not remove it: readers
  that are not Bloom's editor show it. `svg.comical-alternate` are drawings for the other languages.
- `aria-hidden="true"` on the `.bloom-canvas` is the user's tick "This image should not be described". The description of
  the picture is a group beside it: [picture-descriptions.md](picture-descriptions.md).
- A cropped picture has a `style` on its `<img>` with a `width`, and perhaps `left` and `top`, larger than its frame.

## The structure in older books (`maintenanceLevel` below 7)

Most books on Bloom Library have this. The canvas is the element with `bloom-imageContainer`, with the `<img>` directly
in it, and what lies over it has the class `bloom-textOverPicture`:

```html
<div class="bloom-imageContainer bloom-leadingElement">
  <img src="lost%20dog.png" … />
  <div class="bloom-textOverPicture" style="left: 10.6%; top: 18.5%; …" data-bubble="…">…a text group…</div>
</div>
```

Books that were made for reading may name the picture in a style instead: `<div class="bloom-imageContainer
bloom-backgroundImage" style="background-image:url('lost%20dog.png')">`. So to find all the pictures of a book, look for
`<img>` elements **and** for `background-image` in `style` attributes.

Bloom converts a book to the new structure when it updates it. Do not convert one by hand, and do not mix the two
structures. If a job is easier with the new one, have Bloom finish the book first (`tools/bloom/bloom.mjs finish`).

## Changing a picture

1. Put the new file in the book folder, with a new name.
2. Copy the credit into it with `tools/pictures/copy-credit.mjs`. Bloom takes the copyright, creator and license from
   the file and writes them over the attributes on the page, so attributes that you set by hand do not last.
3. **Same shape** (ratio of width to height) as the old one: change the `src` (URL-encoded: `lost%20dog%20bw.png`), and
   nothing on the page moves. **Another shape**: replace the whole frame. Take out the canvas element with
   `bloom-backgroundImage`, and put a plain `<img src="new.jpg">` directly into the `.bloom-canvas`. Bloom keeps an old
   frame as long as it is there, with the old shape, and taking out only its numbers or `data-imgsizebasedon` does not
   help. Then have Bloom lay out the book.
4. The cover's picture is also in the data div: see [data-div.md](data-div.md).
5. Leave `placeHolder.png` as it is. It marks a place with no picture.

## What only Bloom can do

Places in pixels and `data-imgsizebasedon` were measured by a browser on the real page. They are wrong after you change
the **page size, the margins, the panes, or the shape of a picture**. Do not compute them. Have Bloom do it with
`tools/bloom/bloom.mjs finish`, or leave Bloom the note `pageLayoutUpdateLevel` with `-1`: see
[../core/what-bloom-does.md](../core/what-bloom-does.md).

Bloom scales what lies over a picture along with the picture. Look at pages with bubbles afterwards, because text does
not scale.

## See also

[origami.md](origami.md), [book-folder.md](book-folder.md), [translation-groups.md](translation-groups.md).
