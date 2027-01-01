---
name: front-and-back-matter
description: "Change the cover, title page, credits page or back cover of a Bloom book: title, author, copyright, acknowledgments, logo, a cover laid out freely, which such pages there are."
---

# Front and back matter (xMatter)

The covers, the title page and the credits page are **xMatter**. Bloom builds them, from a template that the
collection's settings choose (an "xMatter pack") and from the values in the [data div](../../format/data-div.md).

**Bloom throws these pages away and builds new ones every time it updates the book.** So:

- Never change a front or back page itself. Change the data div, and let Bloom build the page.
- Never copy, move or delete one, or put a new page among them.
- To change what such a page looks like, change its settings (the skill [book-theme-and-colors](../book-theme-and-colors/SKILL.md)) or
  its styles (the skill [fonts-and-styles](../fonts-and-styles/SKILL.md)).
- Which pages there are, and their order, depends on the pack. The user picks it in the collection's settings.

## Recognizing them

An xMatter page has the class `bloom-frontMatter` or `bloom-backMatter`, and says which page it is:

| `data-xmatter-page` | Page |
| --- | --- |
| `frontCover` | front cover |
| `insideFrontCover` | inside the front cover |
| `titlePage` | title page |
| `credits` | copyright, license and acknowledgments. In a device pack it is near the end |
| `insideBackCover` | inside the back cover |
| `outsideBackCover` | back cover |
| `endPage`, `about`, `message` and others | only in some packs and older books |

Common packs: `Factory`, `Traditional` (both for paper), `SuperPaperSaver` (paper, with no inside covers) and `Device`
(screens). The pages that you see in a saved book may be of a different pack from the one that Bloom will use next.
**The collection decides** (`XMatterPack` in its settings file), and not the page size: in a collection that has
`Device`, a book for paper gets the title and credits pages at the back too. Only the person can change this, in the
settings of the collection, and it changes all the books. The survey says when a book's pack differs from the
collection's.

Everything between the last front page and the first back page belongs to the author.

## Covers that are laid out freely

In Bloom 6.4 and later, some covers can be one canvas: a picture that fills the page, and the words anywhere
on it. Such a page has the class `bloom-customLayout`, and its content is kept whole in the data div, under the name that
the page has in `data-custom-layout-id`: `customOutsideFrontCover`, `customInsideBackCover` or
`customOutsideBackCover`. This needs a subscription of the Pro level or higher; without one, Bloom shows the standard
cover. The theme `legacy-5-6` does not allow it.

**A change to such a cover must be made in the data div's copy.** To make a standard cover into one, add the class
`bloom-customLayout` to the page, add the content to the data div, and have Bloom finish the book. Bloom builds the page
from that, fills in the titles, and works out the frame of the picture:

```html
<div data-book="customOutsideFrontCover" lang="*">
  <div class="bloom-canvas bloom-has-canvas-element">
    <img class="bloom-imageObjectFit-cover" src="lost%20dog.png" alt="" data-book-inactive="coverImage" />
    <div class="bloom-canvas-element" style="left: 16px; top: 10px; width: 640px; height: 80px;"
         data-bubble="{`version`:`1.0`,`style`:`none`,`tails`:[],`level`:2,`backgroundColors`:[`transparent`],`shadowOffset`:0}">
      <div class="tg-inactive bookTitle" data-default-languages="V">
        <div class="edit-inactive bloom-nodefaultstylerule Title-On-Cover-style" lang="z" contenteditable="true"
             data-book-inactive="bookTitle"><p></p></div>
      </div>
    </div>
    <div class="bloom-canvas-element" style="left: 16px; top: 330px; width: 110px; height: 28px;" data-bubble="…`level`:3…">
      <div class="coverBottomLangName Cover-Default-style" data-derived-inactive="languagesOfBook" style="margin: 0px;"></div>
    </div>
  </div>
</div>
```

- The names with `inactive` are explained in [data-div.md](../../format/data-div.md).
- **`bloom-imageObjectFit-cover` makes the picture fill the page.** Bloom keeps the middle and cuts off the rest. Without
  this class the whole picture shows, with empty bands beside it. To keep another part, write the main picture in its
  element and container, as in the skill [pictures](../pictures/SKILL.md), with `left: 0px; top: 0px;` and the size of the page on the element.
  Then put the class on the `<img>`, with `style="width: 672px; left: 0px; top: -272px;"` for the part that shows.
- Places are in pixels from the corner of the page, 96 to an inch: a `Device16x9Landscape` page is 672 by 378, and an
  `A5Portrait` page 559 by 794.
- One element shows the title in one language: `V` is the first language of the book, `N1` and `N2` the second and third of
  the collection. Give each its own style, such as `CoverSubtitle-style` with a rule in `userModifiedStyles`.
- **Only what you put there is on the cover.** So look at what the standard cover shows (topic, authors, the sponsor's
  logo), and copy what must stay, with the `inactive` names.

To go back to the standard cover, take the class off the page. The copy in the data div can stay.
