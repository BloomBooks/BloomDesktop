# Front and back matter (xMatter)

The covers, the title page and the credits page are **xMatter**. Bloom builds them, from a template that the
collection's settings choose (an "xMatter pack") and from the values in the [data div](data-div.md).

**Bloom throws these pages away and builds new ones every time it updates the book.** So:

- Never change a front or back page itself. Change the data div, and let Bloom build the page.
- Never copy, move or delete one, or put a new page among them.
- To change what such a page looks like, change the [appearance settings](appearance.md) or the [styles](styles.md).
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

## Covers that the user has laid out

In Bloom 6.4 and later the user can lay out some covers freely, as a [canvas](canvas.md). Such a page has the class
`bloom-customLayout`, and its content is kept whole in the data div, under the name that the page has in
`data-custom-layout-id`: `customOutsideFrontCover`, `customInsideBackCover` or `customOutsideBackCover`. This needs a
subscription; without one, Bloom shows the standard cover. A change to such a cover must be made in the data div's copy.

## See also

[data-div.md](data-div.md), [pages.md](pages.md), [appearance.md](appearance.md).
