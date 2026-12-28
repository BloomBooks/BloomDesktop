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

To change the size, replace the class on **every** page, the front and back matter too. That is only the start:

- Panes have their sizes in percent, so they stretch with the page.
- **From portrait to landscape, put the picture and the text side by side.** If they stay one above the other, the picture becomes
  a small stamp above the text. "Changing the layout" in the skill [page-layout](../page-layout/SKILL.md) says how to turn the panes.
- **On a phone page in landscape, the picture on the front cover becomes tiny**, because Bloom puts it below the words. A custom cover, with the
  picture beside them, mends that: see the skill [front-and-back-matter](../front-and-back-matter/SKILL.md). Copy the text of every language
  into it from the data div, with its recording marks, or Bloom drops the voice from the cover. Look at the cover before you do the other books.
- Text does not change size. From a phone page to A4, it is far too small; from A4 to a phone page, it overflows. See "For
  another page size" in the skill [fonts-and-styles](../fonts-and-styles/SKILL.md).
- A canvas and what lies on it have positions in pixels, measured on the old page. Only Bloom can work them out again.
- The collection's front and back matter set does not change with the page size, so a book for paper in a collection for
  devices still gets the pages for devices. Tell the person.
- A theme for screens has no margins that a printer could use: set `cssThemeName` in `appearance.json` to `default`.
- Pictures made for a phone may be too coarse for paper: `tools/pictures/list-pictures.mjs`.
- Quizzes, videos, music and buttons do nothing on paper.
- A panes-side-by-side layout that suits a landscape page is too narrow on a portrait one.

Have Bloom `finish` the book, and then look at its pages: [core/looking-at-pages.md](../../core/looking-at-pages.md).
