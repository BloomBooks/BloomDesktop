# Layout changes across many books

The usual request: "I have all these empty boxes in my books, remove them." Older Blooms put no space between a picture and its text, so
people added a blank strip with "Change Layout" to make some. Newer Blooms have themes that give the space themselves, so the strips
are now surplus, and there can be thousands. How a page is divided, and how to remove a pane correctly, is in
`format/origami.md`. This page is about deciding which.

The numbers here come from 288 real books, in which we counted 1,394 panes that held nothing at all.

## "Empty" is several things

List them with `node <package>/tools/validate/validate-book.mjs "<collection>" --only layout/empty-pane --json`. It says what each pane holds
and what share of its split it takes (a split may itself be a small part of the page). Sort them into three:

**Remove**: a pane with nothing in it, that only makes space.
- A strip between a picture and text. This is what people mean.
- A strip at the edge of the page beside a picture. Harmless both ways; the picture grows a little.
- A sliver under 1% of the page. Nobody can see it.
- A pane that holds only a switched-off text box (`box-header-off`), which Bloom itself counts as empty.

**Ask**: a pane that seems to be there for a reason. Show one example of each kind.
- A blank area of more than about 15% of the page. It may hold text at the top, keep a picture small, or balance the page.
- A blank pane between two texts. It often puts each label under its own picture, or keeps two columns apart.
- An empty text box. It may wait for a translation, or for a pupil's answer. A thin one is probably a spacer.
- Any page where text stops fitting once the pane is gone.

**Keep**: removing it loses something.
- **Text that is hidden, not absent.** A box can be blank in the language that shows and hold a whole sentence in another. Look at every
  language in the box. `lang="z"` is only Bloom's pattern and is always blank.
- A picture box that shows only the placeholder flower, or a video box with no video: an unfinished page. The person will want to
  know about it.
- **A strip that is the text's only margin.** In five square books, the stylesheet gave the pages no margin, and strips at the sides kept
  the text off the edge of the paper. Without them the text touched the edge. If text would come within about 2 mm of the page edge, keep the strip.

The person's words set the limits. "Between the pictures and the text" does not cover strips at the page edges. Most books that have the
one have the other too, so say that you saw them, and ask or leave them. Do not settle it silently.

## The theme decides how it looks afterwards

`cssThemeName` in the book's `appearance.json` decides whether anything replaces the space. These are the measurements after Bloom had
updated the books. 19 pixels are about 5 mm.

| Theme | Space between picture and text with the strip | Without it |
| --- | --- | --- |
| `default` | mostly 40 to 54 px | 15 to 21 px, which looks normal |
| `legacy-5-6` | 7 to 20 px | **3 to 5 px: the text almost touches the picture** |
| `rounded-border-ebook` (one book) | 15 px | 5 px |

So **count the books of each theme before you say what will happen.** For `legacy-5-6`, show the person a page without its strips
before doing any more. They may choose to leave those books alone, to accept the closer text, or to move the books to a newer theme in Bloom
("Book and Page Settings"). That last changes margins and more on every page, so it is a separate job with its own trial. A book
without `appearance.json` has no theme yet: Bloom gives it one when it updates it, often `legacy-5-6` when the book has its own
`customBookStyles.css`. Update two or three in Bloom to see.

Even with a newer theme, text in a pane that is divided inside another divided pane may get no space from the theme. Look at pages with unusual layouts.

## What goes wrong

- **The validator and the comparison both pass and the page looks bad.** They cannot see margins. Make pictures of pages: see [looking-at-pages.md](looking-at-pages.md).
- **Text gets cut off.** A text box that comes against the page's edge or a picture gets padding from the theme, so it has less room. In one book the
  second line of a page vanished. Look at the page with the most text in each kind of layout.
- **Text appears.** Strips had been squeezing a long text, so its last line was hidden. This is good news, but tell the person.
- **Pictures change size**, since they take the room. Pictures with stored positions must be laid out by Bloom afterwards:
  see [choosing-how-to-act.md](choosing-how-to-act.md).
- **You miss older books.** Where newer books have `.bloom-canvas`, a book from before Bloom 6.2 has `.bloom-imageContainer`. A program that knows
  only one of them takes a pane with a picture for an empty one, or the other way round.
- **You get the blame for something that Bloom did.** Updating an old book can itself change its look: two books came out as black text on dark grey, and in
  the square books the page content shrank. So let Bloom update a copy first, and compare your result with that, not with the old file.

## Other layout jobs

The same order serves them all: find every case, sort it, show examples, try, look. Prefer the place that covers the whole book: margins and
page colors in `appearance.json` (`format/appearance.md`), sizes and alignment of text in the named styles (`format/styles.md`). Change
panes page by page only when the pages differ. To swap the picture and the text, exchange what the panes hold, and leave the panes.

## Before you call it done

- The number of panes removed is the number that you announced, and all of them were empty: the comparison prints both.
- Text, pictures and recordings changed in 0 books.
- You looked at pages from each theme and each kind of layout that you changed.
- The person knows what you left: "I left 6 larger blank areas, on these pages, because they looked intended."
- The books in which panes changed have been through Bloom, or are marked for it.
