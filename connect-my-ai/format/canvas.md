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

- A `.bloom-canvas` directly contains one or more `.bloom-canvas-element`. The one with `bloom-backgroundImage` is the main
  picture. The others lie over it, in the order of the `level` in `data-bubble`.
- A canvas element directly contains one thing: an image container, a text group, a video, a rectangle, or another item from
  Bloom's Canvas tool.
- A `.bloom-imageContainer` has exactly one `<img>`.
- `style` on a canvas element is its place and size in pixels. New background pictures have `width:100%; height:100%` until
  Bloom lays the page out.
- `data-bubble` is JSON with backquotes in place of quotes. It says what bubble to draw, and its color and tails. Do not change
  it by hand.
- `svg.comical-generated` is the drawing of the bubbles, which Bloom makes from `data-bubble`. Do not remove it: readers that are
  not Bloom's editor show it. `svg.comical-alternate` are drawings for the other languages.
- A cropped picture has a `style` on its `<img>` with a `width`, and perhaps `left` and `top`, larger than its frame.

## The structure in older books (`maintenanceLevel` below 7)

Most books on Bloom Library have this. The canvas is the element with `bloom-imageContainer`, with the `<img>` directly in it,
and what lies over it has the class `bloom-textOverPicture`:

```html
<div class="bloom-imageContainer bloom-leadingElement">
  <img src="lost%20dog.png" … />
  <div class="bloom-textOverPicture" style="left: 10.6%; top: 18.5%; …" data-bubble="…">…a text group…</div>
</div>
```

Books that were made for reading may name the picture in a style instead:
`<div class="bloom-imageContainer bloom-backgroundImage" style="background-image:url('lost%20dog.png')">`. So to find all the
pictures of a book, look for `<img>` elements **and** for `background-image` in `style` attributes.

Bloom converts a book to the new structure when it updates it. Do not convert one by hand, and do not mix the two
structures. If a job is easier with the new one, have the user open the book in Bloom first.

## Changing a picture

1. Put the new file in the book folder, with a new name.
2. Change the `src` (URL-encoded: `lost%20dog%20bw.png`).
3. Copy the copyright, creator and license **into the new file's own metadata**. Bloom takes them from the file and writes them
   over the attributes, so attributes that you set by hand do not last. If the file has none, the book shows that the credit is
   missing.
4. The cover's picture is also in the data div, as a plain file name. Change it there: see [data-div.md](data-div.md).
5. Leave `placeHolder.png` as it is. It marks a place with no picture.

If the new picture has the same ratio of width to height, nothing else needs to change. If not, Bloom must lay it out.

## What only Bloom can do

Places in pixels and `data-imgsizebasedon` were measured by a browser on the real page. They are wrong after you change the
**page size, the panes, or the shape of a picture**. Do not compute them. Bloom does it when the page is opened in the Edit tab, and
Bloom 6.5 and later can do it for a whole book:

- The user chooses **Update Book** in the book's menu in the Collection tab.
- A program can ask a running Bloom with `POST /bloom/api/external/process-book`. The caller must be on the same computer, Bloom
  must be on the Collection tab, and the book must not be in a Team Collection.
- `<meta name="pageLayoutUpdateLevel" content="-1">` in the head tells Bloom 6.5 and later that the layout has changed. Bloom then
  updates the pages by itself before it edits, publishes or shares the book. We read this in Bloom's source and have not tried it
  from outside.

Bloom scales what lies over a picture along with the picture. The user should still look at pages with bubbles, because text does
not scale.

## See also

[origami.md](origami.md), [book-folder.md](book-folder.md), [translation-groups.md](translation-groups.md).

For maintainers: `src/BloomBrowserUI/bookEdit/js/canvasElementManager/`, `toolbox/canvas/canvasElementConstants.ts`,
`BookStorage.MigrateToLevel5CanvasElement` and `MigrateToLevel7BloomCanvas`, `BookProcessor.cs`, `ImageUpdater.cs`.
