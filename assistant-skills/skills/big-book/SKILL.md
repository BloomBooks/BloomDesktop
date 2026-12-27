---
name: big-book
description: Make a big book for reading aloud to a class, or any paper version, from a Bloom book that was made for phones or for a smaller page. Use when the person asks for a big book, an A4, A3 or Letter version, or larger text for a group.
---

# A big book from a small one

The original stays as it is. Make a new book with `tools/copy-book/copy-book.mjs`, and work on that. Read
[../../core/what-bloom-does.md](../../core/what-bloom-does.md) and
[../../core/working-safely.md](../../core/working-safely.md) first.

## Settle these yourself before you begin

- **Which book**, if the person leaves it to you: few words on a page, phrases that come back, bold pictures that are
  sharp enough, and a license that allows changes (no `-nd`). The survey gives the numbers.
- **The paper** is A4, if they named none. Bloom's own Big Book template uses that, and advises to have a print shop
  enlarge the A4 PDF to A3. That is the cheap way to a true big book. (Enlarging the PDF of the *phone* book is no use: its margins and
  page numbers grow with it.) Keep the page upright or sideways as it was, because each page was laid out for it.
- **The front and back pages.** Look at `front/back pages` in the survey. If the collection uses `Device`, Bloom will
  give this paper book the pages for phones, with title and credits at the back. Only a setting of the collection
  changes that, for all its books. Tell the person when the book is done.
- **Logos.** If the survey says CAREFUL about the branding, Bloom will take the sponsors' logos off the new book. Tell
  the person, because sponsors often require them.

## What to change in the copy

1. **The size class on every page**, front and back pages too: [../../format/pages.md](../../format/pages.md).
2. **The theme**, if it is one for screens (`edge-to-edge`, `rounded-border-ebook`): `default` has margins that a
   printer can use.
3. **The size of the text**, in every form that [../../format/styles.md](../../format/styles.md) describes. Bloom's
   template uses 62 points, for a few words on a page. Long texts force a smaller size: a book with up to seven lines on
   a page came out at 36 points on A4, which suits a small group sitting close and needs A3 for a class. So take the
   page with the most text, find the largest size at which its picture still has enough room, and use that size in the
   whole book. Give the cover title a size too (48 points fitted there). Credits can stay near 12.
4. **The division between picture and text.** A4 is wider for its height than a phone page, so the picture needs another
   share of the page. One division for the ordinary pages, and another for the few with more text, is enough.
5. **What works only on screens**: leave out the pages with quizzes, games and videos, and say so when the book is done.
6. **The note for Bloom** that the layout changed (`layoutAgainEdit`), and then `bloom.mjs finish`.

**The pictures** stay. `list-pictures.mjs --below 210` on the finished A4 book names those that will look a bit soft from
near by when it is enlarged to A3, which is fine from a few steps away. Say so in a "by the way" at the end, and offer to have
an AI sharpen them, with the price: `estimate-pictures` with the tool `improve_quality`
([../../core/pictures-and-sound.md](../../core/pictures-and-sound.md), "Bloom's AI Image Editor").

## Finding the right size

Try sizes on a scratch copy: change the size, `bloom.mjs finish`, `check-fit.mjs`, `page-pictures.mjs`. Measure on the
book that Bloom has finished, because an old book gets a new theme and new margins on the way, and with the book's own
fonts. If the tool names a missing font, "it fits" means little.

## Done when

- The comparison of the old book with the new one shows no change to text, pictures and recordings, and the snapshot
  tool lists no changed book but the new one.
- You looked at every page of the finished book, and no page has text that does not fit.
- The person has a picture of an old and a new page side by side, and knows what you could not judge: how it reads from
  the back row. One printed page tells them.
