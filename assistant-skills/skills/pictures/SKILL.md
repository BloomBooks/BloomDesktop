---
name: pictures
description: "Replace, add, crop, turn or resize a picture in a Bloom book, keep its credit, find free pictures, make a white background transparent, or let a page move over a picture (motion). Not for an AI that redraws or sharpens it (redraw-pictures-with-ai), nor for what lies on it (picture-bubbles-and-buttons)."
---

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
  main picture.
- **What comes later in the HTML lies on top**, and it gets the clicks. The `level` in `data-bubble` does not change that: it
  orders only the bubbles that Bloom draws. So keep the main picture first, add new elements after it, and number the levels in
  the same order. A main picture that comes later covers what is before it, and nobody sees that when it is still empty.
- A canvas element directly contains one thing: an image container, a text group, a video, a rectangle, or another item
  from Bloom's Canvas tool.
- A `.bloom-imageContainer` has exactly one `<img>`.
- `style` on a canvas element is its place and size in pixels. New background pictures have `width:100%; height:100%`
  until Bloom lays the page out.
- `data-bubble` is JSON with backquotes in place of quotes. It says what bubble to draw, and its color and tails. How to
  add, change and move bubbles, captions, videos and buttons is in the skill [picture-bubbles-and-buttons](../picture-bubbles-and-buttons/SKILL.md).
- `svg.comical-generated` is the drawing of the bubbles, which Bloom makes from `data-bubble`. Do not remove it: readers
  that are not Bloom's editor show it. `svg.comical-alternate` are drawings for the other languages.
- `aria-hidden="true"` on the `.bloom-canvas` is the user's tick "This image should not be described". The description of
  the picture is a group beside it, `bloom-imageDescription`.
- A cropped picture has a `style` on its `<img>`: see "Cropping a picture".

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
2. Put the credit into it with `tools/pictures/copy-credit.mjs`: that of the old file, or one that you give with
   `--artist`, `--copyright` and `--license`. Bloom takes the copyright, creator and license from the file and writes
   them over the attributes on the page, so attributes that you set by hand do not last. To give one credit to all
   pictures of a book, name them all, and leave out `license.png` and the thumbnails.
3. **Same shape** (ratio of width to height) as the old one: change the `src` (URL-encoded: `lost%20dog%20bw.png`), and
   nothing on the page moves. **Another shape**: replace the whole frame. Take out the canvas element with
   `bloom-backgroundImage`, and put a plain `<img src="new.jpg">` directly into the `.bloom-canvas`. Bloom keeps an old
   frame as long as it is there, with the old shape, and taking out only its numbers or `data-imgsizebasedon` does not
   help. Then have Bloom lay out the book.
4. The cover's picture is also in the data div: see [data-div.md](../../format/data-div.md).
5. Leave `placeHolder.png` as it is. It marks a place with no picture. The person sees its gray flower only while nothing else
   lies on that canvas, so not on a game page, and readers never see it.
6. **Run `tools/pictures/check-credits.mjs` at the end**, because the comparison of books does not see inside picture files. Most programs drop the
   credit, Bloom's `gm.exe` too when it writes a PNG or changes the type of a file.
7. **Look at the license.** One with `-nd` (no derivatives) does not allow changed pictures to be shared, so tell the person.

Bloom deletes a picture that no page uses, so keep the original outside the collection if the person wants it.

A picture that is printed looks sharp from near by at 150 dots per inch, and well printed books use 300. `tools/pictures/list-pictures.mjs`
gives the number for each picture on its page, and lists the places that still wait for a picture.

**Where free pictures are.** If Art of Reading is installed, its folder is `%ProgramData%\SIL\ImageCollections\Art Of
Reading`: `index.txt` has a line for each of its ink drawings, with tabs between the file name, the artist, the country
and the words to search by, in twelve languages. The files are in `images\<country>\` and carry their credit. On the internet,
`https://api.openverse.org/v1/images/?q=dog&license=by,by-sa,cc0` needs no key and gives each picture's address, creator
and license. Look at a picture before you use it, and show the person your choice.

**A white background** on a colored page or over another picture: Bloom makes it transparent by itself in line drawings.
The class `bloom-transparent` on the `<img>` does it for any picture, and `bloom-opaque` keeps the white (Bloom 6.5). For
the cover, the class goes on `coverImage` in the data div. Pictures of pages that you make from the files show it white
in any case.

## Changing the picture file itself

The program for this comes with Bloom, beside `Bloom.exe` (`%LOCALAPPDATA%\Bloom\current`), and needs no permission to use.

- **`gm\gm.exe`** (GraphicsMagick) resizes, crops, straightens (`-rotate 1.5`), changes light and color (`-normalize`),
  removes dots (`-despeckle`). It reads and writes PNG and JPEG. **It cannot open a path with letters such as ŋ, ɔ or
  Cyrillic ones**, which many book folders have. So copy the picture to a plain name in your work folder, run `gm`
  there, and copy the result back with Node.
- **When a job needs parts of the book's own pictures**, such as the cap and the tree for a game, crop them with `gm` and make
  the thing. If clean cut-outs would look clearly better, offer them afterwards, with the price (the skill [redraw-pictures-with-ai](../redraw-pictures-with-ai/SKILL.md)).

## Cropping a picture

The file stays whole. The frame (`.bloom-canvas-element`) has the size of the part that shows, and the `<img>` in it has the
size of the whole picture at that scale: `style="width: 576px; left: -230px; top: -44px"`. `cropEdits` in
`tools/lib/pictures.mjs` works the numbers out, for your program ([core/writing-a-program.md](../../core/writing-a-program.md)):

```js
const { cropEdits, pictureSize } = await import(lib + "lib/pictures.mjs");
edits.push(...cropEdits(img, pictureSize(fs.readFileSync(pictureFile)), { left: 300, top: 0, width: 500, height: 640 }));
```

- The part is in dots of the file, so look at the picture itself to find it. `"fill"` crops evenly until the picture
  fills its space (Bloom's "Expand image to fill space"), and `"all"` takes off cropping, turning and flipping ("Reset image").
- For the cover, give it the `coverImage` element of the data div in place of the `<img>`.
- Bloom has to have laid out the page before. Then the numbers are right at once, and no `finish` is needed.
- What lies over the picture stays where it was, so look at pages with bubbles.

## Motion: moving over a picture

`data-initialrect="0 0 0.75 0.75" data-finalrect="0.4 0.3 0.4 0.4"` on the first `.bloom-canvas` of a page makes Bloom Player
move from one part of the picture to the other, while the page is read. The numbers are left, top, width and height, as
shares of the canvas, and **the width equals the height**, or the picture is stretched. Readers see it when they turn the phone
sideways, and only if `publish-settings.json` has `"motion": true` under `bloomPUB` (the "Motion Book" box in the Publish
tab). It needs a Pro subscription.

## What only Bloom can do

Places in pixels and `data-imgsizebasedon` were measured by a browser on the real page. They are wrong after you change
the **page size, the margins, the panes, or the shape of a picture**. Do not compute them. Have Bloom do it with
`tools/bloom/bloom.mjs finish`, or leave Bloom the note `<meta name="pageLayoutUpdateLevel" content="-1">` in the head.

Bloom scales what lies over a picture along with the picture. Look at pages with bubbles afterwards, because text does
not scale.
