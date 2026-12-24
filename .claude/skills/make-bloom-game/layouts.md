# Layouts that worked, and how to build them

Read the page size of your book before you place anything. Places are in the page's own pixels: 672 x 378 for Device16x9Landscape, 559 x 794 for A5Portrait, 864 x 576 for Size6x9Landscape. Bloom's buttons take the bottom right corner: x 490-660,
y 330-370 on the landscape page, and x 410-555, y 735-790 on the portrait one.

| Page | Layout |
|---|---|
| Multiple Choice with Pictures, landscape | header 35 high; four 144 x 155 choices at (53, 46), (213, 46), (53, 211), (213, 211); the template's result pictures at x 420-642, y 62-312 |
| Multiple Choice with Text and a picture, landscape | answers at x 52, 290 x 32, 42 apart from y 82, in `GameTextSmallStart-style`; picture 312 wide at (352, 78); result picture 110 high at x 14-24, y 258; result words at (95, 268), 380 x 90 |
| Order Words of seven words and a picture, landscape | picture 360 x 222 at (80, 46); sentence at (80, 276), 360 wide, in `GameDragSmallCenter-style`; result picture about 140 x 134 at (486, 52); result words 208 x 110 at (452, 198) |
| Words dragged into the gaps of three sentences, landscape | sentences at x 24, 644 x 30, 40 apart from y 54, in `GameTextSmallStart-style`; words 80 x 28 at x 372 and 492, y 190 and 238; picture 300 x 162 at (10, 182) |
| A question of 60 letters under the title bar, landscape | 636 wide, 50 high for two lines of 16 pt, at y 38 |
| Four pictures to put in order, landscape | numbers at y 76, 32 high, **above** the places; places 96 x 96 at y 119; pieces at y 232; all at x 56, 206, 356, 506; result picture at (36, 226) and words at (150, 236) |
| One place and a column of four pieces, landscape | pieces 84 x 69 at x 536, y 40, 72 apart. Their column takes the result |
| Four puzzle pieces with words (`page-html.md`, "Puzzle pieces"), landscape | pictures 97 x 117 at y 52 and x 38, 204, 370, 536; tiles 121 x 64 at y 256 and x 26, 192, 358, 524; results at y 278 |
| Four pictures and their pieces, 150 x 150, portrait | header 0-35, with room to 72 for a second line; picture over target in two columns, x 14 and 178 (picture top 72, target 226; picture 406, target 560); pieces in a column at x 390; results in that column at y 232-532, and the Wrong line at y 540 |

- **The lower left is the place for results** on a landscape page: a picture at (24, 270), 108 x 94, and words at (140, 276), 330 x 92. It is clear of the buttons, and only
  pieces stood there, which are hidden while a result shows.
- **Tiles of 30 pt words** need to be 54 px high, or tails and accents touch the edge. Ten letters need 224 px. Seven letters of 20 pt need 142.
- **Text sizes.** The template's answers, sentence and dragged words are 30 pt, which suits a word or two. For more, give the text boxes a style of 16 pt:
  `GameTextSmallStart-style`, `GameTextSmallCenter-style` or `GameDragSmallCenter-style` (`setText` takes the style).
- **Room.** Leave 4 px between a picture and its target, and about 30 px between pairs.
- **Result screens.** The template's rectangle and picture on the Correct and Wrong tabs cover the middle of the page. Move or delete them. The rectangle has the
  theme's color, so words in the theme's color cannot be read on it. On a drag page the pieces that the player did not use are hidden while a result shows, so
  the result can take their place.
- **Custom Game has no title bar.** For a drag page with an instruction, start from Drag Images to Targets: the builder takes away its pieces. The builder can also put a
  text box in `GameHeader-style` at (0, 0) of a Custom Game page.
- **Bloom makes no picture box smaller than about 30 px.** A smaller picture is drawn larger and out of place, with no message. Give it a clear margin first.
- **One line of 16 pt** needs a box 28 high, and rows 38 apart, because the outline of a chosen answer adds 6 pixels on every side. A letter of Andika is about 9.5 pixels wide. A text one pixel too wide wraps, gets a scroll bar, and hides its
  radio button.
- **Results beside a signer:** `signed-stories/makePages.mjs` in `convert-activepresenter-game` has places that leave a video free.
- **A picture or video dropped on a Multiple Choice page is an answer** until you take the class `game-choice` off it.
- **Pieces.** Give all pieces one size, because targets take the size of the largest.
- **Answers in a row with radio buttons.** The chosen answer gets a box round its words, which must not touch the next circle. For words like "17.5cm" in 16 pt: text boxes 74 wide, 121 from one to the next.
- **No words under a place that takes a letter.** On the Start tab Bloom draws the letter over them, so leave out the original's "?".
- **Words lie in front of every picture**, whatever their order on the page. A picture that must cover words needs a `z-index` in its style, such as 2000. Bloom keeps it.
- **A box with a color,** also a tile to drag: `background-color` and `border-radius` in the style of the canvas element are kept. Write them into the text's `data-bubble-alternate` too.
- **Emphasis.** Keep the bold and underlined words of an original. In a list, `<strong>`, `<em>` and `<u>` mark words in a text.
- **A crop** is stored as the canvas element's box plus the `img`'s inline `width` and negative `left` and `top`. In a list, `crop: { x, y, w, h }` is the part to show, as
  fractions. The box must have the crop's shape, or the picture stretches.
- **A gap in a sentence** is a run of no-break spaces (U+00A0), 16 for a word of 16 pt, with a target over it. `putTargetOnGap` in `bloomGame.mjs` measures the gap and puts
  the target there. Give it the width of the gap in the book's font, or it covers the word beside it. The target does not follow the words: a translator has to move it, so say so in your report.

## A style of the book's own

`addTextStyles.mjs` puts styles such as `{ "FlashCard-style": "font-size: 13pt; line-height: 1.3" }` in the book, with Bloom closed, and Bloom keeps them. Name one as the `style` of a text in a list.

## An ordinary page: a closing page, a teaching page or a menu

`buildCanvasPages.mjs` makes these pages from a list of their own, which can name the game pages of the other list:

```json
{ "name": "end", "after": "question 5", "background": "beach.jpg", "items": [
    { "text": "Thank you for playing.", "style": "GameTextMediumCenter-style", "box": [46, 90, 580, 50] },
    { "image": "again.png", "box": [291, 190, 90, 90], "href": "question 1" } ] }
```

- The canvas has the size that the book's own style sheets give it: 652 x 328 in one book, the whole 672 x 378 in another. The places are scaled to it. Give `background` a picture of its shape.
- A button that links to the first page of the score starts the whole game again.
- Give the words a style that has a size, such as `GameTextMediumCenter-style`. `Title-On-Cover-style` came out small, and the book's `normal-style` can name a font that readers lack.
- **A speech bubble, a recording, or a picture button with no white card:** `bubble`, `recording` and `plain` of an item, explained above `fillCanvasPage` in `bloomGame.mjs`. Leave room for a bubble at the page's edge. Bloom draws it when the page is opened the second time, which
  the builder does; `comical-generated` in the saved page shows that it is there.
- **A text that is a button** has padding inside, so make its box at least 46 px high, or Bloom marks it "Overflowing". When a button is a picture with a word on it, paint the word out, and lay a text with the same `href` over it.

## Words and places that are part of a picture

- **Words printed in a picture** cannot be translated. Paint them out, and put text boxes there. Leave the drawing itself as it is, and say in your report where a longer translation will not fit. A no-break space keeps a short label such as "c. ángulo" on one line. Ten letters of 16 pt need 94 px.
- **Places to tap in a picture** (its corners, the animals in it) are a Multiple Choice with Pictures page. Show the whole picture, and make each choice a cut-out of it, laid exactly over its own place, with
  `data-show-choice-markers="false"`. Make a choice of every spot that a player might tap, so that nothing is given away. Tint the cut-outs (`magick ... -compose multiply`), or nobody sees that they can be
  tapped. A rectangle does not work as such a choice, because Bloom draws every choice on a white card.
