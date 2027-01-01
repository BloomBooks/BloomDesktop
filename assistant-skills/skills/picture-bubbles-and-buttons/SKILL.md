---
name: picture-bubbles-and-buttons
description: "Add, change, color, move or remove what lies on a picture in a Bloom book: speech bubbles and their tails, captions, labels, videos, buttons that lead to a page or another book, a contents page of books. Also for which thing lies in front."
---

# Bubbles, captions, videos and buttons on a picture

A picture on a page is on a `.bloom-canvas`. What lies over the picture is in elements with the class `bloom-canvas-element`, directly
in that canvas. The one with `bloom-backgroundImage` is the main picture and comes first. The drawing of the bubbles,
`svg.comical-generated`, comes last.

- `style` on an element is its place and size in pixels.
- `data-bubble` is JSON with backquotes in place of quotes. It says what bubble to draw, its colors and its tails.
- **To change a color**, change it in two places: the value in `data-bubble`, and the `fill` in the drawing.
- Do not remove the drawing: readers that are not Bloom's editor show it. `svg.comical-alternate` are drawings for the
  other languages.
- **In a book whose `maintenanceLevel` is below 7**, what lies over a picture has the class `bloom-textOverPicture`. Do
  not mix the two: to add something, have Bloom finish the book first (`tools/bloom/bloom.mjs finish`).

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
- **A caption**, a box without a tail: `{`version`:`1.0`,`style`:`caption`,`tails`:[],`level`:3,`backgroundColors`:[`#RRGGBB`,`#RRGGBB`],`shadowOffset`:5}`. With two
  colors, the first turns into the second from top to bottom. With one, the box is plain.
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
  picture" in the skill [pictures](../pictures/SKILL.md), for another shape.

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
