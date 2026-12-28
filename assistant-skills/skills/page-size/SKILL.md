---
name: page-size
description: "Change the paper or screen size of a Bloom book, or turn it from portrait to landscape: A4, A5, Letter, a phone screen. For a big book to read to a class, use big-book."
---

# Page size and orientation

Read [`many-books`](../many-books/SKILL.md) first, if you have not already.

One class on each page gives both, and all the pages of a book have the same one:

| | Classes |
| --- | --- |
| Paper | `A3Portrait` `A3Landscape` `A4Portrait` `A4Landscape` `A5Portrait` `A5Landscape` `A6Portrait` `A6Landscape` `B5Portrait` |
| US paper | `LetterPortrait` `LetterLandscape` `LegalPortrait` `LegalLandscape` `HalfLetterPortrait` `HalfLetterLandscape` `HalfFolioPortrait` `QuarterLetterPortrait` `QuarterLetterLandscape` `USComicPortrait` `Size6x9Portrait` `Size6x9Landscape` |
| Square, 13 cm | `Cm13Landscape` |
| Screens | `Device16x9Portrait` `Device16x9Landscape` `Ebook2x3Portrait` `Ebook7x5Landscape` |

`Device16x9` is the size for phones. Bloom calls it "Ebook 9x16 Portrait" and "Ebook 16x9 Landscape" in its menus. The
two `Ebook…` sizes are new in 2026, and older versions of Bloom do not know them. A template can offer fewer sizes. **A
book with a size that this Bloom does not know becomes `A5Portrait`.**

To change the size, replace the class on **every** page, the front and back matter too. Then:

- Panes have their sizes in percent, so they stretch with the page.
- **From portrait to landscape, put the picture and the text side by side.** One above the other, the picture becomes tiny.
  To portrait, do the reverse. "Changing the layout" in the skill [page-layout](../page-layout/SKILL.md) says how to turn the panes.
- **On a phone page in landscape, the picture on the front cover becomes tiny**, below the words. A custom cover with the picture beside
  them mends that: see the skill [front-and-back-matter](../front-and-back-matter/SKILL.md). Copy each language's text into it from the
  data div with its recording marks, or Bloom drops the voice.
- Text does not change size. From a phone page to A4, it is far too small; from A4 to a phone page, it overflows. See "For
  another page size" in the skill [fonts-and-styles](../fonts-and-styles/SKILL.md).
- A canvas and what lies on it have positions in pixels, measured on the old page. Only Bloom can mend them.
- The front and back matter come from the collection, so a book for paper in a collection for devices still gets those for
  devices. Tell the person.
- **A book for screens looks much better with the theme `edge-to-edge` or `rounded-border-ebook` than with `default`** (`cssThemeName` in
  `appearance.json`). If it has `default`, let the person choose from pictures of a page in each, or use `edge-to-edge` when they left it to
  you, and say so. Then make the pane of the picture just so wide that most pictures fill its height.
- On paper, such a theme has no margins that a printer could use: go back to `default`.
- On paper, quizzes, videos, music and buttons do nothing, and a phone's pictures may be too coarse: `tools/pictures/list-pictures.mjs`.

Have Bloom `finish` the book, and then look at its pages: [core/looking-at-pages.md](../../core/looking-at-pages.md).
