# Pages

Each page is a `<div>` with the class `bloom-page`, directly in `<body>`.

```html
<div
  class="bloom-page numberedPage customPage bloom-combinedPage A5Portrait side-right bloom-monolingual"
  data-page=""
  id="c3b8758a-c50f-49ca-acd8-3c2ee67c2d82"
  data-pagelineage="adcd48df-e9ab-4a07-afd4-6a24d0398382"
  data-page-number="1"
  lang=""
>
  <div class="pageLabel" lang="en" data-i18n="…">Basic Text &amp; Image</div>
  <div class="pageDescription" lang="en"></div>
  <div class="marginBox">…the content…</div>
</div>
```

- **`.marginBox`** holds the content, laid out with [origami](origami.md). It must exist, and it must have an element in
  it. If it does not, Bloom replaces the page with an apology. A page that is meant to be blank has an empty `<div
  class="split-pane-component-inner"></div>` in it.
- **`.pageLabel`** names the kind of page, for the user of Bloom. It goes before the margin box, never in it. It does
  not print.

## Kinds of page

| Class | Meaning |
| --- | --- |
| `numberedPage` | a page of the author's that gets a page number |
| `bloom-frontMatter`, `bloom-backMatter` | a cover, title or credits page, which Bloom rebuilds. See [xmatter.md](xmatter.md) |
| `customPage` | the user can change the layout |
| `bloom-interactive-page` | an activity, such as a quiz or game. See [games.md](games.md) |
| `bloom-nonprinting` | shown on screens only |
| `bloom-noreader` | printed only |
| `cover`, `coverColor` | has the cover's color |

`bloom-monolingual`, `bloom-bilingual` and `bloom-trilingual` say how many languages show. Bloom sets them.

## Page numbers and sides

**Bloom works these out for the whole book** whenever it updates the book, so you can leave them out or wrong:

- `side-right` and `side-left` alternate, starting with `side-right` on the first page of the file, the front cover. (In
  a right-to-left book they start with `side-left`.) Every page gets one, also the front and back matter. They decide
  which edge has the gutter.
- `data-page-number` is the printed number. It counts pages with `numberedPage` or `countPageButDoNotShowNumber`, and it
  is empty on a page without `numberedPage`. A page with `bloom-startPageNumbering` is number 1. The digits may be those
  of another script.

So **the printed number is not the position in the file**. When a user says "page 5", they mean the number they see:
find the page with `data-page-number="5"`.

## Page size and orientation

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
  a small stamp above the text. [origami.md](origami.md), "Changing the layout", says how to turn the panes.
- Text does not change size. From a phone page to A4, it is far too small; from A4 to a phone page, it overflows. Font
  sizes are in [styles](styles.md).
- A canvas and what lies on it have positions in pixels, measured on the old page. Only Bloom can work them out again.
  See "What only Bloom can do" in [canvas.md](canvas.md).
- The collection's front and back matter set does not change with the page size, so a book for paper in a collection for
  devices still gets the pages for devices. See [xmatter.md](xmatter.md).
- A theme for screens has no margins that a printer could use. See [appearance.md](appearance.md).
- Pictures made for a phone may be too coarse for paper: `tools/pictures/list-pictures.mjs`.
- Quizzes, videos, music and buttons do nothing on paper.
- A panes-side-by-side layout that suits a landscape page is too narrow on a portrait one. See [origami.md](origami.md).

Have Bloom `finish` the book, and then look at its pages: [../core/looking-at-pages.md](../core/looking-at-pages.md).

The class `layout-style-Default` or `layout-style-SplitAcrossPages` can stand next to the size. Older books have the
first; it means nothing special.

## Attributes

| Attribute | Meaning |
| --- | --- |
| `id` | the page's identity, a GUID. Links between pages use it (`#<id>`), so keep it when you change the page |
| `data-page` | empty on an ordinary page. `required singleton` on front and back matter. `extra` marks a page of a *template* that users can add to their books; do not put it on a page of a book |
| `data-pagelineage` | the ids of the template pages that this page was made from, oldest first, divided by `;` |
| `data-xmatter-page` | which front or back page it is. See [xmatter.md](xmatter.md) |
| `data-backgroundaudio`, `data-backgroundaudiovolume` | music. See [talking-books.md](talking-books.md) |
| `data-activity`, `data-tool-id` | the kind of activity |
| `lang` | empty. Leave it so |

## See also

[adding-a-page.md](adding-a-page.md), [origami.md](origami.md), [translation-groups.md](translation-groups.md),
[canvas.md](canvas.md).
