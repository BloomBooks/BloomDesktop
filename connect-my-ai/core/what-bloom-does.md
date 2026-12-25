# What Bloom does to a book, and when

Bloom changes a book by itself, often long after you have gone. In our trials no edit to a book was wrong; what went
wrong was that an agent did not know what Bloom would do next. So work out what Bloom will do to these books before you
tell the person how they will look.

## The rule

**Write what an author decides, and leave the rest to Bloom.** The author decides the words, which picture, which panes
there are, the page size, the styles, the title. Bloom works out the front and back pages, page numbers, which language
boxes show, where a picture sits in its frame, `meta.json`, and the CSS files. What you write for those is overwritten.

## When

| Moment | What Bloom does |
| --- | --- |
| The person clicks a book in the Collection tab | Brings the book up to date, and saves it. The next section says what that includes |
| The person opens the book in the Edit tab, or publishes it | Lays out all the pages first if the book says that its layout changed (`pageLayoutUpdateLevel` below 1; Bloom 6.5 and later) |
| The person opens a page in the Edit tab and leaves it | Lays out that page and saves the whole book from memory, over whatever is on the disk |
| "More > Update Book", or `bloom.mjs finish` | Brings the book up to date and lays out every page (6.5 and later) |
| Publishing or uploading | Works on a copy: leaves out languages that are not chosen, and pages with nothing left on them |

## Bringing a book up to date

- **The front and back pages are thrown away and made again**, from the data div and from the front and back matter set
  of the collection (`XMatterPack`). A title or a credit that you changed only on the cover is lost: change it in the
  data div. The set decides which pages there are and where: with `Device`, the title and credits pages stand at the
  back of the book, also in a book for paper. See [../format/xmatter.md](../format/xmatter.md).
- **Logos and the sponsor's text are taken from the subscription of the collection.** When the book was made under
  another one, or the subscription has lapsed, they disappear from the book. Sponsors often require them, so tell the
  person before it happens. The survey warns of a different branding.
- **An old book gets a theme** (see below), and its pictures get newer markup.
- **The folder and the `.htm` file are renamed to match the title**, unless `meta.json` has `"nameLocked": true`.
  Afterwards find the book by its `bookInstanceId`, or use the folder that `bloom.mjs finish` prints. The rules for
  names are in [../format/book-folder.md](../format/book-folder.md).
- **Stylesheets are replaced**, and a `customCollectionStyles.css` that came with a book from elsewhere stops counting, so
  sizes of text can change: "The other stylesheets" in [../format/styles.md](../format/styles.md).
- **Unused files are deleted**: pictures, recordings and videos that no page uses. So an original kept beside its
  replacement vanishes.
- **Pictures larger than 3840 by 2800 dots are made smaller**, and the credit on the page is replaced by the one inside
  the picture file. See [pictures-and-sound.md](pictures-and-sound.md).
- **`meta.json` is written again** from the HTML: title, license, page count.

If a book is broken, Bloom may put its own older copy back, and your work is gone. So let Bloom touch a book only after
it validates without errors.

## The theme of an old book

The theme (`cssThemeName` in `appearance.json`) sets margins, and the space between a picture and its text. A book from
before Bloom 6.0 has no `appearance.json`, and Bloom chooses a theme for it once, the first time that it brings the book
up to date:

1. A book with text or bubbles over a picture (`bloom-textOverPicture`) gets `legacy-5-6`, the old look.
2. A book whose `customBookStyles.css` Bloom knows gets the modern replacement for that stylesheet. Bloom recognizes it
   by a checksum, which stands in the comment at the top of `appearanceMigrations/*/appearance.json` in Bloom's folder.
3. A book whose stylesheet sets margins or sizes of `.marginBox`, and which Bloom does not know, gets `legacy-5-6`.
4. Any other book gets `default`. Some front and back matter sets do not allow the old look, and force `default` too.

The survey works this out for each book and marks it FORECAST. It was right for the 41 books that we tested, and it is
still a forecast: say "I expect", or have Bloom finish a scratch copy and look. An agent that guessed the theme told a
person something false about three books.

The theme matters because the pages can change a good deal. `legacy-5-6` puts almost no space between picture and text,
`default` puts about 5 mm. Two old books came out as black text on dark gray. The person will blame your change for
this, so compare your result with a copy that Bloom has updated, and not with the old file.

## Laying out pages

Bloom measures the pages in a browser and stores where pictures and bubbles sit, in pixels. After a change to the page
size, the panes, the margins or the shape of a picture, those numbers are wrong, and nothing but Bloom can work them
out. So:

- **Have Bloom finish the book: `node <package>/tools/bloom/bloom.mjs finish "<book>"`.** It takes about half a second a
  page.
- **Or leave Bloom a note**, `<meta name="pageLayoutUpdateLevel" content="-1">` in the head, and Bloom lays out the
  whole book before the person next edits or publishes it. Set the note whenever you change layout, even if you will
  finish the book yourself, because without it a book that was laid out before claims to be right, and only the pages
  that somebody opens are corrected. `layoutAgainEdit` in `tools/lib/books.mjs` writes it.
- **A new picture of another shape needs a new frame.** Bloom keeps the old frame, with the old shape. Replace
  everything in the `bloom-canvas` that belongs to the main picture with a plain `<img src="new.jpg">`, and Bloom makes
  the right frame. Taking out only the numbers does not work.
- **Text that no longer fits is not marked in the book.** `finish` lists the pages, and `check-fit.mjs` measures them.

## Two ways into Bloom, and one script that chooses

`tools/bloom/bloom.mjs` asks an open Bloom when it has that collection open, so that what Bloom holds in memory stays
right. Otherwise it runs a `Bloom.exe` command that opens no window. You need not choose. Its `find`, `finish`,
`lock`, `refresh` and `check` are described in [../tools/bloom/README.md](../tools/bloom/README.md). It exits with 2 when the
person has to do something first, and says what.

**The person has Bloom open during the job.** Bloom holds the selected book in memory and would save that over your
change without a word. So run `bloom.mjs lock "<book>"` before you change a book, and `bloom.mjs refresh "<book>"` when you
have changed it. The person can stay where they are, look at that book, and work on any other. After `refresh` they are on
the same page and see the result at once. In a job on many books, lock and refresh each stage by itself, so that no book
is locked for long. A progress window covers Bloom while it finishes a book.

**The settings files are the exception: `meta.json`, `publish-settings.json` and `appearance.json`** (the cover's color, the
theme, the name of the folder). `refresh` does not read those of the selected book again, and Bloom later writes its own over yours, without a
warning. So before you change one of them, ask the person to click another book in the Collection tab. `bloom.mjs find`
says which book is selected.

**Bloom is open, and `lock` says that this Bloom is too old for it.** For a small change to the book that the person is
looking at, make the change in one go, and run `refresh` at once. For a longer job, ask them to go to the Collection tab
and click some other book, and run `refresh` right after you change a book that is or may be selected.

**Bloom is closed.** This is simplest for a long job. Ask the person not to open that collection until you are done. New
books and new titles show the next time that they open it. If the person is away and Bloom is open on another book,
making new books is still safe, since Bloom holds none of them.

**What only an open Bloom can do** is read again a book that it holds, and say which book and tab are open.

**By version:**

| | 6.4 and earlier | 6.5 and 6.6 | the Bloom that brought this package |
| --- | --- | --- | --- |
| Finish a book | no: the person opens every page in the Edit tab. For many books, say so before you begin | only while Bloom is open on that collection | open or closed |
| Say where text does not fit | no | no | yes |
| Read a changed book again | no: Bloom must be closed | yes | yes |
| Lock a book while you change it | no | no | yes |
| AI Image Editor | no | yes | yes |

## Calling Bloom.exe yourself

`bloom.mjs` covers what most jobs need. If you do call `Bloom.exe`, use only a command that `Bloom.exe --help` lists.
**Any other word opens the program's window**, even `help`. These have traps:

- `hydrate` serves converters. It knows nothing of the collection's fonts and branding, and without
  `--sizeandorientation` it turns the book into 16x9 landscape. Never use it on the person's own books. On a scratch copy
  it is a way to see the coming look when no Bloom here can finish books: "The look that Bloom will give" in
  [looking-at-pages.md](looking-at-pages.md).
- `createArtifacts` publishes from a temporary copy, and leaves the folder that it is given as it was. So it does not
  bring a book up to date. And **it gives a book that Bloom 6 has never updated the old look** (`legacy-5-6`), whatever
  theme Bloom itself would choose. `bloom.mjs check` uses it, so that check says which pages and languages are published,
  and not how the pages will look.
- `changeLayout` gives every page of every book in a collection one layout.
- When several Blooms are installed, use the one that has the collection open, or else the ordinary release. A book that
  a newer Bloom has changed may not open in the older one that the person uses. `bloom.mjs` follows this rule.

## What the person does in Bloom

- Changes to the collection's settings, a book's languages and the subscription, because Bloom keeps these in memory and
  checks them.
- Recording, and what exists only as a window: the AI Image Editor, setting up a game. Guide them a step at a time:
  which tab, which button, what they will see. Do not drive Bloom's window yourself, since a wrong click in the Edit tab
  is saved as soon as the page is left.
- One small change to one book, while they sit there, is often quickest by their own hand.
