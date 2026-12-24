# Making a new version of a book

For a big book from a phone book, a black and white one for printing, a shorter one, or another page size. The original stays as it is, so the person risks
nothing. Do still save a copy of the collection first, because the new book is in it.

## Give the copy its own identity

`format/collection-folder.md` has the steps. The reasons:

- **A new `bookInstanceId` in `meta.json`.** This is the book's identity. With the same one, uploading the new book would replace the old one on bloomlibrary.org.
  If Bloom finds two books with one id, it changes all but the one whose `meta.json` is oldest, and that may not be the one you expect.
- **The folder and the `.htm` file have the same new name.** Otherwise Bloom may not find the book.
- **`bookLineage` stays the same**, as it does when Bloom duplicates a book. It names the templates and books that this one descends from. Copyright,
  credits and license stay too: the new version is still those people's work.
- **Without `bookhtml.bak`, `meta.bak` and `TeamCollection.status`.** The first would bring back the old book if Bloom found a fault in yours. The last would tell
  Bloom that this is the team's book.
- **A title that tells them apart.** Ask the person: "Fallakoyinto (big book)"? Bloom names the folder after the title. Change it in the data div. If the title is
  recorded, the recording still says the old one.

For one or two books, the person can click "Duplicate Book" in Bloom's Collection tab and you work on the result. For ten, copy with a program.
Then ask the person to reopen the collection, so that the new books show.

## A big book, or any other page size

A big book is read aloud to a class, so the children at the back must see it: A4 or Letter at least, A3 if the person can print it. Bloom's own Big Book template offers
A3, A4 and Letter, upright and sideways. **Keep the orientation** unless there is a reason, because the layout of each page was made for it. Ask what paper they have.

Changing the size is more than the size class (`format/pages.md`). A phone page is about 10 by 18 cm:

1. **The size class on every page**, front and back matter too.
2. **The text.** Sizes are in points and do not grow. Multiply them in `userModifiedStyles` in all the forms described in `format/styles.md`. For a class, body
   text of about 28 points or more on A4 is a fair start; judge it on the page. Give a size to the styles that have none, too.
3. **The theme.** A theme for screens, such as `edge-to-edge` or `rounded-border-ebook`, is wrong for paper: printers cannot print to the edge. Compare with `default`.
4. **The shape.** A phone page is long and narrow, and A4 is not. With the picture above the text, there is less height for the same width, so the division
   between them needs another look on every kind of page.
5. **The pictures.** They were made small for a phone. A picture needs about 150 dots for each inch of paper to look sharp from close, and less from a few steps away:
   a picture 20 cm wide needs about 1200 dots. List those with fewer and tell the person. Making them larger adds no detail; the AI Image Editor
   can (see [pictures.md](pictures.md)).
6. **What is only for screens**: quizzes, videos, music and buttons do nothing on paper. Say which pages have them, and ask whether to leave them out.
7. **Bloom must lay out the whole book** afterwards, always, and then you look at every page. See [choosing-how-to-act.md](choosing-how-to-act.md). The front and back
   pages also change by themselves, from Bloom's set for devices to the one that the collection uses for paper.

Do not make a big book by enlarging the PDF. The margins and page numbers grow with it, and the person cannot edit the result.

## A black and white version

The aim is a book that looks good from an ordinary printer and still copies well. Look at the pictures first, since they decide the method:

- **Drawings with dark outlines and flat colors** become good line art with a simple conversion, at no cost.
- **Painted or shaded pictures and photos** become a muddy gray, and with a hard cut-off they lose nearly everything. They need lighter grays, or
  an artist, or the AI Image Editor.

The commands are in "Turning pictures black and white" in [pictures.md](pictures.md). Do one picture of each kind in two or three ways, and let the person choose. Print one page if
they can: a screen flatters gray. Treat all the pictures of a book in the same way, or it looks patched together.

Then the rest of the book:

- **The colors that are not pictures**: the cover's color, page and box colors in `appearance.json`, text colors in the styles and in `style="color: …"` spans, bubbles over
  pictures. A dark cover color uses much ink, so white is kind to the printer. Light text on a colored ground vanishes when the ground turns white.
- **The words.** Does the text say "the red ball"? Does the reader have to match colors? Tell the person which pages.
- **The cover**: the picture is also named in the data div.
- Give each new picture file a new name, and keep the credits: see [pictures.md](pictures.md).

If the pictures keep their shape, Bloom has nothing to lay out again.

## Before you call it done

- The original is the same, byte for byte: `snapshot.mjs changed` lists only the new books.
- No two books have the same `bookInstanceId`. The validator, run on the collection, checks this.
- The new book, compared with the original (`compare-books.mjs "<old>" "<new>"`), has the same words, apart from the title.
- You looked at **every** page of the first new book, and at the pages with the most text in the others.
- For a printed book, the person made a PDF in the Publish tab and looked at it. Offer this before you do the other nine.
