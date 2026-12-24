# The data div

The first element in `<body>` is `<div id="bloomDataDiv">`. It is never shown. It holds what belongs to the book as a whole:
the title, the languages, the credits, the cover picture. Bloom fills the front and back pages from it.

```html
<div id="bloomDataDiv">
  <div data-book="contentLanguage1" lang="*">tpi</div>
  <div data-book="contentLanguage2" lang="*">en</div>
  <div data-book="bookTitle" lang="tpi"><p>Dok i lus</p></div>
  <div data-book="bookTitle" lang="en"><p>The Lost Dog</p></div>
  <div data-book="coverImage" lang="*" data-copyright="…" data-creator="…" data-license="cc-by">lost dog.png</div>
  <div data-book="copyright" lang="*">Copyright © 2024, SIL PNG</div>
  <div data-book="licenseUrl" lang="*">http://creativecommons.org/licenses/by/4.0/</div>
  <div data-book="topic" lang="en">Animal Stories</div>
  <div data-xmatter-page="frontCover" data-backgroundaudio="tune.mp3" data-backgroundaudiovolume="0.57"></div>
</div>
```

There is exactly one data div. If it is missing, Bloom makes an empty one, and the title and credits are gone.

## The data div wins

Elements on the pages with the same `data-book` and `lang` show the same value. When Bloom updates a book it reads the data div
first, and **writes its values over those on the pages**. So change a title or a credit here. If you change only the cover page,
the change is lost.

If a value is recorded, it holds the same `audio-sentence` spans as the pages do. Keep them the same.

## The keys

Each child has one key attribute, and values have a `lang`: a language tag, or `*` for a value with no language.

| Attribute | Its values come from |
| --- | --- |
| `data-book` | this book |
| `data-derived` | Bloom works it out from other values. Do not change it |
| `data-collection`, `data-library` | the collection's settings. Do not change it here |
| `data-xmatter-page` | see below |

The `data-book` values that you are likely to need:

| Key | `lang` | What it is |
| --- | --- | --- |
| `bookTitle` | each language | the title. Bloom also names the folder after it |
| `contentLanguage1`, `2`, `3` | `*` | the languages that the book shows. The user changes them in the Edit tab |
| `coverImage` | `*` | the cover picture's file name, plain and not URL-encoded |
| `coverImageDescription` | each language | its description |
| `smallCoverCredits` | each language | the author and illustrator, on the cover |
| `originalContributions`, `funding` | each language | on the title page |
| `originalAcknowledgments`, `versionAcknowledgments` | each language | on the credits page |
| `copyright`, `licenseUrl`, `licenseNotes` | mostly `*` | the book's copyright and license. Do not change them unless the user asks |
| `topic` | `en` | always Bloom's English name for the topic |
| `ISBN` | `*` | |
| `insideFontCover`, `insideBackCover`, `outsideBackCover` | each language | text on those covers. The first is spelled this way |
| `customOutsideFrontCover` and the like | `*` | the whole content of a cover that the user has laid out freely |

Bloom deletes and sets again every key with "branding" in its name, from the subscription.

In a value with the key `customOutsideFrontCover`, `customInsideBackCover` or `customOutsideBackCover`, the text boxes and groups
have other class names (`edit-inactive`, `tg-inactive`) and other attribute names (`data-book-inactive`), so that they do not count
as values themselves. Bloom changes them back when it builds the page. Leave them so.

## `data-xmatter-page`: what must outlive a front or back page

Bloom builds the front and back pages anew, so an attribute set on such a page would be lost. An entry with
`data-xmatter-page="frontCover"` holds the page's own attributes, such as its music, and Bloom puts them on the new page.

## See also

[xmatter.md](xmatter.md), [translation-groups.md](translation-groups.md), [meta-json.md](meta-json.md).

For maintainers: `src/BloomExe/Book/BookData.cs`. Its opening comment is the best description.
