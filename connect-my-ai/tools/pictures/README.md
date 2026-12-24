# Pages and pictures

```
node page-pictures.mjs  <book> --out <folder> [--pages 4,7,cover] [--show fr] [--before <earlier>]
node check-fit.mjs      <book or collection> [--before <earlier>]
node list-pictures.mjs  <book or collection>... [--below 150]
node check-credits.mjs  <before> <after>
```

`<earlier>`, `<before>` and `<after>` may be `"<collection>@<snapshot number>"`. `--help` explains each. None of them changes a book.
Node 20 or later, nothing to install.

- **page-pictures** makes a sheet of the whole book, single pages, or before and after at the same scale. A picture always holds whole
  pages. `--show fr` turns on a language in the picture only. For a collection it shows a few pages of each book.
- **check-fit** measures the ink of every word: words cut off, text beyond its box, text near the edge of the page or touching a
  picture. With `--before` it lists only what got worse. Look at the pages that it names, and at some that it does not.
- **list-pictures** gives size, resolution on the page, and the credit inside the file and on the page.
- **check-credits** finds pictures that lost the artist, copyright or license inside the file. `compare-books.mjs` cannot see that.

They print **MISSING FONTS** with the names when a font is not there. Bloom's own fonts are taken from the installed Bloom.

## The browser

Page pictures and measurements need Microsoft Edge or Google Chrome. Every Windows computer has Edge. **A Mac has neither** until somebody
installs one, and the tools then say so; Safari cannot do this. `BLOOM_TOOLS_BROWSER` can name another browser of that family. It runs without
a window, without internet access, and with a profile of its own in a temporary folder.

## What they do not tell

They show the files as they are now. Bloom may give an older book a newer look when it updates it, so for that, use a copy that Bloom has
updated. In a book that waits for Bloom to lay out its pages (`pageLayoutUpdateLevel` is -1), the main picture of each pane is put about
where Bloom will put it, and the tools say so.

`node --test pictures.test.mjs` runs the tests.
