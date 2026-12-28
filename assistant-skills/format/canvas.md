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
- `data-bubble` is JSON with backquotes in place of quotes. It says what bubble to draw, and its color and tails. To
  change a color, change it in two places: the value here, and the `fill` in the drawing below. For a new bubble, see
  "Adding a speech bubble or a caption".
- `svg.comical-generated` is the drawing of the bubbles, which Bloom makes from `data-bubble`. Do not remove it: readers
  that are not Bloom's editor show it. `svg.comical-alternate` are drawings for the other languages.
- `aria-hidden="true"` on the `.bloom-canvas` is the user's tick "This image should not be described". The description of
  the picture is a group beside it: [picture-descriptions.md](picture-descriptions.md).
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

## Adding a speech bubble or a caption

**See where the speaker's mouth is** with `page-pictures.mjs "<book>" --out <folder> --bubbles <page>`, before you choose any
number. It shows the canvas enlarged, under a grid that counts as the numbers of a bubble do. The picture's own file has
other pixels, and a mouth is so small that a place worked out from it is off by half a face. When the bubble is in the
file, run it again: it draws the bubbles without waiting for Bloom, and shows the end of each tail close up. A dashed line there
carries the tail on past its tip, and a question asks where it goes. This picture is for you. If you show the person one, make it with `--pages`.

Put a `.bloom-canvas-element` with a text group in it at the end of the `.bloom-canvas`, before the drawing, and give the
canvas the class `bloom-has-canvas-element`. Then have Bloom finish the book, which draws the bubble. When no Bloom
here can finish it, leave the note `pageLayoutUpdateLevel`: Bloom draws the bubble when the person opens the book, and until then
other pictures of the page show only the words. Do not draw it yourself. For a speech bubble:

```html
<div class="bloom-canvas-element" style="left: 20px; top: 20px; width: 150px; height: 40px;"
     data-bubble="{`version`:`1.0`,`style`:`speech`,`tails`:[{`tipX`:150,`tipY`:150,`midpointX`:125,`midpointY`:100}],`level`:2}">
  <div class="bloom-translationGroup bloom-leadingElement" data-default-languages="V">
    <div class="bloom-editable Bubble-style" lang="tpi" contenteditable="true"><p>Helpim mi!</p></div>
  </div>
</div>
```

- **The tail** ends at `tipX`, `tipY`, and bends through the midpoint. Like the element's `left` and `top`, they are pixels
  from the corner of the canvas. The balloon is drawn around the text box, and larger.
- **A good tail points at the mouth and stops well before it.** Its line, carried on past the tip, would reach the mouth. The tip
  itself stays clear of the face and the hair, in the open space between the balloon and the speaker. A short tail is fine.
- **Put the balloon on the side that the speaker looks to**, so that the line to the mouth does not cross the back or the top of
  the head, nor another figure. When there is no room on that side, above the speaker will do: only the line goes over the hair,
  and the tail stops before it.
- **To aim it**, think of a straight line from the middle of the text box to the mouth. Put the tip on that line, before the face,
  and the midpoint on it too, about halfway between the edge of the balloon and the tip. In the example, the middle of the box is at 95, 40
  and the mouth at 165, 180. For a bend, move the midpoint a little to one side. The tail then points in the direction of its last
  stretch, from the midpoint to the tip and turned a little further, so move the tip until the dashed line goes to the mouth again.
- **A caption**, a box without a tail: `{`version`:`1.0`,`style`:`caption`,`tails`:[],`level`:3,`backgroundColors`:[`#FFFFFF`,`#DFB28B`],`shadowOffset`:5}`.
- The other styles are `thought`, `pointedArcs` (an exclamation), `ellipse`, `circle`, `rectangle` and `none` (only the words).
- **Each has its own `level`**, one higher than the last. Bloom takes two with the same level for parts of one bubble.
- **Two joined bubbles**, for one speaker who says two things: both have the same `level`; the first has also `order`:1 and
  the only tail that points at the mouth. The second has `order`:2, the same style, and one tail with `joiner`:true, whose tip is in the
  first. Bloom draws the joint.
- **Rounded corners** of a caption: `cornerRadiusX`:8,`cornerRadiusY`:8 in `data-bubble`.
- **Space between the words and the border**: `.Bubble-style { padding: 10px !important; }` in `userModifiedStyles`, for all
  boxes of that style.
- To make a page of several panels, put more pictures on the canvas the same way: an element with style `none`, and in it a
  `.bloom-imageContainer` with an `<img>` that is cropped.
- **A book that somebody made from nothing cannot be published with these unless the collection has a subscription** of the
  Pro level or higher. A translation of another book can. Tell the person before you add the first one.

## Moving things, and what lies in front

- **To move or resize an element with text, change its `style` and take the attribute `data-bubble-alternate` off every text box
  in it.** It remembers the place for each language, and Bloom puts the element back there. A tail does not move along: change
  its four numbers too.
- **What comes later in the `.bloom-canvas` lies in front.** To bring an element to the front, move it to the end (before the
  drawing), with the highest `level`; to send it back, put it right after the main picture. Then have Bloom finish the book.
- **To make a picture that lies on the canvas the main picture**, delete its element and put the picture in as in "Changing a
  picture", for another shape.

## Videos, buttons and books on a canvas

Each is a `.bloom-canvas-element` like a picture, with style `none` and a `level` of its own.

- **A video**: `<div class="bloom-videoContainer bloom-leadingElement"><video><source src="video/<name>.mp4"></source></video></div>`.
- **A button**: the element has the class `bloom-canvas-button` too, and `data-href` says where it leads: `#<page id>` to a page of
  this book, `/book/<bookInstanceId>` to another book of the collection, with `#<page id>` after it to a page there, `back` to
  where the reader came from, or a web address. In it is a picture, or a text group whose boxes have the style
  `navigation-label-button-style`, or both, with `Label-style`. With text it also needs the class `bloom-noAutoHeight`.
- **A grid of books** to tap, such as a contents page: `<div class="bloom-link-grid">` with one of these for each book. The page
  "Page with Simple Book Grid" of `tools/pages/add-page.mjs` has an empty one.

  ```html
  <div class="bloom-bookButton" data-href="/book/<bookInstanceId>" data-bloom-book-id="<bookInstanceId>">
    <img src="bookButton-<bookInstanceId>.jpg"></img><p>The Lost Dog</p>
  </div>
  ```

  The picture is a copy of that book's `coverImage200.jpg`.

Buttons work only on screens. A link to another book works where that book is too: on bloomlibrary.org, or in an app
that holds both. These need a Pro subscription, like bubbles.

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
4. The cover's picture is also in the data div: see [data-div.md](data-div.md).
5. Leave `placeHolder.png` as it is. It marks a place with no picture.

**Where free pictures are.** If Art of Reading is installed, its folder is `%ProgramData%\SIL\ImageCollections\Art Of
Reading`: `index.txt` has a line for each of its ink drawings, with tabs between the file name, the artist, the country
and the words to search by, in twelve languages. The files are in `images\<country>\` and carry their credit. On the internet,
`https://api.openverse.org/v1/images/?q=dog&license=by,by-sa,cc0` needs no key and gives each picture's address, creator
and license. Look at a picture before you use it, and show the person your choice.

**A white background** on a colored page or over another picture: Bloom makes it transparent by itself in line drawings.
The class `bloom-transparent` on the `<img>` does it for any picture, and `bloom-opaque` keeps the white (Bloom 6.5). For
the cover, the class goes on `coverImage` in the data div. Pictures of pages that you make from the files show it white
in any case.

## Cropping a picture

The file stays whole. The frame (`.bloom-canvas-element`) has the size of the part that shows, and the `<img>` in it has the
size of the whole picture at that scale: `style="width: 576px; left: -230px; top: -44px"`. `cropEdits` in
`tools/lib/pictures.mjs` works the numbers out, for your program ([../core/writing-a-program.md](../core/writing-a-program.md)):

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
`tools/bloom/bloom.mjs finish`, or leave Bloom the note `pageLayoutUpdateLevel` with `-1`: see
[../core/what-bloom-does.md](../core/what-bloom-does.md).

Bloom scales what lies over a picture along with the picture. Look at pages with bubbles afterwards, because text does
not scale.

## See also

[origami.md](origami.md), [book-folder.md](book-folder.md), [translation-groups.md](translation-groups.md).
