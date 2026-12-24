# The book folder

A book is a folder. The HTML file in it has the folder's name.

```
My Book/
  My Book.htm           the book: text, layout, languages
  meta.json             the book's identity and catalog data
  appearance.json       theme, margins, colors (missing in books from before Bloom 6.0)
  dog.jpg, cat.png …    pictures, beside the HTML file and not in a subfolder
  audio/                recordings, named by sentence id, and background music
  video/                videos
  activities/           HTML widgets, one folder each
  publish-settings.json what the user chose in the Publish tab
  bookhtml.bak          Bloom's backup of the HTML, from its last save
```

Not every book has all of these.

## Finding the HTML file

Bloom looks for `<folder name>.htm`, then `<folder name>.html`. Otherwise it takes the only HTML file
in the folder, ignoring names that start with a period or contain `configuration`, `_broken_`,
`_conflict`, `[conflict]` or `conflicted copy`. If more than one is left, Bloom finds no book. So never
leave a copy such as `My Book old.htm` in the folder.

**Bloom renames the folder and the HTML file** to match the book's title when it saves, unless
`meta.json` has `"nameLocked": true`. After you change a title and Bloom has opened the book, look for
the book by the `bookInstanceId` in `meta.json`, not by its old path.

## Files that Bloom writes, so you need not

| File | Where it comes from |
| --- | --- |
| `appearance.css` | `appearance.json` and the theme |
| `defaultLangStyles.css` | the fonts and directions in the [collection](collection-folder.md) |
| `customCollectionStyles.css` | an old or published copy of the collection's file; the book uses the one in the collection folder |
| `branding.css`, `…-XMatter.css`, `basePage*.css`, `origami.css` | Bloom's own files |
| `thumbnail*.png`, `coverImage200.jpg` | made from the cover |
| `license.png`, `placeHolder.png` | Bloom's own pictures |
| `bookhtml.bak` | the HTML as it was before Bloom's last save |

Changes to these are lost. The files to edit are the HTML, `appearance.json`, `customBookStyles.css`
and `customBookStyles2.css` (see [styles.md](styles.md)), the pictures, and `audio/`.

## Files that Bloom deletes

When Bloom brings a book up to date, it deletes from the folder:

- pictures (`.jpg`, `.png`, `.svg`, `.gif`) that no page and no data div value uses
- files in `audio/` that no `audio-sentence` id, background music or sound effect uses
- videos and activities that no page uses

So **do not keep an original beside its replacement**, such as `dog-original.jpg`. Keep originals
outside the collection. And when you delete a page or a picture, there is no need to delete its files.

## Names in the HTML

In the `src` of an `<img>`, `<video>` or `<source>`, the file name is URL-encoded: `my dog.jpg` is
`my%20dog.jpg`, and `#` and `?` must be encoded too. In a data div value the name is plain
(`my dog.jpg`), and so are the names of sound effects in `data-sound`, `data-correct-sound` and
`data-wrong-sound`.

Give a new picture a new name and change the `src`. If you must keep the name, make sure that the new
file's modified time is later than the old one's, because Bloom goes by that to see that a picture has
changed.

## Replacing a picture

- Keep the shape. If the new picture has a different ratio of width to height, the picture's place on
  the page was worked out for the old one. See "What only Bloom can do" in [canvas.md](canvas.md).
- Bloom reads the copyright, license and creator **from the picture file itself** (XMP data), and
  writes them over the `data-copyright`, `data-license` and `data-creator` attributes of the `<img>`,
  or clears them when the file has none. So copy that metadata from the old file to the new one, or
  the credit is lost.
- Bloom shrinks a picture that is larger than 3840 by 2800 dots.

## See also

[html-structure.md](html-structure.md), [meta-json.md](meta-json.md),
[talking-books.md](talking-books.md) for `audio/`.

For maintainers: `BookStorage.FindBookHtmlInFolder`, `CleanupUnusedSupportFiles`, `SetBookName` and
`BackupFilename` in `src/BloomExe/Book/BookStorage.cs`; `src/BloomExe/Book/ImageUpdater.cs`;
`src/BloomExe/Utils/UrlPathString.cs`.
