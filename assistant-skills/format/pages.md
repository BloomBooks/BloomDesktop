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

- **`.marginBox`** holds the content, laid out with [page-layout](../skills/page-layout/SKILL.md). It must exist, and it must have an element in
  it. If it does not, Bloom replaces the page with an apology. A page that is meant to be blank has an empty `<div
  class="split-pane-component-inner"></div>` in it.
- **`.pageLabel`** names the kind of page, for the user of Bloom. It goes before the margin box, never in it. It does
  not print.

## Kinds of page

| Class | Meaning |
| --- | --- |
| `numberedPage` | a page of the author's that gets a page number |
| `bloom-frontMatter`, `bloom-backMatter` | a cover, title or credits page, which Bloom rebuilds. See [front-and-back-matter](../skills/front-and-back-matter/SKILL.md) |
| `customPage` | the user can change the layout |
| `bloom-interactive-page` | a game or a quiz. See [games](../skills/games/SKILL.md) |
| `bloom-nonprinting` | shown on screens only |
| `bloom-noreader` | printed only |
| `bloom-hide-in-player` | in the published book, but never shown on a screen, such as [Game Media](../skills/games-scripted/game-media.md). With `bloom-nonprinting`, not printed either |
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

One class on each page gives both, such as `A5Portrait`, and all the pages of a book have the same one, the front and back pages too.
The names of the sizes, and what else has to change with them, are in [page-size](../skills/page-size/SKILL.md).

The class `layout-style-Default` or `layout-style-SplitAcrossPages` can stand next to the size. Older books have the
first; it means nothing special.

## Attributes

| Attribute | Meaning |
| --- | --- |
| `id` | the page's identity, a GUID. Links between pages use it (`#<id>`), so keep it when you change the page |
| `data-page` | empty on an ordinary page. `required singleton` on front and back matter. `extra` marks a page of a *template* that users can add to their books; do not put it on a page of a book |
| `data-pagelineage` | the ids of the template pages that this page was made from, oldest first, divided by `;` |
| `data-xmatter-page` | which front or back page it is. See [front-and-back-matter](../skills/front-and-back-matter/SKILL.md) |
| `data-backgroundaudio`, `data-backgroundaudiovolume` | music. See [recordings](../skills/recordings/SKILL.md) |
| `data-activity`, `data-tool-id` | the kind of game |
| `lang` | empty. Leave it so |

## See also

[add-or-remove-pages](../skills/add-or-remove-pages/SKILL.md), [page-layout](../skills/page-layout/SKILL.md), [text-and-languages](../skills/text-and-languages/SKILL.md),
[pictures](../skills/pictures/SKILL.md).
