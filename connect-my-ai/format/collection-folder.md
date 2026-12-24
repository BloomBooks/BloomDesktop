# The collection folder

A collection is a folder of book folders with one settings file. A user's collections are normally in
`Documents/Bloom/`, but may be anywhere.

```
Sunshine Books/
  Sunshine Books.bloomCollection   the settings (XML)
  customCollectionStyles.css       CSS for every book in the collection (optional)
  ReaderToolsSettings-<lang>.json  decodable and leveled reader stages (optional)
  ReaderToolsWords-<lang>.json     the word list of the reader tools (optional)
  Sample Texts/, Allowed Words/    texts and word lists for the reader tools (optional)
  colorPalettes.json               colors the user has picked (optional)
  configuration.txt                the wall calendar's month and day names (optional)
  TeamCollectionLink.txt           present only in a Team Collection
  The Lost Dog/                    a book
  Counting Goats/                  a book
```

## Which folders are books

A subfolder with a `.htm` or `.html` file is a book. Bloom skips a folder whose name starts with a
period, an xMatter folder, and one with a file called `BloomIgnore.txt`. Folders such as
`Sample Texts` have no HTML file. The order in the folder means nothing: Bloom sorts books by name.

## The settings file

`<name>.bloomCollection` is XML. The parts that matter when you work on books:

| Element | Meaning |
| --- | --- |
| `Language1Iso639Code`, `Language1Name` | the collection's first language, normally the local one. In spite of its name, the code can be a full language tag, such as `es-419` |
| `Language2Iso639Code`, `Language3Iso639Code` | the second and third languages, normally national and regional ones |
| `DefaultLanguage1FontName`, `IsLanguage1Rtl`, `Language1LineHeight` | the default look of that language; the same for 2 and 3 |
| `XMatterPack` | which set of front and back pages the books get, such as `Factory`, `Device` or `Traditional` |
| `SubscriptionCode`, `BrandingProjectName` | the subscription and its branding. Never change these |
| `PageNumberStyle` | the digits that page numbers use |
| `AudioRecordingMode` | `Sentence` or `TextBox`: how new recordings are made |

Newer files also have a `<Languages>` element with one `<Language>` for each. Both forms are kept.

A **book's** languages are not the collection's. The book's data div says which languages it shows
(`contentLanguage1` to `contentLanguage3`), and its text may be in more. See
[translation-groups.md](translation-groups.md).

Changing the settings file changes every book the next time that Bloom updates it. Bloom reads the file
when it opens the collection, and writes the whole file again when the user changes a setting. Ask the
user to change settings in Bloom instead of editing this file.

## Team Collections

If `TeamCollectionLink.txt` is there, the collection is shared, and this folder is only one member's
copy. A book must be **checked out** to this user in Bloom before you change it; otherwise the change
conflicts with the shared copy or is lost. Each book folder then has a file `TeamCollection.status`
that Bloom owns. Do not change either file, and do not check books in: that sends the change to the
whole team, so the user does it after looking at the result.

## Copying a book

To make a new book from an old one:

1. Copy the whole folder, and give the folder and its `.htm` file one new name.
2. In `meta.json`, set `bookInstanceId` to a new GUID. Without this the two are the same book to Bloom
   Library, and uploading one replaces the other. Bloom also gives one of two books with the same id a
   new one when it opens the collection.
3. Delete from the copy: `bookhtml.bak`, `meta.bak`, `TeamCollection.status`, any file whose name starts
   with `_broken_`, and any `.pdf`.
4. Change the title in the data div if you want the copy to have its own. Bloom names the folder after
   the title.

The user can also do this in Bloom with "Duplicate Book". Leave `bookLineage` as it is; Bloom does.

## See also

[book-folder.md](book-folder.md), [meta-json.md](meta-json.md).

For maintainers: `src/BloomExe/Collection/CollectionSettings.cs`, `BookCollection.LoadBooks`,
`BookInfo.CheckForDuplicateInstanceIdsAndRepair`, `src/BloomExe/TeamCollection/`.
