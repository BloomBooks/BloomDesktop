# The collection folder

A collection is a folder of book folders with one settings file. A user's collections are normally in
`Documents/Bloom/`, but may be anywhere.

```
Sunshine Books/
  Sunshine Books.bloomCollection   the settings (XML)
  customCollectionStyles.css       CSS for every book in the collection (optional)
  ReaderToolsSettings-<lang>.json  the stages and levels of readers (optional): readers.md
  ReaderToolsWords-<lang>.json     the word list of the reader tools (optional)
  Sample Texts/, Allowed Words/    texts and word lists for the reader tools (optional)
  colorPalettes.json               colors the user has picked (optional)
  configuration.txt                the wall calendar's month and day names (optional)
  TeamCollectionLink.txt           present only in a Team Collection
  The Lost Dog/                    a book
  Counting Goats/                  a book
```

## Which folders are books

A subfolder with a `.htm` or `.html` file is a book. Bloom skips a folder whose name starts with a period, an xMatter
folder, and one with a file called `BloomIgnore.txt`. Folders such as `Sample Texts` have no HTML file. The order in the
folder means nothing: Bloom sorts books by name.

## The settings file

`<name>.bloomCollection` is XML. The parts that matter when you work on books:

| Element | Meaning |
| --- | --- |
| `Language1Iso639Code`, `Language1Name` | the collection's first language, normally the local one. In spite of its name, the code can be a full language tag, such as `es-419` |
| `Language2Iso639Code`, `Language3Iso639Code` | the second and third languages, normally national and regional ones |
| `DefaultLanguage1FontName`, `IsLanguage1Rtl`, `Language1LineHeight` | the default look of that language; the same for 2 and 3 |
| `XMatterPack` | which set of front and back pages all the books get, whatever a saved book has now. See [front-and-back-matter](../skills/front-and-back-matter/SKILL.md) |
| `SubscriptionCode`, `BrandingProjectName` | the subscription and its branding, which decide the logos in every book. Never change these |
| `PageNumberStyle` | the digits that page numbers use |
| `AudioRecordingMode` | `Sentence` or `TextBox`: how new recordings are made |

Newer files also have a `<Languages>` element with one `<Language>` for each. Both forms are kept.

A **book's** languages are not the collection's. The book's data div says which languages it shows (`contentLanguage1`
to `contentLanguage3`), and its text may be in more. See [text-and-languages](../skills/text-and-languages/SKILL.md).

Changing the settings file changes every book the next time that Bloom updates it. Bloom reads the file when it opens
the collection, and writes the whole file again when the user changes a setting. Ask the user to change settings in
Bloom instead of editing this file.

## Team Collections

If `TeamCollectionLink.txt` is there, the collection is shared, and this folder is only one member's copy. Read
[team-collections](../skills/team-collections/SKILL.md) before you change a book.

## Copying a book

`tools/copy-book/copy-book.mjs "<book>" --name "<new folder name>" --write` does all of this. Without a new identity,
uploading the copy would replace the original on bloomlibrary.org for all readers.

- The folder and its `.htm` file get one new name. In `meta.json`, `bookInstanceId` is a new GUID. If Bloom finds two
  books with one id, it changes all but the one whose `meta.json` is oldest.
- `bookLineage`, copyright, credits and license stay, since the new book is still those people's work.
- Left out: `.bak` and `.pdf` files, `.BloomBookOrder`, `.lastUploadInfo` (an upload would skip the copy), `history.db`,
  the files of a Team Collection, and what `meta.json` says about the original on bloomlibrary.org (`uploader`,
  `downloadSource`).

**The title.** Bloom names the folder after the title, unless `nameLocked` in `meta.json` is true. Then the folder keeps
its name, and the Collection tab shows the folder name. So there are two ways to tell the books apart:

- **Keep the title, and lock another folder name** (what the tool does). The cover and the recording of the title stay
  right. Take this when nobody has given you a new title, or you do not know the language.
- **Give it a new title**, in the data div, when the person chooses one. If the title is recorded, the recording still
  says the old one.

The new book shows in Bloom when the person opens the collection again. For one or two books, "Duplicate Book" in the
Collection tab does the same.

## Renaming, moving and deleting a book

With Bloom open, `lock` the book first, and run `refresh` afterwards with its new folder; then the list in Bloom is right.

- **Rename**: give the folder and its `.htm` file the same new name, and set `nameLocked` to true in `meta.json`. Without
  that, Bloom names the folder after the title again. The title on the cover stays.
- **Move to another collection**: move the folder, when there is no folder of that name. The front and back pages, the
  fonts and the logos become those of the other collection.
- **Delete**: only on the person's clear word for that book. Send the folder to the Recycle Bin, as Bloom does. In
  PowerShell: `Add-Type -AssemblyName Microsoft.VisualBasic`, then `[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory("<book>",
  'OnlyErrorDialogs', 'SendToRecycleBin')`. Then `refresh` any other book of the collection.

In a Team Collection, the person does these in Bloom.

## See also

[book-folder.md](book-folder.md), [meta-json.md](meta-json.md).
