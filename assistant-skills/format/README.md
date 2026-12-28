# The Bloom book format

These pages say what a Bloom book is on disk: its files, its HTML, and what makes it well formed. Read them before you
change a book's files. Each page can be read on its own.

## A book in one paragraph

A book is a **folder**. It holds one HTML file with the same name as the folder (`My Book/My Book.htm`), the pictures,
an `audio/` and a `video/` folder if there are recordings and videos, some CSS files, `meta.json` and `appearance.json`.
The HTML file is the book: its text, its layout and its languages. The `<body>` is a hidden block of book-wide data,
[the data div](data-div.md), followed by a flat list of [pages](pages.md). Bloom builds the front and back pages
([xMatter](xmatter.md)) again each time it updates the book, from the data div. The pages between them belong to the
author. Books sit side by side in a [collection folder](collection-folder.md).

## Which page to read

| Page | Read it when |
| --- | --- |
| [book-folder.md](book-folder.md) | you add, rename or delete a file, or want to know what Bloom deletes by itself |
| [collection-folder.md](collection-folder.md) | you work on many books, or need the collection's languages, fonts or xMatter |
| [html-structure.md](html-structure.md) | you write to the HTML file with a program |
| [data-div.md](data-div.md) | you change a title, a credit, the cover picture or the languages |
| [pages.md](pages.md) | you change the page size, the order of the pages or a page's classes |
| [adding-a-page.md](adding-a-page.md) | you add, copy or delete a page |
| [translation-groups.md](translation-groups.md) | you read or change text |
| [talking-books.md](talking-books.md) | the book has recordings, even if you change only the text |
| [origami.md](origami.md) | you change how a page is divided, or remove empty panes |
| [canvas.md](canvas.md) | you change pictures, or text that lies over a picture |
| [tables.md](tables.md) | the book has a table, or the person wants one |
| [games.md](games.md) | the person wants a quiz, a game or a widget, or one does not work |
| [game-colors.md](game-colors.md) | you choose or change the colors or the theme of a game |
| [game-scripts.md](game-scripts.md) | a game needs rules of its own, which a script carries out |
| [picture-descriptions.md](picture-descriptions.md) | you look for missing descriptions of pictures, or change one |
| [xmatter.md](xmatter.md) | the change is on the cover, title or credits page |
| [appearance.md](appearance.md) | you change margins, colors, the cover's color or the theme |
| [styles.md](styles.md) | you change fonts, sizes or alignment |
| [readers.md](readers.md) | the book is a decodable or leveled reader, or the person talks of stages, levels or letters learned |
| [styling-rule.md](styling-rule.md) | you are about to write a `style` attribute |
| [meta-json.md](meta-json.md) | you copy a book, or read its title, languages or tags in bulk |
| [validation.md](validation.md) | the validator reported something |

## Rules that hold for every change

1. **Lock the book in Bloom first** (`tools/bloom/bloom.mjs lock`). Bloom keeps the selected book in memory and writes its own
   copy over the file. See [../core/what-bloom-does.md](../core/what-bloom-does.md).
2. **Change only what the job needs.** Do not reformat the file, reorder attributes or "clean up" wrappers that look
   redundant. Change the text of the file in place where you can.
3. **Copy a pattern from the same book** when you need new markup. A book made with an older Bloom has older markup, and
   its own pages show it.
4. **Never repeat an `id`.** Give each page, `<p>`, `<img>` and recorded sentence that you add or copy a new one.
5. **Run the validator before and after**, and compare the reports. See [validation.md](validation.md).
6. **Leave to Bloom what Bloom works out**: the front and back pages, page numbers, side classes, language classes,
   places in pixels, `meta.json` and `appearance.css`.

## If Bloom finds the book broken

When Bloom loads a book it checks that there is a page, that each page is directly in `<body>`, and that no two `<p>`,
`<img>` or `<textarea>` elements have the same `id`. If the check fails and the folder has a good `bookhtml.bak`,
**Bloom puts that older copy back**, and keeps the broken file as `_broken_….htm`. Your change then seems to have
vanished. If there is no good backup, Bloom shows an error in place of the book. The validator reports all of these as
errors.

A page whose margin box is missing or empty is worse: Bloom **replaces the page** with one that says its contents were
lost.
