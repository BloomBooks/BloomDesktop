# Layouts that worked, and how to build them

Places are in the page's own pixels: 672 x 378 for Device16x9Landscape, 559 x 794 for A5Portrait. Bloom's buttons take the bottom right corner: x 490-660,
y 330-370 on the landscape page, and x 410-555, y 735-790 on the portrait one.

| Page | Layout |
|---|---|
| Multiple Choice with Pictures, landscape | header 35 high; four 144 x 155 choices at (53, 46), (213, 46), (53, 211), (213, 211); the template's result pictures at x 420-642, y 62-312 |
| Multiple Choice with Text and a picture, landscape | answers at x 52, 290 x 32, 42 apart from y 82, in `GameTextSmallStart-style`; picture 312 wide at (352, 78); result picture 110 high at x 14-24, y 258; result words at (95, 268), 380 x 90 |
| Order Words of seven words and a picture, landscape | picture 360 x 222 at (80, 46); sentence at (80, 276), 360 wide, in `GameDragSmallCenter-style`; result picture about 140 x 134 at (486, 52); result words 208 x 110 at (452, 198) |
| Words dragged into the gaps of three sentences, landscape | sentences at x 24, 644 x 30, 40 apart from y 54, in `GameTextSmallStart-style`; words 80 x 28 at x 372 and 492, y 190 and 238; picture 300 x 162 at (10, 182) |
| Four pictures and their pieces, 150 x 150, portrait | header 0-35, with room to 72 for a second line; picture over target in two columns, x 14 and 178 (picture top 72, target 226; picture 406, target 560); pieces in a column at x 390; results in that column at y 232-532, and the Wrong line at y 540 |

- **The lower left is the place for results** on a landscape page: a picture at (24, 270), 108 x 94, and words at (140, 276), 330 x 92. It is clear of the buttons, and only
  pieces stood there, which are hidden while a result shows.
- **Tiles of 30 pt words** need to be 54 px high, or tails and accents touch the edge. A word of nine letters needs 220 px.
- **Text sizes.** The template's answers, sentence and dragged words are 30 pt, which suits a word or two. For more, give the text boxes a style of 16 pt:
  `GameTextSmallStart-style`, `GameTextSmallCenter-style` or `GameDragSmallCenter-style` (`setText` takes the style).
- **Room.** Leave 4 px between a picture and its target, and about 30 px between pairs.
- **Result screens.** The template's rectangle and picture on the Correct and Wrong tabs cover the middle of the page. Move or delete them. The rectangle has the
  theme's color, so words in the theme's color cannot be read on it. On a drag page the pieces that the player did not use are hidden while a result shows, so
  the result can take their place.
- **Custom Game has no title bar.** For a drag page with an instruction, start from Drag Images to Targets: the builder takes away its pieces. The builder can also put a
  text box in `GameHeader-style` at (0, 0) of a Custom Game page.
- **A picture or video dropped on a Multiple Choice page is an answer** until you take the class `game-choice` off it.
- **Pieces.** Give all pieces one size, because targets take the size of the largest.
- **Answers in a row with radio buttons.** The chosen answer gets a box round its words, which must not touch the next circle. For words like "17.5cm" in 16 pt: text boxes 74 wide, 121 from one to the next.
- **No words under a place that takes a letter.** On the Start tab Bloom draws the letter over them, so leave out the original's "?".
- **A crop** is stored as the canvas element's box plus the `img`'s inline `width` and negative `left` and `top`. In a list, `crop: { x, y, w, h }` is the part to show, as
  fractions. The box must have the crop's shape, or the picture stretches.
- **A gap in a sentence** is a run of no-break spaces (U+00A0), 16 for a word of 16 pt, with a target over it. `putTargetOnGap` in `bloomGame.mjs` measures the gap and puts
  the target there. The target does not follow the words: a translator has to move it, so say so in your report.

## An ordinary page: a closing page, or a menu

The page builder makes game pages only. For the author's closing words, a restart button or a menu, add a Canvas page of the Basic Book template with `bloomGame.mjs`:

```js
await g.goToPage(b.page, lastGamePageId); // the new page goes after it
await new Promise((r) => setTimeout(r, 2000)); // sooner, the page can fail to come, with no message
const before = new Set(await g.pageIds(b.page));
await g.api(b.page, "addPage", {
    templateBookPath: path.join(g.repoRoot, "output/browser/templates/template books/Basic Book/Basic Book.html"),
    pageId: "3d5adbdc-d42e-4b32-8032-04910cea0036", // Canvas
    numberToAdd: 1, convertWholeBook: false, allowDataLoss: false, dataToolId: "",
}, "application/json");
const id = await g.waitFor(async () => (await g.pageIds(b.page)).find((x) => !before.has(x)), "no page came", 60000);
```

Then add its elements to the `.bloom-canvas` of the live page, as "A menu page" in `page-html.md` shows them.

- A button that links to the first page of the score starts the whole game again.
- Give the words a style that has a size, such as `GameTextMediumCenter-style`. `Title-On-Cover-style` came out small, and the book's `normal-style` can name a font that readers lack.
- The canvas can be smaller than a game page's: see "A picture behind the whole page" in `page-html.md`.
