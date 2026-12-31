# Pages and pictures

```
node page-pictures.mjs  <book> --out <folder> [--pages 4,7,cover] [--show fr] [--before <earlier>]
node page-pictures.mjs  <book> --out <folder> --bubbles 4
node check-fit.mjs      <book or collection> [--before <earlier>]
node text-sizes.mjs     <book or collection>
node list-pictures.mjs  <book or collection>... [--below 150]
node picture-colors.mjs <book>
node check-theme.mjs    <book> [--pages 10]
node try-themes.mjs     <book> --page 10 --theme "<name>:<colors>" --theme ... --out <folder>
node play-page.mjs      <book> --page 12 --out <folder> [--steps "tap Start; shot second"] [--beside <folder>]
node old-game-places.mjs <book> [--pages <page id>]
node check-credits.mjs  <before> <after>
node copy-credit.mjs    <original> <new>
```

`<earlier>`, `<before>` and `<after>` may be `"<collection>@<snapshot number>"`. `--help` explains each. Only copy-credit changes a file: <new>.
Node 20 or later, nothing to install.

- **page-pictures** makes a sheet of the whole book, single pages, or before and after at the same scale. A picture always holds whole
  pages. `--show fr` turns on a language in the picture only. For a collection it shows a few pages of each book.
- **page-pictures --bubbles** is for placing speech bubbles: the canvas of a page, enlarged, under a grid in the pixels that `data-bubble`
  counts in, and the end of each tail close up, with a dashed line that shows where it points. It draws the bubbles from `data-bubble`, so that they show before Bloom has drawn them. Speech
  bubbles and captions come out about as in Bloom. The other round shapes (`thought`, `pointedArcs`, `ellipse`, `circle`) are drawn as
  speech bubbles.
- **check-fit** measures the ink of every word: words cut off, text beyond its box or on other text, text near the edge of the page or
  touching a picture. With `--before` it lists only what got worse, also a text that came much closer to a picture and a picture that
  shrank. It prints the usual and the smallest gap between text and picture of each book. Look at the pages that it names, and at some
  that it does not.
- **text-sizes** gives the size of text that a reader sees, for each named style and language, and names a stylesheet that overrides the
  book's own rule.
- **list-pictures** gives size, resolution on the page, and the credit inside the file and on the page, and the places without a picture.
- **picture-colors** gives the main colors of the pictures of a book, as exact values, the strong ones apart from the quiet ones.
- **check-theme** checks whether the colors of each game theme in a book differ enough, by the same list as the Game Theme Editor in Bloom.
  For what fails it names a color of the same hue that passes, if there is one that spoils nothing else.
- **try-themes** makes one picture of a game page in 2 to 4 themes, beside a page of the story, so that the person can choose. It checks each
  theme as check-theme does.
- **play-page** plays a game page in the book player that comes with Bloom, or the widget of a page by itself, and takes a picture of each step. It
  answers Bloom's own kinds of game by itself, and otherwise follows the steps that you give. `skills/games-from-widget` also has it measure an ActivePresenter widget. Its library is `player.mjs`.
- **old-game-places** measures where things stand on Bloom's older game pages. `skills/games-modernize` runs it.
- **copy-credit** puts the artist, copyright and license from one PNG or JPEG file into another.
- **check-credits** finds pictures that lost the artist, copyright or license inside the file. `compare-books.mjs` cannot see that.

Pages have the number that is printed on them. A page without one is named by its position in the file.

They print **MISSING FONTS** with the names when a font is not there, and **NO FONT NAME** when the book's stylesheet has an empty name.
Bloom's own fonts are taken from the installed Bloom. The label "ISBN" with no number beside it is left out, as Bloom does in print.

## The browser

Page pictures and measurements need Microsoft Edge or Google Chrome. Every Windows computer has Edge. **A Mac has neither** until somebody
installs one, and the tools then say so; Safari cannot do this. `BLOOM_TOOLS_BROWSER` can name another browser of that family. It runs without
a window, without internet access, and with a profile of its own in a temporary folder.

## What they do not tell

They show the files as they are now. Bloom may give an older book a newer look when it updates it, so for that, use a copy that Bloom has
updated. In a book that waits for Bloom to lay out its pages (`pageLayoutUpdateLevel` is -1), the main picture of each pane is put about
where Bloom will put it, and the tools say so.

`node --test pictures.test.mjs` runs the tests.
