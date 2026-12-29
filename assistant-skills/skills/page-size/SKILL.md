---
name: page-size
description: "Change the paper or screen size of a Bloom book, or turn it from portrait to landscape: A4, A5, Letter, a phone screen. For a big book to read to a class, use big-book."
---

# Page size and orientation

## A landscape or portrait version of a book

One command does the whole job. Read, lock and save nothing first:

```
node <package>/tools/turn-book/turn-book.mjs "<book>" --to landscape --name "<new name>"
```

`--name`, in the person's language, is for the Collection tab.

Then say that it is ready, which pages it did not turn and why, and that you have not checked how it looks. End with the few things that
you could do next, as equals: check that all the words fit, and what suits the facts that the tool printed, such as a larger picture on
the cover, or samples of themes made for screens. Then wait.

## Another size

First read the skill [many-books](../many-books/SKILL.md).

One class gives both, the same on all pages:

| | Classes |
| --- | --- |
| Paper | `A3Portrait` `A3Landscape` `A4Portrait` `A4Landscape` `A5Portrait` `A5Landscape` `A6Portrait` `A6Landscape` `B5Portrait` |
| US paper | `LetterPortrait` `LetterLandscape` `LegalPortrait` `LegalLandscape` `HalfLetterPortrait` `HalfLetterLandscape` `HalfFolioPortrait` `QuarterLetterPortrait` `QuarterLetterLandscape` `USComicPortrait` `Size6x9Portrait` `Size6x9Landscape` |
| Square, 13 cm | `Cm13Landscape` |
| Screens | `Device16x9Portrait` `Device16x9Landscape` `Ebook2x3Portrait` `Ebook7x5Landscape` |

`Device16x9` is the size for phones. Bloom calls it "Ebook 9x16 Portrait" and "Ebook 16x9 Landscape" in its menus. The
two `Ebook…` sizes are new in 2026, and older Blooms do not know them. **A
book with a size that this Bloom does not know becomes `A5Portrait`.**

To change the size, replace the class on **every** page, the front and back matter too. Then:

- To turn the panes of a page yourself: the skill [page-layout](../page-layout/SKILL.md).
- On a phone page in landscape, the picture on the front cover is small, below the title. A custom cover can put it beside the words:
  the skill [front-and-back-matter](../front-and-back-matter/SKILL.md). Copy each language's text with its recording marks, or Bloom drops the voice.
- Text does not change size. From a phone page to A4, it is far too small; from A4 to a phone page, it overflows. See "For
  another page size" in the skill [fonts-and-styles](../fonts-and-styles/SKILL.md).
- A canvas and what lies on it have positions in pixels, measured on the old page. Only Bloom can mend them.
- The front and back matter come from the collection, so a book for paper in a collection for devices still gets those for
  devices. Tell the person.
- The themes `edge-to-edge` and `rounded-border-ebook` (`cssThemeName` in `appearance.json`) are made for screens and fill them.
- On paper, such a theme has no margins that a printer could use: go back to `default`.
- On paper, quizzes, videos, music and buttons do nothing, and a phone's pictures may be too coarse: `tools/pictures/list-pictures.mjs`.

Have Bloom `finish` the book, and then look at its pages: [core/looking-at-pages.md](../../core/looking-at-pages.md).
